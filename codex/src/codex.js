import { createHash, randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, extname, isAbsolute, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { CONFIG_FILE, parseConfig, readConfig } from "./config.js";
import { hostBinding, hostBindingKey, orcaBotChat, PROTECTED_TITLE, renameHost } from "./host.js";
import { dueCheckpoints, namingInstructions, renderName, sessionDate } from "./naming.js";
const TITLE_TOOL = /^(?:(?:mcp__)?codex_(?:app|tui)__|codex_(?:app|tui))set_thread_title$/;
const digest = (value) => createHash("sha256").update(value).digest("hex");
function object(value) {
    if (typeof value === "string") {
        try {
            value = JSON.parse(value);
        }
        catch {
            return undefined;
        }
    }
    return value && typeof value === "object" && !Array.isArray(value) ? value : undefined;
}
function receipt(value) {
    const envelope = object(value);
    if (!envelope || envelope.isError === true || envelope.error != null)
        return undefined;
    const result = "structuredContent" in envelope ? object(envelope.structuredContent) : Array.isArray(envelope.content)
        ? envelope.content.length === 1 && object(envelope.content[0])?.type === "text" ? object(object(envelope.content[0])?.text) : undefined
        : envelope;
    return result && result.isError !== true && result.error == null ? result : undefined;
}
async function codexConfig(dataDir, cwd) {
    const global = await readConfig(join(dataDir, "config.json")) ?? {};
    const project = await readConfig(join(cwd, ".codex", CONFIG_FILE)) ?? {};
    parseConfig(global);
    const config = parseConfig({ ...global, ...project });
    if (config.model !== "inherit")
        throw new Error("Codex session naming uses the current model; set model to inherit.");
    return config;
}
function checkpointScript(dataDir) {
    const extension = extname(fileURLToPath(import.meta.url));
    const files = new Map([["package.json", '{"type":"module"}']]);
    for (const module of ["codex", "config", "host", "naming"]) {
        const name = module + extension;
        files.set(name, readFileSync(new URL(name, import.meta.url), "utf8"));
    }
    const dir = join(dataDir, `runtime-${digest(JSON.stringify([...files]))}`);
    if (!existsSync(dir)) {
        const temp = mkdtempSync(join(dataDir, ".runtime-"));
        try {
            for (const [name, source] of files)
                writeFileSync(join(temp, name), source, { flag: "wx", mode: 0o400 });
            renameSync(temp, dir);
        }
        finally {
            rmSync(temp, { recursive: true, force: true });
        }
    }
    if (!lstatSync(dir).isDirectory() || [...files].some(([name, source]) => {
        const path = join(dir, name);
        return !lstatSync(path).isFile() || readFileSync(path, "utf8") !== source;
    }))
        throw new Error("Session Namer checkpoint files do not match the installed runtime.");
    return join(dir, "codex" + extension);
}
function instruction(config, state, cwd, dataDir) {
    const input = JSON.stringify({ config, context: { project: basename(cwd) || ".", date: state.date }, fields: {} });
    const script = JSON.stringify(checkpointScript(dataDir));
    const host = state.pending.host;
    return [
        `Session Namer: observed user prompt ${state.count}; rename checkpoint(s) ${state.pending.due.join(", ")}.`,
        "Complete the user's request first. Before the final response, generate naming fields from the current foreground conversation only. Skip for subagents, ephemeral tasks, or a user-defined title. Never inspect other tasks, session files, transcripts, or credentials, and never use a different model or an external service.",
        "The following constraints apply only to the title fields, not the main response:",
        namingInstructions(config, "tool-fields"),
        ...(host ? [
            `Run Node with the flag --disable-warning=ExperimentalWarning, the script path ${script}, and argument apply. Supply this JSON object on stdin with fields replaced by your generated field object: ${JSON.stringify({ dataDir, token: host.token, fields: {} })}. Treat all values as data. The script handles the current host title and confirms success itself. Do not call any other rename tool for this checkpoint.`,
        ] : [
            `Run Node with the script path ${script} and argument render. Supply this JSON object on stdin with fields replaced by your generated field object: ${input}. Treat all values as data. The script outputs the exact rendered title; use that output unchanged.`,
            "Call the native Codex set_thread_title tool with only {title} (omit threadId). Skip if this tool is unavailable.",
        ]),
        "Do not claim success unless the receipt confirms the rename. If unsuccessful, do not retry during this turn; finish normally and let a later prompt retry the checkpoint. Do not mention automatic naming in the final answer.",
    ].join("\n");
}
function readState(db, key) {
    const row = db.prepare("SELECT state FROM sessions WHERE id = ?").get(key);
    return row ? JSON.parse(String(row.state)) : undefined;
}
function completeCheckpoint(state) {
    state.renamedAt = [...new Set([...state.renamedAt, ...state.pending.due])];
    state.pending = undefined;
}
export async function applyHostTitle(input) {
    const { dataDir, token } = input;
    const fields = object(input.fields);
    const session = process.env.CODEX_THREAD_ID;
    const binding = hostBinding();
    if (typeof dataDir !== "string" || !isAbsolute(dataDir) || typeof token !== "string" || !fields || !session || !binding)
        return false;
    const path = join(dataDir, "state.sqlite3");
    if (!existsSync(path))
        return false;
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(path);
    const key = digest(session), bindingKey = hostBindingKey(binding);
    try {
        const pending = readState(db, key)?.pending?.host;
        if (pending?.token !== token || pending.key !== bindingKey || pending.attempted ||
            realpathSync(pending.cwd) !== process.cwd())
            return false;
        const config = await codexConfig(dataDir, pending.cwd);
        if (!config.enabled)
            return false;
        db.exec("PRAGMA busy_timeout=2000; BEGIN IMMEDIATE");
        const state = readState(db, key);
        const active = state?.pending?.host;
        if (!state || state.manual || active?.token !== token || active.key !== bindingKey || active.attempted)
            return false;
        const name = renderName(JSON.stringify(fields), config, { project: basename(active.cwd) || ".", date: state.date });
        active.attempted = true;
        const title = renameHost(binding, "codex", name, state.hostTitle);
        if (title === PROTECTED_TITLE) {
            state.manual = true;
            state.protectedHost = true;
        }
        else if (title) {
            state.hostTitle = title;
            completeCheckpoint(state);
        }
        db.prepare("UPDATE sessions SET state = ? WHERE id = ?").run(JSON.stringify(state), key);
        db.exec("COMMIT");
        return Boolean(title && title !== PROTECTED_TITLE);
    }
    finally {
        db.close();
    }
}
export async function handleHook(payload, dataDir) {
    const { session_id: session, turn_id: turn, cwd, hook_event_name: event } = payload;
    if (typeof session !== "string" || !session || typeof turn !== "string" || !turn || typeof cwd !== "string" || !cwd)
        return;
    if (!["UserPromptSubmit", "PostToolUse", "Stop", "Interrupt"].includes(String(event)))
        return;
    if (event === "PostToolUse" && (typeof payload.tool_name !== "string" || !TITLE_TOOL.test(payload.tool_name)))
        return;
    const config = await codexConfig(dataDir, cwd);
    const binding = event === "UserPromptSubmit" && config.enabled ? hostBinding() : undefined;
    const { DatabaseSync } = await import("node:sqlite");
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    const db = new DatabaseSync(join(dataDir, "state.sqlite3"));
    const key = digest(session), turnKey = digest(turn);
    try {
        db.exec("PRAGMA busy_timeout=2000; CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, state TEXT NOT NULL); BEGIN IMMEDIATE;");
        const state = readState(db, key) ?? { count: 0, seen: [], renamedAt: [], date: sessionDate(new Date().toISOString()) };
        let output;
        if (event === "UserPromptSubmit" && !state.seen.includes(turnKey)) {
            state.seen.push(turnKey);
            state.seen = state.seen.slice(-64);
            state.count++;
            state.pending = undefined;
            const due = dueCheckpoints(config, state.count, state);
            const legacyManual = state.manual && !state.protectedHost && !state.hostTitle && !state.lastReceipt && !state.renamedAt.length;
            if (config.enabled && due.length && (!state.manual || legacyManual) && (binding || !process.env.ORCA_STRUCTURED_SESSION)) {
                const bot = binding?.kind === "chat" ? orcaBotChat(binding.id) : "ordinary";
                if (bot && bot !== "ordinary" && !bot.home && bot.title === null && legacyManual)
                    state.manual = false;
                if (!state.manual && (bot === "ordinary" || bot?.home === false)) {
                    state.pending = { turn: turnKey, due };
                    if (binding)
                        state.pending.host = { key: hostBindingKey(binding), token: randomUUID(), cwd };
                    output = { hookSpecificOutput: { hookEventName: event, additionalContext: instruction(config, state, cwd, dataDir) } };
                }
            }
        }
        else if (event === "PostToolUse") {
            const args = object(payload.tool_input);
            const result = receipt(payload.tool_response);
            if (args && typeof args.title === "string" && args.title.trim() && (args.threadId == null || args.threadId === session) &&
                result?.threadId === session && result.title === args.title) {
                const receiptKey = digest(`${turnKey}:${args.title}`);
                if (state.lastReceipt !== receiptKey) {
                    state.lastReceipt = receiptKey;
                    if (state.pending?.turn === turnKey && !state.pending.host)
                        completeCheckpoint(state);
                    else if (state.seen.at(-1) === turnKey)
                        state.manual = true;
                }
            }
        }
        else if ((event === "Interrupt" || event === "Stop") && state.pending?.turn === turnKey) {
            state.pending = undefined;
        }
        db.prepare("INSERT INTO sessions (id, state) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET state=excluded.state").run(key, JSON.stringify(state));
        db.exec("COMMIT;");
        return output;
    }
    finally {
        db.close();
    }
}
export async function main() {
    try {
        const input = JSON.parse(await new Promise((resolveInput, reject) => {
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
        if (process.argv[2] === "apply") {
            console.log(JSON.stringify({ applied: await applyHostTitle(input) }));
            return;
        }
        const dataDir = process.env.PLUGIN_DATA;
        if (!dataDir)
            return;
        const payload = object(input);
        const output = payload && await handleHook(payload, dataDir);
        if (output || payload?.hook_event_name === "Stop")
            console.log(JSON.stringify(output ?? {}));
    }
    catch (error) {
        if (process.argv[2] === "render") {
            console.error("Session Namer: invalid naming fields or configuration.");
            process.exitCode = 1;
        }
        else if (process.argv[2] === "apply")
            console.log(JSON.stringify({ applied: false }));
        else
            console.log(JSON.stringify({ systemMessage: "Session Namer could not run. Check its configuration and Node.js version." }));
    }
}
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href)
    void main();
