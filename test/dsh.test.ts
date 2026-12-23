import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { apply, inject, name } from "../src/dsh.ts";
import { CONFIG_FILE } from "../src/config.ts";
import { fakeHost, HOST_IDS } from "./host-fixture.ts";

type Listener = (...args: any[]) => void;
type Response = { text?: string; finish?: string; error?: string };

async function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
	const start = Date.now();
	while (!predicate()) {
		if (Date.now() - start > timeoutMs) throw new Error("waitFor: timed out");
		await new Promise(resolve => setTimeout(resolve, 10));
	}
}

async function dshHome(t: TestContext, config?: Record<string, unknown>): Promise<string> {
	const home = await mkdtemp(join(tmpdir(), "session-namer-dsh-"));
	const previous = process.env.DSH_HOME;
	process.env.DSH_HOME = home;
	if (config !== undefined) await writeFile(join(home, CONFIG_FILE), JSON.stringify(config));
	t.after(async () => {
		if (previous === undefined) delete process.env.DSH_HOME;
		else process.env.DSH_HOME = previous;
		await rm(home, { recursive: true, force: true });
	});
	return home;
}

function fakeLlm(responses: Response[]) {
	const calls: Array<{ config: Record<string, any>; options: Record<string, any> }> = [];
	const warnings: string[] = [];
	let index = 0;
	return {
		calls,
		warnings,
		ctx: {
			on(event: string, listener: Listener) {
				if (event === "session/event") (this as any).listener = listener;
			},
			llm: {
				async prepareCall(config: Record<string, any>, signal: AbortSignal, configure?: (controls: any, model: any) => any) {
					const controls = configure ? configure({ maxTokens: config.maxTokens }, { reasoning: { efforts: [{ id: "low" }, { id: "max" }] } }) : config;
					const resolved = { ...config, ...controls };
					return {
						config: resolved,
						async *stream(options: any) {
							calls.push({ config: resolved, options });
							const response = responses[Math.min(index++, responses.length - 1)] ?? {};
							const text = response.text ?? "";
							yield { type: "block-start", index: 0, blockType: "reasoning" };
							yield { type: "reasoning-delta", index: 0, text: "not part of the title" };
							yield { type: "block-start", index: 1, blockType: "text" };
							yield { type: "text-delta", index: 1, text };
							yield { type: "block-end", index: 1, block: { type: "text", text } };
							yield { type: "finish", reason: response.finish === "error"
								? { kind: "error", failure: { message: response.error ?? "provider error" } }
								: { kind: response.finish ?? "stop" } };
						},
					};
				},
			},
			logger: { warn(message: string) { warnings.push(message); } },
		},
	};
}

function sessionFixture(id = "dsh-session-1", header: Record<string, unknown> = {}) {
	const events: any[] = [];
	const listeners = new Map<string, Listener[]>();
	const session = {
		id,
		header: { id, cwd: "/tmp/project", createdAt: Date.UTC(2026, 11, 23, 12, 0, 0), ...header },
		readEvents: async () => [...events],
	};
	const on = (event: string, listener: Listener) => {
		const list = listeners.get(event) ?? [];
		list.push(listener);
		listeners.set(event, list);
	};
	const ctx = { on };
	const append = (type: string, data: any) => {
		const event = { type, data };
		events.push(event);
		if (type === "turn/end") for (const listener of listeners.get("session/event") ?? []) listener(session, event);
	};
	return {
		session,
		events,
		ctx,
		append,
		created() { for (const listener of listeners.get("session/created") ?? []) listener(session); },
		turn(prompt: string, answer: string, route = { provider: "opencode-go", model: "deepseek-v4.1-flash" }) {
			if (!events.some(event => event.type === "request/header")) {
				this.append("request/header", { header: { config: { ...route, reasoningEffort: "max" } } });
			}
			this.append("user/message", { content: [{ type: "text", text: prompt }], source: { kind: "user" } });
			this.append("assistant/message", { message: { role: "assistant", content: [{ type: "text", text: answer }] } });
			this.append("turn/end", { turn: 1, reason: { kind: "completed" } });
		},
	};
}

