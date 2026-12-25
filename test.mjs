import assert from 'node:assert/strict';
import {resilientConnection,setupWorkspaceTabs} from './public/connection.mjs';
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
    focus(){this.focused=true;}
  });
  const strip=create(), live=create(), list=create(), add=create(), status=create();
  const listeners=[];
  live.dataset.ready="true";
  strip.querySelector=selector=>({
    "[data-workspace-list]":list,"[data-workspace-add]":add,"[data-workspace-status]":status
  })[selector];
  const target={hidden:false,activeElement:null,
    getElementById:id=>({"workspace-tabs":strip,state:live})[id],
    createElement:create,addEventListener:()=>{}
  };
  const requests=[];
  let timer;
  class Observer { constructor(cb){listeners.push(cb);} observe(){} }
  let approved = false, closePrompt;
  setupWorkspaceTabs(target,{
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
  for (const pill of list.children) {
    assert.equal(pill.tagName,"span");
    assert.equal(pill.className,"workspace-tab");
    assert.deepEqual(pill.children.map(button=>[button.tagName,button.type]),[["button","button"],["button","button"]]);
    assert.ok(pill.children.every(button=>button.children.length===0),"no nested interactive elements");
    assert.equal(pill.listeners.click,undefined,"pill must not intercept close clicks");
  }
  assert.equal(add.attrs["aria-disabled"],"false");
  timer(); assert.equal(requests.length,2);
  add.listeners.click(); add.listeners.click();
  assert.equal(requests.length,2,"don't race a GET or double-fire a queued action");
  assert.equal(add.attrs["aria-disabled"],"true");
  requests[1].resolve(ok()); await tick();
  assert.equal(requests[2].url,"/workspace-tabs/new");
  assert.equal(requests[2].opts.method,"POST");
  assert.equal(requests[2].opts.referrerPolicy,"origin");
  assert.equal(requests[0].opts.referrerPolicy,"no-referrer");
  assert.equal(requests[2].opts.mode,"same-origin");
  assert.equal(requests[2].opts.redirect,"error");
  assert.equal(requests[2].opts.headers["X-Osher-Workspace"],"1");
  requests[2].resolve({ok:false,status:503}); await tick();
  assert.equal(status.hidden,false);
  assert.match(status.textContent,/Could not open tab/);
  assert.equal(add.attrs["aria-disabled"],"false");
  list.children[1].children[0].listeners.click();
  assert.equal(requests[3].url,"/workspace-tabs/select");
  assert.equal(requests[3].opts.headers["X-Osher-Window"],"@2");
  requests[3].resolve(ok({limited:true,next:[{...tabs[0],active:false},{...tabs[1],active:true}]})); await tick();
  assert.equal(list.children[1].children[0].attrs["aria-pressed"],"true");
  assert.equal(add.attrs["aria-disabled"],"true");
  assert.equal(status.hidden,true);
  add.listeners.click();
  assert.equal(status.textContent,"Tab limit reached.");
  assert.equal(requests.length,4);
  // Close the inactive tab directly; the close control must never select it.
  const close = list.children[0].children[1];
  assert.equal(close.hidden,false);
  assert.equal(close.attrs["aria-label"],"Close Tab 1");
  close.listeners.click();
  assert.match(closePrompt,/Any jobs running in this tab will be terminated/);
  assert.equal(requests.length,4,"cancelled confirmation sends no request");
  approved=true;
  target.activeElement=close;
  close.listeners.click();
  assert.equal(requests[4].url,"/workspace-tabs/close");
  assert.equal(requests[4].opts.referrerPolicy,"origin");
  assert.equal(requests[4].opts.headers["X-Osher-Window"],"@1");
  assert.equal(requests[4].opts.body,undefined);
  requests[4].resolve(ok({next:[{...tabs[1],active:true}]})); await tick();
  assert.equal(list.children[0].children[0].focused,true);
  assert.equal(list.children[0].children[1].hidden,true);
  list.children[0].children[1].listeners.click();
  assert.equal(requests.length,5,"last tab cannot be closed by the UI");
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
