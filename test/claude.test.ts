import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { mkdtemp, mkdir, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { handleClaudeHook, renameClaude, type SessionAPI } from "../src/claude.ts";

const sessionId="11111111-2222-3333-4444-555555555555";
async function fixture(t: TestContext,config: object={}) {
  const root=await mkdtemp(join(tmpdir(),"session-namer-claude-"));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const dataDir=join(root,"data"),cwd=join(root,"project");
  await mkdir(dataDir);await mkdir(cwd);await writeFile(join(dataDir,"config.json"),JSON.stringify(config));
  const event=(hook_event_name:string,extra:object={})=>handleClaudeHook({session_id:sessionId,cwd,hook_event_name,...extra},dataDir,cwd);
  const state=()=>{const db=new DatabaseSync(join(dataDir,"claude-state.sqlite3"));try{return JSON.parse(String(db.prepare("SELECT state FROM sessions").get()?.state));}finally{db.close();}};
  let title:string|undefined;
  const api:SessionAPI={getSessionInfo:async()=>({customTitle:title}),renameSession:async(_,value)=>{title=value;}};
  const rename=(token:string,fields:unknown={icon:"🔧",task:"Task",summary:"Naming"})=>renameClaude({sessionId,dataDir,token,fields},api);
  return {root,dataDir,cwd,event,state,rename,setTitle:(value:string)=>{title=value;}};
}

test("Claude uses fixed and recurring checkpoints, native metadata confirmation and shared templates",async t=>{
  const {event,state,rename}=await fixture(t,{renameAt:[1,3],renameEvery:2,template:"{icon} {project}: {summary}",maxLength:40});
  let previous:string|undefined;
  for(let round=1;round<=5;round++){
    const out=await event("UserPromptSubmit",{session_title:previous,prompt:"PRIVATE TEXT"});
    if(round<=4){assert(out);assert(!JSON.stringify(out).includes("PRIVATE TEXT"));previous=await rename(state().pending.token,{icon:"🔧",summary:`step ${round}`});assert.equal(previous,`🔧 project: step ${round}`);}
    else assert.equal(out,undefined);
  }
  assert.deepEqual(state().renamedAt,[1,2,3,4]);assert(!JSON.stringify(state()).includes("PRIVATE TEXT"));assert(!JSON.stringify(state()).includes("step 4"));
});

test("Claude protects manual titles, rejects stale checkpoint tokens and bounds continuation",async t=>{
  const {event,state,rename,setTitle}=await fixture(t,{renameAt:[1,2,3]});
  assert(await event("UserPromptSubmit"));const first=state().pending.token;
  assert.equal((await event("Stop",{stop_hook_active:false}))?.decision,"block");assert.equal(await event("Stop",{stop_hook_active:false}),undefined);
  assert(await event("UserPromptSubmit"));await assert.rejects(rename(first),/checkpoint/);
  await assert.rejects(rename(state().pending.token,{icon:"invalid",task:"x",summary:"y"}));
  const title=await rename(state().pending.token);assert.equal(title,"🔧 Task | Naming");
  setTitle("Manual title");assert.equal(await event("UserPromptSubmit",{session_title:"Manual title"}),undefined);assert.equal(state().manual,true);
});

test("Claude packaged hook command exposes a valid naming request",async t=>{
  const {dataDir,cwd}=await fixture(t,{renameAt:[1]});const root=fileURLToPath(new URL("..",import.meta.url));
  const hook=JSON.parse(await readFile(join(root,"hooks","claude-hooks.json"),"utf8")).hooks.UserPromptSubmit[0].hooks[0];
  const run=spawnSync(hook.command,hook.args.map((arg:string)=>arg.replace("${CLAUDE_PLUGIN_ROOT}",root)),{env:{...process.env,CLAUDE_PLUGIN_DATA:dataDir,CLAUDE_PROJECT_DIR:cwd},input:JSON.stringify({session_id:sessionId,cwd,hook_event_name:"UserPromptSubmit"}),encoding:"utf8"});
  assert.equal(run.status,0,run.stderr);const out=JSON.parse(run.stdout);assert.equal(out.hookSpecificOutput.hookEventName,"UserPromptSubmit");assert(out.hookSpecificOutput.additionalContext.includes("rename checkpoint(s) 1"));
});


test("Claude leaves a preexisting manual title untouched and respects disabled configuration",async t=>{
  const {event,state}=await fixture(t,{renameAt:[1]});
  assert.equal(await event("UserPromptSubmit",{session_title:"Existing manual title"}),undefined);
  assert.equal(state().manual,true);
  const disabled=await fixture(t,{renameAt:[1],enabled:false});
  assert.equal(await disabled.event("UserPromptSubmit"),undefined);
  assert.deepEqual(disabled.state().renamedAt,[]);
});
