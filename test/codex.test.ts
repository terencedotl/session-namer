import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { handleHook } from "../src/codex.ts";
import { CONFIG_FILE, DEFAULTS, graphemes } from "../src/config.ts";

for (const key of ["ORCA_STRUCTURED_SESSION", "ORCA_AGENT_SESSION_ID", "ORCA_TERMINAL_HANDLE", "ORCA_PANE_KEY", "HC_TERMINAL_ID"]) delete process.env[key];

async function fixture(t: TestContext, settings: Record<string, unknown> = {}) {
  const root = await mkdtemp(join(tmpdir(), "session-namer-codex-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const data = join(root, "data");
  const cwd = join(root, "project");
  await mkdir(data); await mkdir(cwd);
  await writeFile(join(data, "config.json"), JSON.stringify(settings));
  const event = (hook_event_name: string, turn_id: string, extra: Record<string, unknown> = {}, session_id = "test-session") =>
    handleHook({ hook_event_name, session_id, turn_id, cwd, ...extra }, data);
  const title = (turn: string, name = "🔧 task | fix", extra: Record<string, unknown> = {}) => event("PostToolUse", turn, {
    tool_name: "mcp__codex_tui__set_thread_title", tool_input: { title: name },
    tool_response: { content: [{ type: "text", text: JSON.stringify({ threadId: "test-session", title: name }) }], isError: false }, ...extra,
  });
  const snapshot = () => {
    const db = new DatabaseSync(join(data, "state.sqlite3"));
    try { return JSON.parse(String(db.prepare("SELECT state FROM sessions").get()?.state)); }
    finally { db.close(); }
  };
  return { data, cwd, event, title, snapshot };
}

test("Codex fixed and periodic checkpoints share the naming schedule and deduplicate turn IDs and receipts", async t => {
  const { event, title, snapshot } = await fixture(t, { renameAt: [2, 4, 10], renameEvery: 4 });
  const fired: number[] = [];
  for (let round = 1; round <= 13; round++) {
    const id = `turn-${round}`;
    const result = await event("UserPromptSubmit", id, { prompt: "PRIVATE PROMPT NOT TO BE STORED" });
    assert.equal(await event("UserPromptSubmit", id), undefined);
    if (result) {
      fired.push(round);
      assert(JSON.stringify(result).includes("set_thread_title"));
      assert(!JSON.stringify(result).includes("PRIVATE PROMPT"));
      await title(id);
      await title(id);
      assert.equal(await event("Stop", id, { stop_hook_active: false }), undefined);
    }
  }
  assert.deepEqual(fired, [2, 4, 8, 10, 12]);
  assert.deepEqual(snapshot().renamedAt, fired);
  assert.equal(snapshot().count, 13);
  assert(!JSON.stringify(snapshot()).includes("PRIVATE PROMPT"));
  assert(!JSON.stringify(snapshot()).includes("🔧 task"));
});

test("invalid, cross-task and late receipts do not consume a checkpoint or block the turn", async t => {
  const { event, title, snapshot } = await fixture(t, { renameAt: [1] });
  assert(await event("UserPromptSubmit", "turn-1"));
  await title("turn-1", "bad", { tool_response: {
    isError: true, content: [{ type: "text", text: "Transport send error: HTTP request failed" }],
  } });
  await title("turn-1", "bad", { tool_input: { title: "bad", threadId: "other" } });
  assert.deepEqual(snapshot().renamedAt, []);
  assert.equal(await event("Stop", "turn-1", { stop_hook_active: false }), undefined);
  assert.equal(snapshot().pending, undefined);
  assert.equal(await event("Stop", "turn-1", { stop_hook_active: false }), undefined);
  assert.equal(await event("Stop", "turn-1", { stop_hook_active: true }), undefined);
  assert(await event("UserPromptSubmit", "turn-2"));
  await title("unknown-old", "late");
  assert.deepEqual(snapshot().renamedAt, []);
  await title("turn-2");
  assert.deepEqual(snapshot().renamedAt, [1]);
  assert.equal(await event("UserPromptSubmit", "turn-3"), undefined);
});

test("Codex finishes normally when a native tool failure produces no PostToolUse event", async t => {
  const { event, title, snapshot } = await fixture(t, { renameAt: [1], renameEvery: 0 });
  assert(await event("UserPromptSubmit", "turn-1"));
  assert.equal(await event("Stop", "turn-1", { stop_hook_active: false }), undefined);
  assert.equal(snapshot().pending, undefined);
  assert.deepEqual(snapshot().renamedAt, []);
  assert(await event("UserPromptSubmit", "turn-2"));
  await title("turn-2");
  assert.deepEqual(snapshot().renamedAt, [1]);
});

test("Codex reuses identical checkpoint files and refuses altered code", async t => {
  const { event, snapshot } = await fixture(t, { renameAt: [1] });
  async function script(turn: string) {
    const output = (await event("UserPromptSubmit", turn))?.hookSpecificOutput as { additionalContext: string };
    return JSON.parse(/script path (".+?") and argument render/.exec(output.additionalContext)![1]);
  }
  const path = await script("turn-1");
  assert.equal(await script("turn-2"), path);
  await rm(path);
  await writeFile(path, "throw new Error('changed');");
  await assert.rejects(script("turn-3"), /checkpoint files do not match/);
  assert.equal(snapshot().count, 2);
  assert.deepEqual(snapshot().renamedAt, []);
});

test("Codex project configuration, observed manual renames and disable flag are respected", async t => {
  const { event, title, cwd, data, snapshot } = await fixture(t, { renameAt: [1, 3], maxLength: 35 });
  await mkdir(join(cwd, ".codex"));
  await writeFile(join(cwd, ".codex", CONFIG_FILE), JSON.stringify({ renameAt: [2, 3], template: "{icon} {project}: {summary}" }));
  assert.equal(await event("UserPromptSubmit", "turn-1"), undefined);
  const output = await event("UserPromptSubmit", "turn-2");
  assert(JSON.stringify(output).includes("{icon} {project}: {summary}"));
  await title("turn-2");
  await title("turn-2", "User-selected title");
  assert.equal(snapshot().manual, true);
  assert.equal(await event("UserPromptSubmit", "turn-3"), undefined);
  await writeFile(join(data, "config.json"), JSON.stringify({ enabled: false }));
  assert.equal(await event("UserPromptSubmit", "other-turn", {}, "other-session"), undefined);
  await writeFile(join(data, "config.json"), JSON.stringify({ model: "provider/model" }));
  await assert.rejects(event("UserPromptSubmit", "invalid-model"), /inherit/);
});

test("packaged hook command executes and the renderer returns the same bounded template used by Pi", async t => {
  const { data, cwd } = await fixture(t, { renameAt: [1] });
  const root = fileURLToPath(new URL("..", import.meta.url));
  const hook = JSON.parse(await readFile(join(root, "hooks", "codex-hooks.json"), "utf8"));
  const command = hook.hooks.UserPromptSubmit[0].hooks[0].command;
  const run = spawnSync(command, { shell: true, encoding: "utf8", env: { ...process.env, PLUGIN_ROOT: root, PLUGIN_DATA: data },
    input: JSON.stringify({ hook_event_name: "UserPromptSubmit", session_id: "cli-test", turn_id: "1", cwd }) });
  assert.equal(run.status, 0, run.stderr);
  assert(JSON.parse(run.stdout).hookSpecificOutput.additionalContext.includes("observed user prompt 1"));
  const stop = spawnSync(hook.hooks.Stop[0].hooks[0].command, { shell: true, encoding: "utf8",
    env: { ...process.env, PLUGIN_ROOT: root, PLUGIN_DATA: data },
    input: JSON.stringify({ hook_event_name: "Stop", session_id: "cli-test", turn_id: "1", cwd, stop_hook_active: false }) });
  assert.equal(stop.status, 0, stop.stderr);
  assert.deepEqual(JSON.parse(stop.stdout), {});
  const linkedScript = join(cwd, "render.ts");
  await symlink(join(root, "src", "codex.ts"), linkedScript);
  const render = spawnSync(process.execPath, [linkedScript, "render"], { encoding: "utf8", input: JSON.stringify({
    config: { ...DEFAULTS, maxLength: 15 }, fields: { icon: "⚙️", task: "very long task", summary: "very long summary" }, context: { project: "p", date: "1127" },
  }) });
  assert.equal(render.status, 0, render.stderr);
  assert.equal(render.stderr, "");
  assert(render.stdout.startsWith("⚙️ "));
  assert(graphemes(render.stdout.trim()).length <= 15);
});
