import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { basename, isAbsolute, join } from "node:path";
export const PROTECTED_TITLE = "protected";
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const CODEX_SPINNER = /^[\u2801-\u28ff] /u;
const COMMAND_TIMEOUT_MS = 1500;
const ORCA_NOT_BOT_CHAT = "Name the bot with --bot, or run this from the bot’s chat.";
const digest = (value) => createHash("sha256").update(value).digest("hex");
export function hostBinding(env = process.env) {
    const { ORCA_STRUCTURED_SESSION, ORCA_AGENT_SESSION_ID, ORCA_TERMINAL_HANDLE, ORCA_PANE_KEY, ORCA_WORKTREE_ID, HC_TERMINAL_ID } = env;
    if (ORCA_STRUCTURED_SESSION) {
        if (ORCA_AGENT_SESSION_ID && UUID.test(ORCA_AGENT_SESSION_ID))
            return { kind: "chat", id: ORCA_AGENT_SESSION_ID };
        return;
    }
    if (ORCA_TERMINAL_HANDLE || ORCA_PANE_KEY) {
        if (ORCA_TERMINAL_HANDLE?.startsWith("term_") && UUID.test(ORCA_TERMINAL_HANDLE.slice(5)) &&
            ORCA_PANE_KEY?.split(":").length === 2 && ORCA_PANE_KEY.split(":").every(id => UUID.test(id)) && ORCA_WORKTREE_ID) {
            return { kind: "terminal", id: ORCA_TERMINAL_HANDLE, pane: ORCA_PANE_KEY, workspace: ORCA_WORKTREE_ID };
        }
        return;
    }
    if (HC_TERMINAL_ID && /^t[0-9a-z]+$/.test(HC_TERMINAL_ID)) {
        const location = herdrLocation(HC_TERMINAL_ID);
        if (location)
            return { kind: "herdr", id: HC_TERMINAL_ID, ...location };
    }
}
export function hostBindingKey(binding) {
    return digest(JSON.stringify(binding));
}
function command(program, args, includeError = false) {
    const result = spawnSync(program, args, { encoding: "utf8", timeout: COMMAND_TIMEOUT_MS, maxBuffer: 2 * 1024 * 1024, windowsHide: true });
    if (result.error || (result.status !== 0 && !(includeError && result.status === 1)))
        return;
    try {
        return JSON.parse(result.stdout);
    }
    catch {
        return;
    }
}
function orcaReply(args, includeError = false) {
    const { ORCA_CLI_COMMAND, ORCA_CLI_BIN_DIR } = process.env;
    if (ORCA_CLI_COMMAND && !isAbsolute(ORCA_CLI_COMMAND) && !/^(orca|orca-ide|orca-dev)$/.test(ORCA_CLI_COMMAND))
        return;
    const program = ORCA_CLI_COMMAND || (ORCA_CLI_BIN_DIR && isAbsolute(ORCA_CLI_BIN_DIR) ? join(ORCA_CLI_BIN_DIR, "orca") : "orca");
    return command(program, [...args, "--environment", "local", "--json"], includeError);
}
function orca(args) {
    const reply = orcaReply(args);
    if (reply?.ok === true)
        return reply.result;
}
export function orcaBotChat(id) {
    if (process.env.ORCA_AGENT_SESSION_ID !== id)
        return;
    // Orca resolves this request from the injected caller. Only use the matched row's title metadata.
    const reply = orcaReply(["bot", "chats"], true);
    if (reply?.ok === false && reply.error?.code === "invalid_argument" && reply.error.message === ORCA_NOT_BOT_CHAT &&
        !Object.hasOwn(process.env, "ORCA_BOT_TOOLS_TOKEN"))
        return "ordinary";
    if (reply?.ok !== true || !Array.isArray(reply.result?.chats))
        return;
    const matches = reply.result.chats.filter(row => row?.id === id || row?.self === true);
    if (matches.length !== 1)
        return;
    const [row] = matches;
    if (row.id !== id || row.self !== true || row.closed !== false || typeof row.home !== "boolean" ||
        (row.title !== null && typeof row.title !== "string"))
        return;
    return { home: row.home, title: row.title === "" ? null : row.title };
}
function chatLabel(id, agent) {
    const result = orca(["agent", "show", id]);
    const place = result?.places?.length === 1 ? result.places[0] : undefined;
    if (result?.orcaSessionId !== id || result.kind !== "chat" || !place || place.orcaSessionId !== id ||
        place.kind !== "chat" || place.agent !== agent || place.hostId !== "local")
        return;
    const bot = orcaBotChat(id);
    if (!bot || (bot !== "ordinary" && bot.home) || (bot === "ordinary" && typeof place.title !== "string"))
        return;
    return {
        target: `orca-chat:${id}`,
        bot: bot !== "ordinary",
        title: bot === "ordinary" ? place.title : bot.title,
        defaultTitle: bot === "ordinary" ? (agent === "codex" ? "Codex Chat" : agent === "pi" ? "Pi Chat" : agent === "dsh" ? "DeepSeek Harness Chat" : "Antigravity Chat") : undefined,
        write(name) {
            const reply = orca(["chat", "rename", "--session", id, `--name=${name}`]);
            if (reply?.applied !== true || reply.name !== name)
                return false;
            if (bot === "ordinary")
                return true;
            const updated = orcaBotChat(id);
            return Boolean(updated && updated !== "ordinary" && !updated.home && updated.title === name);
        },
    };
}
function orcaTabs(layout) {
    if (!layout)
        return [];
    return layout.tabs ?? [...orcaTabs(layout.first), ...orcaTabs(layout.second)];
}
function terminalLabel(binding, agent) {
    const { id, workspace, pane } = binding;
    const [tabId, leafId] = pane.split(":");
    const target = ["--terminal", id];
    const terminal = orca(["terminal", "show", ...target])?.terminal;
    if (terminal?.connected !== true || terminal.executionHostId !== "local" || terminal.handle !== id || terminal.worktreeId !== workspace ||
        terminal.tabId !== tabId || terminal.leafId !== leafId || (terminal.agentIdentity && terminal.agentIdentity !== agent))
        return;
    const layout = orca(["terminal", "list", "--worktree", `id:${workspace}`, "--include-visual-layouts"]);
    const tabs = layout?.visualLayouts?.filter(view => view.worktreeId === workspace).flatMap(view => orcaTabs(view.root))
        .filter(tab => tab.tabId === tabId) ?? [];
    if (tabs.length !== 1 || !tabs[0].panes)
        return;
    const tab = tabs[0];
    const split = tab.panes?.type === "pane-split";
    if (!split && (tab.panes?.type !== "terminal" || tab.panes.handle !== id || tab.panes.leafId !== leafId))
        return;
    if (!split && (terminal.paneTitle || typeof terminal.worktreePath !== "string" ||
        (tab.title !== null && typeof tab.title !== "string")))
        return;
    const folder = basename(terminal.worktreePath);
    const piTitle = `π - ${folder}`;
    // Orca can display the agent's own title without the runtime's workspace suffix.
    const runtimeTitle = terminal.title?.replace(CODEX_SPINNER, "");
    // A live Codex OSC title can coexist with a generated tab label based on the prompt.
    const codexWorkingTitle = terminal.agentIdentity === "codex" && terminal.title && terminal.title !== tab.title &&
        CODEX_SPINNER.test(terminal.title) && runtimeTitle?.endsWith(` | ${folder}`);
    const defaultTab = tab.title === folder || (agent === "pi" && (tab.title === piTitle ||
        (tab.title === `Pi - ${folder}` && terminal.title === piTitle))) ||
        (agent === "codex" && (tab.title?.replace(CODEX_SPINNER, "") === folder ||
            (Boolean(tab.title) && runtimeTitle === `${tab.title} | ${folder}`) || codexWorkingTitle));
    return {
        target: split ? `orca-pane:${pane}` : `orca-tab:${tabId}`,
        title: split ? terminal.paneTitle : tab.title,
        defaultTitle: !split && defaultTab ? tab.title ?? undefined : undefined,
        write(name) {
            const result = orca(["terminal", split ? "set-pane-title" : "rename", ...target, `--title=${name}`]);
            const reply = split ? result?.paneTitle : result?.rename;
            return reply?.handle === id && reply.tabId === tabId && (!split || reply.leafId === leafId) && reply.title === name;
        },
    };
}
function herdrTab(spaceId, tabId, terminalId) {
    const space = command("herdr-app", ["ls"])?.spaces?.find(row => row.id === spaceId && row.machine === null);
    const index = space?.tabs.findIndex(tab => tab.id === tabId) ?? -1;
    const tab = index < 0 ? undefined : space?.tabs[index];
    // shortcut: Herdr masks custom pane names in this listing; support split panes once their names are readable.
    if (tab?.terminals?.length === 1 && tab.terminals[0].terminal === terminalId && typeof tab.name === "string")
        return { tab, index };
}
function herdrLocation(id) {
    const terminal = command("hc", ["get", "--json", id]);
    const spaceId = terminal?.labels?.["herdr.space"], tabId = terminal?.labels?.["herdr.tab"];
    if (terminal?.address === id && terminal.state === "live" && spaceId && tabId)
        return { spaceId, tabId };
}
function herdrLabel({ id, spaceId, tabId }) {
    const location = herdrLocation(id);
    if (location?.spaceId !== spaceId || location.tabId !== tabId)
        return;
    const match = herdrTab(spaceId, tabId, id);
    if (!match)
        return;
    return {
        target: `herdr-tab:${spaceId}:${tabId}`,
        title: match.tab.name,
        defaultTitle: String(match.index + 1),
        write(name) {
            return command("herdr-app", ["do", "tab.rename", JSON.stringify({ id: tabId, name })])?.ok === true &&
                herdrTab(spaceId, tabId, id)?.tab.name === name;
        },
    };
}
function label(binding, agent) {
    if (binding.kind === "chat")
        return chatLabel(binding.id, agent);
    if (binding.kind === "terminal")
        return terminalLabel(binding, agent);
    return herdrLabel(binding);
}
function hasManualTitle(current, previous) {
    return Boolean(current.title && current.title !== current.defaultTitle &&
        !(previous?.target === digest(current.target) && previous.title === digest(current.title)));
}
export function hostTitleStatus(binding, agent, previous) {
    const current = label(binding, agent);
    return {
        kind: current?.bot ? "bot" : binding.kind,
        status: !current ? "unavailable" : hasManualTitle(current, previous) ? "protected" : "ready",
    };
}
export function canRenameHost(binding, agent, previous) {
    return hostTitleStatus(binding, agent, previous).status === "ready";
}
export function renameHost(binding, agent, name, previous, botOnly = false) {
    const current = label(binding, agent);
    if (!current || (botOnly && !current.bot))
        return;
    if (hasManualTitle(current, previous))
        return PROTECTED_TITLE;
    if (current.title === name || current.write(name))
        return { target: digest(current.target), title: digest(name) };
}
