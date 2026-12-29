import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { normalizeQuickKeys,quickKeyIds,samePasteContext,createGeometrySync } from "./public/connection.mjs";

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
    TextEncoder, createGeometrySync, workspaceTabs:null, document: { hidden }, pasteButton: { disabled }, reportInput() {}, pasteTargetMessage:()=>"",
    pasteValue: { value: "printf hello" }, pasteNote: { textContent: "" },
    pasteDialog: { close() { closes++; } }, updatePasteContext() {},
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
  for (const scenario of ["replace", "hidden", "multiline", "same", "draft"]) {
    let resolve, sent=[], reviews=[];
    const initial={};
    const ctx={
      privacyActive:false,pasteButton:{disabled:false,setAttribute(){},removeAttribute(){}},pasteDialog:{open:false},connection:{socket:initial},document:{hidden:false},
      navigator:{clipboard:{readText:()=>new Promise(r=>resolve=r)}}, currentPasteContext:()=>({socket:initial}),
      insertPaste:text=>{sent.push(text);return null;},
      reviewPaste:(text,note,target)=>reviews.push({text,note,target}),
    };
    const begin=runInNewContext(between("let clipboardReading = false,", 'pasteButton.addEventListener("click", readClipboard);')+"\nreadClipboard",ctx);
    const pending=begin();
    if(scenario==="replace")ctx.connection.socket={};
    if(scenario==="hidden")ctx.document.hidden=true;
    if(scenario==="draft")ctx.pasteDialog.open=true;
    const text=scenario==="multiline"?"one\ntwo":"printf hello";
    resolve(text);await pending;
    assert.equal(sent.length,0,scenario);
    assert.equal(reviews.length,scenario==="draft"?0:1,scenario);
    if(reviews.length){assert.equal(reviews[0].text,text,scenario);assert.equal(reviews[0].target.socket,initial,"original context preserved across async read");}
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
test("resize fits visible terminal and sends only valid changed geometry", () => {
  const frames=[];let fits=0;
  const context={createGeometrySync,document:{hidden:false},fit:{fit(){fits++;}},terminal:{cols:80,rows:24},
    send:(type,data)=>{frames.push([type,JSON.parse(data)]);return "sent";}};
  const resize=runInNewContext(between("const geometrySync=", "const settingsButton")+"\nresize",context);
  resize();resize();assert.equal(frames.length,1);assert.equal(fits,2);
  context.terminal.cols=90;resize();resize();assert.equal(frames.length,2);assert.equal(frames[1][1].columns,90);
  context.document.hidden=true;context.terminal.cols=100;resize();assert.equal(fits,4);assert.equal(frames.length,2);
});
test("search panel is bounded, literal, touch navigable and clears on edit or escape", () => {
  const calls=[],nodes=new Map();
  function make(){return {value:"",checked:false,hidden:true,disabled:false,textContent:"",attrs:{},listeners:{},setAttribute(k,v){this.attrs[k]=v;},removeAttribute(k){delete this.attrs[k];},addEventListener(k,fn){this.listeners[k]=fn;},append(){},focus(){},blur(){}};}
  const query=make();query.value="a.b";nodes.set("query",query);
  const form=make();nodes.set("find",form);
  const panel=make(),screen=make();
  let found=true,failDecorations=false;
  const ctx={
    id:id=>{if(!nodes.has(id))nodes.set(id,make());return nodes.get(id);},
    document:{createElement:()=>panel},terminalScreen:screen,
    resolvedTheme:()=>"dark",appearance:{theme:"system"},
    search:{onDidChangeResults(fn){this.emit=fn;},findNext(v,o){calls.push(["next",v,o.regex,o.caseSensitive,o.wholeWord]);if(failDecorations&&o.decorations)throw Error("fixture decoration failure");this.emit({resultIndex:1,resultCount:3});return found;},
      findPrevious(v,o){calls.push(["prev",v,o.regex,o.caseSensitive,o.wholeWord]);this.emit({resultIndex:-1,resultCount:0});return found;},
      clearDecorations(){calls.push(["clear"]);}},
  };
  runInNewContext(between('const query = id("query");','const latestButton=document.createElement'),ctx);
  assert.equal(query.maxLength,256);
  form.listeners.submit({preventDefault(){}});
  assert.deepEqual(calls.at(-1),["next","a.b",false,false,false]);
  assert.equal(panel.hidden,false);
  assert.equal(nodes.get("search-match").textContent,"2 / 3");
  assert.equal(query.attrs["aria-expanded"],"true");
  found=false;nodes.get("search-prev").listeners.click();
  assert.deepEqual(calls.at(-1),["prev","a.b",false,false,false]);
  assert.equal(query.attrs["aria-invalid"],"true");
  assert.equal(nodes.get("search-match").textContent,"No match found");
  found=true;nodes.get("search-case").checked=true;nodes.get("search-whole").checked=true;
  nodes.get("search-case").listeners.change();
  assert.deepEqual(calls.at(-1),["next","a.b",false,true,true]);
  assert.equal(nodes.get("search-options-summary").textContent,"Options (2)");
  ctx.search.emit({resultIndex:-1,resultCount:200});
  assert.match(nodes.get("search-match").textContent,/200\+ matches/);
  query.listeners.keydown({key:"Escape",preventDefault(){}});
  assert.equal(query.value,"");assert.equal(query.attrs["aria-invalid"],undefined);
  assert.equal(panel.hidden,true);
  query.value="new";query.listeners.input();assert.deepEqual(calls.at(-1),["clear"]);
  query.value="x".repeat(257);query.listeners.input();const before=calls.length;form.listeners.submit({preventDefault(){}});
  assert.equal(calls.length,before,"programmatic overlength does not reach search addon");
  assert.match(nodes.get("search-match").textContent,/too long/);
  query.value="new";query.listeners.input();
  assert.equal(panel.hidden,false);nodes.get("search-hide").listeners.click();assert.equal(panel.hidden,true);
  assert.equal(query.value,"","explicit close clears private search text");assert.equal(form.hidden,true);
  nodes.get("search-toggle").listeners.click();assert.equal(form.hidden,false);assert.equal(nodes.get("search-toggle").attrs["aria-expanded"],"true");
  query.value="new";query.listeners.input();query.listeners.focus();assert.equal(panel.hidden,false,"reopening lets the new query restore controls");
  failDecorations=true;form.listeners.submit({preventDefault(){}});
  assert.equal(nodes.get("search-match").textContent,"Match found (highlights unavailable)");
  assert.equal(query.attrs["aria-invalid"],"false");
});

test("normalized paste supports Hebrew and UTF-8 byte limits; rejects invisible direction overrides", () => {
  const ctx={enc:new TextEncoder()};
  const prepare=runInNewContext(between("function preparePaste","let pasteAttempt;")+"\npreparePaste",ctx);
  assert.equal(prepare("שלום\r\nמערכת\r\n",true).value,"שלום\nמערכת");
  assert.equal(prepare("א".repeat(8192),true).value.length,8192);
  assert.match(prepare("א".repeat(8193),true).message,/too long/);
  for(const c of ["\u202e","\u202a","\u2067","\u2069"])assert.match(prepare("safe"+c+"hidden",true).message,/direction controls/);
  assert.match(prepare("hello\tworld",false).message,/one line/);
});
test("copy and paste statistics count UTF-8 bytes, CRLF as one break, and selected text", () => {
  const src=between("function textStats","function updateCopyControls");
  const ctx={enc:new TextEncoder()};
  const functions=runInNewContext(src+"\n({textStats,textCount,selectedText})",ctx);
  assert.equal(functions.textStats("א\r\nב").lines,2);
  assert.equal(functions.textStats("א\r\nב").bytes,6);
  assert.equal(functions.textStats("").lines,0);
  assert.equal(functions.selectedText({value:"abc",selectionStart:1,selectionEnd:3}),"bc");
  assert.equal(functions.selectedText({value:"abc",selectionStart:1,selectionEnd:1}),"abc");
});
test("explicit local text save creates one downloadable text Blob and revokes its URL", async () => {
  const calls=[];
  const link={click(){calls.push(["click",this.href,this.download,this.rel]);},remove(){calls.push(["remove"]);}};
  let blob;
  const options={now:new Date("2026-12-25T10:00:00.000Z"),
    doc:{createElement(name){assert.equal(name,"a");return link;},body:{append(){calls.push(["append"]);}}},
    urls:{createObjectURL(value){blob=value;return "blob:local-example";},revokeObjectURL(url){calls.push(["revoke",url]);}},
    delay(fn,ms){assert.equal(ms,1000);fn();}};
  const save=runInNewContext(between("function localTextFilename","const copyHint")+"\nsaveLocalText",{Blob});
  assert.equal(save("",options),false);
  assert.equal(save("שלום",options),true);
  assert.equal(await blob.text(),"שלום");
  assert.equal(blob.type,"text/plain;charset=utf-8");
  assert.deepEqual(calls,[["append"],["click","blob:local-example","osher-terminal-2026-12-25T10-00-00-000Z.txt","noopener"],["remove"],["revoke","blob:local-example"]]);
});


test("terminal native paste and drop paths review text and refuse files", () => {
  const handlers={},reviews=[];
  const surface={addEventListener:(name,fn,capture)=>{handlers[name]={fn,capture};}};
  const ctx={privacyActive:false,id:()=>surface,pasteDialog:{open:false},reviewPaste:(value,reason)=>reviews.push({value,reason})};
  runInNewContext(between('const terminalScreen=id("screen");','id("paste-cancel").addEventListener'),ctx);
  let prevented=0,stopped=0;
  const event={preventDefault(){prevented++;},stopImmediatePropagation(){stopped++;}};
  handlers.paste.fn({...event,clipboardData:{getData:()=> "שלום"}});
  assert.equal(handlers.paste.capture,true);assert.equal(reviews.at(-1).value,"שלום");
  handlers.drop.fn({...event,dataTransfer:{files:[{}],getData:()=>{throw new Error("must not read files");}}});
  assert.match(reviews.at(-1).reason,/File drops cannot/);
  handlers.drop.fn({...event,dataTransfer:{files:[],getData:()=> "sample"}});
  assert.equal(reviews.at(-1).value,"sample");
  ctx.pasteDialog.open=true;handlers.paste.fn({...event,clipboardData:{getData:()=> "replace"}});
  assert.equal(reviews.length,3,"open reviewed draft preserved");
  assert.equal(prevented,4);assert.equal(stopped,4);
  ctx.pasteDialog.open=false;ctx.privacyActive=true;handlers.paste.fn({...event,clipboardData:{getData:()=>{throw Error("must not read concealed clipboard");}}});
  assert.equal(reviews.length,3);
});

test("paste controls disable invalid/offline input, count normalized lines and label errors", () => {
  const attrs={},field={value:"a\r\nb\r\n",setAttribute(k,v){attrs[k]=v;}};
  const count={textContent:""},normalization={textContent:""},insert={disabled:false};
  const ctx={enc:new TextEncoder(),pasteValue:field,pasteInsert:insert,pasteButton:{disabled:false},
    terminal:{modes:{bracketedPasteMode:true},options:{}},id:key=>key==="paste-count"?count:normalization,pasteTargetMessage:()=>"",textCount:s=>String(s.split("\n").length)+" lines"};
  const src=between("function updatePasteControls","function preparePaste")+between("function preparePaste","let pasteAttempt;")+"\nupdatePasteControls";
  const update=runInNewContext(src,ctx);
  update();assert.equal(insert.disabled,false);assert.match(count.textContent,/2 lines/);assert.match(normalization.textContent,/trailing newlines/);
  ctx.pasteButton.disabled=true;update();assert.equal(insert.disabled,true);
  ctx.pasteButton.disabled=false;field.value="a\u202e";assert.match(update().message,/direction controls/);
  assert.equal(insert.disabled,true);assert.equal(attrs["aria-invalid"],"true");
});

test("local redaction preview masks only obvious synthetic patterns and preserves surrounding text", () => {
  const redact=runInNewContext(between("function redactSensitiveText","function updateCopyControls")+"\nredactSensitiveText",{});
  const result=redact("hello\nAuthorization: Bearer FAKE_VALUE\nPASSWORD='sample value'\nAPI_KEY=EXAMPLE\nworld");
  assert.equal(result.count,3);assert(!result.text.includes("FAKE_VALUE"));assert(!result.text.includes("sample value"));assert(!result.text.includes("EXAMPLE"));
  assert.match(result.text,/hello[\s\S]*world/);
  assert.equal(redact("ordinary text").count,0);
  assert.equal(redact("x".repeat(262145)).limited,true);
  assert.equal(redact("PASSWORD=[REDACTED]").count,0);
  const pem=redact("-----BEGIN PRIVATE KEY-----\nSYNTHETIC FIXTURE\n-----END PRIVATE KEY-----");
  assert.equal(pem.text,"[REDACTED PRIVATE KEY BLOCK]");
  assert.equal(redact("before\r\n-----BEGIN PRIVATE KEY-----\r\nSYNTHETIC").text,"before\r\n[REDACTED PRIVATE KEY BLOCK]");
  assert.equal(redact("-----BEGIN RSA PRIVATE KEY-----\nSYNTHETIC\n-----END RSA PRIVATE KEY-----\nafter").text,"[REDACTED PRIVATE KEY BLOCK]\nafter");
});

test("scroll notice is coalesced per animation frame and skips hidden/unchanged state", () => {
  let writes=0,frames=[],visible=true,pressed;
  const latest={hidden:false,_text:"",set textContent(v){writes++;this._text=v;},get textContent(){return this._text;},setAttribute(){},addEventListener(_,fn){pressed=fn;}};
  const buffer={baseY:10,viewportY:4};
  const ctx={updatePasteContext(){},document:{hidden:false,createElement:()=>latest,addEventListener(){}},terminalScreen:{append(){}},
    requestAnimationFrame:fn=>frames.push(fn),
    terminal:{buffer:{active:buffer},onScroll(){},onWriteParsed(){},scrollToBottom(){buffer.viewportY=buffer.baseY;}}};
  const update=runInNewContext(between("const latestButton=document.createElement",'reconnectButton.addEventListener("click"')+"\nupdateScrollNotice",ctx);
  update();update();assert.equal(frames.length,1);frames.shift()();assert.match(latest.textContent,/6 lines/);
  update();frames.shift()();assert.equal(writes,1);
  ctx.document.hidden=true;update();assert.equal(frames.length,0);
  ctx.document.hidden=false;pressed();frames.shift()();assert.equal(latest.hidden,true);
});

test("ResizeObserver coalesces multiple changes and skips a now-hidden page", () => {
  let observe,frames=[],calls=0;
  class Observer {constructor(fn){observe=fn;}observe(){}}
  const ctx={ResizeObserver:Observer,document:{hidden:false},id:()=>({}),requestAnimationFrame:fn=>frames.push(fn),resize:()=>calls++};
  runInNewContext(between("new ResizeObserver(","function setFontSize"),ctx);
  observe();observe();assert.equal(frames.length,1);frames.shift()();assert.equal(calls,1);
  observe();ctx.document.hidden=true;frames.shift()();assert.equal(calls,1);observe();assert.equal(frames.length,0);
});


test("copy attempts are single-flight; stale asynchronous completion does not overwrite an edited draft",async()=>{
  let click,close,finish,writes=0,focus=0;
  const field={value:"original",selectionStart:0,selectionEnd:0,focus(){},setSelectionRange(){}};
  const body={};const document={body,activeElement:body};
  const ctx={document,copyValue:field,copyNote:{textContent:"initial"},copyRevision:0,copyWriting:false,redactionUndo:null,copySearchTerm:null,
    copyConfirm:{addEventListener(_,fn){click=fn;}},copyDialog:{open:true,contains:()=>false,addEventListener(_,fn){close=fn;},close(){}},
    copyButton:{focus(){focus++;}},updateCopyControls(){},id:()=>({addEventListener(){}}),
    navigator:{clipboard:{writeText(){writes++;return new Promise(resolve=>finish=resolve);}}}};
  runInNewContext(between('copyConfirm.addEventListener("click"', "const pasteDialog ="),ctx);
  const pending=click();click();assert.equal(writes,1);
  field.value="edited";ctx.copyRevision++;ctx.copyNote.textContent="edited note";
  finish();await pending;assert.equal(ctx.copyNote.textContent,"edited note");
  close();assert.equal(field.value,"");assert.equal(focus,1);
  document.activeElement={};field.value="later";close();assert.equal(field.value,"");assert.equal(focus,1);
});
test("accessibility and quick-key preferences validate stored settings without terminal content",()=>{
  const defaults={face:"system",keyboard:100,blink:true,theme:"system",lineHeight:1.3,repeatBackspace:true,repeatSpeed:"standard",cursorStyle:"block",scrollback:1500,screenReader:false,contrast:1,quickOrder:[...quickKeyIds],quickHidden:[]};
  let stored={contrast:7,screenReader:true,quickOrder:["tab","interrupt"],quickHidden:["escape","unknown"],unknownSecret:"not retained"};
  const ctx={defaults,fonts:{system:""},themeChoices:["light","dark","system"],lineHeights:[1.3],cursorStyles:["block"],scrollbackSizes:[1500],backspaceRepeatIntervals:{standard:72},appearanceKey:"fixture",
    localStorage:{getItem:()=>JSON.stringify(stored)},normalizeQuickKeys};
  const read=runInNewContext(between("function loadAppearance","const palettes")+"\nloadAppearance",ctx);
  let prefs=read();assert.equal(prefs.contrast,7);assert.equal(prefs.screenReader,true);
  assert.equal(prefs.quickOrder[0],"tab");assert.equal(prefs.quickHidden.join(","),"escape");assert(!Object.hasOwn(prefs,"unknownSecret"));
  stored={contrast:4.5,screenReader:false};assert.equal(read().contrast,4.5);
  stored={contrast:999,screenReader:"true"};prefs=read();assert.equal(prefs.contrast,1);assert.equal(prefs.screenReader,false);
});
test("scrollback navigation buttons only move the local viewport and close settings",()=>{
  const handlers={},calls=[];
  const ctx={id:key=>({addEventListener:(_,fn)=>handlers[key]=fn}),settingsDialog:{close:()=>calls.push("close")},
    terminal:{scrollToTop:()=>calls.push("top"),scrollPages:n=>calls.push(n),scrollToBottom:()=>calls.push("latest")}};
  runInNewContext(between('for(const [control,scroll]','const privacyDialog='),ctx);
  for(const name of ["scroll-top","scroll-page-up","scroll-page-down","scroll-bottom"])handlers[name]();
  assert.deepEqual(calls,["close","top","close",-1,"close",1,"close","latest"]);
});


test("redaction preview modifies only the chosen span, can undo, and never copies",()=>{
  const handlers={},field={value:"before API_KEY=FAKE after",selectionStart:7,selectionEnd:19,setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b;}};
  const ctx={copyValue:field,copyNote:{textContent:""},copyWriting:false,copyRevision:0,redactionUndo:null,updateCopyControls(){},
    id:key=>({addEventListener:(_,fn)=>handlers[key]=fn})};
  const original=field.value;
  const source=between("function redactSensitiveText","function updateCopyControls")+between('id("copy-redact").addEventListener','copySave.addEventListener');
  runInNewContext(source,ctx);
  handlers["copy-redact"]();assert.equal(field.value,"before API_KEY=[REDACTED] after");
  assert.equal(ctx.redactionUndo.value,original);
  handlers["copy-redact-undo"]();assert.equal(field.value,original);assert.equal(ctx.redactionUndo,null);
});


