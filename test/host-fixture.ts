import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { tmpdir } from "node:os";
import type { TestContext } from "node:test";

export const HOST_IDS = {
  chat: "11111111-1111-4111-8111-111111111111",
  tab: "22222222-2222-4222-8222-222222222222",
  leaf: "33333333-3333-4333-8333-333333333333",
  handle: "term_44444444-4444-4444-8444-444444444444",
  workspace: "project::/tmp/project",
};

interface Fixture { agent?: "codex" | "pi" | "dsh" | "antigravity"; chat?: string; tab?: string; runtimeTitle?: string; pane?: string; split?: boolean; wrongTarget?: boolean;
  bot?: { title: string | null; home?: boolean; self?: boolean; closed?: boolean; ambiguous?: boolean; unavailable?: boolean; unconfirmed?: boolean };
  fail?: boolean; herdr?: string; calls?: number; }

export async function fakeHost(t: TestContext, initial: Fixture, env: NodeJS.ProcessEnv) {
  const dir = await mkdtemp(join(tmpdir(), "session-namer-host-"));
  const stateFile = join(dir, "state.json");
  const keys = ["ORCA_STRUCTURED_SESSION", "ORCA_AGENT_SESSION_ID", "ORCA_TERMINAL_HANDLE", "ORCA_PANE_KEY", "ORCA_WORKTREE_ID",
    "ORCA_CLI_BIN_DIR", "ORCA_CLI_COMMAND", "ORCA_BOT_TOOLS_TOKEN", "HC_TERMINAL_ID", "CODEX_THREAD_ID", "PATH"];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  for (const key of keys) delete process.env[key];
  Object.assign(process.env, env, { PATH: `${dir}${delimiter}${previous.PATH}`, ORCA_CLI_COMMAND: join(dir, "orca") });
  t.after(async () => {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
    await rm(dir, { recursive: true, force: true });
  });
  await writeFile(stateFile, JSON.stringify(initial));
  const source = `#!/usr/bin/env node
const fs = require('node:fs');
const p = ${JSON.stringify(stateFile)}, id = ${JSON.stringify(HOST_IDS)};
const s = JSON.parse(fs.readFileSync(p, 'utf8'));
const a = process.argv.slice(2), [group, verb, ref] = a;
const file = require('node:path').basename(process.argv[1]);
const flag = key => a[a.indexOf(key) + 1];
const assignment = key => a.find(x => x.startsWith(key + '='))?.slice(key.length + 1);
const orca = result => ({ok:true, result});
const wrote = (key, name, receipt) => {
  s.calls = (s.calls || 0) + 1;
  if (!s.fail && key === 'bot') {
    if (!s.bot.unconfirmed) s.bot.title = name;
  } else if (!s.fail) s[key] = name;
  fs.writeFileSync(p, JSON.stringify(s));
  return s.fail ? {ok:false} : receipt;
};
let out;
if (file === 'orca' && flag('--environment') !== 'local') process.exit(2);
if (group === 'agent' && verb === 'show' && ref === id.chat) out = orca({orcaSessionId:id.chat,kind:'chat',places:[{
  orcaSessionId:id.chat,kind:'chat',agent:s.agent, hostId:'local',title:s.chat}]});
if (group === 'bot' && verb === 'chats') {
  if (!s.bot || s.bot.unavailable) {
    console.log(JSON.stringify({ok:false,error:s.bot ? {code:'runtime_unavailable'} : {
      code:'invalid_argument',message:'Name the bot with --bot, or run this from the bot’s chat.'}}));
    process.exit(1);
  }
  const row = {id:id.chat,title:s.bot.title,home:s.bot.home??false,self:s.bot.self??true,closed:s.bot.closed??false};
  out = orca({bot:'Fixture Bot',chats:s.bot.ambiguous?[row,row]:[row]});
}
if (group === 'chat' && verb === 'rename' && flag('--session') === id.chat) {
  const name = assignment('--name'); out = wrote(s.bot ? 'bot' : 'chat', name, orca({applied:true, name}));
}
if (group === 'terminal' && verb === 'show' && flag('--terminal') === id.handle) out = orca({terminal:{
  handle:id.handle, worktreeId:id.workspace, worktreePath:'/tmp/project', tabId:id.tab, leafId:s.wrongTarget ? id.chat : id.leaf,
  executionHostId:'local', connected:true, title:s.runtimeTitle, paneTitle:s.pane, agentIdentity:s.agent}});
if (group === 'terminal' && verb === 'list' && flag('--worktree') === 'id:' + id.workspace) out = orca({visualLayouts:[{
  worktreeId:id.workspace, root:{tabs:[{tabId:id.tab,title:s.tab,panes:{type:s.split ? 'pane-split' : 'terminal',handle:id.handle,leafId:id.leaf}}]}}]});
if (group === 'terminal' && ['rename','set-pane-title'].includes(verb) && flag('--terminal') === id.handle) {
  const title = assignment('--title'); const field = verb === 'rename' ? 'rename' : 'paneTitle';
  out = wrote(verb === 'rename' ? 'tab' : 'pane', title, orca({[field]:{handle:id.handle,tabId:id.tab,leafId:id.leaf,title}}));
}
if (file === 'hc' && group === 'get' && ref === 't7') out = {address:'t7',state:'live',labels:{'herdr.space':'sp1','herdr.tab':'tb1'}};
if (file === 'herdr-app' && group === 'ls') out = {spaces:[{id:'sp1',machine:null,tabs:[{id:'tb1',name:s.herdr,
  terminals:s.split ? [{terminal:'t7'},{terminal:'t8'}] : [{terminal:'t7'}]}]}]};
if (file === 'herdr-app' && group === 'do' && verb === 'tab.rename' && JSON.parse(ref).id === 'tb1') out = wrote('herdr', JSON.parse(ref).name, {ok:true});
if (!out) process.exit(2);
console.log(JSON.stringify(out));
`;
  for (const name of ["orca", "hc", "herdr-app"]) await writeFile(join(dir, name), source, { mode: 0o700 });
  return {
    dir,
    read: () => JSON.parse(readFileSync(stateFile, "utf8")) as Fixture,
    write: (state: Fixture) => writeFileSync(stateFile, JSON.stringify(state)),
  };
}
