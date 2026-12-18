import {closeSync, constants, fstatSync, lstatSync, openSync, readSync} from "node:fs";
import {open, rename, unlink} from "node:fs/promises";
import {join} from "node:path";

export const INTERVAL = 300_000;
const RETAIN = 288;
const MAX_FILE = 512 * 1024;
const SOURCE = "authenticated-terminal-gateway";
const PRODUCTION_DIR = "/var/lib/osher-terminal-traffic";
const COUNTERS = ["page_loads","http_2xx","http_3xx","http_4xx","http_5xx","http_aborted",
  "ws_attempts","ws_accepted","ws_rejected","ws_completed","ws_errors","ws_client_bytes","ws_terminal_bytes"];
const HTTP_BINS = [10,50,100,250,500,1000,Infinity];
const WS_BINS = [1000,10000,60000,300000,900000,3600000,Infinity];
const bucketTime = (stamp) => Math.floor(stamp / INTERVAL) * INTERVAL;
const validCount = (value) => Number.isSafeInteger(value) && value >= 0;
const EMPTY = Object.freeze({http(){},upgrade(){},bytes(){},completed(){},flush:async()=>{},stop:async()=>{}});
const fresh = start_ms => ({start_ms,...Object.fromEntries(COUNTERS.map(k=>[k,0])),
  http_latency:Array(7).fill(0),ws_duration:Array(7).fill(0)});
function privateDir(dir, uid) {
  const st = lstatSync(dir);
  if (!st.isDirectory() || st.uid !== uid || (st.mode & 0o077)) throw Error("Unsafe metrics directory");
}
function previous(file, uid, time) {
  let fd;
  try {
    fd = openSync(file,constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const st = fstatSync(fd);
    if (!st.isFile() || st.uid !== uid || (st.mode & 0o077) || !st.size || st.size>MAX_FILE) return [];
    const bytes = Buffer.alloc(st.size+1);
    const n = readSync(fd,bytes,0,bytes.length,0);
    if (n !== st.size) return [];
    const data = JSON.parse(bytes.subarray(0,n));
    if (data?.schema!==1 || data.source!==SOURCE || data.interval_ms!==INTERVAL ||
        !Array.isArray(data.buckets) || data.buckets.length>RETAIN) return [];
    const newest = bucketTime(time), seen = new Set(), result=[];
    for (const row of data.buckets) {
      const t=row?.start_ms;
      if (!validCount(t) || t%INTERVAL!==0 || t<newest-(RETAIN-1)*INTERVAL || t>newest || seen.has(t)) continue;
      if (!COUNTERS.every(k=>validCount(row[k])) ||
          !["http_latency","ws_duration"].every(k=>Array.isArray(row[k]) && row[k].length===7 && row[k].every(validCount))) continue;
      const out=fresh(t);
      for(const k of COUNTERS) out[k]=row[k];
      out.http_latency=row.http_latency.slice(); out.ws_duration=row.ws_duration.slice();
      result.push(out);seen.add(t);
    }
    return result;
  } catch {return [];}
  finally {if (fd!==undefined) closeSync(fd);}
}
function add(row,key,n=1) {
  if(validCount(n)) row[key]=Math.min(Number.MAX_SAFE_INTEGER,row[key]+n);
}
function observe(hist,bounds,elapsed) {
  if (!Number.isFinite(elapsed) || elapsed<0) return;
  const i=bounds.findIndex(limit=>elapsed<=limit);
  add(hist,i);
}

export function createTrafficMetrics({directory, active=()=>0, now=Date.now, uid=process.getuid(), every=30_000}={}) {
  if (!directory) return EMPTY;
  try {privateDir(directory,uid);} catch {return EMPTY;}
  const file=join(directory,"traffic.json");
  const started_at=now();
  const windows=new Map(previous(file,uid,started_at).map(row=>[row.start_ms,row]));
  let currentWrite=null;
  function keep(time) {
    const end=bucketTime(time), start=end-(RETAIN-1)*INTERVAL;
    for(const key of windows.keys()) if(key<start || key>end) windows.delete(key);
    return end;
  }
  function row() {
    const t=keep(now());
    if (!windows.has(t)) windows.set(t,fresh(t));
    return windows.get(t);
  }
  async function write() {
    let tmp, fd;
    try {
      privateDir(directory,uid);
      const generated_at=now();keep(generated_at);
      const counts=[...windows.values()].sort((a,b)=>a.start_ms-b.start_ms);
      const gauge=active();
      const data=JSON.stringify({schema:1,source:SOURCE,interval_ms:INTERVAL,generated_at,started_at,
        active_ws:validCount(gauge) && gauge<=2 ? gauge : 0,buckets:counts})+"\n";
      if (Buffer.byteLength(data)>MAX_FILE) return;
      tmp=join(directory,".traffic-next");
      await unlink(tmp).catch(error=>{if(error.code!=="ENOENT") throw error;});
      fd=await open(tmp,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
      await fd.writeFile(data);
      await fd.close();fd=undefined;
      await rename(tmp,file);
      tmp=undefined;
    } catch {
      // A disk, ownership, or permission issue must never affect the terminal.
    } finally {
      if(fd) await fd.close().catch(()=>{});
      if(tmp) await unlink(tmp).catch(()=>{});
    }
  }
  function flush() {
    if(currentWrite) return currentWrite;
    currentWrite=write().finally(()=>{currentWrite=null;});
    return currentWrite;
  }
  const timer=setInterval(()=>void flush(),every);
  timer.unref();
  void flush();
  return Object.freeze({
    http(code,elapsed,loaded=false) {
      const bucket=row();
      const kind=Math.floor(code/100);
      if(kind<2 || kind>5 || !Number.isFinite(kind)) return add(bucket,"http_aborted");
      add(bucket,"http_"+kind+"xx");
      if(loaded && kind===2) add(bucket,"page_loads");
      observe(bucket.http_latency,HTTP_BINS,elapsed);
    },
    upgrade(result) {
      const key=result==="attempt" ? "ws_attempts" : result==="accepted" ? "ws_accepted" :
        result==="rejected" ? "ws_rejected" : null;
      if(key) add(row(),key);
    },
    bytes(direction,length) {
      if(direction==="client") add(row(),"ws_client_bytes",length);
      if(direction==="terminal") add(row(),"ws_terminal_bytes",length);
    },
    completed(elapsed,fault) {
      const bucket=row();
      add(bucket,"ws_completed");
      if(fault) add(bucket,"ws_errors");
      observe(bucket.ws_duration,WS_BINS,elapsed);
    },
    flush,
    async stop(){
      clearInterval(timer);
      if(currentWrite) await currentWrite;
      await flush();
    }
  });
}
export function configuredTrafficMetrics(active) {
  return createTrafficMetrics({directory:process.env.OSHER_TERMINAL_METRICS_DIR===PRODUCTION_DIR ? PRODUCTION_DIR : undefined,active});
}
