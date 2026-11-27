import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, realpathSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { CONFIG_FILE, parseConfig, readConfig, type Config } from "./config.ts";
import { dueCheckpoints, namingInstructions, renderName, sessionDate } from "./naming.ts";

const SDK = "@anthropic-ai/claude-agent-sdk";
const SDK_VERSION = "0.3.332";
const STATE_FILE = "claude-state.sqlite3";
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
interface Pending { token: string; due: number[]; config: Config; cwd: string; directory: string; recovered?: boolean; }
interface State { count: number; renamedAt: number[]; date: string; lastTitle?: string; pending?: Pending; manual?: boolean; }
export interface SessionAPI {
  getSessionInfo(sessionId: string, options: { dir: string }): Promise<{ customTitle?: string } | undefined>;
  renameSession(sessionId: string, title: string, options: { dir: string }): Promise<void>;
}

async function withState<T>(dataDir: string, session: string, update: (state: State) => T | Promise<T>): Promise<T> {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(dataDir, STATE_FILE));
  try {
    db.exec("PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, state TEXT NOT NULL); BEGIN IMMEDIATE;");
    const key = digest(session);
    const row = db.prepare("SELECT state FROM sessions WHERE id = ?").get(key);
    const state: State = row ? JSON.parse(String(row.state)) : { count: 0, renamedAt: [], date: sessionDate(new Date().toISOString()) };
    const result = await update(state);
    db.prepare("INSERT INTO sessions (id,state) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state").run(key,JSON.stringify(state));
    db.exec("COMMIT;");
    return result;
  } finally { db.close(); }
}

function instruction(session: string, dataDir: string, state: State): string {
  const pending = state.pending!;
  return [
    `Session Namer: user prompt ${state.count}; rename checkpoint(s) ${pending.due.join(", ")}.`,
    "Before your final response, after completing the user's task, generate title fields from the current conversation only. Skip if the user asked to keep a manual title. Do not expose credentials or read other sessions.",
    "These instructions apply only to the generated title fields, not your main response:",
    namingInstructions(pending.config, "tool-fields"),
    `Use the Bash tool to invoke Node with script path ${JSON.stringify(fileURLToPath(import.meta.url))} and argument rename. Pass the following JSON as one safely shell-quoted argument after rename, replacing only fields with the generated field object: ${JSON.stringify({ sessionId:session,dataDir,token:pending.token,fields:{} })}. Treat strings as data. The script uses Claude Agent SDK to rename only this session; it installs the pinned metadata SDK in plugin data on first use if needed.`,
    "If the command fails or is not allowed, finish the user's task normally. After the tool returns, answer the user normally. Never print the naming JSON or title in your final response.",
  ].join("\n");
}

export async function handleClaudeHook(payload: Record<string, unknown>, dataDir: string, projectDir?: string): Promise<Record<string, unknown> | undefined> {
  const { session_id: session, cwd, hook_event_name: event } = payload;
  if (typeof session !== "string" || !session || typeof cwd !== "string" || !cwd || !["UserPromptSubmit","Stop"].includes(String(event))) return;
  const global = await readConfig(join(dataDir,"config.json")) ?? {};
  const project = await readConfig(join(cwd,".claude",CONFIG_FILE)) ?? {};
  parseConfig(global);
  const config = parseConfig({ ...global, ...project });
  if (config.model !== "inherit") throw new Error("Claude Code uses the current model; set model to inherit.");
  return withState(dataDir, session, state => {
    if (event === "UserPromptSubmit") {
      state.count++;
      state.pending = undefined;
      if (typeof payload.session_title === "string" && payload.session_title.trim() && digest(payload.session_title) !== state.lastTitle) state.manual = true;
      const due = dueCheckpoints(config,state.count,state);
      if (!config.enabled || state.manual || !due.length) return;
      state.pending = { token:randomUUID(),due,config,cwd,directory:projectDir ?? cwd };
      return { hookSpecificOutput:{ hookEventName:event,additionalContext:instruction(session,dataDir,state) } };
    }
    if (config.enabled && state.pending && !state.pending.recovered && payload.stop_hook_active === false) {
      state.pending.recovered = true;
      return { decision:"block",reason:`Only complete the missing naming step; do not repeat the user's task.\n${instruction(session,dataDir,state)}` };
    }
  });
}

