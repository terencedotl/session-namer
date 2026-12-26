import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test, type TestContext } from "node:test";
import { handleAntigravityHook, handleAntigravityMcp, renderAntigravitySuggestion } from "../src/antigravity.ts";
import { CONFIG_FILE } from "../src/config.ts";
import { fakeHost, HOST_IDS } from "./host-fixture.ts";

for (const key of ["ORCA_STRUCTURED_SESSION", "ORCA_AGENT_SESSION_ID", "ORCA_TERMINAL_HANDLE", "ORCA_PANE_KEY",
  "ORCA_WORKTREE_ID", "ORCA_CLI_BIN_DIR", "ORCA_CLI_COMMAND", "ORCA_BOT_TOOLS_TOKEN", "HC_TERMINAL_ID"]) delete process.env[key];

async function fixture(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), "session-namer-agy-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const cwd = join(directory, "project");
  await mkdir(join(cwd, ".agents"), { recursive: true });
  const conversationId = randomUUID();
  const event = (extra: Record<string, unknown>) => handleAntigravityHook({
    conversationId, rootConversationId: conversationId, cwd,
    hookEventName: "PreInvocation", invocationNum: 0, lastUserInput: "Current prompt",
    ...extra,
  }, directory);
  const submit = (initialNumSteps: number) => event({ initialNumSteps });
  const stop = () => event({ hookEventName: "Stop" });
  const suggestion = (output: Record<string, unknown>) => {
    const [{ systemMessage }] = output.injectSteps as { systemMessage: { systemMessage: string } }[];
    const match = systemMessage.systemMessage.match(/\{"conversationId":"[^"]+","token":"[^"]+","fields":\{\}\}/);
    assert(match);
    return JSON.parse(match[0]);
  };
  return { directory, cwd, event, submit, stop, suggestion };
}

test("Antigravity counts each prompt once and combines fixed and recurring title suggestion checkpoints", async t => {
  const { directory, cwd, event, submit, stop, suggestion } = await fixture(t);
  await writeFile(join(directory, "config.json"), JSON.stringify({ renameAt: [1, 4], renameEvery: 2 }));
  await writeFile(join(cwd, ".agents", CONFIG_FILE), JSON.stringify({ template: "{icon} {project} | {summary}" }));
  const rounds: number[] = [];
  for (let turn = 1; turn <= 6; turn++) {
    const step = turn * 4;
    const output = await submit(step);
    assert.deepEqual(await submit(step), {});
    assert.deepEqual(await event({ initialNumSteps: step + 2, invocationNum: 1 }), {});
    if (output.injectSteps) {
      rounds.push(turn);
      const input = { ...suggestion(output), fields: { icon: "🔧", summary: "Title" } };
      assert.equal(renderAntigravitySuggestion(input, directory), `🔧 ${basename(cwd)} | Title`);
      assert.throws(() => renderAntigravitySuggestion(input, directory), /checkpoint/);
    }
    assert.deepEqual(await stop(), {});
  }
  assert.deepEqual(rounds, [1, 2, 4, 6]);
});

test("Antigravity ignores nested conversations and retries unrendered checkpoints without blocking", async t => {
  const { directory, event, submit, stop, suggestion } = await fixture(t);
  await writeFile(join(directory, "config.json"), JSON.stringify({ renameAt: [1] }));
  assert.deepEqual(await event({ initialNumSteps: 1, rootConversationId: randomUUID() }), {});
  assert.deepEqual(await event({ initialNumSteps: 1, lastUserInput: "" }), {});
  const first = suggestion(await submit(1));
  assert.throws(() => renderAntigravitySuggestion({ ...first, fields: { icon: "🚫" } }, directory));
  assert.deepEqual(await stop(), {});
  assert.throws(() => renderAntigravitySuggestion(first, directory), /checkpoint/);
  const next = suggestion(await submit(4));
  assert.notEqual(next.token, first.token);
  assert.throws(() => renderAntigravitySuggestion({ ...next, conversationId: randomUUID() }, directory), /checkpoint/);
  assert.equal(renderAntigravitySuggestion({ ...next, fields: { icon: "🔎", task: "Agy", summary: "Test" } }, directory), "🔎 Agy | Test");
  assert.deepEqual(await submit(7), {});
  await writeFile(join(directory, "config.json"), JSON.stringify({ enabled: false, renameAt: [4] }));
  assert.deepEqual(await submit(10), {});
});

