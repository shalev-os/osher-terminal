import assert from 'node:assert/strict';
import {resilientConnection,setupWorkspaceTabs,validateWorkspaceSnapshot,terminalKeyBytes,createConnectionDiagnostics,safeDiagnosticsText,createOrderedRenderer,normalizeQuickKeys,quickKeyIds,normalizeWorkspaceLabel,boundedWorkspaceRequest,createGeometrySync,serializeTerminalPreferences,parseTerminalPreferences,compareTerminalPreferences,normalizeLocalSearch,terminalConnectionGuidance} from './public/connection.mjs';
let clock=0, visible=true, online=true, serial=0, restores=0;
const queue=new Map(), wires=[], statuses=[];
const c=resilientConnection({
 connect(cb) {
   const wire={readyState:0,close(){this.readyState=3;cb.closed(1000);},success(){this.readyState=1;cb.opened();},output(){return cb.received();},drop(code){this.readyState=3;cb.closed(code);}};
   wires.push(wire);return wire;
 },
 visible:()=>visible,online:()=>online,now:()=>clock,set(cb,ms){queue.set(++serial,{cb,ms});return serial;},clear:id=>queue.delete(id),
 status(...args){statuses.push(args);},restored(){restores++},stopped(){},
});
function next(ms) {
  assert.equal(queue.size,1);
  const [[id, timer]] = queue;
  assert.equal(timer.ms,ms);
  queue.delete(id);
  timer.cb();
}
function pending(wire) {
  wire.success();
  assert.deepEqual(statuses.at(-1),["Opening terminal…",false]);
  assert.equal(c.socket,undefined);
}
function live(wire) {
  assert.equal(wire.output(),true);
  assert.deepEqual(statuses.at(-1),["Connected",true]);
  assert.equal(c.socket,wire);
  assert.equal(queue.size,0);
}
c.start();pending(wires[0]);assert.equal(restores,1);live(wires[0]);
visible=false;c.background();wires[0].drop(1006);assert.equal(queue.size,0);
clock=15000;visible=true;c.foreground();assert.equal(wires.length,2);pending(wires[1]);assert.equal(restores,2);live(wires[1]);
visible=false;c.background();clock+=13000;visible=true;c.foreground();assert.equal(wires.length,3);assert.equal(wires[1].output(),false);
pending(wires[2]);assert.equal(restores,3);live(wires[2]);
wires[2].drop(1008);c.foreground();assert.equal(wires.length,3);assert.equal(queue.size,0);
assert.deepEqual(statuses.at(-1),["Reload to sign in",false,true]);
c.manual();assert.equal(wires.length,4);pending(wires[3]);live(wires[3]);
online=false;c.offline();assert.equal(c.socket,undefined);assert.equal(queue.size,0);
online=true;c.online();assert.equal(wires.length,5);
wires[4].drop(1006);next(350);
pending(wires[5]);next(8000);assert.equal(wires[5].output(),false);
next(900);wires[6].drop(1006);
assert.deepEqual(statuses.at(-1),["Reload to reconnect",false,true]);
assert.equal(queue.size,0);
online=false;c.offline();online=true;c.online();
assert.deepEqual(statuses.at(-1),["Reload to reconnect",false,true]);
assert.equal(wires.length,7);
c.manual();pending(wires[7]);live(wires[7]);
wires[7].drop(1006);next(350);pending(wires[8]);live(wires[8]);
c.stop();assert.equal(queue.size,0);assert.equal(c.socket,undefined);
console.log('Transport vs shell readiness, watchdog, bounded Access reload, foreground resume, and offline recovery passed.');