async function loadSDK(dataDir: string): Promise<SessionAPI> {
  const requireSDK = createRequire(join(dataDir,"package.json"));
  let path: string;
  try { path = requireSDK.resolve(SDK); }
  catch {
    const result = spawnSync("npm",["install","--prefix",dataDir,"--omit=optional","--ignore-scripts","--no-audit","--no-fund","--registry=https://registry.npmjs.org/",`${SDK}@${SDK_VERSION}`],{
      stdio:"ignore",timeout:60000,env:Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(PATH|HOME|USERPROFILE|TMPDIR|TEMP|TMP|SYSTEMROOT|SystemRoot|HTTP_PROXY|HTTPS_PROXY|NO_PROXY|http_proxy|https_proxy|no_proxy)$/.test(key))),
    });
    if (result.status !== 0) throw new Error("Could not install Claude metadata SDK.");
    path = requireSDK.resolve(SDK);
  }
  return await import(pathToFileURL(path).href) as SessionAPI;
}

export async function renameClaude(input: { sessionId: string; dataDir: string; token: string; fields: unknown }, api?: SessionAPI): Promise<string> {
  if (typeof input.sessionId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.sessionId) || typeof input.dataDir !== "string" || !input.dataDir || typeof input.token !== "string") throw new Error("Invalid rename request.");
  const dataDir = resolve(input.dataDir);
  if (!existsSync(join(dataDir, STATE_FILE))) throw new Error("No matching current naming checkpoint.");
  const matching = (state: State) => {
    if (!state.pending || state.pending.token !== input.token || state.manual) throw new Error("No matching current naming checkpoint.");
    return state.pending;
  };
  await withState(dataDir,input.sessionId,state => { matching(state); });
  const sdk = api ?? await loadSDK(dataDir);
  return withState(dataDir,input.sessionId,async state => {
    const pending = matching(state);
    const name = renderName(JSON.stringify(input.fields),pending.config,{project:basename(pending.cwd)||".",date:state.date});
    const previous = await sdk.getSessionInfo(input.sessionId,{dir:pending.directory});
    if (!previous) throw new Error("Claude session not found.");
    if (state.lastTitle && previous.customTitle && digest(previous.customTitle) !== state.lastTitle) throw new Error("Session title changed; preserving it.");
    await sdk.renameSession(input.sessionId,name,{dir:pending.directory});
    const confirmed = await sdk.getSessionInfo(input.sessionId,{dir:pending.directory});
    if (confirmed?.customTitle !== name) throw new Error("Could not confirm the session title.");
    state.lastTitle = digest(name);
    state.renamedAt = [...new Set([...state.renamedAt,...pending.due])];
    state.pending = undefined;
    return name;
  });
}

async function main(): Promise<void> {
  const rename = process.argv[2] === "rename";
  try {
    let text = rename ? process.argv[3] ?? "" : "";
    if (!text) for await (const chunk of process.stdin) text += chunk;
    const input = JSON.parse(text);
    if (rename) console.log(await renameClaude(input));
    else if (process.env.CLAUDE_PLUGIN_DATA) {
      const output = await handleClaudeHook(input,process.env.CLAUDE_PLUGIN_DATA,process.env.CLAUDE_PROJECT_DIR);
      if (output || input.hook_event_name === "Stop") console.log(JSON.stringify(output ?? {}));
    }
  } catch {
    if (rename) { console.error("Session Namer could not rename this session."); process.exitCode=1; }
    else console.log(JSON.stringify({systemMessage:"Session Namer could not run. Check plugin configuration and Node.js."}));
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) void main();