test("clear and close paste actions preserve review boundary and return focus",()=>{
  const handlers={};let focused=0,updated=0,sends=0;
  const field={value:"draft",focus(){focused++;},addEventListener(){}};
  const button={disabled:false,focus(){focused++;},addEventListener(){}};
  const dialog={addEventListener:(name,fn)=>handlers[name]=fn,contains:()=>false};
  const document={body:{},activeElement:button};
  const ctx={document,pasteButton:button,readClipboard(){},pasteValue:field,pasteNote:{textContent:"old"},updatePasteControls(){updated++;return {};},
    pasteDialog:dialog,pasteTarget:{},id:key=>({addEventListener:(_,fn)=>handlers[key]=fn}),insertPaste(){sends++;}};
  runInNewContext(between('pasteButton.addEventListener("click", readClipboard);','const terminalScreen=id("screen");')+
    between('pasteDialog.addEventListener("close", () => {','const keys = id("keys");'),ctx);
  handlers["paste-clear"]();assert.equal(field.value,"");assert.equal(focused,1);assert.equal(updated,1);assert.equal(sends,0);
  field.value="new";handlers.close();assert.equal(field.value,"");assert.equal(focused,2);assert.equal(sends,0);
  document.activeElement={};field.value="next";handlers.close();assert.equal(field.value,"");assert.equal(focused,2);
});
test("diagnostic copy writes only the local prepared snapshot and provides selection fallback",async()=>{
  const handlers={};let selected=0,writes=0;
  const note={textContent:""},value={select(){selected++;}};
  const ctx={refreshDiagnostics:()=>"Local fixture",settingsDialog:{open:true},
    id:key=>key==="diagnostics-note"?note:key==="diagnostics-value"?value:{addEventListener:(_,fn)=>handlers[key]=fn},
    navigator:{clipboard:{async writeText(v){writes++;assert.equal(v,"Local fixture");}}}};
  runInNewContext(between('id("diagnostics-refresh").addEventListener','const reconnectButton = id("reconnect");'),ctx);
  await handlers["diagnostics-copy"]();assert.equal(note.textContent,"Local diagnostics copied.");assert.equal(writes,1);
  ctx.navigator.clipboard.writeText=async()=>{throw Error("fixture blocked");};
  await handlers["diagnostics-copy"]();assert.equal(selected,1);assert.match(note.textContent,/selection menu/);
});
test("apply accessibility preferences changes xterm options and persists only appearance settings",()=>{
  let persisted;
  const options={},prefs={blink:true,cursorStyle:"block",scrollback:1500,lineHeight:1.3,screenReader:true,contrast:7,keyboard:100,keyboardTargets:"large"};
  const keys={dataset:{}};
  const ctx={appearance:prefs,terminal:{options},applyTheme(){},appearanceKey:"fixture",id:()=>keys,document:{querySelector:()=>({style:{setProperty(){}}})},
    localStorage:{setItem(_key,value){persisted=JSON.parse(value);}}};
  const apply=runInNewContext(between("function applyAppearance",'settingsButton.addEventListener("click"')+"\napplyAppearance",ctx);
  apply();assert.equal(options.screenReaderMode,true);assert.equal(options.minimumContrastRatio,7);
  assert.deepEqual(persisted,prefs);assert.equal(keys.dataset.targets,"large");
  prefs.contrast=4.5;prefs.screenReader=false;apply();assert.equal(options.minimumContrastRatio,4.5);assert.equal(options.screenReaderMode,false);
});

