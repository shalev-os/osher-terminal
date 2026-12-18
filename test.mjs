import assert from 'node:assert/strict';
import {resilientConnection} from './public/connection.mjs';
let clock=0, visible=true, online=true, serial=0, restores=0;
const queue=new Map(), wires=[];
const c=resilientConnection({
 connect(cb) { const wire={readyState:0,close(){this.readyState=3;cb.closed(1000);},success(){this.readyState=1;cb.opened();},drop(code){this.readyState=3;cb.closed(code);}};wires.push(wire);return wire;},
 visible:()=>visible,online:()=>online,now:()=>clock,set(cb){queue.set(++serial,cb);return serial;},clear:id=>queue.delete(id),
 status(){},restored(){restores++},stopped(){},
});
c.start();wires[0].success();assert.equal(restores,1);
visible=false;c.background();wires[0].drop(1006);assert.equal(queue.size,0);
clock=15000;visible=true;c.foreground();assert.equal(wires.length,2);wires[1].success();assert.equal(restores,2);
visible=false;c.background();clock+=13000;visible=true;c.foreground();assert.equal(wires.length,3);wires[2].success();assert.equal(restores,3);
wires[2].drop(1008);c.foreground();assert.equal(wires.length,3);assert.equal(queue.size,0);
c.manual();assert.equal(wires.length,4);wires[3].success();
online=false;c.offline();assert.equal(c.socket,undefined);assert.equal(queue.size,0);
online=true;c.online();assert.equal(wires.length,5);
c.stop();assert.equal(queue.size,0);assert.equal(c.socket,undefined);
console.log('Foreground resume, hidden pause, stale open socket, auth denial, offline recovery passed.');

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
  const repeat = bindKeyRepeat(button,() => deletes++,{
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
  button.listeners.pointerdown(finger);
  button.listeners.pointercancel(finger);
  assert.equal(queue.size,0);
  button.listeners.pointerdown(finger);
  repeat.stop();
  assert.equal(queue.size,0);
  console.log("Backspace tap, hold and cancellation passed.");
}
