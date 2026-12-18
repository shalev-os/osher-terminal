import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {createWorkspaceHandler,createTmuxRunner,parseWindows} from "./workspace-tabs.mjs";

const origin="https://ssh.example.invalid";
const headers={origin,"x-osher-workspace":"1"};
function harness(handler, opts={}) {
  const request={method:"GET",url:"/workspace-tabs",headers:{},...opts};
  const response={
    writeHead(status,headers){this.status=status; this.headers=headers;},
    end(body){this.body=JSON.parse(body);}
  };
  return handler(request,response).then(handled=>({handled,...response}));
}
const original="$1 @2 0 1\n$1 @3 1 0\n";
assert.throws(()=>parseWindows("$1 @2 0 1\n$2 @3 1 0"));
assert.throws(()=>parseWindows("$1 @2 0 1\n$1 @2 1 0"));
assert.throws(()=>parseWindows("$1 @2 0 0"));
const args=[];
const run=async (...argv)=>{args.push(argv);return argv[0]==="new-window" ? "@4\n" : original;};
const h=createWorkspaceHandler({origin,run});
assert.equal((await harness(h,{url:"/unknown"})).handled,false);
assert.equal((await harness(createWorkspaceHandler({origin}))).status,404);
assert.equal((await harness(h,{method:"POST",url:"/workspace-tabs/new",headers:{...headers,origin:"https://foreign.invalid"}})).status,403);
assert.equal((await harness(h,{method:"POST",url:"/workspace-tabs/new",headers:{...headers,"content-length":"1"}})).status,403);
assert.equal((await harness(h,{method:"POST",url:"/workspace-tabs/select",headers:{...headers,"x-osher-window":"@2;kill-server"}})).status,400);
assert.deepEqual(args,[]);
assert.deepEqual((await harness(h)).body.tabs,[{id:"@2",index:0,active:true},{id:"@3",index:1,active:false}]);
assert.deepEqual(args[0],["list-windows","-t","=osher-web","-F","#{session_id} #{window_id} #{window_index} #{window_active}"]);
assert.equal((await harness(h,{method:"POST",url:"/workspace-tabs/select",headers:{...headers,"x-osher-window":"@9"}})).status,404);
assert.ok(!args.some(a=>a[0]==="select-window"));
assert.equal((await harness(h,{method:"POST",url:"/workspace-tabs/select",headers:{...headers,"x-osher-window":"@3"}})).status,200);
assert.ok(args.some(a=>a[0]==="select-window" && a[2]==="$1:@3"));
assert.equal((await harness(h,{method:"POST",url:"/workspace-tabs/new",headers})).status,200);
assert.ok(args.some(a=>a[0]==="new-window" && a.includes("$1:") && a.slice(-2).join(" ")==="/bin/bash -i"));
const close = (handler,id,overrides={}) => harness(handler,{method:"POST",url:"/workspace-tabs/close",
  headers:{...headers,"x-osher-window":id,...overrides}});
assert.equal((await close(h,"@2",{origin:"null"})).status,403);
assert.equal((await close(h,"@2",{"x-osher-workspace":"0"})).status,403);
assert.equal((await close(h,"@2",{"transfer-encoding":"chunked"})).status,403);
assert.equal((await close(h,"@2;kill-server")).status,400);
assert.equal((await close(h,"@9")).status,404);
assert.equal((await close(h,"@2")).body.error,"close-conflict");
const single=createWorkspaceHandler({origin,run:async cmd=>{
  assert.equal(cmd,"list-windows");
  return "$1 @2 0 1\n";
}});
assert.equal((await close(single,"@2")).body.error,"last");
const max=Array.from({length:8},(_,n)=>"$1 @"+n+" "+n+" "+Number(n===0)).join("\n");
const limited=createWorkspaceHandler({origin,run:async a=>{assert.equal(a,"list-windows");return max;}});
assert.equal((await harness(limited,{method:"POST",url:"/workspace-tabs/new",headers})).status,409);
let unblock;
const pending=createWorkspaceHandler({origin,run:async()=>new Promise(resolve=>{unblock=resolve;})});
const first=harness(pending);
assert.equal((await harness(pending)).status,429);
unblock(original);
assert.equal((await first).status,200);