test("local retry countdown is visible only while scheduled and no longer hides clock after cancellation",()=>{
  let now=1000,interval,cleared=0;
  const attrs={},state={setAttribute(k,v){attrs[k]=v;},removeAttribute(k){delete attrs[k];}};
  const ctx={Date:{now:()=>now},document:{hidden:false},clock:{hidden:false},retryCountdown:{hidden:true,textContent:""},
    id:()=>state,setInterval(fn){interval=fn;return 1;},clearInterval(){cleared++;}};
  const api=runInNewContext(between("let retryDeadline=null","const renderer=createOrderedRenderer")+"\n({showRetryCountdown,clearRetryCountdown})",ctx);
  api.showRetryCountdown(2000);
  assert.equal(ctx.retryCountdown.textContent,"Retry in 2s");assert.equal(ctx.clock.hidden,true);
  assert.equal(attrs["aria-describedby"],"retry-countdown");
  now=2200;interval();assert.equal(ctx.retryCountdown.textContent,"Retry in 1s");
  api.showRetryCountdown(null);assert.equal(ctx.retryCountdown.hidden,true);assert.equal(ctx.clock.hidden,false);
  assert.equal(attrs["aria-describedby"],undefined);assert(cleared>0);
  ctx.document.hidden=true;api.showRetryCountdown(500);assert.equal(ctx.retryCountdown.hidden,true);
});


