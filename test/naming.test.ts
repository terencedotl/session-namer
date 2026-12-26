import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { fauxAssistantMessage } from "@earendil-works/pi-ai";
import { CONFIG_FILE, DEFAULTS, graphemes, loadConfig, parseConfig, saveConfig } from "../src/config.ts";
import { completedRounds, conversationText, dueCheckpoints, namingPrompt, namingInstructions, namingState, renderName, sessionDate, STATE_ENTRY } from "../src/naming.ts";

test("defaults and configuration validation", () => {
  assert.deepEqual(parseConfig({}), DEFAULTS);
  assert.deepEqual(parseConfig({ renameAt: [10, 2, 4, 2] }).renameAt, [2, 4, 10]);
  assert.deepEqual(parseConfig({ renameAt: [], renameEvery: 3 }).renameAt, []);
  assert.equal(parseConfig({ language: "EN-us", model: "provider/group/model" }).language, "en-US");
  for (const input of [null, [], { enabled: 1 }, { unknown: true }, { toString: "bad" },
    { template: "{bad}" }, { template: "title" }, { template: "{task}\n{summary}" },
    { maxLength: 0 }, { maxLength: 8.5 }, { renameAt: [0] }, { renameAt: ["2"] },
    { renameEvery: -1 }, { renameEvery: 10001 }, { renameEvery: 2.5 }, { renameEvery: "3" },
    { template: "{project} {date}" }, { template: "{date}/{date}/{task}", maxLength: 8 },
    { model: "missing-provider" }, { model: "provider/" }, { language: "" }, { language: "not a language" }]) {
    assert.throws(() => parseConfig(input));
  }
  assert.throws(() => parseConfig({ template: "too much static text {task}", maxLength: 8 }));
});

test("periodic and fixed checkpoints are merged; missed intervals coalesce to the latest multiple", () => {
  const config = parseConfig({ renameAt: [2, 4, 10], renameEvery: 4 });
  assert.deepEqual(dueCheckpoints(config, 1, { renamedAt: [] }), []);
  assert.deepEqual(dueCheckpoints(config, 4, { renamedAt: [2] }), [4]);
  assert.deepEqual(dueCheckpoints(config, 11, { renamedAt: [2] }), [4, 8, 10]);
  assert.deepEqual(dueCheckpoints(config, 11, { renamedAt: [2, 4, 8, 10] }), []);
  assert.deepEqual(dueCheckpoints(config, 12, { renamedAt: [2, 4, 8, 10] }), [12]);
  assert.deepEqual(dueCheckpoints(parseConfig({ renameAt: [], renameEvery: 0 }), 100, { renamedAt: [] }), []);
});

