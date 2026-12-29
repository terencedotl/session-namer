import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { cp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { applyHostTitle, handleHook } from "../src/codex.ts";
import { canRenameHost, hostBinding, PROTECTED_TITLE, renameHost } from "../src/host.ts";
import { fakeHost, HOST_IDS } from "./host-fixture.ts";

const skip = process.platform === "win32";

test("Orca Bot uses its own branch metadata and confirms the visible label", { skip }, async t => {
  const host = await fakeHost(t, { chat: "Fixture Bot", agent: "pi", bot: { title: null } }, {
    ORCA_STRUCTURED_SESSION: "1", ORCA_AGENT_SESSION_ID: HOST_IDS.chat,
  });
  const binding = hostBinding()!;
  assert.equal(canRenameHost(binding, "pi"), true);
  const owned = renameHost(binding, "pi", "First branch title");
  assert(owned && owned !== PROTECTED_TITLE);
  assert.equal(host.read().bot?.title, "First branch title");
  assert.equal(host.read().chat, "Fixture Bot");
  assert(renameHost(binding, "pi", "Periodic branch title", owned));
  host.write({ ...host.read(), bot: { title: "Fixture Bot" } });
  assert.equal(renameHost(binding, "pi", "Unsafe overwrite", owned), PROTECTED_TITLE);
  for (const flags of [{ home: true }, { self: false }, { closed: true }, { ambiguous: true }, { unavailable: true }]) {
    host.write({ ...host.read(), bot: { title: null, ...flags } });
    assert.equal(canRenameHost(binding, "pi", owned), false);
    assert.equal(renameHost(binding, "pi", "Unsafe target", owned), undefined);
  }
  assert.equal(host.read().calls, 2);
  host.write({ ...host.read(), bot: { title: null, unconfirmed: true } });
  assert.equal(renameHost(binding, "pi", "No visible update"), undefined);
});

test("DSH Orca Chat recognizes its default label and confirms renames", { skip }, async t => {
  const host = await fakeHost(t, { agent: "dsh", chat: "DeepSeek Harness Chat" }, {
    ORCA_STRUCTURED_SESSION: "1", ORCA_AGENT_SESSION_ID: HOST_IDS.chat,
  });
  const binding = hostBinding()!;
  const owned = renameHost(binding, "dsh", "First DSH title");
  assert(owned && owned !== PROTECTED_TITLE);
  assert.equal(host.read().chat, "First DSH title");
  host.write({ ...host.read(), chat: "Manual DSH title" });
  assert.equal(renameHost(binding, "dsh", "Unsafe DSH title", owned), PROTECTED_TITLE);
  assert.equal(host.read().chat, "Manual DSH title");
});

test("Codex recovers only an untitled Bot branch with a legacy host misclassification", { skip }, async t => {
  const session = "legacy-bot-thread";
  const host = await fakeHost(t, { chat: "Fixture Bot", agent: "codex", bot: { title: null, home: true } }, {
    ORCA_STRUCTURED_SESSION: "1", ORCA_AGENT_SESSION_ID: HOST_IDS.chat, CODEX_THREAD_ID: session,
  });
  await writeFile(join(host.dir, "config.json"), JSON.stringify({ renameAt: [1], renameEvery: 3 }));
  const event = (turn_id: string) => handleHook({ hook_event_name: "UserPromptSubmit", turn_id, session_id: session, cwd: process.cwd() }, host.dir);
  assert.equal(await event("turn-1"), undefined);
  const db = new DatabaseSync(join(host.dir, "state.sqlite3"));
  t.after(() => db.close());
  const snapshot = () => JSON.parse(String(db.prepare("SELECT state FROM sessions").get()?.state));
  const storeState = (state: object) => db.prepare("UPDATE sessions SET state = ?").run(JSON.stringify(state));
  storeState({ ...snapshot(), manual: true });
  host.write({ ...host.read(), bot: { title: "Existing manual title" } });
  assert.equal(await event("turn-2"), undefined);
  assert.equal(snapshot().manual, true);
  host.write({ ...host.read(), bot: { title: null } });
  storeState({ ...snapshot(), lastReceipt: "native-title-receipt" });
  assert.equal(await event("turn-3"), undefined);
  storeState({ ...snapshot(), lastReceipt: undefined, protectedHost: true });
  assert.equal(await event("turn-4"), undefined);
  storeState({ ...snapshot(), protectedHost: undefined });
  const output = (await event("turn-5"))?.hookSpecificOutput as { additionalContext: string };
  assert.match(output.additionalContext, /checkpoint\(s\) 1, 3/);
  const token = /"token":"([a-z0-9-]+)"/.exec(output.additionalContext)?.[1];
  assert(token);
  assert.equal(await applyHostTitle({ dataDir: host.dir, token, fields: { icon: "🧪", task: "Bot", summary: "Recovered" } }), true);
  assert.equal(host.read().bot?.title, "🧪 Bot | Recovered");
  assert.deepEqual(snapshot().renamedAt, [1, 3]);
});

test("an Orca Bot checkpoint survives removal of the installed Codex version mid-turn", { skip }, async t => {
  const host = await fakeHost(t, { chat: "Fixture Bot", agent: "codex", bot: { title: null } }, {
    ORCA_STRUCTURED_SESSION: "1", ORCA_AGENT_SESSION_ID: HOST_IDS.chat, CODEX_THREAD_ID: "upgrade-test",
  });
  const root = join(host.dir, "installed");
  await cp(new URL("../codex/", import.meta.url), root, { recursive: true });
  await writeFile(join(host.dir, "config.json"), JSON.stringify({ renameAt: [1] }));
  const hooks = JSON.parse(await readFile(join(root, "hooks/codex-hooks.json"), "utf8")).hooks;
  const prompt = spawnSync(hooks.UserPromptSubmit[0].hooks[0].command, {
    shell: true, encoding: "utf8", env: { ...process.env, PLUGIN_ROOT: root, PLUGIN_DATA: host.dir },
    input: JSON.stringify({ hook_event_name: "UserPromptSubmit", cwd: process.cwd(), session_id: "upgrade-test", turn_id: "1" }),
  });
  assert.equal(prompt.status, 0, prompt.stderr);
  const context = JSON.parse(prompt.stdout).hookSpecificOutput.additionalContext;
  const script = JSON.parse(/script path (".+?"), and argument apply/.exec(context)![1]);
  const token = /"token":"([a-z0-9-]+)"/.exec(context)![1];
  await rm(root, { recursive: true });
  const input = JSON.stringify({ dataDir: host.dir, token, fields: { icon: "🧪", task: "Upgrade", summary: "Complete" } });
  const apply = () => spawnSync(process.execPath, [script, "apply"], { input, encoding: "utf8", timeout: 10000 });
  const result = apply();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), { applied: true });
  assert.equal(host.read().bot?.title, "🧪 Upgrade | Complete");
  assert.deepEqual(JSON.parse(apply().stdout), { applied: false });
  assert.equal(host.read().calls, 1);
});

