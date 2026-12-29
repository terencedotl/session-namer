import assert from "node:assert/strict";
import { test } from "node:test";
import { spawn, spawnSync } from "node:child_process";
import { appendFile, cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const hasCodex = spawnSync("codex", ["--version"], { encoding: "utf8" }).status === 0;
const repo = fileURLToPath(new URL("..", import.meta.url));

test("the committed Codex runtime matches a clean TypeScript build", async t => {
  const dir = await mkdtemp(join(tmpdir(), "session-namer-build-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const build = spawnSync(process.execPath, [fileURLToPath(import.meta.resolve("typescript/bin/tsc")),
    "-p", "tsconfig.codex.json", "--outDir", dir], { cwd: repo, encoding: "utf8", timeout: 30000 });
  assert.equal(build.status, 0, build.stdout + build.stderr);
  const committed = join(repo, "codex", "src");
  const files = (await readdir(dir)).sort();
  assert.deepEqual((await readdir(committed)).sort(), files);
  for (const file of files) {
    assert.equal(await readFile(join(committed, file), "utf8"), await readFile(join(dir, file), "utf8"),
      `Run npm run build:codex to refresh ${file}`);
  }
});

test("Codex keeps approvals across unrelated upgrades and rechecks changed hook code", { skip: !hasCodex, timeout: 30000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), "session-namer-marketplace-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, "source");
  const configDir = join(root, "codex");
  await mkdir(source); await mkdir(configDir);
  for (const file of [".agents", "codex", "src", "README.md"]) {
    await cp(join(repo, file), join(source, file), { recursive: true });
  }
  const env = { ...process.env, CODEX_HOME: configDir };
  function install(...args: string[]) {
    const result = spawnSync("codex", ["plugin", ...args], { env, encoding: "utf8", timeout: 10000 });
    assert.equal(result.status, 0, result.stderr);
  }
  const pluginId = "session-namer@session-namer";
  install("marketplace", "add", source);
  install("add", pluginId);
  const server = spawn("codex", ["app-server", "--enable", "hooks"], { env, stdio: ["pipe", "pipe", "ignore"] });
  t.after(() => { server.kill(); });
  const lines = createInterface({ input: server.stdout });
  const pending = new Map<number, (value: any) => void>();
  lines.on("line", line => {
    const message = JSON.parse(line);
    pending.get(message.id)?.(message);
  });
  const request = (id: number, method: string, params: object) => new Promise<any>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`No response for ${method}`)), 10000);
    pending.set(id, value => { clearTimeout(timer); pending.delete(id); resolve(value); });
    server.stdin.write(JSON.stringify({ id, method, params }) + "\n");
  });
  const initialized = await request(1, "initialize", { clientInfo: { name: "session-namer-test", version: "1.0.0" } });
  assert(initialized.result, JSON.stringify(initialized));
  server.stdin.write(JSON.stringify({ method: "initialized", params: {} }) + "\n");
  interface Hook { pluginId: string; key: string; eventName: string; enabled: boolean; trustStatus: string; currentHash: string; }
  async function check(id: number, status: string) {
    const response = await request(id, "hooks/list", { cwds: [root] });
    const group = response.result.data[0];
    assert.deepEqual(group.errors, []);
    const hooks: Hook[] = group.hooks.filter((h: Hook) => h.pluginId === pluginId);
    assert.deepEqual(hooks.map(h => h.eventName).sort(), ["interrupt", "postToolUse", "stop", "userPromptSubmit"]);
    for (const hook of hooks) {
      assert(hook.enabled);
      assert.equal(hook.trustStatus, status, hook.eventName);
    }
    return hooks;
  }
  const hooks = await check(2, "untrusted");
  const trusted = Object.fromEntries(hooks.map(h => [h.key, { trusted_hash: h.currentHash }]));
  const write = await request(3, "config/batchWrite", {
    edits: [{ keyPath: "hooks.state", value: trusted, mergeStrategy: "upsert" }], reloadUserConfig: true,
  });
  assert(write.result, JSON.stringify(write.error));
  await check(4, "trusted");
  const manifest = JSON.parse(await readFile(join(source, ".agents/plugins/marketplace.json"), "utf8"));
  const plugin = join(source, manifest.plugins[0].source.path);
  await writeFile(join(source, "package.json"), JSON.stringify({ version: "9.0.0" }));
  await appendFile(join(source, "README.md"), "\nNew package release.\n");
  await appendFile(join(source, "src/index.ts"), "\n// Pi update\n");
  install("add", pluginId);
  await check(5, "trusted");
  await appendFile(join(plugin, "src/codex.js"), "\n// Codex update\n");
  install("add", pluginId);
  await check(6, "modified");
});