test("DSH Orca Bot names on checkpoints, passes session routing, and protects manual titles", { skip: process.platform === "win32" }, async t => {
	await dshHome(t, { renameAt: [1], renameEvery: 3 });
	const host = await fakeHost(t, { agent: "dsh", bot: { title: null } }, {
		ORCA_STRUCTURED_SESSION: "1", ORCA_AGENT_SESSION_ID: HOST_IDS.chat,
	});
	const session = sessionFixture();
	const fake = fakeLlm([
		{ text: '{"icon":"🔧","task":"DSH","summary":"First"}' },
		{ text: '{"icon":"🔧","task":"DSH","summary":"Third"}' },
	]);
	apply({ ...session.ctx, ...fake.ctx, on: (event: string, listener: Listener) => {
		if (event === "session/event") session.ctx.on(event, listener);
	} } as any);

	session.turn("优化首页显示", "已经完成第一轮。");
	await waitFor(() => host.read().bot?.title === "🔧 DSH | First");
	assert.equal(fake.calls.length, 1);
	assert.equal(fake.calls[0]?.config.provider, "opencode-go");
	assert.equal(fake.calls[0]?.config.model, "deepseek-v4.1-flash");
	assert.equal(fake.calls[0]?.config.reasoningEffort, "low");
	assert.equal(fake.calls[0]?.config.maxTokens, 2048);
	assert.equal(fake.calls[0]?.options.sessionId, session.session.id);
	assert.equal(fake.calls[0]?.options.purpose, "session-title");
	assert.match(fake.calls[0]?.options.messages[0].content[0].text, /DSH 会话/);
	assert.match(fake.calls[0]?.options.system, /只生成会话名称 JSON/);

	session.turn("继续优化", "第二轮完成。");
	await new Promise(resolve => setTimeout(resolve, 60));
	assert.equal(fake.calls.length, 1);
	assert.equal(host.read().bot?.title, "🔧 DSH | First");

	session.turn("再更新一次", "第三轮完成。");
	await waitFor(() => host.read().bot?.title === "🔧 DSH | Third");
	assert.equal(fake.calls.length, 2);

	host.write({ ...host.read(), bot: { title: "我手动改的名称" } });
	for (let turn = 4; turn <= 6; turn++) session.turn(`继续第 ${turn} 轮`, `第 ${turn} 轮完成。`);
	await new Promise(resolve => setTimeout(resolve, 80));
	assert.equal(fake.calls.length, 2);
	assert.equal(host.read().bot?.title, "我手动改的名称");
});

test("DSH checkpoints retry after failures, skip subagents, and respect config", { skip: process.platform === "win32" }, async t => {
	await dshHome(t, { renameAt: [1], renameEvery: 0 });
	const host = await fakeHost(t, { agent: "dsh", bot: { title: null } }, {
		ORCA_STRUCTURED_SESSION: "1", ORCA_AGENT_SESSION_ID: HOST_IDS.chat,
	});
	const session = sessionFixture();
	const fake = fakeLlm([
		{ finish: "error", error: "temporary provider failure" },
		{ text: '{"icon":"🧪","task":"恢复","summary":"成功"}' },
	]);
	apply({ ...session.ctx, ...fake.ctx, on: (event: string, listener: Listener) => {
		if (event === "session/event") session.ctx.on(event, listener);
	} } as any);
	assert.deepEqual(inject, ["llm"]);
	assert.equal(name, "terencel-session-namer");

	session.turn("第一轮", "第一轮完成。");
	await waitFor(() => fake.warnings.length > 0);
	assert.equal(host.read().bot?.title, null);
	assert.equal(fake.calls.length, 1);
	assert.match(fake.warnings[0] ?? "", /naming model request failed/);

	session.turn("第二轮", "第二轮完成。");
	await waitFor(() => host.read().bot?.title === "🧪 恢复 | 成功");
	assert.equal(fake.calls.length, 2);

	const subagent = sessionFixture("dsh-subagent", { parentSession: "dsh-session-1", origin: "subagent", delegationDepth: 1 });
	apply({ ...subagent.ctx, ...fake.ctx, on: (event: string, listener: Listener) => {
		if (event === "session/event") subagent.ctx.on(event, listener);
	} } as any);
	subagent.turn("子代理任务", "完成。");
	await new Promise(resolve => setTimeout(resolve, 60));
	assert.equal(fake.calls.length, 2);

	await writeFile(join(process.env.DSH_HOME!, CONFIG_FILE), JSON.stringify({ enabled: false, renameAt: [1] }));
	const disabled = sessionFixture("dsh-disabled");
	apply({ ...disabled.ctx, ...fake.ctx, on: (event: string, listener: Listener) => {
		if (event === "session/event") disabled.ctx.on(event, listener);
	} } as any);
	disabled.turn("禁用", "完成。");
	await new Promise(resolve => setTimeout(resolve, 60));
	assert.equal(fake.calls.length, 2);
});