let checked=[];
const good=createTmuxRunner({
  uid:12,
  inspect:async p=>{checked.push(p);return {uid:12,mode:0o700,isDirectory:()=>!p.endsWith("-admin"),isSocket:()=>p.endsWith("-admin")};},
  run:async (bin,args)=>{assert.equal(bin,"/usr/bin/tmux");assert.deepEqual(args,["-S","/tmp/tmux-12/osher-web-admin","list-windows"]);return {stdout:original};}
});
assert.equal(await good("list-windows"),original);
assert.deepEqual(checked,["/tmp/tmux-12","/tmp/tmux-12/osher-web-admin"]);
assert.throws(()=>createTmuxRunner({uid:0}));
const bad=createTmuxRunner({uid:12,inspect:async()=>({uid:13,mode:0o700,isDirectory:()=>true,isSocket:()=>true}),
  run:async()=>assert.fail("socket validation must run first")});
await assert.rejects(bad("list-windows"));
console.log("Workspace routes: exact origin, bodyless writes, fixed targets, command bounds, and socket ownership passed.");

if (process.argv.includes("--tmux")) {
  const tmp=mkdtempSync(join(tmpdir(),"osher-workspace-test-"));
  const path=join(tmp,"tmux.sock");
  const local=(...argv)=>execFileSync("/usr/bin/tmux",["-S",path,"-f","/dev/null",...argv],{encoding:"utf8"});
  try {
    local("new-session","-d","-s","osher-web","/bin/sleep","30");
    local("new-session","-d","-s","unrelated","/bin/sleep","30");
    const unrelated=local("list-windows","-t","=unrelated","-F","#{window_id}").trim();
    const handler=createWorkspaceHandler({origin,run:async (...argv)=>local(...argv)});
    const initial=await harness(handler);
    assert.equal(initial.status,200);
    assert.equal(initial.body.tabs.length,1);
    assert.equal((await harness(handler,{method:"POST",url:"/workspace-tabs/select",headers:{...headers,"x-osher-window":unrelated}})).status,404);
    assert.equal((await close(handler,unrelated)).status,404);
    assert.equal((await close(handler,initial.body.tabs[0].id)).body.error,"last");
    const created=await harness(handler,{method:"POST",url:"/workspace-tabs/new",headers});
    assert.equal(created.status,200);
    assert.equal(created.body.tabs.length,2);
    const old=initial.body.tabs[0].id;
    const switched=await harness(handler,{method:"POST",url:"/workspace-tabs/select",headers:{...headers,"x-osher-window":old}});
    assert.equal(switched.status,200);
    assert.equal(switched.body.tabs.find(x=>x.active).id,old);
    assert.equal(local("list-windows","-t","=unrelated","-F","#{window_id}").trim(),unrelated);
    const fresh=created.body.tabs.find(x=>x.id!==old).id;
    const selected=await harness(handler,{method:"POST",url:"/workspace-tabs/select",headers:{...headers,"x-osher-window":fresh}});
    assert.equal(selected.body.tabs.find(x=>x.active).id,fresh);
    local("link-window","-s","osher-web:"+fresh,"-t","unrelated:");
    assert.equal((await close(handler,fresh)).body.error,"close-conflict");
    assert.ok(local("list-windows","-t","=unrelated","-F","#{window_id}").includes(fresh));
    local("unlink-window","-t","unrelated:"+fresh);
    const closed=await close(handler,fresh);
    assert.equal(closed.status,200,JSON.stringify(closed.body));
    assert.deepEqual(closed.body.tabs.map(({id,active})=>({id,active})),[{id:old,active:true}]);
    assert.equal(local("list-windows","-t","=unrelated","-F","#{window_id}").trim(),unrelated);
    // Simulate an independent terminal closing the fresh neighbor after list.
    const recreated=await harness(handler,{method:"POST",url:"/workspace-tabs/new",headers});
    const neighbor=recreated.body.tabs.find(x=>x.id!==old).id;
    const racing=createWorkspaceHandler({origin,run:async (...argv)=>{
      if (argv[0]==="if-shell") local("kill-window","-t","osher-web:"+neighbor);
      return local(...argv);
    }});
    assert.equal((await close(racing,old)).body.error,"close-conflict");
    assert.equal((await harness(handler)).body.tabs[0].id,old);
    console.log("Real isolated tmux: close/switch, protect against a disappearing neighbor, reject linked windows, and preserve unrelated sessions passed.");
  } finally {
    try {local("kill-server");} catch {}
    rmSync(tmp,{recursive:true,force:true});
  }
}
