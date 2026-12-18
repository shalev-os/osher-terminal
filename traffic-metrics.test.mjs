import assert from "node:assert/strict";
import {test} from "node:test";
import {mkdtemp,chmod,readFile,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createTrafficMetrics,INTERVAL} from "./traffic-metrics.mjs";

test("persist bounded noncumulative counters; restart never restores active session count", async t=>{
  const dir=await mkdtemp(join(tmpdir(),"traffic-test-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  let now=INTERVAL*1000+5;
  const first=createTrafficMetrics({directory:dir,now:()=>now,active:()=>2});
  first.http(200,15,true); first.http(404,7); first.http(503,5100); first.http(0,40);
  first.upgrade("attempt"); first.upgrade("accepted");
  first.bytes("client",7); first.bytes("terminal",3); first.completed(310000,true);
  await first.stop();
  const file=join(dir,"traffic.json");
  const sample=JSON.parse(await readFile(file));
  assert.equal(sample.active_ws,2);
  const [r]=sample.buckets;
  assert.deepEqual(r.http_latency,[1,1,0,0,0,0,1]);
  assert.deepEqual(r.ws_duration,[0,0,0,0,1,0,0]);
  assert.equal(r.page_loads,1);assert.equal(r.http_aborted,1);assert.equal(r.ws_client_bytes,7);
  now+=15;
  const next=createTrafficMetrics({directory:dir,now:()=>now});
  await next.stop();
  const continued=JSON.parse(await readFile(file));
  assert.equal(continued.active_ws,0); assert.equal(continued.started_at,now);
  assert.deepEqual(continued.buckets,sample.buckets);
  const aging=createTrafficMetrics({directory:dir,now:()=>now});
  for(let i=0;i<410;i++){now+=INTERVAL;aging.http(200,7,false);}
  await aging.stop();
  const rolled=JSON.parse(await readFile(file));
  assert.equal(rolled.buckets.length,288);
  assert.equal(rolled.buckets.at(-1).start_ms-rolled.buckets[0].start_ms,287*INTERVAL);
  assert(!rolled.buckets.some(b=>b.page_loads));
});

test("malformed prior state and inaccessible sink fail open", async t=>{
  const dir=await mkdtemp(join(tmpdir(),"traffic-failure-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const file=join(dir,"traffic.json");
  await writeFile(file,"not json",{mode:0o600});
  const active=createTrafficMetrics({directory:dir});
  active.http(200,10,true);
  await active.stop();
  assert.equal(JSON.parse(await readFile(file)).buckets[0].page_loads,1);
  await chmod(dir,0o755);
  const disabled=createTrafficMetrics({directory:dir});
  disabled.http(200,10,true);
  await disabled.stop();
  assert.equal(JSON.parse(await readFile(file)).buckets[0].page_loads,1);
});