test("the packaged Antigravity MCP server discovers and handles the scoped title tool", async t => {
  const script = fileURLToPath(new URL("../src/antigravity.ts", import.meta.url));
  const request = (id: number, method: string, params?: unknown) => ({ jsonrpc: "2.0", id, method, params });
  const run = spawnSync(process.execPath, [script, "mcp"], {
    encoding: "utf8",
    input: [request(1, "initialize"), { jsonrpc: "2.0", method: "notifications/initialized" }, request(2, "tools/list")].map(m => JSON.stringify(m)).join("\n"),
  });
  assert.equal(run.status, 0, run.stderr);
  const [initialize, list] = run.stdout.trim().split("\n").map(line => JSON.parse(line));
  assert.equal(initialize.result.protocolVersion, "2025-06-18");
  assert.equal(list.result.tools[0].name, "suggest_title");

  const { directory, submit, suggestion } = await fixture(t);
  await writeFile(join(directory, "config.json"), JSON.stringify({ renameAt: [1] }));
  const args = { ...suggestion(await submit(1)), fields: { icon: "🔧", task: "Agy", summary: "MCP" } };
  const call = request(3, "tools/call", { name: "suggest_title", arguments: args });
  assert.deepEqual(handleAntigravityMcp(call, directory)?.result, { content: [{ type: "text", text: "🔧 Agy | MCP" }] });
  assert.equal((handleAntigravityMcp(call, directory)?.result as { isError?: boolean }).isError, true);
});

test("Antigravity writes confirmed titles to Orca Chat and protects manual labels", { skip: process.platform === "win32" }, async t => {
  const host = await fakeHost(t, { agent: "antigravity", chat: "Antigravity Chat" }, {
    ORCA_STRUCTURED_SESSION: "1", ORCA_AGENT_SESSION_ID: HOST_IDS.chat,
  });
  const { directory, submit, suggestion } = await fixture(t);
  await writeFile(join(directory, "config.json"), JSON.stringify({ renameAt: [1], renameEvery: 2 }));
  const first = { ...suggestion(await submit(1)), fields: { icon: "🔎", task: "Orca", summary: "First title" } };
  assert.equal(renderAntigravitySuggestion(first, directory), "🔎 Orca | First title");
  assert.equal(host.read().chat, "🔎 Orca | First title");

  host.write({ ...host.read(), chat: "Manual label" });
  assert.deepEqual(await submit(4), {});
  assert.equal(host.read().chat, "Manual label");
  assert.throws(() => renderAntigravitySuggestion(first, directory), /checkpoint/);
  assert.equal(host.read().chat, "Manual label");
});

test("Antigravity writes confirmed titles to Orca Bot branch chats", { skip: process.platform === "win32" }, async t => {
  const host = await fakeHost(t, { agent: "antigravity", bot: { title: null } }, {
    ORCA_STRUCTURED_SESSION: "1", ORCA_AGENT_SESSION_ID: HOST_IDS.chat,
  });
  const { directory, submit, suggestion } = await fixture(t);
  await writeFile(join(directory, "config.json"), JSON.stringify({ renameAt: [1] }));
  const input = { ...suggestion(await submit(1)), fields: { icon: "🔧", task: "Bot", summary: "Branch title" } };
  assert.equal(renderAntigravitySuggestion(input, directory), "🔧 Bot | Branch title");
  assert.equal(host.read().bot?.title, "🔧 Bot | Branch title");
});