test("legacy local configuration is preserved without reading the unrelated npm package configuration", async t => {
  const root = await mkdtemp(join(tmpdir(), "namer-legacy-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const agentDir = join(root, "agent"); const cwd = join(root, "project");
  await mkdir(agentDir); await mkdir(join(cwd, ".pi"), { recursive: true });
  const legacy = join(agentDir, "session-namer.json");
  await writeFile(legacy, JSON.stringify({ renameAt: [3], maxLength: 40 }));
  await writeFile(join(cwd, ".pi", "session-namer.json"), JSON.stringify({ renameAt: [5] }));
  assert.deepEqual((await loadConfig(agentDir, cwd, true)).renameAt, [5]);
  assert.equal((await loadConfig(agentDir, cwd, false)).maxLength, 40);
  await writeFile(legacy, JSON.stringify({ checkEveryTurns: 4, nameFormat: "{type}｜{topic}", model: "inherit" }));
  assert.deepEqual(await loadConfig(agentDir, cwd, false), DEFAULTS);
  await writeFile(join(agentDir, "terencel-pi-session-namer.json"), JSON.stringify({ renameAt: [6], language: "en" }));
  assert.equal((await loadConfig(agentDir, cwd, false)).language, "en");
  await saveConfig(join(agentDir, CONFIG_FILE), { renameAt: [7], language: "ja" });
  assert.deepEqual((await loadConfig(agentDir, cwd, false)).renameAt, [7]);
  assert.equal((await loadConfig(agentDir, cwd, true)).language, "ja");
  assert.equal(JSON.parse(await readFile(legacy, "utf8")).checkEveryTurns, 4);
});

test("configuration precedence, trust and invalid files", async t => {
  const root = await mkdtemp(join(tmpdir(), "namer-config-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const agentDir = join(root, "agent"); const cwd = join(root, "project");
  await mkdir(join(cwd, ".pi"), { recursive: true });
  await saveConfig(join(agentDir, CONFIG_FILE), { maxLength: 60, renameAt: [3] });
  await writeFile(join(cwd, ".pi", CONFIG_FILE), JSON.stringify({ template: "Project session naming: {task} | {summary}", renameAt: [5] }));
  assert.equal((await loadConfig(agentDir, cwd, true)).maxLength, 60);
  assert.deepEqual((await loadConfig(agentDir, cwd, true)).renameAt, [5]);
  assert.deepEqual((await loadConfig(agentDir, cwd, false)).renameAt, [3]);
  await writeFile(join(cwd, ".pi", CONFIG_FILE), "null");
  await assert.rejects(loadConfig(agentDir, cwd, true));
  await saveConfig(join(agentDir, CONFIG_FILE), { enabled: false });
  assert.equal(JSON.parse(await readFile(join(agentDir, CONFIG_FILE), "utf8")).enabled, false);
  await assert.rejects(saveConfig(join(agentDir, CONFIG_FILE), { maxLength: 0 }));
  assert.equal(JSON.parse(await readFile(join(agentDir, CONFIG_FILE), "utf8")).enabled, false);
});

test("rendering keeps the template and counts complete emoji as one visible character", () => {
  const result = JSON.stringify({ icon: "⚙️", task: "自动命名插件开发", summary: "调整会话名称并更新全部配置" });
  const name = renderName(result, DEFAULTS);
  assert(name.startsWith("⚙️ "));
  assert(name.includes(" | "));
  assert(graphemes(name).length <= 24);
  assert.equal(graphemes("👨‍👩‍👧‍👦").length, 1);
  assert.equal(renderName(JSON.stringify({ icon: "🔧", task: "👨‍👩‍👧‍👦", summary: "fix" }), DEFAULTS), "🔧 👨‍👩‍👧‍👦 | fix");
  const custom = parseConfig({ template: "[{task}] {summary} / {task}", maxLength: 12 });
  assert(graphemes(renderName(result, custom)).length <= 12);
  assert.throws(() => renderName('not json', DEFAULTS));
  assert.throws(() => renderName('{"icon":"BAD","task":"x","summary":"y"}', DEFAULTS));
  assert.throws(() => renderName('{"icon":"🔧","task":" ","summary":"y"}', DEFAULTS));
  assert.equal(renderName('```json\n{"icon":"🔧","task":"pi","summary":"修复\\n命名 | 输出"}\n```', DEFAULTS), "🔧 pi | 修复 命名 输出");
});

test("extended formats support project, date, type, progress, and the topic alias", () => {
  const context = { project: "pi-session-namer", date: sessionDate("2026-11-26T12:00:00") };
  assert.equal(context.date, "1126");
  const response = JSON.stringify({ type: "修复", task: "会话命名", progress: "待测试" });
  const config = parseConfig({ template: "{date} | {type} | {topic} | {progress}", maxLength: 40 });
  assert.equal(renderName(response, config, context), "1126 | 修复 | 会话命名 | 待测试");
  assert.equal(renderName('{"summary":"更新配置"}', parseConfig({ template: "[{project}] {summary}", maxLength: 40 }), context), "[pi-session-namer] 更新配置");
  assert.equal(renderName('{"task":"任务"}', parseConfig({ template: "{task}/{topic}" })), "任务/任务");
  const compact = parseConfig({ template: "{date} {project} {progress}", maxLength: 10 });
  const name = renderName(response, compact, context);
  assert(name.startsWith("1126 "));
  assert(graphemes(name).length <= 10);
  assert.throws(() => renderName('{"type":"修复","task":"会话命名"}', config, context));
  assert.throws(() => renderName(response, config));
  const prompt = namingPrompt(config, []);
  assert(prompt.includes('仅返回一个 JSON 对象'));
  assert(prompt.includes('JSON 对象必须包含这些字段：task、type、progress。'));
  assert(!prompt.includes('pi 插件'));
  assert(!prompt.includes('自动命名会话'));
  assert(!prompt.includes('\"task\":'));
});

test("rounds count completed user prompts and ignore tool loops, errors and aborted runs", () => {
  const manager = SessionManager.inMemory();
  const user = (text = "开发插件") => manager.appendMessage({ role: "user", content: text, timestamp: Date.now() });
  user();
  manager.appendMessage(fauxAssistantMessage("working", { stopReason: "toolUse" }));
  assert.equal(completedRounds(manager.getBranch()), 0);
  manager.appendMessage(fauxAssistantMessage("done"));
  manager.appendMessage(fauxAssistantMessage("automatic continuation"));
  assert.equal(completedRounds(manager.getBranch()), 1);
  user(); manager.appendMessage(fauxAssistantMessage("cancelled", { stopReason: "aborted" }));
  user(); manager.appendMessage(fauxAssistantMessage("failed", { stopReason: "error" }));
  user(); manager.appendMessage(fauxAssistantMessage("done"));
  assert.equal(completedRounds(manager.getBranch()), 2);
  user(); manager.appendMessage(fauxAssistantMessage("retry", { stopReason: "error" }));
  manager.appendMessage(fauxAssistantMessage("recovered"));
  assert.equal(completedRounds(manager.getBranch()), 3);
  assert(conversationText(manager.getBranch()).includes("user: 开发插件"));
  assert(!conversationText(manager.getBranch()).includes("thinking"));
  manager.appendCustomEntry("pi-session-namer", { renamedAt: [2], name: "🔧 pi | 命名" });
  manager.appendCustomEntry("pi-session-namer", { version: 1, autoName: "无关插件", manualLock: true, history: [] });
  manager.appendCustomEntry("@terencel/pi-session-namer", { renamedAt: [3], name: "🔧 pi | 旧版本" });
  manager.appendCustomEntry(STATE_ENTRY, { renamedAt: [4], name: "🔧 pi | 配置" });
  assert.deepEqual(namingState(manager.getBranch()), { renamedAt: [2, 3, 4], name: "🔧 pi | 配置" });
});

test("only the first and latest conversation messages are retained, with the requested language", () => {
  const manager = SessionManager.inMemory();
  for (let index = 0; index < 16; index++) {
    manager.appendMessage({ role: "user", content: `msg-${index}`, timestamp: Date.now() });
  }
  const entries = manager.getBranch();
  assert.deepEqual(conversationText(entries).split("\n\n"), [0, 1, ...Array.from({ length: 10 }, (_, index) => index + 6)].map(index => `user: msg-${index}`));
  assert(namingPrompt(DEFAULTS, entries).includes("使用会话主要语言"));
  assert(namingPrompt(parseConfig({ language: "en" }), entries).includes("使用语言 en"));
});


test("shared naming instructions distinguish separate model output from foreground tool parameters", () => {
  const output = namingInstructions(DEFAULTS);
  assert(output.includes("仅返回一个 JSON 对象"));
  assert(output.includes("JSON 对象必须包含这些字段：icon、task、summary。"));
  assert(output.includes("禁止使用固定示例"));
  assert(!output.includes("pi 插件"));
  assert(!output.includes("自动命名会话"));
  const foreground = namingInstructions(DEFAULTS, "tool-fields");
  assert(!foreground.includes("仅返回一个 JSON 对象"));
  assert(foreground.includes("仅将其作为工具参数，不在最终答复中输出"));
  const argumentsTarget = namingInstructions(DEFAULTS, "tool-arguments");
  assert(argumentsTarget.includes("参数对象必须是只包含这些字段的 JSON 对象"));
  assert(argumentsTarget.includes("不要额外嵌套 fields 字段"));
  const suggestion = namingInstructions(DEFAULTS, "title-suggestion");
  assert(suggestion.includes("containing only these fields: icon, task, summary"));
  assert(!suggestion.includes("pi 插件"));
});