test("Codex Orca Chat applies rendered checkpoints without its native title tool", { skip }, async t => {
  const session = "codex-fixture-thread";
  const host = await fakeHost(t, { chat: "Codex Chat", agent: "codex" }, {
    ORCA_STRUCTURED_SESSION: "1", ORCA_AGENT_SESSION_ID: HOST_IDS.chat, CODEX_THREAD_ID: session,
  });
  await writeFile(join(host.dir, "config.json"), JSON.stringify({ renameAt: [1], renameEvery: 2 }));
  const event = (hook_event_name: string, turn_id: string) => handleHook({ hook_event_name, turn_id, session_id: session, cwd: process.cwd() }, host.dir);
  const checkpoint = async (turn: string, summary: string) => {
    const additionalContext = (await event("UserPromptSubmit", turn))?.hookSpecificOutput as { additionalContext: string };
    assert.match(additionalContext.additionalContext, /argument apply/);
    const token = /"token":"([a-z0-9-]+)"/.exec(additionalContext.additionalContext)?.[1];
    assert(token);
    return { dataDir: host.dir, token, fields: { icon: "🧪", task: "Orca", summary } };
  };
  const first = await checkpoint("turn-1", "First");
  assert.equal(await event("UserPromptSubmit", "turn-1"), undefined);
  process.env.CODEX_THREAD_ID = "other-thread";
  assert.equal(await applyHostTitle(first), false);
  process.env.CODEX_THREAD_ID = session;
  process.env.ORCA_AGENT_SESSION_ID = HOST_IDS.tab;
  assert.equal(await applyHostTitle(first), false);
  process.env.ORCA_AGENT_SESSION_ID = HOST_IDS.chat;
  assert.equal(host.read().calls, undefined);
  const cli = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", fileURLToPath(new URL("../src/codex.ts", import.meta.url)), "apply"],
    { input: JSON.stringify(first), encoding: "utf8", timeout: 10000 });
  assert.equal(cli.status, 0, cli.stderr);
  assert.deepEqual(JSON.parse(cli.stdout), { applied: true });
  assert.equal(await applyHostTitle(first), false);
  assert.equal(host.read().chat, "🧪 Orca | First");
  const second = await checkpoint("turn-2", "Periodic");
  host.write({ ...host.read(), fail: true });
  assert.equal(await applyHostTitle(second), false);
  assert.equal(await applyHostTitle(second), false);
  assert.equal(host.read().calls, 2);
  await event("Stop", "turn-2");
  host.write({ ...host.read(), fail: false });
  assert.equal(await applyHostTitle(second), false);
  assert.equal(await applyHostTitle(await checkpoint("turn-3", "Retry")), true);
  assert.equal(host.read().chat, "🧪 Orca | Retry");
  const fourth = await checkpoint("turn-4", "Do not overwrite");
  host.write({ ...host.read(), chat: "User-selected title" });
  assert.equal(await applyHostTitle(fourth), false);
  assert.equal(host.read().calls, 3);
  assert.equal(host.read().chat, "User-selected title");
  assert.equal(await event("UserPromptSubmit", "turn-5"), undefined);
});

