import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

// Run production browser functions with the surrounding browser context stubbed.
const terminalSource = readFileSync(new URL("./public/terminal.mjs", import.meta.url), "utf8");
const between = (start, end) => {
  const offset = terminalSource.indexOf(start);
  const stop = terminalSource.indexOf(end, offset);
  assert.ok(offset >= 0 && stop > offset);
  return terminalSource.slice(offset, stop);
};
const source = [
  between("const enc = new TextEncoder();", "const resize ="),
  between("function preparePaste", "function reviewPaste"),
  between("terminal.onData(data => {", "new ResizeObserver"),
  between('id("paste-insert").addEventListener("click",', 'pasteDialog.addEventListener("close"'),
].join("\n");
function fixture({ buffer = 0, hidden = false, state = 1, disabled = false, throws = false, bracketed = true } = {}) {
  let dataHandler, insert, closes = 0;
  const frames = [];
  const context = {
    TextEncoder, document: { hidden }, pasteButton: { disabled }, reportInput() {},
    pasteValue: { value: "printf hello" }, pasteNote: { textContent: "" },
    pasteDialog: { close() { closes++; } },
    id: () => ({ addEventListener(_type, callback) { insert = callback; } }),
    connection: { socket: state === null ? undefined : { readyState: state, bufferedAmount: buffer, send(frame) {
      if (throws) throw new Error("socket closed");
      frames.push(new TextDecoder().decode(frame));
    } } },
    terminal: { modes: { bracketedPasteMode: bracketed }, options: {}, onData(fn) { dataHandler = fn; }, paste(text) {
      dataHandler(bracketed ? "\x1b[200~" + text + "\x1b[201~" : text);
    } },
  };
  runInNewContext(source, context);
  return { insert, frames, context, countCloses: () => closes };
}
test("confirmed paste sends exactly once and closes dialog", () => {
  const f = fixture();
  f.insert();
  assert.deepEqual(f.frames, ["0\x1b[200~printf hello\x1b[201~"]);
  assert.equal(f.countCloses(), 1);
});
test("busy or disconnected paste preserves text; retry requires explicit action", () => {
  for (const options of [{ buffer: 65535 }, { hidden: true }, { state: 2 }, { state: null }, { disabled: true }, { throws: true }]) {
    const f = fixture(options);
    f.insert();
    assert.equal(f.countCloses(), 0);
    assert.equal(f.context.pasteValue.value,"printf hello");
    assert.match(f.context.pasteNote.textContent,/busy|Reconnect/);
    assert.deepEqual(f.frames, []);
    if (options.buffer) {
      f.context.connection.socket.bufferedAmount = 0;
      assert.deepEqual(f.frames, []);
      f.insert();
      assert.equal(f.frames.length, 1);
    }
  }
});
test("pasting control characters or unbracketed multi-line input still fails closed", () => {
  const f = fixture({bracketed:false});
  for (const unsafe of ["one\ntwo", "\x1bnot text"]) {
    f.context.pasteValue.value = unsafe;
    f.insert();
  }
  assert.deepEqual(f.frames,[]);
  assert.equal(f.countCloses(),0);
});

test("async clipboard always previews; replacement, hidden and multiline never auto-send", async () => {
  for (const scenario of ["replace", "hidden", "multiline", "same"]) {
    let resolve, sent=[], reviews=[];
    const initial={};
    const ctx={
      pasteButton:{disabled:false},connection:{socket:initial},document:{hidden:false},
      navigator:{clipboard:{readText:()=>new Promise(r=>resolve=r)}},
      insertPaste:text=>{sent.push(text);return null;},
      reviewPaste:(text,note)=>reviews.push({text,note}),
    };
    const begin=runInNewContext(between("let clipboardReading = false;", 'pasteButton.addEventListener("click", readClipboard);')+"\nreadClipboard",ctx);
    const pending=begin();
    if(scenario==="replace")ctx.connection.socket={};
    if(scenario==="hidden")ctx.document.hidden=true;
    const text=scenario==="multiline"?"one\ntwo":"printf hello";
    resolve(text);await pending;
    assert.equal(sent.length,0,scenario);
    assert.equal(reviews.length,1,scenario);
    if(reviews.length)assert.equal(reviews[0].text,text,scenario);
  }
});
test("copy scrollback is explicit and only reads in-memory terminal rows", () => {
  const rows=["older", "wrapped", "onscreen", "last"];
  const context={terminal:{rows:2,buffer:{active:{viewportY:2,length:4,getLine(n){
    return {isWrapped:n===1,translateToString:()=>rows[n]};
  }}}}};
  const read=runInNewContext(between("function visibleTerminalText(", "function chooseText(")+"\nvisibleTerminalText",context);
  assert.equal(read(),"onscreen\nlast");
  assert.equal(read(true),"olderwrapped\nonscreen\nlast");
});
test("resize sends a geometry once, and retries an unsent geometry on next event", () => {
  const frames=[];
  let available=true;
  const context={fit:{fit(){}},terminal:{cols:80,rows:24},
    send:(type,data)=>{if(!available)return "busy";frames.push([type,JSON.parse(data)]);return "sent";}};
  const resize=runInNewContext(between("let sentGeometry;", "const settingsButton")+"\nresize",context);
  resize();resize();assert.equal(frames.length,1);
  context.terminal.cols=90;available=false;resize();
  available=true;resize();resize();assert.equal(frames.length,2);
  assert.equal(frames[1][1].columns,90);
});
test("search navigation is literal, previous works, escapes and changes clear results", () => {
  const calls=[], attrs={}, query={value:"a.b",listeners:{},setAttribute(k,v){attrs[k]=v;},removeAttribute(k){delete attrs[k];},addEventListener(k,fn){this.listeners[k]=fn;}};
  const form={listeners:{},append(child){this.child=child;},addEventListener(k,fn){this.listeners[k]=fn;}};
  let found=true;
  const ctx={
    id:id=>id==="query"?query:form,
    document:{createElement:()=>({setAttribute(){},textContent:""})},
    search:{findNext:(v,o)=>{calls.push(["next",v,o.regex]);return found;},findPrevious:(v,o)=>{calls.push(["prev",v,o.regex]);return found;},clearDecorations:()=>calls.push(["clear"])},
  };
  runInNewContext(between('const query = id("query");','reconnectButton.addEventListener("click"'),ctx);
  form.listeners.submit({preventDefault(){}});
  assert.deepEqual(calls.at(-1),["next","a.b",false]);
  assert.equal(form.child.textContent,"Match found");
  found=false;
  query.listeners.keydown({key:"Enter",shiftKey:true,preventDefault(){}});
  assert.deepEqual(calls.at(-1),["prev","a.b",false]);assert.equal(attrs["aria-invalid"],"true");
  assert.equal(form.child.textContent,"No match found");
  query.listeners.keydown({key:"Escape",preventDefault(){}});
  assert.equal(query.value,"");assert.equal(attrs["aria-invalid"],undefined);
  assert.equal(form.child.textContent,"");
  query.value="new";query.listeners.input();assert.deepEqual(calls.at(-1),["clear"]);
});
