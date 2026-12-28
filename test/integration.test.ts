import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { randomUUID } from "node:crypto";
import { createAgentSession, DefaultResourceLoader, ModelRuntime, SessionManager, SettingsManager } from "@earendil-works/pi-coding-agent";
import { fauxAssistantMessage, fauxProvider } from "@earendil-works/pi-ai";
import sessionNamer from "../src/index.ts";
import { CONFIG_FILE } from "../src/config.ts";
import { namingState, sessionDate, STATE_ENTRY } from "../src/naming.ts";
import { fakeHost, HOST_IDS } from "./host-fixture.ts";

for (const key of ["ORCA_STRUCTURED_SESSION", "ORCA_AGENT_SESSION_ID", "ORCA_TERMINAL_HANDLE", "ORCA_PANE_KEY", "HC_TERMINAL_ID", "ORCA_BOT_TOOLS_TOKEN"]) delete process.env[key];

async function setup(t: TestContext, config: Record<string, unknown> = {}, nameResponse?: () => string | ReturnType<typeof fauxAssistantMessage> | Promise<string | ReturnType<typeof fauxAssistantMessage>>) {
  const cwd = await mkdtemp(join(tmpdir(), "namer-sdk-")); const agentDir = join(cwd, "agent");
  await mkdir(agentDir); await writeFile(join(agentDir, CONFIG_FILE), JSON.stringify(config));
  const originalAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;
  t.after(async () => {
    if (originalAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = originalAgentDir;
    await rm(cwd, { recursive: true, force: true });
  });
  const provider = `namer-${randomUUID()}`;
  const faux = fauxProvider({ provider, models: [{ id: "fixture" }, { id: "naming" }], tokensPerSecond: Infinity });
  let namingCalls = 0;
  const namingModels: string[] = [];
  const namingOptions: Array<{ sessionId?: string; maxTokens?: number } | undefined> = [];
  const respond = async (context: { messages: Array<{ role: string; content: unknown }> }, options: { sessionId?: string; maxTokens?: number } | undefined, _state: unknown, model: { id: string }) => {
    const text = JSON.stringify(context.messages);
    if (text.includes("为下面的 Pi 会话")) {
      namingCalls++;
      namingModels.push(model.id);
      namingOptions.push(options);
      const response = nameResponse ? await nameResponse() : JSON.stringify({ icon: "🔧", task: "pi 插件", summary: `命名调整${namingCalls}` });
      return typeof response === "string" ? fauxAssistantMessage(response) : response;
    }
    return fauxAssistantMessage("已完成开发任务。");
  };
  faux.setResponses(Array.from({ length: 40 }, () => respond));
  const settingsManager = SettingsManager.inMemory({ compaction: { enabled: false }, retry: { enabled: false }, cacheWarming: "off" });
  const loader = new DefaultResourceLoader({ cwd, agentDir, settingsManager,
    noExtensions: true, noSkills: true, noThemes: true, noPromptTemplates: true, noContextFiles: true,
    extensionFactories: [pi => pi.registerProvider(faux.provider), sessionNamer],
  });
  await loader.reload(); assert.deepEqual(loader.getExtensions().errors, []);
  const modelRuntime = await ModelRuntime.create({ authPath: join(agentDir, "auth.json"), modelsPath: null,
    modelsStorePath: join(agentDir, "models-cache.json"), refreshOnCreate: false });
  const { session } = await createAgentSession({ cwd, agentDir, modelRuntime, model: faux.getModel(),
    resourceLoader: loader, settingsManager, sessionManager: SessionManager.inMemory(cwd), tools: [] });
  const errors: string[] = [];
  await session.bindExtensions({ onError: error => errors.push(error.error) });
  const warnings: string[] = [];
  session.extensionRunner.setUIContext({ ...session.extensionRunner.getUIContext(), notify(message, type) {
    if (type === "warning") warnings.push(message);
  } });
  t.after(() => session.dispose());
  return { session, warnings, namingCalls: () => namingCalls, namingModels, namingOptions, provider, errors, agentDir };
}

test("real Pi SDK renames at 2/4/10 and keeps naming metadata out of conversation context", async t => {
  const { session, namingCalls, errors } = await setup(t);
  for (let round = 1; round <= 11; round++) {
    await session.prompt(`第 ${round} 轮：开发 pi 会话命名插件。`);
    assert.equal(namingCalls(), round < 2 ? 0 : round < 4 ? 1 : round < 10 ? 2 : 3);
  }
  assert.deepEqual(errors, []);
  assert.equal(session.sessionManager.getSessionName(), "🔧 pi 插件 | 命名调整3");
  assert.deepEqual(namingState(session.sessionManager.getBranch()).renamedAt, [2, 4, 10]);
  assert(!JSON.stringify(session.messages).includes(`"customType":"${STATE_ENTRY}"`));
  await session.extensionRunner.emit({ type: "agent_settled", aborted: false });
  assert.equal(namingCalls(), 3);
  await session.extensionRunner.emit({ type: "session_start", reason: "reload" });
  await session.extensionRunner.emit({ type: "agent_settled", aborted: false });
  assert.equal(namingCalls(), 3);
});

test("real Pi SDK renames every three completed rounds and renders extended formats", async t => {
  const { session, namingCalls, errors, agentDir } = await setup(t, {
    renameAt: [], renameEvery: 3, template: "{date} [{project}] {type}: {topic} | {progress}", maxLength: 100,
  }, () => JSON.stringify({ type: "fix", task: "Naming", progress: "Testing" }));
  for (let round = 1; round <= 10; round++) {
    await session.prompt(`Round ${round}: develop extension`);
    assert.equal(namingCalls(), Math.floor(round / 3));
  }
  const date = sessionDate(session.sessionManager.getHeader()!.timestamp);
  const project = basename(join(agentDir, ".."));
  assert.equal(session.sessionManager.getSessionName(), `${date} [${project}] fix: Naming | Testing`);
  assert.deepEqual(namingState(session.sessionManager.getBranch()).renamedAt, [3, 6, 9]);
  await session.extensionRunner.emit({ type: "session_start", reason: "reload" });
  await session.extensionRunner.emit({ type: "agent_settled", aborted: false });
  assert.equal(namingCalls(), 3);
  assert.deepEqual(errors, []);
});

test("real Pi SDK combines fixed and periodic checkpoints without duplicate requests", async t => {
  const { session, namingCalls } = await setup(t, { renameAt: [1, 4, 7], renameEvery: 4 });
  for (let round = 1; round <= 9; round++) {
    await session.prompt(`Round ${round}`);
    assert.equal(namingCalls(), [1, 4, 7, 8].filter(checkpoint => checkpoint <= round).length);
  }
  assert.deepEqual(namingState(session.sessionManager.getBranch()).renamedAt, [1, 4, 7, 8]);
});

test("real Pi SDK mirrors checkpoint names to its Orca chat and preserves a manual host rename", { skip: process.platform === "win32" }, async t => {
  const host = await fakeHost(t, { agent: "pi", chat: "Pi Chat" }, { ORCA_STRUCTURED_SESSION: "1", ORCA_AGENT_SESSION_ID: HOST_IDS.chat });
  const { session, namingCalls } = await setup(t, { renameAt: [1], renameEvery: 2 });
  await session.prompt("Start the test");
  assert.equal(host.read().chat, session.sessionManager.getSessionName());
  assert.deepEqual(namingState(session.sessionManager.getBranch()).renamedAt, [1]);
  await session.prompt("Reach the periodic checkpoint");
  assert.equal(namingCalls(), 2);
  assert.equal(host.read().chat, "🔧 pi 插件 | 命名调整2");
  host.write({ ...host.read(), chat: "User title" });
  await session.prompt("Continue testing");
  await session.prompt("Reach another checkpoint");
  assert.equal(namingCalls(), 2);
  assert.equal(host.read().chat, "User title");
  assert.deepEqual(namingState(session.sessionManager.getBranch()).renamedAt, [1, 2]);
});

test("an Orca Bot branch can be named independently of an existing Pi name", { skip: process.platform === "win32" }, async t => {
  const host = await fakeHost(t, { agent: "pi", chat: "Fixture Bot", bot: { title: null } }, {
    ORCA_STRUCTURED_SESSION: "1", ORCA_AGENT_SESSION_ID: HOST_IDS.chat,
  });
  let turn = 0;
  const { session, namingCalls } = await setup(t, { renameAt: [1], renameEvery: 2 },
    () => JSON.stringify({ icon: "🧪", task: "Check", summary: `Round ${++turn}` }));
  const piName = "🧪 Check | Round 1";
  session.setSessionName(piName);
  await session.prompt("Start the task");
  assert.equal(host.read().bot?.title, piName);
  assert.equal(namingCalls(), 1);
  await session.prompt("Continue the task");
  assert.equal(host.read().bot?.title, "🧪 Check | Round 2");
  assert.equal(session.sessionManager.getSessionName(), piName);
  assert.deepEqual(namingState(session.sessionManager.getBranch()).renamedAt, [1, 2]);
  host.write({ ...host.read(), bot: { title: "User label" } });
  await session.prompt("Review");
  await session.prompt("Finish");
  assert.equal(host.read().bot?.title, "User label");
  assert.equal(namingCalls(), 2);
});

test("Pi status reports the current Bot branch and pending checkpoints without a naming request", { skip: process.platform === "win32" }, async t => {
  const host = await fakeHost(t, { agent: "pi", chat: "Fixture Bot", bot: { title: "User label" } }, {
    ORCA_STRUCTURED_SESSION: "1", ORCA_AGENT_SESSION_ID: HOST_IDS.chat,
  });
  const { session, namingCalls } = await setup(t, { renameAt: [1] });
  await session.prompt("Check status");
  let message = "";
  session.extensionRunner.setUIContext({ ...session.extensionRunner.getUIContext(), notify(text) { message = text; } });
  await session.prompt("/session-namer status");
  assert.deepEqual(JSON.parse(message).host, { kind: "bot", status: "protected" });
  assert.deepEqual(JSON.parse(message).due, [1]);
  assert(!message.includes("User label") && !message.includes(HOST_IDS.chat));
  host.write({ ...host.read(), bot: { title: null } });
  await session.prompt("/session-namer status");
  assert.deepEqual(JSON.parse(message).host, { kind: "bot", status: "ready" });
  assert.equal(namingCalls(), 0);
  assert.equal(host.read().calls, undefined);
});

test("an existing Pi name does not authorize other Orca targets", { skip: process.platform === "win32" }, async t => {
  const host = await fakeHost(t, { agent: "pi", chat: "Pi Chat" }, {
    ORCA_STRUCTURED_SESSION: "1", ORCA_AGENT_SESSION_ID: HOST_IDS.chat,
  });
  const { session, namingCalls } = await setup(t, { renameAt: [1] });
  session.setSessionName("Personal name");
  await session.prompt("Ordinary chat");
  for (const flags of [{ home: true }, { ambiguous: true }, { unavailable: true }, { closed: true }]) {
    host.write({ ...host.read(), bot: { title: null, ...flags } });
    await session.prompt("Do not claim this label");
  }
  assert.equal(namingCalls(), 0);
  assert.equal(host.read().calls, undefined);
  assert.equal(session.sessionManager.getSessionName(), "Personal name");
});

test("Pi retries a Bot checkpoint if the branch cannot be confirmed before writing", { skip: process.platform === "win32" }, async t => {
  const branch = { agent: "pi" as const, chat: "Pi Chat", bot: { title: null } };
  const host = await fakeHost(t, branch, { ORCA_STRUCTURED_SESSION: "1", ORCA_AGENT_SESSION_ID: HOST_IDS.chat });
  let loseIdentity = true;
  const { session } = await setup(t, { renameAt: [1] }, () => {
    if (loseIdentity) host.write({ agent: "pi", chat: "Pi Chat" });
    return JSON.stringify({ icon: "🧪", task: "Branch", summary: "Confirmed" });
  });
  await session.prompt("Start");
  assert.equal(host.read().calls, undefined);
  assert.equal(session.sessionManager.getSessionName(), undefined);
  assert.deepEqual(namingState(session.sessionManager.getBranch()).renamedAt, []);
  loseIdentity = false;
  host.write(branch);
  await session.prompt("Continue");
  assert.equal(host.read().bot?.title, "🧪 Branch | Confirmed");
  assert.deepEqual(namingState(session.sessionManager.getBranch()).renamedAt, [1]);
});

test("an explicit naming model is used without silently falling back to the conversation model", async t => {
  const { session, namingCalls, namingModels, provider, agentDir } = await setup(t, { renameAt: [1] });
  await writeFile(join(agentDir, CONFIG_FILE), JSON.stringify({ renameAt: [1], model: `${provider}/missing` }));
  await session.prompt("Start a task");
  assert.equal(namingCalls(), 0);
  assert.equal(session.sessionManager.getSessionName(), undefined);
  await writeFile(join(agentDir, CONFIG_FILE), JSON.stringify({ renameAt: [1], model: `${provider}/naming` }));
  await session.prompt("Continue the task");
  assert.deepEqual(namingModels, ["naming"]);
  assert.equal(session.model?.id, "fixture");
});

test("concurrent settled events consume the checkpoint only once", async t => {
  const { session, namingCalls, errors, agentDir } = await setup(t, { renameAt: [2] });
  await session.prompt("Start a task");
  await writeFile(join(agentDir, CONFIG_FILE), JSON.stringify({ renameAt: [1] }));
  await Promise.all([session.extensionRunner.emit({ type: "agent_settled", aborted: false }),
    session.extensionRunner.emit({ type: "agent_settled", aborted: false })]);
  assert.equal(namingCalls(), 1);
  assert.deepEqual(namingState(session.sessionManager.getBranch()).renamedAt, [1]);
  assert.deepEqual(errors, []);
});

test("custom checkpoints apply; manual names and disabled config are respected", async t => {
  const { session, namingCalls, errors, agentDir } = await setup(t, { renameAt: [1, 2, 3] });
  await session.prompt("开发插件"); assert.equal(namingCalls(), 1);
  session.setSessionName("我手动设置的名称");
  await session.prompt("继续开发"); assert.equal(namingCalls(), 1);
  assert.equal(session.sessionManager.getSessionName(), "我手动设置的名称");
  session.setSessionName("");
  await writeFile(join(agentDir, CONFIG_FILE), JSON.stringify({ enabled: false, renameAt: [1, 2, 3] }));
  await session.prompt("继续开发"); assert.equal(namingCalls(), 1);
  assert.deepEqual(errors, []);
});

test("input cancels a pending name and late results cannot overwrite the session", async t => {
  let release!: (value: string) => void;
  let started!: () => void;
  const pending = new Promise<string>(resolve => { release = resolve; });
  const ready = new Promise<void>(resolve => { started = resolve; });
  const { session, errors } = await setup(t, { renameAt: [1] }, () => { started(); return pending; });
  const run = session.prompt("开发命名插件");
  await ready;
  await session.extensionRunner.emitInput("新的任务", undefined, "interactive");
  release('{"icon":"🔧","task":"旧任务","summary":"旧回复"}');
  await run;
  assert.equal(session.sessionManager.getSessionName(), undefined);
  assert.deepEqual(errors, []);
});

test("a manual name set during generation wins", async t => {
  let release!: (value: string) => void;
  let started!: () => void;
  const pending = new Promise<string>(resolve => { release = resolve; });
  const ready = new Promise<void>(resolve => { started = resolve; });
  const { session, errors } = await setup(t, { renameAt: [1] }, () => { started(); return pending; });
  const run = session.prompt("开发命名插件");
  await ready; session.setSessionName("手动名称");
  release('{"icon":"🔧","task":"旧任务","summary":"旧回复"}');
  await run;
  assert.equal(session.sessionManager.getSessionName(), "手动名称");
  assert.deepEqual(namingState(session.sessionManager.getBranch()).renamedAt, []);
  assert.deepEqual(errors, []);
});

test("failed naming leaves the old title intact and retries the outstanding checkpoint", async t => {
  let valid = false;
  const { session, namingCalls, errors, warnings } = await setup(t, { renameAt: [1] }, () => valid
    ? '{"icon":"🔧","task":"pi","summary":"命名恢复"}' : 'invalid JSON');
  await session.prompt("开发插件");
  assert.equal(session.sessionManager.getSessionName(), undefined);
  assert.deepEqual(namingState(session.sessionManager.getBranch()).renamedAt, []);
  assert.deepEqual(warnings, ["The naming model returned invalid JSON."]);
  valid = true;
  await session.prompt("继续开发");
  assert.equal(namingCalls(), 2);
  assert.equal(session.sessionManager.getSessionName(), "🔧 pi | 命名恢复");
  assert.deepEqual(namingState(session.sessionManager.getBranch()).renamedAt, [1]);
  assert.deepEqual(errors, []);
});

test("naming requests carry the current Pi session id and avoid small output caps", async t => {
  const { session, namingCalls, namingOptions } = await setup(t, { renameAt: [1] });
  await session.prompt("Start a task");
  assert.equal(namingCalls(), 1);
  assert.equal(namingOptions[0]?.sessionId, session.sessionManager.getSessionId());
  assert.equal(namingOptions[0]?.maxTokens, 2048);
});

test("naming model failures use an English warning without exposing provider text", async t => {
  const { session, warnings } = await setup(t, { renameAt: [1], language: "zh-CN" }, () =>
    fauxAssistantMessage("", { stopReason: "error", errorMessage: "模拟服务错误" }));
  await session.prompt("检查命名警告");
  assert.deepEqual(warnings, ["The naming model request failed."]);
  assert.equal(session.sessionManager.getSessionName(), undefined);
});

test("a length-truncated naming response leaves the old title and retries later", async t => {
  let truncated = true;
  const { session, namingCalls, warnings } = await setup(t, { renameAt: [1] }, () => truncated
    ? fauxAssistantMessage('{"icon":"🔧","task":"pi","summary":"截断', { stopReason: "length" })
    : '{"icon":"🔧","task":"pi","summary":"恢复命名"}');
  await session.prompt("开发插件");
  assert.equal(namingCalls(), 1);
  assert.equal(session.sessionManager.getSessionName(), undefined);
  assert.deepEqual(warnings, ["The naming model request failed."]);
  truncated = false;
  await session.prompt("继续开发");
  assert.equal(namingCalls(), 2);
  assert.equal(session.sessionManager.getSessionName(), "🔧 pi | 恢复命名");
});