test("Orca addresses a singleton tab or one split pane and protects custom titles", { skip }, async t => {
  const host = await fakeHost(t, { tab: "π - project", agent: "pi" }, {
    ORCA_TERMINAL_HANDLE: HOST_IDS.handle, ORCA_PANE_KEY: `${HOST_IDS.tab}:${HOST_IDS.leaf}`, ORCA_WORKTREE_ID: HOST_IDS.workspace,
  });
  const binding = hostBinding()!;
  host.write({ ...host.read(), wrongTarget: true });
  assert.equal(renameHost(binding, "pi", "First"), undefined);
  assert.equal(host.read().calls, undefined);
  host.write({ ...host.read(), wrongTarget: false });
  const owned = renameHost(binding, "pi", "First");
  assert(owned && owned !== PROTECTED_TITLE);
  assert(renameHost(binding, "pi", "--periodic", owned));
  assert.equal(host.read().tab, "--periodic");
  host.write({ ...host.read(), tab: "Shared manual title", split: true });
  assert(renameHost(binding, "pi", "One pane"));
  assert.equal(host.read().tab, "Shared manual title");
  assert.equal(host.read().pane, "One pane");
  host.write({ ...host.read(), pane: "Manual pane" });
  assert.equal(renameHost(binding, "pi", "Unsafe update"), PROTECTED_TITLE);
  assert.equal(host.read().calls, 3);
  host.write({ ...host.read(), tab: "⠋ project", pane: undefined, split: false, agent: "codex" });
  assert(renameHost(binding, "codex", "Codex tab"));
  assert.equal(host.read().tab, "Codex tab");
});

test("Orca launcher labels are writable when the runtime confirms their program origin", { skip }, async t => {
  const host = await fakeHost(t, { tab: "Pi - project", runtimeTitle: "Pi - project", agent: "pi" }, {
    ORCA_TERMINAL_HANDLE: HOST_IDS.handle, ORCA_PANE_KEY: `${HOST_IDS.tab}:${HOST_IDS.leaf}`, ORCA_WORKTREE_ID: HOST_IDS.workspace,
  });
  const binding = hostBinding()!;
  assert.equal(renameHost(binding, "pi", "Replacement"), PROTECTED_TITLE);
  host.write({ ...host.read(), runtimeTitle: "π - project" });
  assert(renameHost(binding, "pi", "Replacement"));
  assert.equal(host.read().tab, "Replacement");
  host.write({ ...host.read(), tab: "Native Codex name", runtimeTitle: "Native Codex name", agent: "codex" });
  assert.equal(renameHost(binding, "codex", "Another replacement"), PROTECTED_TITLE);
  host.write({ ...host.read(), runtimeTitle: "Native Codex name | project" });
  assert(renameHost(binding, "codex", "Another replacement"));
  assert.equal(host.read().tab, "Another replacement");
  host.write({ ...host.read(), tab: "Keep my Codex label", runtimeTitle: "Keep my Codex label" });
  assert.equal(renameHost(binding, "codex", "Replacement"), PROTECTED_TITLE);
  host.write({ ...host.read(), tab: "What is a clinometer?", runtimeTitle: "⠧ Define clinometer | project" });
  assert(renameHost(binding, "codex", "Clinometer label"));
  assert.equal(host.read().tab, "Clinometer label");
});

test("Herdr requires exact live membership and confirms the unnamed single-terminal tab", { skip }, async t => {
  const host = await fakeHost(t, { herdr: "1" }, { HC_TERMINAL_ID: "t7" });
  const binding = hostBinding()!;
  const owned = renameHost(binding, "codex", "Herdr first");
  assert(owned && owned !== PROTECTED_TITLE);
  assert.equal(host.read().herdr, "Herdr first");
  assert(renameHost(binding, "codex", "Herdr recurring", owned));
  host.write({ ...host.read(), herdr: "User tab name" });
  assert.equal(renameHost(binding, "codex", "Unsafe update", owned), PROTECTED_TITLE);
  host.write({ ...host.read(), herdr: "1", split: true });
  assert.equal(renameHost(binding, "codex", "Shared tab"), undefined);
  assert.equal(host.read().calls, 2);
  process.env.HC_TERMINAL_ID = "t8";
  assert.equal(hostBinding(), undefined);
});