test("DSH explicit naming model and truncation failures leave checkpoints pending", { skip: process.platform === "win32" }, async t => {
	await dshHome(t, { renameAt: [1], renameEvery: 0, model: "custom-provider/custom-model" });
	const host = await fakeHost(t, { agent: "dsh", bot: { title: null } }, {
		ORCA_STRUCTURED_SESSION: "1", ORCA_AGENT_SESSION_ID: HOST_IDS.chat,
	});
	const session = sessionFixture();
	const fake = fakeLlm([
		{ text: '{"icon":"🔧","task":"DSH","summary":"截断', finish: "max-tokens" },
		{ text: '{"icon":"🔧","task":"DSH","summary":"完成"}' },
	]);
	apply({ ...session.ctx, ...fake.ctx, on: (event: string, listener: Listener) => {
		if (event === "session/event") session.ctx.on(event, listener);
	} } as any);
	session.turn("第一轮", "完成。");
	await waitFor(() => fake.warnings.length > 0);
	assert.equal(fake.calls[0]?.config.provider, "custom-provider");
	assert.equal(fake.calls[0]?.config.model, "custom-model");
	assert.equal(host.read().bot?.title, null);
	session.turn("第二轮", "完成。");
	await waitFor(() => host.read().bot?.title === "🔧 DSH | 完成");
	assert.equal(fake.calls.length, 2);
});

test("DSH names a resumed untitled session when its existing turns reach a checkpoint", { skip: process.platform === "win32" }, async t => {
	await dshHome(t, { renameAt: [1], renameEvery: 0 });
	const host = await fakeHost(t, { agent: "dsh", bot: { title: null } }, {
		ORCA_STRUCTURED_SESSION: "1", ORCA_AGENT_SESSION_ID: HOST_IDS.chat,
	});
	const session = sessionFixture();
	session.events.push({ type: "request/header", data: { header: { config: { provider: "opencode-go", model: "deepseek-v4.1-flash" } } } });
	session.events.push({ type: "user/message", data: { content: [{ type: "text", text: "旧会话的问题" }], source: { kind: "user" } } });
	session.events.push({ type: "assistant/message", data: { message: { role: "assistant", content: [{ type: "text", text: "旧会话的回答" }] } } });
	session.events.push({ type: "turn/end", data: { turn: 1, reason: { kind: "completed" } } });
	const fake = fakeLlm([{ text: '{"icon":"📝","task":"旧会话","summary":"恢复命名"}' }]);
	apply({ on: session.ctx.on, llm: fake.ctx.llm, logger: fake.ctx.logger } as any);
	session.created();
	await waitFor(() => host.read().bot?.title === "📝 旧会话 | 恢复命名");
	assert.equal(fake.calls.length, 1);
});