test("foreground visibility change refits locally even without a resize observer event",()=>{
  let listener,calls=[];
  const ctx={pasteVisibility:0,updatePasteContext(){},geometrySync:{suspend(){}},document:{hidden:false,addEventListener(_name,fn){listener=fn;}},connection:{background(){calls.push("background");},foreground(){calls.push("foreground");}},resize:()=>calls.push("fit")};
  runInNewContext(between('document.addEventListener("visibilitychange", () => {','window.addEventListener("pagehide"'),ctx);
  ctx.document.hidden=true;listener();ctx.document.hidden=false;listener();
  assert.deepEqual(calls,["background","foreground","fit"]);
});


test("paste context changes never authorize stale reviewed text",()=>{
  const socket={},target={socket,workspace:"1:2:@1",visibility:0,bracketed:true};
  assert.equal(samePasteContext(target,{...target}),true);
  for(const next of [null,{...target,socket:{}},{...target,workspace:"1:3:@2"},
    {...target,visibility:1},{...target,bracketed:false}])assert.equal(samePasteContext(target,next),false);
  const f=fixture();
  f.context.pasteTargetMessage=()=>"Terminal changed; review current target.";
  f.insert();assert.deepEqual(f.frames,[]);assert.equal(f.countCloses(),0);
  assert.equal(f.context.pasteValue.value,"printf hello");
  f.context.pasteTargetMessage=()=>"";
  f.insert();assert.equal(f.frames.length,1);
});
test("selected terminal output now enters review rather than silently writing clipboard",()=>{
  const reviews=[],copyNote={textContent:""};
  const ctx={privacyActive:false,copyDialog:{open:false},copyWriting:false,terminal:{getSelection:()=>"FAKE_SECRET"},chooseText:(...args)=>reviews.push(args),copyNote,visibleTerminalText:()=>"visible"};
  const run=runInNewContext(between("function copyFromTerminal()", 'copyButton.addEventListener("click",copyFromTerminal)')+"\ncopyFromTerminal",ctx);
  run();assert.deepEqual(reviews,[["FAKE_SECRET",true]]);assert.match(copyNote.textContent,/Nothing is copied/);
  ctx.terminal.getSelection=()=>"";
  run();assert.deepEqual(reviews.at(-1),["visible",false]);
  ctx.privacyActive=true;run();assert.equal(reviews.length,2);
});
test("local redaction handles structured JSON, cookies, URI credentials and JWT shapes",()=>{
  const redact=runInNewContext(between("function redactSensitiveText","function updateCopyControls")+"\nredactSensitiveText",{});
  const sample='{"client_secret":"example escaped \\"secret\\""}\nCookie: session=EXAMPLE; other=VALUE\npostgres://demo:secret@localhost/local\neyJabcde.abcdefghi.jklmnopqr';
  const result=redact(sample);
  assert.equal(result.count,4);
  assert.match(result.text,/"client_secret":"\[REDACTED\]"/);
  assert.match(result.text,/Cookie: \[REDACTED\]/);
  assert.match(result.text,/postgres:\/\/demo:\[REDACTED\]@localhost\/local/);
  assert(!result.text.includes("eyJabcde"));
  assert.equal(redact(result.text).count,0);
});
test("oversized paste input is rejected before normalization",()=>{
  const prepare=runInNewContext(between("function preparePaste","let pasteAttempt;")+"\npreparePaste",{enc:new TextEncoder()});
  assert.match(prepare("x".repeat(32769),true).message,/too long/);
});


