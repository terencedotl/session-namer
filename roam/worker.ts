import { basename } from "node:path";
import { type Context, agentTool, contribute, defineFacet, obj, opt, str, until, withAbortSignal, withTicks } from "@earendil-works/pi-roam/v1";
import { conversationId, inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness";
import { defineExtension, type ConversationId, type Cursor, hook, ToolTask, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, HarnessPlugins, SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { namingInstructions, renderName, sessionDate } from "../src/naming.ts";
import { ROAM_CONFIG, roamCheckpoints, roamDefaultTitle, type RoamNamingState } from "../src/roam-naming.ts";
import { sessionNamer } from "./plugin.ts";

const TOOL = agentTool("terencel.session-namer", "rename");
const NATIVE_RENAME = "pi__things__workspace__rename";
const ATTEMPT = sessionNamer.id("attempt");
const RECEIPT = sessionNamer.id("receipt");
const FIELD_LIMIT = 1000;
const FIRST_TITLE_WAIT_MS = 1000;

export default defineFacet((host) => contribute(host, sessionNamer.id("naming"), self => {
  const runtime = self.registry(WorkerRuntime);
  const harness = self.registry(SessionHarness);
  const settings = self.registry(SessionSettings);
  let writing = false;
  let intent: { call: string; conversation: ConversationId; previous: string; name: string } | undefined;

  function current(conversation: ConversationId) {
    const open = harness.value;
    const here = open?.objects?.here;
    const choice = settings.value;
    if (!choice?.known || choice.ended || conversationId(choice.main) !== conversation || !open || open.closing ||
        !here || here.state.value.kind !== "live" || here.info.value.workspace !== runtime.value.session || !withTicks(here, "rename")) return;
    return { open, here, title: here.info.value.name };
  }

  async function eligible(conversation: ConversationId, ctx: Context, waitForFirstTitle = false) {
    const target = current(conversation);
    if (!target) return;
    const thread = await target.open.durable.conversation(conversation, ctx);
    if (!thread) return;
    const state: RoamNamingState = { round: 0, firstMessage: "", latestFromPerson: false, renamedAt: [] };
    let first = true;
    let cursor: Cursor | undefined;
    do {
      const page = await thread.entries({ order: "ascending" }, 50, cursor, ctx);
      cursor = page.next;
      for (const entry of page.items) {
        if (entry.conversationId !== conversation) continue;
        const author = inputAuthor(entry);
        if (author) {
          if (first) {
            const message = entry.model?.[0];
            const text = message?.role === "user" ? message.content : undefined;
            const said = Array.isArray(text) ? saidParts(text, entry)[0] : undefined;
            state.firstMessage = said?.type === "text" ? said.text : "";
            first = false;
          }
          state.latestFromPerson = author.kind === "person";
          if (state.latestFromPerson) state.round++;
        } else if (entry.kind === ATTEMPT || entry.kind === RECEIPT) {
          const data = entry.data;
          if (!data || typeof data !== "object" || Array.isArray(data) || data.workspace !== runtime.value.session) continue;
          if (entry.kind === ATTEMPT && typeof data.round === "number") state.attemptedRound = data.round;
          if (entry.kind === RECEIPT && typeof data.name === "string" && Array.isArray(data.due)) {
            state.name = data.name;
            state.renamedAt.push(...data.due.filter((n): n is number => typeof n === "number"));
          }
        }
      }
    } while (cursor !== undefined);
    const firstTitle = waitForFirstTitle && state.round === 1 && state.latestFromPerson &&
      !state.name && state.attemptedRound !== state.round ? roamDefaultTitle(state.firstMessage) : "";
    if (firstTitle && target.here.info.value.name !== firstTitle) {
      // Pi Roam names from the first input independently of preparing the model request.
      const deadline = AbortSignal.timeout(FIRST_TITLE_WAIT_MS);
      try {
        await until(target.here.info, info => info.name === firstTitle, withAbortSignal(deadline, ctx));
      } catch (error) {
        if (!deadline.aborted || ctx.abortSignal?.aborted) throw error;
      }
    }
    const active = current(conversation);
    if (active?.here !== target.here || (active.title !== target.title && active.title !== firstTitle)) return;
    const due = roamCheckpoints(state, active.title);
    if (due.length) return { due, title: active.title, round: state.round };
  }

  const field = opt(str({ max: FIELD_LIMIT }));
  self.contribute(HarnessPlugins, [defineExtension({
    name: sessionNamer.id("worker"),
    sections: [{
      key: "session-namer",
      async render({ conversationId: conversation, agent }, ctx) {
        if (!agent.tools.some(tool => tool.name === TOOL) || !agent.callable.some(tool => tool.name === NATIVE_RENAME)) return;
        const checkpoint = await eligible(conversation, ctx, true);
        if (!checkpoint) return;
        return [
          `Session naming checkpoint ${checkpoint.due.join(", ")}. Complete the user's task, then call ${TOOL} once with the naming fields before the final answer.`,
          "Use only this conversation. Skip if the user asked to keep or choose their own title. Do not make a separate model request, and do not retry a failed name this turn.",
          namingInstructions(ROAM_CONFIG, "tool-fields"),
        ].join("\n");
      },
    }],
    hooks: [hook(ToolTask, {
      beforeTool(call, api) {
        if (call.name !== NATIVE_RENAME || !intent || call.parent?.callId !== intent.call) return;
        if (api.conversationId !== intent.conversation || current(api.conversationId)?.title !== intent.previous ||
            Object.keys(call.arguments).length !== 1 || call.arguments.name !== intent.name) {
          return { block: "The current session title or permission changed." };
        }
      },
    })],
    tools: [defineTool({
      name: TOOL,
      description: "Apply a generated title to the current session at its naming checkpoint.",
      parameters: obj({ fields: obj({ icon: field, task: field, summary: field, type: field, progress: field }) }),
      structuredOutputSchema: obj({ name: str() }),
      direct: true,
      scope: "main",
      async execute({ fields }, api, ctx) {
        if (writing) throw Error("Session naming is already running.");
        writing = true;
        try {
          if (!(await api.agent(ctx)).callable.some(tool => tool.name === NATIVE_RENAME)) throw Error("Session naming is unavailable.");
          const check = await eligible(api.conversationId, ctx);
          if (!check) throw Error("The current session title is protected or no checkpoint is due.");
          const name = renderName(JSON.stringify(fields), ROAM_CONFIG, {
            project: api.env?.cwd ? basename(api.env.cwd) : "Pi Roam",
            date: sessionDate(new Date(api.now()).toISOString()),
          });
          const workspace = runtime.value.session;
          await api.commit(tx => tx.appendEntry(api.conversationId, { kind: ATTEMPT, data: { workspace, round: check.round } }), ctx);
          intent = { call: api.callId, conversation: api.conversationId, previous: check.title, name };
          const result = await api.executeTool(NATIVE_RENAME, { name }, ctx);
          const receipt = result.structuredOutput;
          if (result.isError || !receipt || typeof receipt !== "object" || Array.isArray(receipt) || receipt.name !== name) {
            throw Error("Pi Roam did not confirm the session title.");
          }
          await api.commit(tx => tx.appendEntry(api.conversationId, { kind: RECEIPT, data: { workspace, due: check.due, name } }), ctx);
          return answered({ name });
        } finally {
          intent = undefined;
          writing = false;
        }
      },
    })],
  })]);
}));
