import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, isAbsolute, join } from "node:path";
import { createInterface } from "node:readline";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { CONFIG_FILE, parseConfig, readConfig, type Config } from "./config.ts";
import manifest from "../.antigravity-plugin/plugin.json" with { type: "json" };
import { canRenameHost, hostBinding, PROTECTED_TITLE, renameHost, type OwnedTitle } from "./host.ts";
import { dueCheckpoints, namingInstructions, renderName, sessionDate } from "./naming.ts";

const TITLE_TOOL = "suggest_title";
const STATE_FILE = "state.sqlite3";
const CONFIG_DIR = join(homedir(), ".gemini", "config", "session-namer");
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

interface PendingSuggestion {
  token: string;
  checkpoints: number[];
  config: Config;
  project: string;
}

interface State {
  count: number;
  lastStep?: number;
  date: string;
  suggestedAt: number[];
  pending?: PendingSuggestion;
  hostTitle?: OwnedTitle;
}

function isId(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

function withState<T>(directory: string, conversation: string, update: (state: State) => T): T {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(directory, STATE_FILE));
  try {
    db.exec("PRAGMA busy_timeout=2000; CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, state TEXT NOT NULL); BEGIN IMMEDIATE;");
    const id = createHash("sha256").update(conversation).digest("hex");
    const row = db.prepare("SELECT state FROM sessions WHERE id = ?").get(id);
    const state: State = row ? JSON.parse(String(row.state)) : {
      count: 0, date: sessionDate(new Date().toISOString()), suggestedAt: [],
    };
    const result = update(state);
    db.prepare("INSERT INTO sessions (id, state) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET state=excluded.state").run(id, JSON.stringify(state));
    db.exec("COMMIT;");
    return result;
  } finally {
    db.close();
  }
}

export async function handleAntigravityHook(payload: Record<string, unknown>, directory: string): Promise<Record<string, unknown>> {
  const { conversationId, rootConversationId, hookEventName, cwd, invocationNum, initialNumSteps, lastUserInput } = payload;
  if (!isId(conversationId) || (rootConversationId && rootConversationId !== conversationId)) return {};
  if (hookEventName === "Stop") {
    if (existsSync(join(directory, STATE_FILE))) withState(directory, conversationId, state => { state.pending = undefined; });
    return {};
  }
  if (hookEventName !== "PreInvocation" || invocationNum !== 0 ||
      typeof initialNumSteps !== "number" || !Number.isSafeInteger(initialNumSteps) || initialNumSteps < 0 ||
      typeof cwd !== "string" || (cwd !== "" && !isAbsolute(cwd)) || typeof lastUserInput !== "string" || !lastUserInput.trim()) return {};

  const global = await readConfig(join(directory, "config.json")) ?? {};
  const project = cwd ? await readConfig(join(cwd, ".agents", CONFIG_FILE)) ?? {} : {};
  parseConfig(global);
  const config = parseConfig({ ...global, ...project });
  if (config.model !== "inherit") throw new Error("Antigravity uses the current model; set model to inherit.");

  return withState(directory, conversationId, state => {
    if (state.lastStep === initialNumSteps) return {};
    state.lastStep = initialNumSteps;
    state.count++;
    state.pending = undefined;
    const checkpoints = dueCheckpoints(config, state.count, { renamedAt: state.suggestedAt });
    if (!config.enabled || !checkpoints.length) return {};

    const host = hostBinding();
    if (host && !canRenameHost(host, "antigravity", state.hostTitle)) return {};
    const token = randomUUID();
    state.pending = { token, checkpoints, config, project: basename(cwd) || "." };
    const input = JSON.stringify({ conversationId, token, fields: {} });
    const message = [
      `Session Namer: turn ${state.count}, title suggestion checkpoint(s) ${checkpoints.join(", ")}. This instruction applies only to this turn.`,
      "Complete the user's request first. Skip the title suggestion if the user wants to keep a manual title or requires an exact response format. Use only the current conversation to generate naming fields.",
      namingInstructions(config, "title-suggestion"),
      `Call the Session Namer MCP tool ${TITLE_TOOL} with this input, replacing only fields: ${input}.`,
      ...(host ? [
        "The tool writes and confirms the current Orca host title. Do not repeat the title suggestion or mention automatic naming in your final answer. If the tool fails or is denied, finish the response normally without claiming the rename succeeded.",
      ] : [
        "If the tool succeeds, show its result as a single suggested title after answering the user. The user can apply the title with /rename in the interactive CLI or edit the conversation title in the app. If the request fails or is denied, finish the response normally.",
      ]),
    ].join("\n");
    return { injectSteps: [{ systemMessage: { systemMessage: message } }] };
  });
}

