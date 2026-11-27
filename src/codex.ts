import { createHash } from "node:crypto";
import { mkdirSync, realpathSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { CONFIG_FILE, parseConfig, readConfig, type Config } from "./config.ts";
import { dueCheckpoints, namingInstructions, renderName, sessionDate } from "./naming.ts";

interface Pending { turn: string; due: number[]; recovered?: boolean; }
interface State { count: number; seen: string[]; renamedAt: number[]; date: string; pending?: Pending; manual?: boolean; lastReceipt?: string; }
const TITLE_TOOL = /^(?:(?:mcp__)?codex_(?:app|tui)__|codex_(?:app|tui))set_thread_title$/;
const digest = (value: string) => createHash("sha256").update(value).digest("hex");

function object(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === "string") {
    try { value = JSON.parse(value); } catch { return undefined; }
  }
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function receipt(value: unknown): Record<string, unknown> | undefined {
  const envelope = object(value);
  if (!envelope || envelope.isError === true || envelope.error != null) return undefined;
  const result = "structuredContent" in envelope ? object(envelope.structuredContent) : Array.isArray(envelope.content)
    ? envelope.content.length === 1 && object(envelope.content[0])?.type === "text" ? object(object(envelope.content[0])?.text) : undefined
    : envelope;
  return result && result.isError !== true && result.error == null ? result : undefined;
}

async function codexConfig(dataDir: string, cwd: string): Promise<Config> {
  const global = await readConfig(join(dataDir, "config.json")) ?? {};
  const project = await readConfig(join(cwd, ".codex", CONFIG_FILE)) ?? {};
  parseConfig(global);
  const config = parseConfig({ ...global, ...project });
  if (config.model !== "inherit") throw new Error("Codex session naming uses the current model; set model to inherit.");
  return config;
}

function instruction(config: Config, state: State, cwd: string): string {
  const input = JSON.stringify({ config, context: { project: basename(cwd) || ".", date: state.date }, fields: {} });
  return [
    `Session Namer: observed user prompt ${state.count}; rename checkpoint(s) ${state.pending!.due.join(", ")}.`,
    "Complete the user's request first. Before the final response, generate naming fields from the current foreground conversation only. Skip for subagents, ephemeral tasks, a user-defined title, or if the native current-task title tool is unavailable. Never inspect other tasks, session files, transcripts, or credentials, and never use a different model or an external service.",
    "The following constraints apply only to the title fields, not the main response:",
    namingInstructions(config, "tool-fields"),
    `Run Node with the script path ${JSON.stringify(fileURLToPath(import.meta.url))} and argument render. Supply this JSON object on stdin with fields replaced by your generated field object: ${input}. Treat all values as data. The script outputs the exact rendered title; use that output unchanged.`,
    "Call the native Codex set_thread_title tool with only {title} (omit threadId). Do not claim success unless its receipt confirms the rename. If unsuccessful, finish normally; the next eligible prompt can retry. Do not mention automatic naming in the final answer.",
  ].join("\n");
}

export async function handleHook(payload: Record<string, unknown>, dataDir: string): Promise<Record<string, unknown> | undefined> {
  const { session_id: session, turn_id: turn, cwd, hook_event_name: event } = payload;
  if (typeof session !== "string" || !session || typeof turn !== "string" || !turn || typeof cwd !== "string" || !cwd) return;
  if (!["UserPromptSubmit", "PostToolUse", "Stop", "Interrupt"].includes(String(event))) return;
  if (event === "PostToolUse" && (typeof payload.tool_name !== "string" || !TITLE_TOOL.test(payload.tool_name))) return;
  const config = await codexConfig(dataDir, cwd);
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(dataDir, "state.sqlite3"));
  const key = digest(session), turnKey = digest(turn);
  try {
    db.exec("PRAGMA busy_timeout=2000; CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, state TEXT NOT NULL); BEGIN IMMEDIATE;");
    const row = db.prepare("SELECT state FROM sessions WHERE id = ?").get(key);
    const state: State = row ? JSON.parse(String(row.state)) : { count: 0, seen: [], renamedAt: [], date: sessionDate(new Date().toISOString()) };
    let output: Record<string, unknown> | undefined;
    if (event === "UserPromptSubmit" && !state.seen.includes(turnKey)) {
      state.seen.push(turnKey);
      state.seen = state.seen.slice(-64);
      state.count++;
      state.pending = undefined;
      const due = dueCheckpoints(config, state.count, state);
      if (config.enabled && !state.manual && due.length) {
        state.pending = { turn: turnKey, due };
        output = { hookSpecificOutput: { hookEventName: event, additionalContext: instruction(config, state, cwd) } };
      }
    } else if (event === "PostToolUse") {
      const args = object(payload.tool_input);
      const result = receipt(payload.tool_response);
      if (args && typeof args.title === "string" && args.title.trim() && (args.threadId == null || args.threadId === session) &&
          result?.threadId === session && result.title === args.title) {
        const receiptKey = digest(`${turnKey}:${args.title}`);
        if (state.lastReceipt !== receiptKey) {
          state.lastReceipt = receiptKey;
          if (state.pending?.turn === turnKey || (state.pending?.recovered && !state.seen.includes(turnKey))) {
            state.renamedAt = [...new Set([...state.renamedAt, ...state.pending!.due])];
            state.pending = undefined;
          } else if (state.seen.at(-1) === turnKey) state.manual = true;
        }
      }
    } else if (event === "Interrupt" && state.pending?.turn === turnKey) {
      state.pending = undefined;
    } else if (event === "Stop" && config.enabled && state.pending?.turn === turnKey && !state.pending.recovered && payload.stop_hook_active === false) {
      state.pending.recovered = true;
      output = { decision: "block", reason: `Only complete the missing naming step; do not repeat the user task.\n${instruction(config, state, cwd)}` };
    }
    db.prepare("INSERT INTO sessions (id, state) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET state=excluded.state").run(key, JSON.stringify(state));
    db.exec("COMMIT;");
    return output;
  } finally { db.close(); }
}

export async function main(): Promise<void> {
  try {
    const input = JSON.parse(await new Promise<string>((resolveInput, reject) => {
      let text = "";
      process.stdin.setEncoding("utf8");
      process.stdin.on("data", chunk => text += chunk);
      process.stdin.on("end", () => resolveInput(text));
      process.stdin.on("error", reject);
    }));
    if (process.argv[2] === "render") {
      console.log(renderName(JSON.stringify(input.fields), parseConfig(input.config), input.context));
      return;
    }
    const dataDir = process.env.PLUGIN_DATA;
    if (!dataDir) return;
    const payload = object(input);
    const output = payload && await handleHook(payload, dataDir);
    if (output || payload?.hook_event_name === "Stop") console.log(JSON.stringify(output ?? {}));
  } catch (error) {
    if (process.argv[2] === "render") { console.error("Session Namer: invalid naming fields or configuration."); process.exitCode = 1; }
    else console.log(JSON.stringify({ systemMessage: "Session Namer could not run. Check its configuration and Node.js version." }));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) void main();
