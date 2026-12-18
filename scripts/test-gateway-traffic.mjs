import assert from "node:assert/strict";
import {once} from "node:events";
import {readFile,stat} from "node:fs/promises";
import {createServer,request} from "node:http";
import {spawn} from "node:child_process";
import {join} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {WebSocket,WebSocketServer} from "ws";

const dir=process.env.OSHER_TEST_RUNTIME;
if(dir!=="/run/osher-traffic-fixture") throw Error("Expected the dedicated ephemeral CI runtime");
const fixture=join(dir,"gateway.sock");
const ttySocket=join(dir,"ttyd.sock");
const host="fixture.osher.cc", origin="https://"+host;
const auth="test-owner-token";
const wss=new WebSocketServer({noServer:true,handleProtocols:()=> "tty"});
const tty=createServer();
tty.on("upgrade",(req,sock,head)=>wss.handleUpgrade(req,sock,head,c=>{
  c.on("error",()=>{});
  c.on("message",data=>{
    if(data.toString()==="backend-error"){c.close(1011,"test error");return;}
    c.send(Buffer.from("test-output-secret"));
  });
}));
tty.listen(ttySocket);
await once(tty,"listening");
const child=spawn(process.execPath,["--import","./scripts/mock-traffic-access.mjs","gateway.mjs"],{
  env:{...process.env,OSHER_HOST:host,OSHER_TEAM:"fixture",OSHER_AUDIENCE:"a".repeat(64),OSHER_EMAIL:"owner@example.test",
    OSHER_GATEWAY_SOCKET:fixture,OSHER_TTYD_SOCKET:ttySocket,
    OSHER_TERMINAL_METRICS_DIR:"/var/lib/osher-terminal-traffic"},stdio:"inherit"
});
const exited=once(child,"exit");
function fetchLocal(path,authorized=true){
  return new Promise((resolve,reject)=>{
    const req=request({socketPath:fixture,path,headers:{Host:host,...(authorized ? {"cf-access-jwt-assertion":auth} : {})}},res=>{
      res.resume();res.on("end",()=>resolve(res.statusCode));
    });
    req.on("error",reject);req.end();
  });
}
function connect(authorized=true){
  const socket=new WebSocket("ws+unix://"+fixture+":/ws","tty",{headers:{Host:host,Origin:origin,
    ...(authorized?{"cf-access-jwt-assertion":auth}:{})},handshakeTimeout:3000});
  // Rejections and fixture shutdown are observed in tests, not process-level errors.
  socket.on("error",()=>{});
  return socket;
}
async function expectRejected(status,authorized=true){
  const socket=connect(authorized);
  const result=await new Promise(resolve=>socket.once("unexpected-response",(_request,res)=>{
    res.resume();socket.terminate();resolve(res.statusCode);
  }));
  assert.equal(result,status);
}
try{
  let reachable=false;
  for(let i=0;i<150;i++){
    if(await stat(fixture).then(x=>x.isSocket()).catch(()=>false)){reachable=true;break;}
    await delay(20);
  }
  assert(reachable,"gateway did not bind isolated socket");
  assert.equal(await fetchLocal("/",false),403);
  assert.equal(await fetchLocal("/"),200);
  assert.equal(await fetchLocal("/test?token=sensitive-query-test"),404);
  await expectRejected(403,false);
  const a=connect();await once(a,"open");
  const b=connect();await once(b,"open");
  await expectRejected(503);
  const reply=once(a,"message");a.send(Buffer.from("test-input-secret"));
  assert.equal((await reply)[0].toString(),"test-output-secret");
  const clientClosed=once(a,"close");a.close(1000);await clientClosed;
  const backendClosed=once(b,"close");b.send(Buffer.from("backend-error"));await backendClosed;
  // Leave a third accepted socket open to prove the shutdown flush includes its close.
  const openAtStop=connect();await once(openAtStop,"open");
}finally{
  child.kill("SIGTERM");
  const [code]=await exited;
  for(const client of wss.clients) client.terminate();
  await new Promise(resolve=>tty.close(resolve));
  assert.equal(code,0,"gateway exited cleanly and flushed");
}
const file="/var/lib/osher-terminal-traffic/traffic.json";
const json=await readFile(file,"utf8");
const data=JSON.parse(json);
assert.equal((await stat(file)).mode&0o777,0o600);
assert.equal(data.active_ws,0);
const total=name=>data.buckets.reduce((sum,bin)=>sum+bin[name],0);
for(const [k,v] of Object.entries({page_loads:1,http_2xx:1,http_4xx:1,ws_attempts:4,ws_accepted:3,ws_rejected:1,
  ws_completed:3,ws_errors:1,ws_client_bytes:30,ws_terminal_bytes:18})) assert.equal(total(k),v,k);
for(const sentinel of ["test-owner-token","sensitive-query-test","test-input-secret","test-output-secret","fixture.osher.cc","owner@example.test"])
  assert(!json.includes(sentinel),sentinel+" must not be persisted");
console.log("Actual gateway: authenticated pages, statuses, WebSocket capacity, byte totals and fault; no secrets retained.");