import { mountKeyboard, bindKeyRepeat } from "./public/connection.mjs";
class Element {
  children = [];
  dataset = {};
  style = {setProperty(){}};
  classList = {add(){}};
  attributes = {};
  listeners = {};
  append(...nodes) { this.children.push(...nodes); }
  prepend(...nodes) { this.children.unshift(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  get childElementCount() { return this.children.length; }
  setAttribute(key, value) { this.attributes[key] = value; }
  addEventListener(type, callback) { this.listeners[type] = callback; }
  matches() { return false; }
  click() { this.listeners.click(); }
}
const oldDocument = globalThis.document;
globalThis.document = {createElement: () => new Element(), createElementNS: () => new Element(), addEventListener() {}};
try {
  const root = new Element();
  const input = [];
  mountKeyboard(root, key => input.push(key)).setReady(true);
  const [back,,mobile] = root.children;
  const [arrows,letters,hebrew,numbers] = mobile.children;
  assert.equal(arrows.className,"mobile-navigation");
  const pressArrows = () => arrows.children[0].children.forEach(button => button.click());
  const expected = ["\x1b[D","\x1b[A","\x1b[B","\x1b[C"];
  pressArrows();
  assert.deepEqual(input.splice(0), expected);
  letters.children[3].children[1].click();
  assert.equal(root.dataset.layer,"numbers");
  const symbols = numbers.children[1].children;
  assert.equal(symbols.map(button => button.children[0].textContent).join(""), '-/:;()$&@"');
  symbols.forEach(button => button.click());
  assert.equal(input.splice(0).join(""), '-/:;()$&@"');
  pressArrows();
  assert.deepEqual(input.splice(0), expected);
  numbers.children[3].children[2].click();
  assert.equal(root.dataset.layer,"console");
  back.click();
  assert.equal(root.dataset.layer,"letters");
  letters.children[3].children[0].click();
  assert.equal(root.dataset.language,"he");
  const hebrewRow = hebrew.children[1].children;
  assert.equal(hebrewRow.map(button=>button.children[0].textContent).join(""),"שדגכעיחלךף");
  hebrewRow[0].click();
  assert.equal(input.pop(),"ש");
  hebrew.children[3].children[0].click();
  assert.equal(root.dataset.language,"en");
} finally {
  if (oldDocument === undefined) delete globalThis.document;
  else globalThis.document = oldDocument;
}
console.log("Phone keyboard symbols and arrows passed.");

{
  const button = new Element();
  button.getClientRects = () => [1];
  button.disabled = false;
  const queue = new Map();
  let seq = 0, deletes = 0;
  let enabled = true, speed = "standard";
  const repeat = bindKeyRepeat(button,() => deletes++,{
    enabled: () => enabled,
    speed: () => speed,
    schedule(fn,ms) { queue.set(++seq,{fn,ms}); return seq; },
    cancel(id) { queue.delete(id); },
  });
  const runNext = (delay) => {
    const [id,task] = queue.entries().next().value;
    queue.delete(id);
    assert.equal(task.ms,delay);
    task.fn();
  };
  const finger = {button:0,isPrimary:true,pointerId:5};
  button.listeners.pointerdown(finger);
  button.listeners.pointerup(finger);
  assert.equal(queue.size,0);
  assert.equal(repeat.skipClick({detail:1}),false);
  button.listeners.pointerdown(finger);
  runNext(380);
  runNext(72);
  assert.equal(deletes,2);
  button.listeners.pointerup(finger);
  assert.equal(queue.size,0);
  assert.equal(repeat.skipClick({detail:1}),true);
  assert.equal(repeat.skipClick({detail:0}),false);
  for (const [preset,delay] of [["slow",110],["fast",45],["toString",72]]) {
    speed = preset;
    button.listeners.pointerdown(finger);
    runNext(380);
    runNext(delay);
    button.listeners.pointercancel(finger);
    assert.equal(queue.size,0);
  }
  button.listeners.pointerdown(finger);
  button.listeners.pointercancel(finger);
  assert.equal(queue.size,0);
  button.listeners.pointerdown(finger);
  repeat.stop();
  enabled = false;
  button.listeners.pointerdown(finger);
  assert.equal(repeat.skipClick({detail:1}),false);

  assert.equal(queue.size,0);
  console.log("Backspace tap, hold and cancellation passed.");
}

{
  // Exercise the compact strip without a browser or authentication fixture.
  const create = (tagName) => ({
    tagName, dataset:{}, attrs:{}, children:[], listeners:{}, hidden:true, textContent:"",
    setAttribute(name,value){this.attrs[name]=value;},
    addEventListener(name,listener){this.listeners[name]=listener;},
    replaceChildren(...children){this.children=children;},
    focus(){this.focused=true;},scrollIntoView(){this.revealed=(this.revealed||0)+1;}
  });
  const strip=create(), live=create(), list=create(), add=create(), refresh=create(), status=create();
  const listeners=[];
  live.dataset.ready="true";
  strip.querySelector=selector=>({
    "[data-workspace-list]":list,"[data-workspace-add]":add,"[data-workspace-refresh]":refresh,"[data-workspace-status]":status
  })[selector];
  const target={hidden:false,activeElement:null,
    getElementById:id=>({"workspace-tabs":strip,state:live})[id],
    createElement:create,addEventListener:()=>{}
  };
  const requests=[];
  let timer;
  class Observer { constructor(cb){listeners.push(cb);} observe(){} }
  let approved = false, closePrompt;
  const tabController=setupWorkspaceTabs(target,{
    confirmClose: text => { closePrompt=text; return approved; },
    Observer,repeat:cb=>{timer=cb;},
    request:(url,opts)=>new Promise(resolve=>requests.push({url,opts,resolve}))
  });
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  const tabs=[{id:"@1",index:0,active:true},{id:"@2",index:1,active:false}];
  const ok=({limited=false,next=tabs}={})=>({ok:true,json:async()=>({tabs:next,atLimit:limited})});
  requests[0].resolve(ok()); await tick();
  assert.equal(strip.hidden,false);
  assert.deepEqual(list.children.map(b=>b.children[0].textContent),["Tab 1","Tab 2"]);
  assert.equal(list.children[0].children[0].attrs["aria-pressed"],"true");
  assert.equal(list.children[0].children[0].revealed,1);
  for (const pill of list.children) {
    assert.equal(pill.tagName,"span");
    assert.equal(pill.className,"workspace-tab");
    assert.deepEqual(pill.children.map(button=>[button.tagName,button.type]),[["button","button"],["button","button"]]);
    assert.ok(pill.children.every(button=>button.children.length===0),"no nested interactive elements");
    assert.equal(pill.listeners.click,undefined,"pill must not intercept close clicks");
  }
  assert.equal(add.attrs["aria-disabled"],"false");
  const oldLabelTarget=tabController.labelSnapshot();
  assert.equal(oldLabelTarget.id,"@1");
  assert.equal(tabController.setActiveLabel(oldLabelTarget,"Build"),true);
  assert.equal(list.children[0].children[0].textContent,"Build");
  assert.equal(list.children[0].children[0].attrs["aria-label"],"Tab 1: Build");
  assert.equal(requests.length,1,"local label never produces network mutation");
  assert.equal(tabController.setActiveLabel({...oldLabelTarget,id:"@2"},"Nope"),false);
  assert.equal(tabController.setActiveLabel(oldLabelTarget,""),true);
  timer(); assert.equal(requests.length,2);
  add.listeners.click(); add.listeners.click();
  assert.equal(requests.length,2,"don't race a GET or double-fire a queued action");
  assert.equal(add.attrs["aria-disabled"],"true");
  requests[1].resolve(ok()); await tick();
  assert.equal(list.children[0].children[0].revealed,1,"unchanged active tab does not scroll each poll");
  assert.equal(requests[2].url,"/workspace-tabs/new");
  assert.equal(requests[2].opts.method,"POST");
  assert.equal(requests[2].opts.referrerPolicy,"origin");
  assert.equal(requests[0].opts.referrerPolicy,"no-referrer");
  assert.equal(requests[2].opts.mode,"same-origin");
  assert.equal(requests[2].opts.redirect,"error");
  assert.equal(requests[2].opts.headers["X-Osher-Workspace"],"1");
  requests[2].resolve({ok:false,status:503}); await tick();
  assert.equal(status.hidden,false);
  assert.match(status.textContent,/result uncertain/);
  assert.equal(add.attrs["aria-disabled"],"true");
  assert.equal(requests[3].opts.method,"GET","refresh instead of replaying ambiguous mutation");
  requests[3].resolve(ok());await tick();
  assert.equal(add.attrs["aria-disabled"],"false");
  list.children[0].children[0].listeners.click();
  assert.equal(requests.length,4,"selecting the current tab is a no-op");
  list.children[0].children[0].listeners.keydown({key:"ArrowRight",preventDefault(){}});
  assert.equal(list.children[1].children[0].focused,true);
  assert.equal(requests.length,4,"keyboard navigation changes focus, not workspace");
  list.children[1].children[0].listeners.keydown({key:"Home",preventDefault(){}});
  assert.equal(list.children[0].children[0].focused,true);
  list.children[0].children[0].listeners.keydown({key:"End",preventDefault(){}});
  assert.equal(list.children[1].children[0].focused,true);
  list.children[1].children[0].listeners.click();
  assert.equal(requests[4].url,"/workspace-tabs/select");
  assert.equal(requests[4].opts.headers["X-Osher-Window"],"@2");
  requests[4].resolve(ok({limited:true,next:[{...tabs[0],active:false},{...tabs[1],active:true}]})); await tick();
  assert.equal(list.children[1].children[0].attrs["aria-pressed"],"true");
  assert.equal(list.children[1].children[0].attrs["aria-current"],"true");
  assert.equal(add.attrs["aria-disabled"],"true");
  assert.equal(status.hidden,true);
  add.listeners.click();
  assert.equal(status.textContent,"Tab limit reached.");
  assert.equal(requests.length,5);
  // Close the inactive tab directly; the close control must never select it.
  const close = list.children[0].children[1];
  assert.equal(close.hidden,false);
  assert.equal(close.attrs["aria-label"],"Close Tab 1");
  close.listeners.click();
  assert.match(closePrompt,/Any jobs running in this tab will be terminated/);
  assert.equal(requests.length,5,"cancelled confirmation sends no request");
  approved=true;
  target.activeElement=close;
  close.listeners.click();
  assert.equal(requests[5].url,"/workspace-tabs/close");
  assert.equal(requests[5].opts.referrerPolicy,"origin");
  assert.equal(requests[5].opts.headers["X-Osher-Window"],"@1");
  assert.equal(requests[5].opts.body,undefined);
  requests[5].resolve(ok({next:[{...tabs[1],active:true}]})); await tick();
  assert.equal(list.children[0].children[0].focused,true);
  assert.equal(list.children[0].children[1].hidden,true);
  list.children[0].children[1].listeners.click();
  assert.equal(requests.length,6,"last tab cannot be closed by the UI");
  // Queued intent may not cross a disconnect. Stale poll data is discarded.
  timer();assert.equal(requests.length,7);
  add.listeners.click();
  live.dataset.ready="false";listeners[0]();
  live.dataset.ready="true";listeners[0]();
  requests[6].resolve(ok());await tick();
  assert.equal(requests.length,8);
  assert.equal(requests[7].opts.method,"GET");
  assert.equal(add.attrs["aria-disabled"],"true");
  requests[7].resolve(ok({next:[tabs[0]]}));await tick();
  assert.equal(list.children.length,1,"late pre-disconnect list not installed");
  assert.equal(tabController.setActiveLabel(oldLabelTarget,"Stale"),false,"IDs can be reused after reconnect; old epoch never applies");
  assert.equal(add.attrs["aria-disabled"],"false");
  // Revalidate against a concurrent read before queued new-window mutation.
  timer();add.listeners.click();requests[8].resolve(ok({limited:true,next:[tabs[0]]}));await tick();
  assert.equal(requests.length,9,"no queued new-tab action after fresh limit reached");
  timer();requests[9].resolve({ok:false,status:503});await tick();
  assert.equal(strip.dataset.fresh,"false");
  assert.equal(add.attrs["aria-disabled"],"true");
  assert.equal(list.children[0].children[0].attrs["aria-disabled"],"true");
  assert.equal(refresh.hidden,false);refresh.listeners.click();assert.equal(requests[10].opts.method,"GET");requests[10].resolve(ok({next:[tabs[0]]}));await tick();
  assert.equal(refresh.hidden,true);
  assert.equal(strip.dataset.fresh,"true");
  assert.equal(add.attrs["aria-disabled"],"false");
  const currentTarget=tabController.labelSnapshot();
  assert.equal(tabController.setActiveLabel(currentTarget,"Local"),true);
  add.listeners.click();
  assert.equal(requests[11].opts.method,"POST");
  live.dataset.ready="false";listeners[0]();live.dataset.ready="true";listeners[0]();
  requests[11].resolve(ok({next:[tabs[0],tabs[1]]}));await tick();
  assert.equal(requests[12].opts.method,"GET","stale POST cannot replace new connection state or be replayed");
  assert.equal(list.children.length,1);
  requests[12].resolve(ok({next:[tabs[0]]}));await tick();
  assert.equal(tabController.labelSnapshot().label,"");
  assert.equal(tabController.setActiveLabel(currentTarget,"Stale"),false);
  timer();requests[13].resolve({ok:false,status:403});await tick();
  assert.equal(strip.dataset.fresh,"false");assert.equal(refresh.hidden,true);
  assert.match(status.textContent,/access denied/);
  timer();assert.equal(requests.length,14,"authorization denial stops automatic workspace polling");
  live.dataset.ready="false";listeners[0]();live.dataset.ready="true";listeners[0]();
  requests[14].resolve(ok({next:[tabs[0]]}));await tick();
  assert.equal(strip.dataset.fresh,"true");assert.equal(status.hidden,true);
  // A disappearing previously verified endpoint must not authorize fallback.
  timer();requests[15].resolve({ok:false,status:404});await tick();
  assert.equal(tabController.pasteScope(),null);
  assert.equal(strip.hidden,false);assert.equal(refresh.hidden,false);
  assert.equal(add.attrs["aria-disabled"],"true");
  assert.match(status.textContent,/refreshing/);
  refresh.listeners.click();assert.equal(requests[16].opts.method,"GET");
  requests[16].resolve(ok({next:[tabs[0]]}));await tick();
  assert.notEqual(tabController.pasteScope(),null);
  // Previously established workspace capability persists across transport epochs.
  live.dataset.ready="false";listeners[0]();live.dataset.ready="true";
  assert.equal(tabController.pasteScope(),null,"old epoch is unavailable before observer runs");
  listeners[0]();requests[17].resolve({ok:false,status:404});await tick();
  assert.equal(tabController.pasteScope(),null);assert.equal(refresh.hidden,false);
  console.log("Workspace validation, local labels, explicit stale refresh, authorization stop, ambiguous mutations, absent-endpoint downgrade prevention and disconnect races passed.");

  // Initial absent endpoint is a legitimate single-session compatibility mode.
  const singleStrip=create(), singleState=create(), singleList=create(), singleAdd=create(), singleRefresh=create(), singleStatus=create();
  singleState.dataset.ready="true";
  singleStrip.querySelector=selector=>({"[data-workspace-list]":singleList,"[data-workspace-add]":singleAdd,"[data-workspace-refresh]":singleRefresh,"[data-workspace-status]":singleStatus})[selector];
  const singleRequests=[];let singleObserve,singleTimer;
  const single=setupWorkspaceTabs({hidden:false,activeElement:null,getElementById:id=>({"workspace-tabs":singleStrip,state:singleState})[id],createElement:create,addEventListener(){}},{
    Observer:class{constructor(cb){singleObserve=cb;}observe(){}},repeat:cb=>{singleTimer=cb;},request:(url,opts)=>new Promise(resolve=>singleRequests.push({url,opts,resolve}))
  });
  singleRequests[0].resolve({ok:false,status:404});await tick();
  assert.match(single.pasteScope(),/^single:/);assert.equal(singleStrip.hidden,true);
  singleTimer();assert.equal(singleRequests.length,1,"no repeated polling in genuine single-session mode");
  singleState.dataset.ready="false";singleObserve();singleState.dataset.ready="true";
  assert.equal(single.pasteScope(),null,"reconnect cannot reuse fallback before observer");
  singleObserve();assert.equal(singleRequests.length,2,"new transport re-probes workspace endpoint");
  assert.equal(single.pasteScope(),null);
  singleRequests[1].resolve(ok());await tick();
  assert.equal(singleStrip.hidden,false);assert.notEqual(single.pasteScope(),null);assert(!single.pasteScope().startsWith("single:"));
  console.log("Single-session compatibility re-probes on reconnect without replay or stale input authorization.");
}

{
  // A socket may close while sending the initial geometry. Treat that as a
  // failed handshake, not an uncaught event-handler exception.
  let serial = 0, isOnline = false, initThrows = true;
  const timers = new Map(), wires = [], state = [];
  const controller = resilientConnection({
    connect(cb) {
      const wire = {readyState:0, close(){this.readyState=3;cb.closed(1000);},
        open(){this.readyState=1;cb.opened();}, data(){return cb.received();},
        drop(code){this.readyState=3;cb.closed(code);}};
      wires.push(wire);
      return wire;
    },
    visible:()=>true,online:()=>isOnline,
    set(fn,ms){timers.set(++serial,{fn,ms});return serial;},
    clear(id){timers.delete(id);}, status(...args){state.push(args);},
    restored(){if(initThrows) throw new Error("socket closed");}, stopped(){},
  });
  controller.start();
  assert.deepEqual(state.at(-1),["Offline",false]);
  assert.equal(wires.length,0);
  isOnline=true;controller.online();wires[0].open();
  assert.deepEqual(state.at(-1),["Reconnecting…",false]);
  assert.equal(wires[0].data(),false);
  assert.equal(timers.size,1);
  const [id,retry]=timers.entries().next().value;
  assert.equal(retry.ms,350);
  timers.delete(id);initThrows=false;retry.fn();
  wires[1].open();assert.equal(wires[1].data(),true);
  wires[1].drop(1006);
  const count=state.length;
  wires[1].drop(1006); // Ignore a duplicate stale event.
  assert.equal(state.length,count);
  assert.equal(timers.size,1);
  controller.stop();
  assert.equal(timers.size,0);
  console.log("Initial offline state, handshake-close race and duplicate events passed.");
}

{
  const old = globalThis.document;
  const listeners={};
  globalThis.document={createElement:()=>new Element(),createElementNS:()=>new Element(),
    addEventListener(name,cb){listeners[name]=cb;},hidden:false};
  try {
    const root = new Element(), bytes=[];
    const keyboard=mountKeyboard(root,key=>bytes.push(key));
    keyboard.setReady(true);
    const desktop=root.children[1], bottom=desktop.children[5];
    const ctrl=bottom.children[1];
    const c=desktop.children[4].children[3];
    ctrl.click();assert.equal(ctrl.attributes["aria-pressed"],"true");
    globalThis.document.hidden=true;listeners.visibilitychange();
    assert.equal(ctrl.attributes["aria-pressed"],"false");
    globalThis.document.hidden=false;
    ctrl.click();keyboard.setReady(false);keyboard.setReady(true);
    assert.equal(ctrl.attributes["aria-pressed"],"false");
    c.click();assert.equal(bytes.pop(),"c");
    ctrl.click();keyboard.clearTransient();
    assert.equal(ctrl.attributes["aria-pressed"],"false");
    c.click();assert.equal(bytes.pop(),"c");
    console.log("Transient keyboard modifiers clear on background, disconnect and hide.");
  } finally { if(old===undefined)delete globalThis.document;else globalThis.document=old; }
}


{
  const a={id:"@8",index:8,active:true},b={id:"@2",index:2,active:false};
  assert.deepEqual(validateWorkspaceSnapshot({tabs:[a,b],atLimit:false}).tabs,[b,a]);
  for(const bad of [null,{}, {tabs:[],atLimit:false}, {tabs:[a,a],atLimit:false},
    {tabs:[a,{...b,index:8}],atLimit:false}, {tabs:[a,{...b,active:true}],atLimit:false},
    {tabs:[b],atLimit:false}, {tabs:[{...a,active:1}],atLimit:false},
    {tabs:[{...a,id:"bad"}],atLimit:false},{tabs:[a],atLimit:"false"},
    {tabs:Array.from({length:65},(_,i)=>({id:"@"+i,index:i,active:i===0})),atLimit:true},
    {tabs:[{...a,index:-1}],atLimit:false},
  ])assert.throws(()=>validateWorkspaceSnapshot(bad));
  console.log("Atomic workspace schema and ordering passed.");
}


{
  const old=globalThis.document;const letters=[];
  globalThis.document={createElement:()=>new Element(),createElementNS:()=>new Element(),addEventListener(){}};
  try{
    const root=new Element();let application=false;
    const keyboard=mountKeyboard(root,data=>letters.push(data),{applicationCursor:()=>application});
    const nav=root.children[2].children[0];
    keyboard.setReady(true);
    nav.children[1].children.forEach(button=>button.click());
    assert.deepEqual(letters.splice(0),["\x1b","\t","\x03","\x0c","\x1b[3~"]);
    application=true;nav.children[0].children[1].click();assert.equal(letters.pop(),"\x1bOA");
    keyboard.setReady(false);nav.children[0].children[1].click();assert.deepEqual(letters,[]);
    keyboard.setQuickKeys(["delete","interrupt","tab"],["escape","clear-screen"]);
    assert.deepEqual(nav.children[1].children.map(x=>x.dataset.quickKey),["delete","interrupt","tab"]);
    keyboard.setReady(true);nav.children[1].children[0].click();assert.equal(letters.pop(),"\x1b[3~");
    keyboard.setQuickKeys([],quickKeyIds);assert.equal(nav.children[1].hidden,true);assert.equal(nav.children[1].children.length,0);
    keyboard.setQuickKeys([],[]);assert.equal(nav.children[1].hidden,false);assert.equal(nav.children[1].children.length,5);
    assert.equal(terminalKeyBytes({bytes:"\x1b[A"}, {shift:false,alt:false,ctrl:true},true),"\x1b[1;5A");
    console.log("Mobile quick keys, application-cursor mode and offline key gating passed.");
  }finally{if(old===undefined)delete globalThis.document;else globalThis.document=old;}
}

{
  let now=1000;
  const tracker=createConnectionDiagnostics(()=>now);
  tracker.record("Connecting…",false);tracker.record("Connecting…",false);
  now=2000;tracker.record("Connected",true);tracker.output();
  now=7500;assert.equal(tracker.snapshot().connectedSeconds,5);
  assert.equal(tracker.snapshot().lastOutputSeconds,5);assert.equal(tracker.snapshot().firstOutputDelay,1000);
  tracker.output();assert.equal(tracker.snapshot().lastOutputSeconds,0);
  tracker.record("Reconnecting…",false);
  now=8000;tracker.record("Connecting…",false);
  const snapshot=tracker.snapshot();
  assert.equal(snapshot.attempts,2);assert.equal(snapshot.interruptions,1);assert.equal(snapshot.connectedSeconds,null);assert.equal(snapshot.lastOutputSeconds,null);assert.equal(snapshot.firstOutputDelay,null);
  const output=safeDiagnosticsText(snapshot,{online:true,rows:24,columns:80,theme:"dark",tabsFresh:false});
  assert.match(output,/Geometry: 80 × 24/);assert.match(output,/Workspace list: Not verified/);
  assert(!/token|secret|http|username|command output/i.test(output));
  console.log("Local diagnostic transition counters and redacted field allowlist passed.");
}


{
  let seq=0,visible=true,online=true,clock=0;
  const wires=[],status=[],timers=new Map();
  const connection=resilientConnection({
    connect(cb){const socket={readyState:0,close(){this.readyState=3;cb.closed(1000);},
      opened(){this.readyState=1;cb.opened();},received(){return cb.received();}};
      wires.push(socket);return socket;},
    visible:()=>visible,online:()=>online,now:()=>clock,
    set(cb,ms){timers.set(++seq,{cb,ms});return seq;},clear:id=>timers.delete(id),
    status(...args){status.push(args);},restored(){},stopped(){},
  });
  connection.start();assert.equal(wires.length,1);
  visible=false;connection.background();
  assert.equal(status.at(-1)[0],"Paused while hidden");
  assert.equal(timers.size,0);assert.equal(wires[0].readyState,3);
  assert.equal(wires[0].received(),false);
  clock=200;visible=true;connection.foreground();
  assert.equal(wires.length,2);wires[1].opened();wires[1].received();
  visible=false;connection.background();assert.equal(wires[1].readyState,1);
  clock=300;visible=true;connection.foreground();assert.equal(wires.length,2);
  online=false;connection.manual();assert.equal(status.at(-1)[0],"Offline");
  assert.equal(wires.length,2);assert.equal(timers.size,0);
  connection.stop();
  console.log("Background handshake cancellation preserves established shell; offline manual reconnect reports Offline.");
}


{
  const writes=[],callbacks=[],transitions=[];
  const renderer=createOrderedRenderer({maxBytes:8,maxFrames:2,
    write:(frame,done)=>{writes.push([...frame]);callbacks.push(done);},reset:()=>transitions.push("reset"),overflow:()=>transitions.push("overflow")});
  renderer.start();
  assert(renderer.enqueue(Uint8Array.of(1,2)));
  assert(renderer.enqueue(Uint8Array.of(3)));
  assert.deepEqual(writes,[[1,2]]);
  callbacks.shift()();await Promise.resolve();
  assert.deepEqual(writes,[[1,2],[3]]);
  // A new session must reset only after an in-flight old write, and queued old
  // frames must not reach the new session.
  renderer.enqueue(Uint8Array.of(4));
  renderer.stop();renderer.start();
  renderer.enqueue(Uint8Array.of(5));
  assert.deepEqual(writes,[[1,2],[3]]);
  callbacks.shift()();await Promise.resolve();
  assert.deepEqual(writes,[[1,2],[3],[5]]);
  assert.deepEqual(transitions,["reset","reset"]);
  assert(renderer.enqueue(Uint8Array.of(6,7,8,9,10,11,12)));
  assert.equal(renderer.stats.pendingBytes,8);
  assert.equal(renderer.enqueue(Uint8Array.of(13)),false);
  assert.equal(renderer.stats.failed,true);
  assert.equal(renderer.stats.queuedFrames,0);
  assert.equal(renderer.enqueue(Uint8Array.of(14)),false);
  callbacks.shift()();await Promise.resolve();
  assert.deepEqual(writes,[[1,2],[3],[5]]);
  assert.deepEqual(transitions,["reset","reset","overflow"]);
  renderer.start();renderer.enqueue(Uint8Array.of(15));
  assert.deepEqual(writes,[[1,2],[3],[5],[15]]);
  callbacks.shift()();await Promise.resolve();
  assert.equal(renderer.stats.pendingBytes,0);
  console.log("Ordered renderer, reset after old write, overflow fail-closed and manual recovery passed.");
}

{
  // Synthetic flood: bound frame overhead independently of byte count.
  let done,overflowCount=0,frames=0;
  const renderer=createOrderedRenderer({maxBytes:4*1024*1024,maxFrames:256,
    write(_frame,callback){frames++;done=callback;},reset(){},overflow(){overflowCount++;}});
  renderer.start();
  for(let n=0;n<10000;n++)renderer.enqueue(Uint8Array.of(n%256));
  assert.equal(frames,1);assert.equal(overflowCount,1);
  assert(renderer.stats.pendingBytes<=4*1024*1024);
  assert.equal(renderer.stats.queuedFrames,0);
  done();await Promise.resolve();assert.equal(renderer.stats.pendingBytes,0);
  console.log("Synthetic 10,000-frame flood: one in-flight write, capped queue, one overload stop.");
}

{
  const retry=[],wires=[],tasks=new Map();let seq=0,visible=true;
  const c=resilientConnection({
    connect(cb){const wire={readyState:0,close(){this.readyState=3;cb.closed(1000);},drop(code){this.readyState=3;cb.closed(code);}};wires.push(wire);return wire;},
    visible:()=>visible,online:()=>true,
    status(){},restored(){},stopped(){},onRetry:delay=>retry.push(delay),
    set(fn,ms){tasks.set(++seq,{fn,ms});return seq;},clear:id=>tasks.delete(id)
  });
  c.start();wires[0].drop(1006);
  assert.equal(retry.at(-1),350);
  c.foreground();c.foreground();assert.equal(wires.length,1,"duplicate foreground may not skip backoff");
  visible=false;c.background();assert.equal(retry.at(-1),null);assert.equal(tasks.size,0);
  visible=true;c.foreground();assert.equal(wires.length,2);
  wires[1].drop(1008);assert.equal(retry.at(-1),null);
  assert.equal(tasks.size,0,"Access stop never starts countdown");
  c.stop();
  console.log("Retry countdown follows controller schedule, clears background, and never bypasses Access stop.");
}


{
  assert.deepEqual(normalizeQuickKeys(["interrupt","rm -rf /","interrupt","escape"],["tab","unknown","tab"]),{
    order:["interrupt","escape","tab","clear-screen","delete"],hidden:["tab"]});
  assert.deepEqual(normalizeQuickKeys(null,"interrupt"),{order:[...quickKeyIds],hidden:[]});
  assert.equal(normalizeWorkspaceLabel("  עבודה  "),"עבודה");
  assert.equal(normalizeWorkspaceLabel("x".repeat(25)),null);
  assert.equal(normalizeWorkspaceLabel("a\u202eb"),null);
  assert.equal(normalizeWorkspaceLabel("a\n b"),null);
  assert.equal(normalizeWorkspaceLabel("<plain text>"),"<plain text>");
  console.log("Quick-key settings allowlist, visibility/order and plain local label validation passed.");
}


{
  const oldDoc=globalThis.document,oldWindow=globalThis.window;
  const listeners={};
  globalThis.document={createElement:()=>new Element(),createElementNS:()=>new Element(),addEventListener(){}};
  globalThis.window={addEventListener(name,fn){listeners[name]=fn;}};
  try{
    const root=new Element(),keyboard=mountKeyboard(root,()=>{});keyboard.setReady(true);
    const ctrl=root.children[1].children[5].children[1];
    ctrl.click();assert.equal(ctrl.attributes["aria-pressed"],"true");
    listeners.blur();assert.equal(ctrl.attributes["aria-pressed"],"false");
  }finally{
    if(oldDoc===undefined)delete globalThis.document;else globalThis.document=oldDoc;
    if(oldWindow===undefined)delete globalThis.window;else globalThis.window=oldWindow;
  }
  console.log("Window blur clears transient keyboard modifiers.");
}
{
  let socket;
  const c=resilientConnection({connect(cb){socket={readyState:0,close(){throw Error("simulated close race");}};return socket;},
    visible:()=>true,online:()=>true,status(){},restored(){},stopped(){}});
  c.start();assert.doesNotThrow(()=>c.stop());assert.equal(c.socket,undefined);
  console.log("Client socket close exception does not break stop.");
}

{
  let clock=1000,visible=true;const wires=[];
  const c=resilientConnection({connect(cb){const wire={readyState:0,open(){this.readyState=1;cb.opened();},
    data(){return cb.received();},close(){this.readyState=3;cb.closed(1000);}};wires.push(wire);return wire;},
    visible:()=>visible,online:()=>true,now:()=>clock,status(){},restored(){},stopped(){}});
  c.start();wires[0].open();wires[0].data();visible=false;c.background();
  clock=10;visible=true;c.foreground();assert.equal(wires.length,1);assert.equal(c.socket,wires[0]);
  c.stop();console.log("Backward wall-clock change during suspend preserves established session.");
}

{
  // The deadline covers both fetch and response-body parsing, even without
  // AbortSignal.timeout or an AbortController on older browser runtimes.
  let timer,cleared=0;
  const manual={timeoutMs:12,makeController:()=>null,schedule(fn,ms){assert.equal(ms,12);timer=fn;return 1;},cancel(){cleared++;}};
  let requestCount=0;
  const pending=boundedWorkspaceRequest(()=>{requestCount++;return new Promise(()=>{});},"/workspace-tabs",{method:"GET"},manual);
  timer();await assert.rejects(pending,/timed out/);
  const body=boundedWorkspaceRequest(async()=>({ok:true,json:()=>new Promise(()=>{})}),"/workspace-tabs",{method:"GET"},manual);
  timer();await assert.rejects(body,/timed out/);
  const done=await boundedWorkspaceRequest(async()=>({ok:true,json:async()=>({tabs:[]})}),"/workspace-tabs",{method:"GET"},manual);
  assert.deepEqual(done.payload,{tabs:[]});assert.equal(cleared,3);assert.equal(requestCount,1);
  console.log("Bounded workspace request and body deadlines passed.");
}
{
  const timers=new Map(),sent=[];let seq=0,busy=true,visible=true;
  const sync=createGeometrySync({send:value=>{sent.push(JSON.parse(value));return busy?"busy":"sent";},
    visible:()=>visible,schedule(fn,ms){timers.set(++seq,{fn,ms});return seq;},cancel(id){timers.delete(id);}});
  function run(ms){const [[id,job]]=timers;assert.equal(job.ms,ms);timers.delete(id);job.fn();}
  sync.markSent(80,24);sync.update(80,24);assert.equal(sent.length,0);
  sync.update(-1,24);sync.update(80,1.2);sync.update(4097,24);assert.equal(sent.length,0);
  sync.update(90,24);assert.equal(sync.pending,true);sync.update(90,24);assert.equal(sent.length,1);
  run(100);run(250);run(500);assert.equal(sent.length,4);assert.equal(timers.size,0);
  busy=false;sync.update(90,24);assert.equal(sync.pending,false);assert.equal(sent.length,5);
  busy=true;sync.update(100,24);sync.update(110,25);assert.equal(timers.size,1);
  visible=false;sync.suspend();assert.equal(timers.size,0);assert.equal(sync.pending,false);
  busy=false;visible=true;sync.update(110,25);assert.deepEqual(sent.at(-1),{columns:110,rows:25});
  sync.reset();assert.equal(timers.size,0);
  console.log("Bounded geometry-only retry, coalescing, validation and suspension passed.");
}
{
  let visible=true,online=true,wall=0,wire,status=[],stopped=0;
  const c=resilientConnection({connect(cb){return wire={readyState:0,close(){this.readyState=3;},open(){this.readyState=1;cb.opened();},received(){return cb.received();}};},
    visible:()=>visible,online:()=>online,now:()=>wall,status:(...args)=>status.push(args),restored(){},stopped(){stopped++;}});
  c.start();wire.open();wire.received();visible=false;c.background();
  // Browser can miss the offline event during OS suspension.
  online=false;visible=true;wall+=15000;c.foreground();
  assert.deepEqual(status.at(-1),["Offline",false]);assert.equal(c.socket,undefined);assert.equal(stopped,1);
  c.stop();console.log("Missed offline event during background resume cannot leave false Live state.");
}

{
 const profile={face:"system",keyboard:100,theme:"dark",lineHeight:1.3,repeatSpeed:"standard",cursorStyle:"block",scrollback:1500,contrast:7,language:"he",keyboardTargets:"large",blink:true,repeatBackspace:false,screenReader:true,fontSize:18,quickOrder:[...quickKeyIds],quickHidden:[]};
 const encoded=serializeTerminalPreferences({...profile,secret:"never export",history:"never export",workspaceLabel:"never export"});
 assert(!encoded.includes("never export"));assert.deepEqual(parseTerminalPreferences(encoded),profile);
 const wrap=preferences=>JSON.stringify({format:"osher-terminal-preferences",version:1,preferences});
 for(const p of [{...profile,token:"bad"},{...profile,face:"custom"},{...profile,fontSize:1},{...profile,blink:1},{...profile,keyboardTargets:"invalid"},{...profile,quickOrder:[quickKeyIds[0],quickKeyIds[0]]},{...profile,quickHidden:["unknown"]}])assert.throws(()=>parseTerminalPreferences(wrap(p)));
 assert.throws(()=>parseTerminalPreferences("x".repeat(9000)));
 assert.throws(()=>parseTerminalPreferences(encoded.replace('"version": 1','"version": 9')));
 assert.throws(()=>parseTerminalPreferences("[]"));
 assert.deepEqual(compareTerminalPreferences(profile,{...profile,language:"en",fontSize:21}).map(c=>c.key),["language","fontSize"]);
}
console.log("Versioned portable UI preferences validate exactly, reject extra/unknown fields, and compare without terminal content.");

assert.equal(normalizeLocalSearch("שלום"),"שלום");assert.equal(normalizeLocalSearch(" x ")," x ");
for(const invalid of [""," ","x\ny","x\r","x\u202ey","x".repeat(257),null])assert.equal(normalizeLocalSearch(invalid),null);
assert.match(terminalConnectionGuidance("Reload to sign in",true,false),/normal sign-in/);
assert.match(terminalConnectionGuidance("Connected",true,false),/not verified/);
assert.match(terminalConnectionGuidance("Connected",false,true),/offline/);
assert.match(terminalConnectionGuidance("Render limit reached",true,false),/no input will be replayed/);
console.log("Local selected-text search bounds and connection guidance passed.");