test("second paste tap abandons stalled clipboard read without later replacing draft",async()=>{
  let resolve, reviews=[];
  const ctx={privacyActive:false,pasteButton:{disabled:false,setAttribute(){},removeAttribute(){}},pasteDialog:{open:false},currentPasteContext:()=>({}),
    navigator:{clipboard:{readText:()=>new Promise(r=>resolve=r)}},reviewPaste:(value,note)=>reviews.push({value,note})};
  const read=runInNewContext(between("let clipboardReading = false,", 'pasteButton.addEventListener("click", readClipboard);')+"\nreadClipboard",ctx);
  const pending=read();
  await read();
  assert.equal(reviews.length,1);assert.equal(reviews[0].value,"");assert.match(reviews[0].note,/manually/);
  resolve("late clipboard content");await pending;
  assert.equal(reviews.length,1);
});

test("concealment prevents terminal data frames but not local geometry synchronization",()=>{
 const frames=[],socket={readyState:1,bufferedAmount:0,send:bytes=>frames.push(new TextDecoder().decode(bytes))};
 const ctx={connection:{socket},workspaceTabs:{pasteScope:()=>"verified"},enc:new TextEncoder(),document:{hidden:false}};
 const api=runInNewContext(between("let privacyActive=false;", "const geometrySync=")+"\n({send,conceal(){privacyActive=true;}})",{...ctx,sendFrame:(wire,data,hidden)=>{if(hidden||wire.readyState!==1)return "stopped";wire.send(data);return "sent";}});
 api.conceal();assert.equal(api.send("0","synthetic"),"concealed");assert.deepEqual(frames,[]);
 api.send("1",'{"columns":80,"rows":24}');assert.deepEqual(frames,['1{"columns":80,"rows":24}']);
});


