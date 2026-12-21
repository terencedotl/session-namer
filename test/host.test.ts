import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { applyHostTitle, handleHook } from "../src/codex.ts";
import { hostBinding, PROTECTED_TITLE, renameHost } from "../src/host.ts";
import { fakeHost, HOST_IDS } from "./host-fixture.ts";

const skip = process.platform === "win32";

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
