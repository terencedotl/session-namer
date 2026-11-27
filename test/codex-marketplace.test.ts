import assert from "node:assert/strict";
import { test } from "node:test";
import { spawn, spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { createInterface } from "node:readline";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const hasCodex = spawnSync("codex", ["--version"], { encoding: "utf8" }).status === 0;

test("installed Codex marketplace exposes every lifecycle hook through the native app server", { skip: !hasCodex, timeout: 30000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), "session-namer-marketplace-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, "source");
  const configDir = join(root, "codex");
  await mkdir(source); await mkdir(configDir);
  const repo = fileURLToPath(new URL("..", import.meta.url));
  for (const file of [".agents", ".codex-plugin", "hooks", "skills", "src", "package.json", "README.md", "LICENSE"]) {
    await cp(join(repo, file), join(source, file), { recursive: true });
  }
  const env = { ...process.env, CODEX_HOME: configDir };
  for (const args of [["plugin", "marketplace", "add", source], ["plugin", "add", "session-namer@session-namer"]]) {
    const result = spawnSync("codex", args, { env, encoding: "utf8", timeout: 10000 });
    assert.equal(result.status, 0, result.stderr);
  }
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
  const response = await request(2, "hooks/list", { cwds: [root] });
  const discovered = response.result.data[0].hooks.filter((hook: { pluginId: string }) => hook.pluginId === "session-namer@session-namer");
  assert.deepEqual(discovered.map((hook: { eventName: string }) => hook.eventName).sort(), ["interrupt", "postToolUse", "stop", "userPromptSubmit"]);
  assert(discovered.every((hook: { enabled: boolean; trustStatus: string }) => hook.enabled && hook.trustStatus === "untrusted"));
  assert.deepEqual(response.result.data[0].errors, []);
});
