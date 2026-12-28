import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { basename, isAbsolute, join } from "node:path";
import { CONFIG_FILE, parseConfig, readConfig, type Config } from "./config.ts";
import { dueCheckpoints, ICONS, namingInstructions, renderName, sessionDate } from "./naming.ts";

export const PLUGIN_ID = "session-namer";
export const TOOL_NAME = "session_namer_title";
const STATE_PREFIX = "session:";
const FALLBACK_TITLE = /^(?:New|Child) session - \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const digest = (value: string) => createHash("sha256").update(value).digest("hex");

interface Pending {
  due: number[];
  config: Config;
  directory: string;
  project: string;
  attempted?: boolean;
}
interface State {
  count: number;
  seen: string[];
  renamedAt: number[];
  date: string;
  manual?: boolean;
  lastTitle?: string;
  pending?: Pending;
}

export interface OpenCodeSession {
  id: string;
  parentID?: string;
  title?: string;
  location?: { directory?: string };
}
export interface PromptEvent {
  sessionID: string;
  messageID: string;
  prompt: { text: string; [key: string]: unknown };
  metadata?: Record<string, unknown>;
  delivery?: string;
}
export interface ContextEvent {
  sessionID: string;
  agent?: string;
  model?: unknown;
  system: Array<{ type: string; text: string; [key: string]: unknown }>;
  messages: Array<Record<string, unknown>>;
  tools?: Record<string, unknown>;
  options?: Record<string, unknown>;
}
export interface TitleEvent {
  sessionID: string;
  model?: unknown;
  system: Array<{ type: string; text: string; [key: string]: unknown }>;
  messages: unknown[];
  result?: string;
}
export interface IdleEvent {
  sessionID: string;
  background?: readonly unknown[];
}
export interface ToolInput {
  icon?: string;
  task?: string;
  summary?: string;
  type?: string;
  progress?: string;
  [key: string]: unknown;
}
export interface ToolResult {
  content?: string;
  output?: unknown;
}
export interface OpenCodeToolContext {
  sessionID: string;
  [key: string]: unknown;
}
export interface OpenCodeTool {
  name: string;
  description: string;
  input: Record<string, unknown>;
  execute: (input: ToolInput, context: OpenCodeToolContext) => Promise<ToolResult>;
}
export interface OpenCodeContext {
  readonly location?: { readonly directory?: string; readonly [key: string]: unknown };
  readonly session: {
    get(input: { sessionID: string }): Promise<OpenCodeSession>;
    update(input: { sessionID: string; title: string }): Promise<void>;
    hook(name: string, callback: (event: any) => Promise<void> | void, options?: unknown): Promise<unknown>;
  };
  readonly storage: {
    get(key: string): Promise<unknown>;
    set(key: string, value: unknown): Promise<void>;
    remove(key: string): Promise<void>;
  };
  readonly tool: {
    transform(callback: (editor: { add(tool: OpenCodeTool): void }) => void): Promise<unknown>;
  };
}

export function opencodeConfigDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env.OPENCODE_CONFIG_DIR && isAbsolute(env.OPENCODE_CONFIG_DIR)) return env.OPENCODE_CONFIG_DIR;
  if (env.XDG_CONFIG_HOME && isAbsolute(env.XDG_CONFIG_HOME)) return join(env.XDG_CONFIG_HOME, "opencode");
  return join(homedir(), ".config", "opencode");
}

export async function readOpenCodeConfig(directory: string, env: NodeJS.ProcessEnv = process.env): Promise<Config> {
  const global = await readConfig(join(opencodeConfigDir(env), CONFIG_FILE)) ?? {};
  const project = await readConfig(join(directory, ".opencode", CONFIG_FILE)) ?? {};
  parseConfig(global);
  const config = parseConfig({ ...global, ...project });
  if (config.model !== "inherit") throw new Error("OpenCode session naming uses the current model; set model to inherit.");
  return config;
}

function stateKey(sessionID: string): string {
  return `${STATE_PREFIX}${digest(sessionID)}`;
}