test("raw terminal data requires the observed workspace without replay; geometry and single fallback stay available",()=>{
 const frames=[],socket={readyState:1,bufferedAmount:0,send:bytes=>frames.push(new TextDecoder().decode(bytes))};
 let scope=null;
 const ctx={connection:{socket},workspaceTabs:{pasteScope:()=>scope},enc:new TextEncoder(),document:{hidden:false}};
 const api=runInNewContext(between("let privacyActive=false;", "const geometrySync=")+"\nsend",{...ctx,sendFrame:(wire,data,hidden)=>{if(hidden||wire?.readyState!==1)return "disconnected";wire.send(data);return "sent";}});
 assert.equal(api("0","stale"),"workspace");
 api("1",'{"columns":80,"rows":24}');assert.deepEqual(frames,['1{"columns":80,"rows":24}']);
 scope="verified:1";assert.equal(api("0","fresh"),"sent");
 scope=null;assert.equal(api("0","switch"),"workspace");assert.equal(api("0","close"),"workspace");
 scope="single:2";assert.equal(api("0","single"),"sent");
 ctx.connection.socket=undefined;assert.equal(api("0","offline"),"disconnected");
 ctx.connection.socket=socket;ctx.document.hidden=true;assert.equal(api("0","hidden"),"disconnected");
 assert.deepEqual(frames,['1{"columns":80,"rows":24}',"0fresh","0single"]);
});
