import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createOpenCodePlugin,
  PLUGIN_ID,
  readOpenCodeConfig,
  TOOL_NAME,
  type OpenCodeContext,
  type OpenCodeSession,
  type OpenCodeTool,
} from "../src/opencode.ts";
import { DEFAULTS } from "../src/config.ts";

type Hook = (event: any) => Promise<void> | void;

async function fixture(t: TestContext, config: object = { renameAt: [1], renameEvery: 3 }, sessionExtra: Partial<OpenCodeSession> = {}) {
  const root = await mkdtemp(join(tmpdir(), "session-namer-opencode-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const configHome = join(root, "config");
  const project = join(root, "project");
  await mkdir(join(configHome, "opencode"), { recursive: true });
  await mkdir(join(project, ".opencode"), { recursive: true });
  await writeFile(join(configHome, "opencode", "terencel-session-namer.json"), JSON.stringify(config));
  const sessionID = "ses_test_1";
  const session: OpenCodeSession = { id: sessionID, location: { directory: project }, ...sessionExtra };
  const storage = new Map<string, unknown>();
  const hooks = new Map<string, Hook>();
  const tools: OpenCodeTool[] = [];
  let updates = 0;
  let failUpdate = false;
  const ctx: OpenCodeContext = {
    location: { directory: project },
    session: {
      async get({ sessionID: id }) {
        if (id !== session.id) throw new Error("Session not found");
        return session;
      },
      async update({ sessionID: id, title }) {
        assert.equal(id, session.id);
        if (failUpdate) { failUpdate = false; throw new Error("update failed"); }
        updates++;
        session.title = title;
      },
      async hook(name, callback) {
        hooks.set(name, callback);
        return { dispose() {} };
      },
    },
    storage: {
      async get(key) { return storage.get(key); },
      async set(key, value) { storage.set(key, structuredClone(value)); },
      async remove(key) { storage.delete(key); },
    },
    tool: {
      async transform(callback) {
        callback({ add(tool) { tools.push(tool); } });
      },
    },
  };
  const plugin = createOpenCodePlugin({ XDG_CONFIG_HOME: configHome }, () => new Date("2026-12-26T01:00:00Z"));
  assert.equal(plugin.id, PLUGIN_ID);
  await plugin.setup(ctx);
  let promptCounter = 0;
  async function prompt(extra: object = {}) {
    promptCounter++;
    await hooks.get("prompt")!({ sessionID, messageID: `msg_${promptCounter}`, prompt: { text: `PRIVATE PROMPT ${promptCounter}` }, ...extra });
  }
  async function contextEvent() {
    const event = { sessionID, system: [] as Array<{ type: string; text: string }>, messages: [] as Array<Record<string, unknown>> };
    await hooks.get("context")!(event);
    return event;
  }
  async function titleEvent() {
    const event: { sessionID: string; system: Array<{ type: string; text: string }>; messages: unknown[]; result?: string } = {
      sessionID, system: [], messages: [],
    };
    await hooks.get("title")!(event);
    return event;
  }
  async function idle() {
    await hooks.get("experimental.idle")!({ sessionID, background: [] });
  }
  const tool = tools.find(item => item.name === TOOL_NAME)!;
  async function callTool(input: Record<string, unknown>) {
    return tool.execute(input, { sessionID });
  }
  const state = () => [...storage.values()][0] as any;
  return { root, configHome, project, sessionID, session, storage, hooks, tools, tool, ctx, prompt, contextEvent, titleEvent, idle, callTool, state, setFailUpdate: (value: boolean) => { failUpdate = value; }, updates: () => updates };
}

test("OpenCode schedules checkpoints, injects instructions, confirms native title writes and protects data", async t => {
  const f = await fixture(t);
  await f.prompt();
  assert.equal(f.state().count, 1);
  assert.deepEqual(f.state().pending.due, [1]);
  const firstContext = await f.contextEvent();
  assert.equal(firstContext.messages.length, 1);
  const injected = (firstContext.messages[0].content as Array<{ type: string; text: string }>)[0].text;
  assert.match(injected, /observed user prompt 1; rename checkpoint\(s\) 1/);
  assert.match(injected, /session_namer_title/);
  assert.match(injected, /Code Mode.*tools\.session_namer_title.*execute/);
  assert.match(injected, /icon/);
  assert(!JSON.stringify(firstContext).includes("PRIVATE PROMPT"));
  assert(!JSON.stringify(f.state()).includes("PRIVATE PROMPT"));
  const key = [...f.storage.keys()][0];
  assert(key.startsWith("session:"));
  assert(!key.includes(f.sessionID));
  assert.equal(f.session.title, undefined);

  const result = await f.callTool({ icon: "🔧", task: "潮汐锁定", summary: "原理解释" });
  assert.equal(result.content, "🔧 潮汐锁定 | 原理解释");
  assert.equal(f.session.title, "🔧 潮汐锁定 | 原理解释");
  assert.deepEqual(f.state().renamedAt, [1]);
  assert.equal(f.state().pending, undefined);
  assert.deepEqual((await f.contextEvent()).messages, []);

  await f.prompt();
  assert.equal(f.state().count, 2);
  assert.equal(f.state().pending, undefined);
  assert.deepEqual((await f.contextEvent()).messages, []);
  await f.prompt();
  assert.equal(f.state().count, 3);
  assert.deepEqual(f.state().pending.due, [3]);
  const periodic = await f.callTool({ icon: "🧪", task: "潮汐锁定", summary: "周期命名" });
  assert.equal(periodic.content, "🧪 潮汐锁定 | 周期命名");
  assert.deepEqual(f.state().renamedAt, [1, 3]);
  assert.equal(f.session.title, "🧪 潮汐锁定 | 周期命名");
  await f.callTool({ icon: "a", task: "b", summary: "c" }).then(() => assert.fail("must reject"), error => assert.match(error.message, /pending/));
});

test("OpenCode protects configured manual titles and renames changed mid-turn", async t => {
  const manual = await fixture(t, { renameAt: [1] }, { title: "My manual title" });
  await manual.prompt();
  assert.equal(manual.state().manual, true);
  assert.equal(manual.state().pending, undefined);
  assert.deepEqual((await manual.contextEvent()).messages, []);
  await manual.callTool({ icon: "🔧", task: "Test", summary: "Manual" }).then(() => assert.fail("must reject"), error => assert.match(error.message, /manual/));
  assert.equal(manual.session.title, "My manual title");

  const changed = await fixture(t);
  await changed.prompt();
  changed.session.title = "Renamed while working";
  await changed.callTool({ icon: "🔧", task: "Test", summary: "Renamed" }).then(() => assert.fail("must reject"), error => assert.match(error.message, /manually/));
  assert.equal(changed.state().manual, true);
  assert.equal(changed.state().pending, undefined);
  assert.equal(changed.session.title, "Renamed while working");

  const fallback = await fixture(t, { renameAt: [1] }, { title: "New session - 2026-12-26T01:00:00.000Z" });
  await fallback.prompt();
  assert.equal(fallback.state().manual, undefined);
  assert.ok(fallback.state().pending);
  assert.equal((await fallback.contextEvent()).messages.length, 1);
});

test("OpenCode suppresses native title generation only for enabled root sessions", async t => {
  const enabled = await fixture(t);
  assert.equal((await enabled.titleEvent()).result, "");
  const child = await fixture(t, { renameAt: [1] }, { parentID: "ses_parent" });
  assert.equal((await child.titleEvent()).result, undefined);
  const disabled = await fixture(t, { enabled: false, renameAt: [1] });
  assert.equal((await disabled.titleEvent()).result, undefined);
  await disabled.prompt();
  assert.equal(disabled.state().pending, undefined);
  assert.equal(disabled.state().count, 1);
});

test("OpenCode clears failed attempts at idle and retries the missing checkpoint on a later prompt", async t => {
  const f = await fixture(t, { renameAt: [1] });
  await f.prompt();
  f.setFailUpdate(true);
  await f.callTool({ icon: "🔧", task: "重试", summary: "更新失败" }).then(() => assert.fail("must reject"), error => assert.match(error.message, /update failed/));
  assert.equal(f.state().pending.attempted, true);
  await f.callTool({ icon: "🔧", task: "重试", summary: "重复调用" }).then(() => assert.fail("must reject"), error => assert.match(error.message, /already made/));
  await f.idle();
  assert.equal(f.state().pending, undefined);
  await f.prompt();
  assert.deepEqual(f.state().pending.due, [1]);
  assert.equal(f.state().count, 2);
  const result = await f.callTool({ icon: "🔧", task: "重试", summary: "更新成功" });
  assert.equal(result.content, "🔧 重试 | 更新成功");
  assert.deepEqual(f.state().renamedAt, [1]);
  assert.equal(f.updates(), 1);
});

test("OpenCode ignores child sessions and validates invalid fields before consuming an attempt", async t => {
  const child = await fixture(t, { renameAt: [1] }, { parentID: "ses_parent" });
  await child.prompt();
  assert.equal(child.storage.size, 0);
  assert.deepEqual((await child.contextEvent()).messages, []);

  const f = await fixture(t, { renameAt: [1] });
  await f.prompt();
  await f.callTool({ icon: "invalid", task: "x", summary: "y" }).then(() => assert.fail("must reject"), error => assert.match(error.message, /invalid/));
  assert.equal(f.state().pending.attempted, undefined);
  const result = await f.callTool({ icon: "📝", task: "说明", summary: "文档" });
  assert.equal(result.content, "📝 说明 | 文档");
  assert.equal(f.session.title, "📝 说明 | 文档");
});

test("OpenCode package export resolves ./server and project config overrides global config", async t => {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  assert.equal(pkg.exports["./server"], "./src/opencode.ts");
  const plugin = createOpenCodePlugin();
  assert.equal(plugin.id, PLUGIN_ID);
  assert.equal(typeof plugin.setup, "function");

  const f = await fixture(t, { renameAt: [1], template: "{icon} {task} | {summary}" });
  await writeFile(join(f.project, ".opencode", "terencel-session-namer.json"), JSON.stringify({ renameAt: [2] }));
  const config = await readOpenCodeConfig(f.project, { XDG_CONFIG_HOME: f.configHome });
  assert.deepEqual(config.renameAt, [2]);
  assert.equal(DEFAULTS.maxLength, 24);
  assert.ok(TOOL_NAME.length > 0);
});