function normalizeTitle(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function isFallbackTitle(title: string): boolean {
  return !title || FALLBACK_TITLE.test(title);
}

function isManualTitle(state: State, title: string): boolean {
  return Boolean(title && !isFallbackTitle(title) && (!state.lastTitle || digest(title) !== state.lastTitle));
}

function freshState(now = new Date()): State {
  return { count: 0, seen: [], renamedAt: [], date: sessionDate(now.toISOString()) };
}

async function readState(ctx: OpenCodeContext, sessionID: string): Promise<State | undefined> {
  const value = await ctx.storage.get(stateKey(sessionID));
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const state = value as Partial<State>;
  if (!Number.isInteger(state.count) || !Array.isArray(state.seen) || !Array.isArray(state.renamedAt) || typeof state.date !== "string") return;
  return state as State;
}

async function writeState(ctx: OpenCodeContext, sessionID: string, state: State): Promise<void> {
  await ctx.storage.set(stateKey(sessionID), state);
}

function createLock() {
  const tails = new Map<string, Promise<unknown>>();
  return async function withLock<T>(key: string, run: () => Promise<T>): Promise<T> {
    const previous = tails.get(key) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(run);
    tails.set(key, next);
    try {
      return await next;
    } finally {
      if (tails.get(key) === next) tails.delete(key);
    }
  };
}

function sessionDirectory(ctx: OpenCodeContext, session: OpenCodeSession): string {
  const directory = session.location?.directory || ctx.location?.directory;
  return typeof directory === "string" && directory ? directory : process.cwd();
}

export function instruction(state: State): string {
  const pending = state.pending!;
  return [
    `Session Namer: observed user prompt ${state.count}; rename checkpoint(s) ${pending.due.join(", ")}.`,
    "A Session Namer checkpoint is due now. Complete the user's request first, then call the session_namer_title tool exactly once before the final response, even if the existing title looks acceptable. Generate fresh naming fields from the current foreground conversation only. Skip for subagents, ephemeral tasks, or a user-defined title. Never inspect other tasks, session files, transcripts, or credentials, and never use a different model or an external service.",
    "The following constraints apply only to the title fields, not the main response:",
    namingInstructions(pending.config, "tool-arguments"),
    `Pass only the generated fields to ${TOOL_NAME} in a single object. If Code Mode lists tools.${TOOL_NAME}, call it through execute. Do not nest the fields or include project or date.`,
    "The tool writes and confirms the title itself. Do not claim success unless the tool succeeds. If the tool is unavailable or fails, do not retry during this turn; finish the user's request normally and let a later prompt retry the checkpoint. Do not mention automatic naming in the final answer.",
  ].join("\n");
}

export async function handlePrompt(
  ctx: OpenCodeContext,
  event: PromptEvent,
  env: NodeJS.ProcessEnv = process.env,
  now = new Date(),
): Promise<void> {
  const session = await ctx.session.get({ sessionID: event.sessionID });
  if (!session || session.parentID) return;
  const directory = sessionDirectory(ctx, session);
  const config = await readOpenCodeConfig(directory, env);
  const state = await readState(ctx, event.sessionID) ?? freshState(now);
  const promptKey = digest(event.messageID);
  if (state.seen.includes(promptKey)) return;
  state.seen = [...state.seen, promptKey].slice(-64);
  state.count += 1;
  state.pending = undefined;
  const title = normalizeTitle(session.title);
  if (isManualTitle(state, title)) state.manual = true;
  if (config.enabled && !state.manual) {
    const due = dueCheckpoints(config, state.count, state);
    if (due.length) {
      state.pending = {
        due,
        config,
        directory,
        project: basename(directory) || ".",
      };
    }
  }
  await writeState(ctx, event.sessionID, state);
}

export async function injectInstruction(ctx: OpenCodeContext, event: ContextEvent): Promise<void> {
  const state = await readState(ctx, event.sessionID);
  if (!state?.pending || state.manual || !state.pending.config.enabled) return;
  const session = await ctx.session.get({ sessionID: event.sessionID });
  if (!session || session.parentID) return;
  event.messages.push({ role: "system", content: [{ type: "text", text: instruction(state) }] });
}

export async function suppressNativeTitle(
  ctx: OpenCodeContext,
  event: TitleEvent,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  const session = await ctx.session.get({ sessionID: event.sessionID });
  if (!session || session.parentID) return;
  const config = await readOpenCodeConfig(sessionDirectory(ctx, session), env);
  if (config.enabled) event.result = "";
}

export async function clearPending(ctx: OpenCodeContext, event: IdleEvent): Promise<void> {
  const state = await readState(ctx, event.sessionID);
  if (!state?.pending) return;
  state.pending = undefined;
  await writeState(ctx, event.sessionID, state);
}

export async function applyTitle(
  ctx: OpenCodeContext,
  sessionID: string,
  input: ToolInput,
): Promise<string> {
  const state = await readState(ctx, sessionID);
  if (!state) throw new Error("No matching Session Namer checkpoint.");
  if (state.manual) throw new Error("A manual title is protected; automatic naming was skipped.");
  const pending = state.pending;
  if (!pending) throw new Error("No pending Session Namer checkpoint for this session.");
  if (pending.attempted) throw new Error("A naming attempt was already made for this checkpoint.");
  const session = await ctx.session.get({ sessionID });
  if (!session || session.parentID) throw new Error("Session Namer does not name child sessions.");
  const current = normalizeTitle(session.title);
  if (isManualTitle(state, current)) {
    state.manual = true;
    state.pending = undefined;
    await writeState(ctx, sessionID, state);
    throw new Error("The session title was changed manually; preserving it.");
  }
  const title = renderName(JSON.stringify(input), pending.config, {
    project: pending.project,
    date: state.date,
  });
  pending.attempted = true;
  await writeState(ctx, sessionID, state);
  await ctx.session.update({ sessionID, title });
  const confirmed = await ctx.session.get({ sessionID });
  if (typeof confirmed?.title !== "string" || confirmed.title !== title) {
    throw new Error("Could not confirm the session title.");
  }
  state.lastTitle = digest(title);
  state.renamedAt = [...new Set([...state.renamedAt, ...pending.due])].sort((a, b) => a - b);
  state.pending = undefined;
  await writeState(ctx, sessionID, state);
  return title;
}

export function createOpenCodePlugin(env: NodeJS.ProcessEnv = process.env, now: () => Date = () => new Date()) {
  const withLock = createLock();
  const safe = (key: string, run: () => Promise<void>) =>
    withLock(key, run).catch(error => {
      console.warn(`[session-namer] ${error instanceof Error ? error.message : String(error)}`);
    });
  return {
    id: PLUGIN_ID,
    async setup(ctx: OpenCodeContext): Promise<void> {
      await ctx.session.hook("prompt", event => safe(event.sessionID, () => handlePrompt(ctx, event, env, now())));
      await ctx.session.hook("context", event => safe(event.sessionID, () => injectInstruction(ctx, event)));
      await ctx.session.hook("title", event => safe(event.sessionID, () => suppressNativeTitle(ctx, event, env)));
      await ctx.session.hook("experimental.idle", event => safe(event.sessionID, () => clearPending(ctx, event)));
      await ctx.tool.transform(editor => {
        editor.add({
          name: TOOL_NAME,
          description: "Rename the current OpenCode session when a Session Namer checkpoint asks for its title fields. Pass only the generated naming fields, not project or date.",
          input: {
            type: "object",
            properties: {
              icon: { type: "string", enum: ICONS, description: "One session icon from the Session Namer instruction." },
              task: { type: "string", description: "Core task or project extracted from this conversation." },
              summary: { type: "string", description: "Specific problem or latest explicit action from this conversation." },
              type: { type: "string", description: "Short work category requested by the active template." },
              progress: { type: "string", description: "Confirmable progress requested by the active template." },
            },
            additionalProperties: false,
          },
          async execute(input, context) {
            const title = await withLock(context.sessionID, () => applyTitle(ctx, context.sessionID, input));
            return { content: title };
          },
        });
      });
    },
  };
}

export default createOpenCodePlugin();