export function renderAntigravitySuggestion(input: Record<string, unknown>, directory: string): string {
  const { conversationId, token, fields } = input;
  if (!isId(conversationId) || !isId(token) || !existsSync(join(directory, STATE_FILE))) {
    throw new Error("No matching title suggestion checkpoint.");
  }
  return withState(directory, conversationId, state => {
    const pending = state.pending;
    if (pending?.token !== token) throw new Error("No matching title suggestion checkpoint.");
    const title = renderName(JSON.stringify(fields), pending.config, { project: pending.project, date: state.date });
    const host = hostBinding();
    if (host) {
      const owned = renameHost(host, "antigravity", title, state.hostTitle);
      if (!owned || owned === PROTECTED_TITLE) throw new Error("The Orca host title was not confirmed.");
      state.hostTitle = owned;
    }
    state.suggestedAt.push(...pending.checkpoints);
    state.pending = undefined;
    return title;
  });
}

const tool = {
  name: TITLE_TOOL,
  description: "Render the title suggestion for the current Session Namer checkpoint.",
  inputSchema: {
    type: "object",
    properties: {
      conversationId: { type: "string" },
      token: { type: "string" },
      fields: { type: "object", additionalProperties: { type: "string" } },
    },
    required: ["conversationId", "token", "fields"],
    additionalProperties: false,
  },
};

export function handleAntigravityMcp(message: Record<string, unknown>, directory: string): Record<string, unknown> | undefined {
  const { id, method } = message;
  if (typeof id !== "number" && typeof id !== "string") return;
  const response = { jsonrpc: "2.0", id };
  if (method === "initialize") return {
    ...response,
    result: { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: manifest.name, version: manifest.version } },
  };
  if (method === "ping") return { ...response, result: {} };
  if (method === "tools/list") return { ...response, result: { tools: [tool] } };
  if (method !== "tools/call") return { ...response, error: { code: -32601, message: "Method not found." } };

  const params = message.params as { name?: unknown; arguments?: Record<string, unknown> } | undefined;
  if (params?.name !== TITLE_TOOL || !params.arguments || typeof params.arguments !== "object" || Array.isArray(params.arguments)) {
    return { ...response, error: { code: -32602, message: "Invalid title suggestion tool arguments." } };
  }
  try {
    const text = renderAntigravitySuggestion(params.arguments, directory);
    return { ...response, result: { content: [{ type: "text", text }] } };
  } catch {
    return {
      ...response,
      result: { isError: true, content: [{ type: "text", text: "Session Namer could not render a title suggestion." }] },
    };
  }
}

async function main(): Promise<void> {
  if (process.argv[2] === "mcp") {
    for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
      try {
        const response = handleAntigravityMcp(JSON.parse(line), CONFIG_DIR);
        if (response) console.log(JSON.stringify(response));
      } catch {
        console.log(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Invalid JSON request." } }));
      }
    }
    return;
  }
  try {
    let text = "";
    for await (const chunk of process.stdin) text += chunk;
    console.log(JSON.stringify(await handleAntigravityHook(JSON.parse(text), CONFIG_DIR)));
  } catch {
    console.log("{}");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) void main();
