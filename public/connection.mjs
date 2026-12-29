export function resilientConnection({ connect, visible, online, now = Date.now, set = setTimeout, clear = clearTimeout, status, restored, stopped, onRetry=()=>{}, probeAfter = 12000 }) {
  let socket, timer, retry = 0, generation = 0, suspendedAt = null, ended = false, policyStop = false, connecting = false, deadline;
  let ready = false, unexplainedFailures = 0;
  const delays = [350, 900, 2000, 4000, 8000, 15000, 30000];
  const cancel = () => { clear(timer); timer = undefined; onRetry(null); };
  const current = () => ready && socket?.readyState === 1;
  function schedule() {
    if (ended || policyStop || connecting || !visible() || !online() || timer !== undefined || current()) return;
    if (retry >= delays.length) { status("Reconnect needed", false); return; }
    const delay=delays[retry++];
    onRetry(delay);
    timer = set(() => { timer = undefined; onRetry(null);open(); }, delay);
  }
  function discard() {
    ++generation;
    clear(deadline);
    connecting = ready = false;
    const previous = socket; socket = undefined;
    if (previous && previous.readyState < 2) {try{previous.close(1000, "Resume terminal");}catch { /* Local reference was already discarded. */ }}
  }
  function interrupted(unexplained) {
    if (unexplained && visible() && online()) unexplainedFailures++;
    if (unexplainedFailures >= 3) {
      // A failed HTTP upgrade can hide Access expiry behind code 1006.
      // Reload through the normal top-level Access flow; do not assume expiry.
      policyStop = true;
      status("Reload to reconnect", false, true);
      return;
    }
    status(online() ? "Reconnecting…" : "Offline", false);
    schedule();
  }
  function open() {
    if (ended || policyStop || !visible() || !online() || connecting || current()) return;
    cancel(); connecting = true;
    const own = ++generation;
    status("Connecting…", false);
    const watchdog = (ms) => {
      clear(deadline);
      deadline = set(() => {
        if (own !== generation) return;
        discard(); stopped(); interrupted(true);
      }, ms);
    };
    watchdog(9000);
    try {
      socket = connect({
        opened() {
          if (own !== generation) return;
          status("Opening terminal…", false);
          watchdog(8000);
          try { restored(socket); }
          catch {
            // The socket can close between open and the initial geometry frame.
            discard(); stopped(); interrupted(true);
          }
        },
        received() {
          if (own !== generation || socket?.readyState !== 1) return false;
          if (!ready) {
            clear(deadline); connecting = false; retry = 0; unexplainedFailures = 0; ready = true;
            status("Connected", true);
          }
          return true;
        },
        closed(code) {
          if (own !== generation) return;
          // Ignore any later callbacks from this transport, including duplicate close.
          ++generation;
          clear(deadline); socket = undefined; connecting = ready = false; stopped();
          if ([1000, 1008, 4001, 4003, 4401, 4403].includes(code)) {
            policyStop = true;
            status(code === 1000 ? "Session closed" : "Reload to sign in", false, code !== 1000);
            return;
          }
          interrupted(code === 1006);
        },
      });
    } catch {
      discard(); stopped(); interrupted(true);
    }
  }
  return {
    start() { if (!online()) status("Offline", false); else open(); },
    background() {
      if(suspendedAt===null)suspendedAt=now();
      cancel();
      // Do not keep an unfinished handshake awaiting a backgrounded browser.
      // Established sessions remain attached until normal resume checks.
      if(connecting&&!ready){discard();stopped();status("Paused while hidden",false);}
    },
    foreground() {
      const resumed=suspendedAt!==null;
      const gap = resumed ? Math.max(0,now() - suspendedAt) : 0;
      suspendedAt = null;
      if (ended || policyStop || !visible()) return;
      if(!online()){
        cancel();
        if(socket){discard();stopped();}
        status("Offline",false);return;
      }
      if (gap >= probeAfter) { discard(); stopped(); }
      if(resumed)retry=0;
      if(!resumed&&timer!==undefined)return;
      if (!current()) open();
    },
    offline() { cancel(); discard(); stopped(); if (!policyStop) status("Offline", false); },
    online() { if (!ended && !policyStop) { retry = 0; open(); } },
    manual() { if (!ended) { policyStop = false; retry = 0; unexplainedFailures = 0; discard(); stopped(); if(!online())status("Offline",false);else open(); } },
    stop() { ended = true; cancel(); discard(); stopped(); },
    get socket() { return current() ? socket : undefined; },
  };
}

// Bounded retry applies solely to idempotent local terminal geometry. No input,
 // clipboard text, or terminal output is accepted by this helper.
export function createGeometrySync({send,visible=()=>true,schedule=setTimeout,cancel=clearTimeout}){
  let sent=null,pending=null,timer=null,attempts=0;
  const delays=[100,250,500];
  const clear=()=>{if(timer!==null)cancel(timer);timer=null;};
  function flush(){
    timer=null;
    if(!visible()||!pending||pending===sent)return;
    const result=send(pending);
    if(result==="sent"){sent=pending;pending=null;attempts=0;return;}
    if(result==="busy"&&attempts<delays.length)timer=schedule(flush,delays[attempts++]);
  }
  return {
    update(columns,rows){
      if(!Number.isSafeInteger(columns)||!Number.isSafeInteger(rows)||columns<1||rows<1||columns>4096||rows>4096)return;
      const next=JSON.stringify({columns,rows});
      if(next===sent){clear();pending=null;attempts=0;return;}
      if(next!==pending){clear();pending=next;attempts=0;}
      if(timer===null){if(attempts>=delays.length)attempts=0;flush();}
    },
    markSent(columns,rows){clear();sent=JSON.stringify({columns,rows});pending=null;attempts=0;},
    suspend(){clear();pending=null;attempts=0;},
    reset(){clear();sent=null;pending=null;attempts=0;},
    get pending(){return pending!==null;},
  };
}

// Hardware-independent US terminal keyboard. Function/navigation bytes follow xterm.
const key = (label, bytes, weight = 1) => ({label, bytes, weight});
const pairRow = (plain, shifted) => [...plain].map((value, i) => ({label:value, shifted:shifted[i], weight:1}));
const modifier = (label, mod, weight=1.3) => ({label, mod, weight});
const arrowKeys = [
  key("←","\x1b[D"), key("↑","\x1b[A"), key("↓","\x1b[B"), key("→","\x1b[C"),
];
const keyboardRows = [
  [key("Esc","\x1b",1.23), ..."PQRS".split("").map((s,i)=>key("F"+(i+1),"\x1bO"+s)),
    ...[15,17,18,19,20,21,23,24].map((n,i)=>key("F"+(i+5),"\x1b["+n+"~"))],
  [...pairRow('`1234567890-=','~!@#$%^&*()_+'), key("⌫","\x7f",1.75)],
  [key("Tab","\t",1.45), ...pairRow("qwertyuiop[]\\","QWERTYUIOP{}|")],
  [modifier("Caps","caps",1.7), ...pairRow("asdfghjkl;'","ASDFGHJKL:\""), key("Enter","\r",1.65)],
  [modifier("⇧ Shift","shift",2.1), ...pairRow("zxcvbnm,./","ZXCVBNM<>?"), modifier("⇧ Shift","shift",2.1)],
  [modifier("Fn","fn",1), modifier("Ctrl","ctrl",1), modifier("Alt","alt",1), modifier("Command","cmd",1.25),
    key("Space"," ",4.55), modifier("Command","cmd",1.25), modifier("Alt","alt",1),
    ...arrowKeys],
];
const layer = (label, target, weight) => ({label, layer:target, weight});
const languageKey = () => layer("🌐","language",1.15);
const mobileRows = {
  letters:[
    pairRow("qwertyuiop","QWERTYUIOP"),
    pairRow("asdfghjkl","ASDFGHJKL"),
    [modifier("⇧ Shift","shift",1.4), ...pairRow("zxcvbnm","ZXCVBNM"), key("⌫","\x7f",1.4)],
    [languageKey(), layer("123","numbers",1.25), layer("⌘","console",1.1), key("Space"," ",4.1), key("Enter","\r",1.55)],
  ],
  hebrew:[
    pairRow("/'קראטוןםפ","/'קראטוןםפ"),
    pairRow("שדגכעיחלךף","שדגכעיחלךף"),
    [...pairRow("זסבהנמצתץ","זסבהנמצתץ"), key("⌫","\x7f",1.4)],
    [languageKey(), layer("123","numbers",1.25), layer("⌘","console",1.1), key("Space"," ",4.1), key("Enter","\r",1.55)],
  ],
  numbers:[
    pairRow("1234567890","1234567890"),
    pairRow('-/:;()$&@"','-/:;()$&@"'),
    [...pairRow(".,?!'","<>?~'"), key("⌫","\x7f",1.5)],
    [languageKey(), layer("ABC","letters",1.25), layer("⌘","console",1.1), key("Space"," ",4.1),key("Enter","\r",1.55)],
  ],
};
const fnCodes = {"←":"\x1b[H","→":"\x1b[F","↑":"\x1b[5~","↓":"\x1b[6~","⌫":"\x1b[3~",Enter:"\x1b[2~"};
export const quickKeyIds=Object.freeze(["escape","tab","interrupt","clear-screen","delete"]);
const mobileQuickKeys = [
  {...key("Esc","\x1b"),quickId:"escape"},{...key("Tab","\t"),quickId:"tab"},
  {...key("Ctrl+C","\x03"),fixed:true,quickId:"interrupt"},
  {...key("Ctrl+L","\x0c"),fixed:true,quickId:"clear-screen"},
  {...key("Del","\x1b[3~"),quickId:"delete"},
];
export function normalizeQuickKeys(order,hidden) {
  const safeOrder=Array.isArray(order)?[...new Set(order.slice(0,32).filter(id=>quickKeyIds.includes(id)))]:[];
  for(const id of quickKeyIds)if(!safeOrder.includes(id))safeOrder.push(id);
  const safeHidden=Array.isArray(hidden)?[...new Set(hidden.slice(0,32).filter(id=>quickKeyIds.includes(id)))]:[];
  return {order:safeOrder,hidden:safeHidden};
}
export function terminalKeyBytes(item, mods, applicationCursor=false) {
  if(item.fixed===true)return item.bytes;
  if (item.bytes !== undefined) {
    const param = 1 + Number(mods.shift) + 2*Number(mods.alt) + 4*Number(mods.ctrl);
    if (param===1 && applicationCursor && /^\x1b\[[A-D]$/.test(item.bytes)) return "\x1bO"+item.bytes.at(-1);
    if (param !== 1 && /^\x1b\[[A-DHF]$/.test(item.bytes)) return "\x1b[1;" + param + item.bytes.at(-1);
    if (param !== 1 && /^\x1b\[\d+~$/.test(item.bytes)) return item.bytes.slice(0,-1) + ";" + param + "~";
    if (param !== 1 && /^\x1bO[P-S]$/.test(item.bytes)) return "\x1b[1;" + param + item.bytes.at(-1);
    if (item.bytes === "\t" && mods.shift) return "\x1b[Z";
    if (item.bytes === " " && mods.ctrl) return (mods.alt ? "\x1b" : "") + "\x00";
    return (mods.alt ? "\x1b" : "") + item.bytes;
  }
  const alpha = /^[a-z]$/.test(item.label);
  const ch = (alpha ? mods.shift !== mods.caps : mods.shift) ? item.shifted : item.label;
  const upper = ch.toUpperCase().charCodeAt(0);
  const control = mods.ctrl && upper >= 64 && upper <= 95;
  return (mods.alt ? "\x1b" : "") + (control ? String.fromCharCode(upper & 31) : ch);
}
const keyFaces = {
  Esc:["esc","Escape"], Ctrl:["⌃","Ctrl"], Alt:["⌥","Option"],
  Command:["⌘","Command"], Fn:["fn","Fn"],
  Tab:["⇥","Tab"], Caps:["⇪","Caps Lock"], Enter:["↵","Return"], "⇧ Shift":["⇧","Shift"],
  Space:["","Space"], "Ctrl+C":["^C","Control+C (interrupt)"], "Ctrl+L":["^L","Control+L (clear screen)"], Del:["del","Delete"],
};
export const backspaceRepeatIntervals = Object.freeze({slow:110, standard:72, fast:45});
// Backspace repeats only while a primary pointer is held on a visible key.
export function bindKeyRepeat(button, fire, {schedule=setTimeout, cancel=clearTimeout, enabled=()=>true, speed=()=>"standard"}={}) {
  let pointer = null, timer = null, repeated = false;
  function stop() {
    pointer = null;
    if (timer !== null) { cancel(timer); timer = null; }
  }
  function tick() {
    timer = null;
    if (pointer === null || button.disabled || !enabled() || !button.getClientRects().length) { stop(); return; }
    repeated = true;
    fire();
    const preset = speed();
    const interval = Object.hasOwn(backspaceRepeatIntervals,preset) ? backspaceRepeatIntervals[preset] : backspaceRepeatIntervals.standard;
    if (pointer !== null) timer = schedule(tick,interval);
  }
  button.addEventListener("pointerdown",event => {
    if (!event.isPrimary || event.button !== 0 || button.disabled) return;
    stop();
    repeated = false;
    if (!enabled()) return;
    pointer = event.pointerId;
    timer = schedule(tick,380);
  });
  const stopPointer = event => { if (event.pointerId === pointer) stop(); };
  for (const name of ["pointerup","pointercancel","pointerleave","lostpointercapture"]) button.addEventListener(name,stopPointer);
  button.addEventListener("pointermove",event => {
    if (event.pointerId !== pointer) return;
    const r = button.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) stop();
  });
  button.addEventListener("blur",stop);
  button.addEventListener("contextmenu",event => event.preventDefault());
  return {stop,skipClick(event) {
    if (!repeated || event?.detail === 0) return false;
    repeated = false;
    return true;
  }};
}
export function mountKeyboard(root, send, shortcuts={}) {
  const mods = {shift:false,ctrl:false,alt:false,caps:false,fn:false,cmd:false};
  const tracked = [];
  const keyboardLanguageKey = "osher-terminal-keyboard-language-v1";
  let language = "en";
  try { if (localStorage.getItem(keyboardLanguageKey) === "he") language = "he"; } catch { /* Default to English. */ }
  root.dataset.language = language;
  const repeaters = [];
  function clearTransient() {
    mods.shift=mods.ctrl=mods.alt=mods.fn=mods.cmd=false;
    repeaters.forEach(repeat => repeat.stop());
    paint();
  }
  function paint() {
    for (const [item,button,legend] of tracked) {
      if (item.layer === "language") button.setAttribute("aria-label",language === "he" ? "Switch to English" : "Switch to Hebrew");
      else if (item.layer === "letters") {
        legend.textContent = language === "he" ? "אבג" : "ABC";
        button.setAttribute("aria-label", language === "he" ? "חזרה לאותיות" : "Back to letters");
      }
      else if (item.mod) button.setAttribute("aria-pressed",String(mods[item.mod]));
      else if (item.shifted) legend.textContent = (/^[a-z]$/.test(item.label) ? mods.shift !== mods.caps : mods.shift) ? item.shifted : item.label;
    }
  }
  root.dataset.layer = "letters";
  const desktop = document.createElement("div"), mobile = document.createElement("div");
  desktop.className = "desktop-keys"; mobile.className = "mobile-keys";
  const showLayer = (target, focus) => {
    repeaters.forEach(repeat => repeat.stop());
    mods.shift=mods.ctrl=mods.alt=mods.fn=mods.cmd=false;
    root.dataset.layer = target;
    paint();
    if (focus) {
      const layout = target === "letters" && language === "he" ? "hebrew" : target;
      root.querySelector(target === "console" ? ".console-back" : ".mobile-" + layout + " .layer-key")?.focus({preventScroll:true});
    }
  };
  const setLanguage = (value, focus = false) => {
    if (value !== "en" && value !== "he") return;
    language = value;
    root.dataset.language = language;
    try { localStorage.setItem(keyboardLanguageKey,language); } catch { /* The switch still works. */ }
    showLayer("letters",focus);
  };
  function mountRows(rows, group) {
    rows.forEach((items,index) => {
    const row = document.createElement("div");
    row.className = "key-row" + (group === desktop && index === 0 ? " utilities" : "");
    const arrows = document.createElement("div");
    arrows.className = "arrow-cluster";
    for (const item of items) {
      const button = document.createElement("button");
      button.type = "button"; button.disabled = true;
      if(item.quickId)button.dataset.quickKey=item.quickId;
      const face = keyFaces[item.label];
      const legend = document.createElement("span");
      legend.className = "key-legend";
      legend.textContent = face ? face[0] : item.label;
      if(/[\u05d0-\u05ea]/u.test(item.label)) button.lang="he";
      button.dataset.legend = String(Math.min(4, Array.from(legend.textContent).length));
      if (item.label === "⌫" || item.label === "Del") {
        button.dataset.deleteKey = "";
        const ns = "http://www.w3.org/2000/svg";
        const drawing = document.createElementNS(ns,"svg");
        drawing.setAttribute("viewBox","0 0 24 18");
        drawing.setAttribute("aria-hidden","true");
        const outline = document.createElementNS(ns,"path");
        outline.setAttribute("d", item.label === "⌫"
          ? "M9 2h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9L1 9 9 2zm4 4 6 6m0-6-6 6"
          : "M15 2H3a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h12l8-7-8-7zM5 6l6 6m0-6-6 6");
        drawing.append(outline);
        legend.replaceChildren(drawing);
      }
      if (item.layer === "language") {
        const ns = "http://www.w3.org/2000/svg";
        const globe = document.createElementNS(ns,"svg");
        globe.setAttribute("viewBox","0 0 24 24");
        globe.setAttribute("aria-hidden","true");
        const outline = document.createElementNS(ns,"path");
        outline.setAttribute("d","M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM2 12h20M12 2c2.8 2.7 4.2 6 4.2 10S14.8 19.3 12 22c-2.8-2.7-4.2-6-4.2-10S9.2 4.7 12 2Z");
        globe.append(outline);
        legend.replaceChildren(globe);
      }
      button.append(legend);
      if (/^[a-z\u05d0-\u05ea]$/.test(item.label) && item.shifted) button.classList.add("letter-key");
      if (item.layer) { button.classList.add("layer-key"); if (item.layer === "console") button.setAttribute("aria-label","Console keys"); if (item.layer === "language") button.classList.add("language-key"); }
      if (face) { button.setAttribute("aria-label",face[1]); button.title=face[1]; button.classList.add("symbol-key"); }
      button.style.setProperty("--weight",item.weight);
      if (item.mod) button.dataset.mod = item.mod;
      else if (item.bytes !== undefined) button.dataset.special = "";
      if (item.label === "⌫") button.setAttribute("aria-label","Backspace");
      else if (item.label === "↑") button.setAttribute("aria-label","Up");
      else if (item.label === "↓") button.setAttribute("aria-label","Down");
      else if (item.label === "←") button.setAttribute("aria-label","Left");
      else if (item.label === "→") button.setAttribute("aria-label","Right");
      function press() {
        if(button.disabled)return;
        if (item.layer === "language") { setLanguage(language === "en" ? "he" : "en",button.matches(":focus-visible")); return; }
        if (item.layer) { showLayer(item.layer, button.matches(":focus-visible")); return; }
        if (item.mod) mods[item.mod] = !mods[item.mod];
        else {
          if (mods.fn && fnCodes[item.label]) send(fnCodes[item.label]);
          else if (mods.cmd && item.label === "c") shortcuts.copy?.();
          else if (mods.cmd && item.label === "v") shortcuts.paste?.();
          else if (!mods.cmd) send(terminalKeyBytes(item,mods,shortcuts.applicationCursor?.()===true));
          mods.shift=mods.ctrl=mods.alt=mods.fn=mods.cmd=false;
        }
        paint();
      }
      const repeat = item.label === "⌫" ? bindKeyRepeat(button,press,{enabled:()=>shortcuts.canRepeat?.() ?? true,speed:()=>shortcuts.repeatSpeed?.() ?? "standard"}) : null;
      if (repeat) repeaters.push(repeat);
      button.addEventListener("click", event => { if (!repeat?.skipClick(event)) press(); });
      tracked.push([item,button,legend]);
      if (group === desktop && index===5 && /^[←↑↓→]$/.test(item.label)) arrows.append(button);
      else row.append(button);
    }
    if (arrows.childElementCount) row.append(arrows);
    group.append(row);
    });
  }
  const back = document.createElement("button");
  back.type = "button"; back.className = "console-back"; back.textContent = "ABC";
  back.setAttribute("aria-label","Back to letters");
  back.addEventListener("click",() => showLayer("letters",back.matches(":focus-visible")));
  mountRows(keyboardRows,desktop);
  for (const [name, rows] of Object.entries(mobileRows)) {
    const group = document.createElement("div");
    group.className = "mobile-" + name;
    mountRows(rows,group);
    mobile.append(group);
  }
  const navigation = document.createElement("div");
  navigation.className = "mobile-navigation";
  navigation.setAttribute("role","group");
  navigation.setAttribute("aria-label","Navigation and quick terminal keys");
  mountRows([arrowKeys,mobileQuickKeys],navigation);
  const quickRow=navigation.children[1];
  quickRow.className+=" mobile-quick-row";
  const quickButtons=new Map([...quickRow.children].map(button=>[button.dataset.quickKey,button]));
  function setQuickKeys(order,hidden){
    const settings=normalizeQuickKeys(order,hidden);
    const visible=settings.order.filter(id=>!settings.hidden.includes(id));
    quickRow.replaceChildren(...visible.map(id=>quickButtons.get(id)));
    quickRow.hidden=visible.length===0;
  }
  mobile.prepend(navigation);
  root.append(back,desktop,mobile);
  paint();
  document.addEventListener("visibilitychange",() => { if (document.hidden) clearTransient(); });
  if(typeof window!=="undefined")window.addEventListener("blur",clearTransient);
  return {setLanguage,clearTransient,setQuickKeys,setReady(ready) {
    if (!ready) clearTransient();
    for (const [,button] of tracked) button.disabled = !ready;
  }};
}

// A workspace list is treated as an atomic snapshot. Invalid or partial data
// must never authorize closing or switching a tab.
export function validateWorkspaceSnapshot(payload) {
  if (!payload || !Array.isArray(payload.tabs) || payload.tabs.length < 1 ||
      payload.tabs.length > 64 || typeof payload.atLimit !== "boolean") throw new Error("Invalid tab list");
  const ids = new Set(), indices = new Set();
  let active=0;
  for (const tab of payload.tabs) {
    if (!tab || typeof tab.id !== "string" || !/^@[0-9]{1,10}$/.test(tab.id) ||
        !Number.isSafeInteger(tab.index) || tab.index < 0 || typeof tab.active !== "boolean" ||
        ids.has(tab.id) || indices.has(tab.index)) throw new Error("Invalid tab row");
    ids.add(tab.id); indices.add(tab.index); if (tab.active) active++;
  }
  if (active !== 1) throw new Error("Invalid active tab");
  return {tabs:[...payload.tabs].sort((a,b)=>a.index-b.index),atLimit:payload.atLimit};
}

// Portable settings contain only these small, explicitly typed UI preferences.
const portableChoices={
  face:["system","menlo","courier","jetbrains","fira","inconsolata"],
  keyboard:[90,100,110,120],theme:["light","dark","system"],
  lineHeight:[1.15,1.3,1.5],repeatSpeed:["slow","standard","fast"],
  cursorStyle:["block","bar","underline"],scrollback:[500,1500,3000,5000],
  contrast:[1,4.5,7],language:["en","he"],keyboardTargets:["compact","large"]
};
const portableBooleans=["blink","repeatBackspace","screenReader"];
const portableFields=[...Object.keys(portableChoices),...portableBooleans,"fontSize","quickOrder","quickHidden"];
function exactKeys(value,keys){
  return !!value&&typeof value==="object"&&!Array.isArray(value)&&
    Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
}
function validatePortableSettings(value){
  if(!exactKeys(value,portableFields))throw new Error("Unknown or missing setting.");
  for(const [key,choices] of Object.entries(portableChoices)){
    if(!choices.includes(value[key]))throw new Error("A setting has an unsupported value.");
  }
  if(!portableBooleans.every(key=>typeof value[key]==="boolean")||
     !Number.isInteger(value.fontSize)||value.fontSize<10||value.fontSize>25)
    throw new Error("Invalid preference value.");
  for(const [list,full] of [[value.quickOrder,true],[value.quickHidden,false]]){
    if(!Array.isArray(list)||list.length>quickKeyIds.length||(full&&list.length!==quickKeyIds.length)||
       list.some(key=>!quickKeyIds.includes(key))||new Set(list).size!==list.length)
      throw new Error("Invalid quick-key preferences.");
  }
  return Object.fromEntries(portableFields.map(key=>[key,Array.isArray(value[key])?[...value[key]]:value[key]]));
}
export function serializeTerminalPreferences(source){
  const data=validatePortableSettings(Object.fromEntries(portableFields.map(key=>[key,source[key]])));
  return JSON.stringify({format:"osher-terminal-preferences",version:1,preferences:data},null,2);
}
export function parseTerminalPreferences(input){
  if(typeof input!=="string"||input.length>8192)throw new Error("Preference file is too large.");
  let value;
  try{value=JSON.parse(input);}catch{throw new Error("Enter a valid JSON preference profile.");}
  if(!exactKeys(value,["format","version","preferences"])||value.format!=="osher-terminal-preferences"||value.version!==1)
    throw new Error("Unsupported preference profile.");
  return validatePortableSettings(value.preferences);
}
export function compareTerminalPreferences(current,next){
  return portableFields.filter(key=>JSON.stringify(current[key])!==JSON.stringify(next[key]))
    .map(key=>({key,before:current[key],after:next[key]}));
}
export function normalizeLocalSearch(value){
  if(typeof value!=="string"||value.length<1||value.length>256||!value.trim()||
     /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(value))return null;
  return value;
}
export function normalizeWorkspaceLabel(value) {
  if(typeof value!=="string")return null;
  const label=value.trim();
  // Plain text only, no control or concealment characters; a short local
  // label cannot become a shell argument or persisted server identity.
  if(label.length>48||[...label].length>24||/[\u0000-\u001f\u007f-\u009f\u200b\u200e-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/u.test(label))return null;
  return label;
}
export async function boundedWorkspaceRequest(request,path,options,{
  needsConflictBody=false,timeoutMs=4500,schedule=setTimeout,cancel=clearTimeout,
  makeController=()=>typeof AbortController==="function"?new AbortController():null,
}={}){
  const controller=makeController();
  let timer;
  const deadline=new Promise((_,reject)=>{
    timer=schedule(()=>{
      controller?.abort();
      reject(new Error("Workspace response timed out"));
    },timeoutMs);
  });
  const read=async()=>{
    const response=await request(path,{...options,signal:controller?.signal});
    const payload=response.ok || (needsConflictBody&&response.status===409)?await response.json():null;
    return {ok:response.ok,status:response.status,payload};
  };
  try{return await Promise.race([read(),deadline]);}
  finally{cancel(timer);}
}
export function setupWorkspaceTabs(doc = document, {
  request = fetch, Observer = MutationObserver, repeat = setInterval,
  confirmClose = prompt => window.confirm(prompt)
} = {}) {
  const strip = doc.getElementById("workspace-tabs");
  const state = doc.getElementById("state");
  if (!strip || !state) return;
  const list = strip.querySelector("[data-workspace-list]");
  const add = strip.querySelector("[data-workspace-add]");
  const refresh = strip.querySelector("[data-workspace-refresh]");
  const status = strip.querySelector("[data-workspace-status]");
  let polling = false, supported = true, atLimit = false, fresh = false, accessDenied=false, observedWorkspace=false;
  let epoch=0, selectionRevision=0, wasReady=false, hadConnection=false, action = null, applying=false, buttons = new Map(), activeId;
  let previousScope;
  function pasteScope(){
    // Readiness is scoped to the observed connection epoch, not merely the raw
    // live attribute before its mutation observer has invalidated old state.
    if(!ready()||!wasReady||!hadConnection)return null;
    if(!supported)return "single:"+epoch;
    return fresh&&!action&&buttons.has(activeId)?[epoch,selectionRevision,activeId].join(":"):null;
  }
  const labels=new Map();
  const staleNotice="Tabs need refreshing before changes.";
  const accessNotice="Workspace access denied. Reconnect to refresh authorization.";
  const ready = () => state.dataset.ready === "true" && !doc.hidden;
  const message = text => { status.textContent = text; status.hidden = !text; };
  const controls = () => {
    const blocked = !ready() || !fresh || !!action || accessDenied;
    strip.dataset.fresh = String(fresh && ready());
    for (const {select,close} of buttons.values()) {
      select.setAttribute("aria-disabled",String(blocked));
      close.setAttribute("aria-disabled",String(blocked || buttons.size < 2));
      close.hidden = buttons.size < 2;
    }
    add.setAttribute("aria-disabled",String(blocked || atLimit));
    add.title = !fresh ? "Refresh tabs before creating a new one" : atLimit ? "Tab limit reached" : "New tab";
    if(refresh){
      refresh.hidden=!ready()||fresh||!supported||accessDenied;
      refresh.disabled=polling||!!action;
    }
    strip.setAttribute("aria-busy",String(!!action || polling));
    const scope=pasteScope();
    if(scope!==previousScope){
      previousScope=scope;
      doc.dispatchEvent?.(new Event("osher-workspace-context-change"));
    }
  };
  async function fetchTabs(method="GET",suffix="",id) {
    const headers = method === "POST" ? {"X-Osher-Workspace":"1"} : {};
    if (id) headers["X-Osher-Window"] = id;
    return boundedWorkspaceRequest(request,"/workspace-tabs"+suffix,{
      method,headers,mode:"same-origin",credentials:"same-origin",cache:"no-store",
      referrerPolicy:method === "POST" ? "origin" : "no-referrer",
      redirect:"error"
    }, {needsConflictBody:suffix==="/close"});
  }
  function moveFocus(event,tabId) {
    const ids=[...buttons.keys()], position=ids.indexOf(tabId);
    const target=event.key==="Home" ? 0 : event.key==="End" ? ids.length-1 :
      event.key==="ArrowLeft" ? Math.max(0,position-1) :
      event.key==="ArrowRight" ? Math.min(ids.length-1,position+1) : -1;
    if(target<0)return;
    event.preventDefault();
    buttons.get(ids[target])?.select.focus({preventScroll:false});
  }
  function paintLabel(entry,tabId,index){
    entry.index=index;
    const generic="Tab "+(index+1),label=labels.get(tabId)||"";
    const name=label||generic;
    const signature=generic+"\u0000"+label;
    if(entry.labelSignature===signature)return;
    entry.labelSignature=signature;
    entry.select.textContent=name;
    entry.select.setAttribute("aria-label",label?generic+": "+label:generic);
    entry.close.setAttribute("aria-label","Close "+name);
    entry.close.title="Close "+name;
  }
  async function render(response, expectedEpoch) {
    const {tabs,atLimit:limit} = validateWorkspaceSnapshot(response.payload);
    if (!ready() || epoch !== expectedEpoch) return false;
    observedWorkspace=true;
    const focused = doc.activeElement;
    const focusId = focused?.dataset?.workspaceId;
    const next = new Map();
    for (const tab of tabs) {
      let entry = buttons.get(tab.id);
      if (!entry) {
        const row = doc.createElement("span");
        row.className = "workspace-tab";
        const select = doc.createElement("button");
        const close = doc.createElement("button");
        select.type = close.type = "button";
        const tabId = tab.id;
        select.dataset.workspaceId = close.dataset.workspaceId = tabId;
        close.dataset.workspaceClose = "";
        close.textContent = "×";
        select.addEventListener("click",()=>choose("/select",tabId));
        select.addEventListener("keydown",event=>moveFocus(event,tabId));
        close.addEventListener("click",()=>{
          if (!supported || action || !fresh || !ready() || buttons.size < 2) return;
          if (confirmClose("Close "+select.textContent+"? Any jobs running in this tab will be terminated.")) {
            choose("/close",tabId);
          }
        });
        row.replaceChildren(select,close);
        entry = {row,select,close};
      }
      paintLabel(entry,tab.id,tab.index);
      if(entry.active!==tab.active){
        entry.active=tab.active;
        entry.select.setAttribute("aria-pressed",String(tab.active));
        entry.select.setAttribute("aria-current",String(tab.active));
      }
      next.set(tab.id,entry);
    }
    const nextActive=tabs.find(tab=>tab.active).id;
    if (Array.from(buttons.keys()).join(",") !== Array.from(next.keys()).join(",")) {
      list.replaceChildren(...Array.from(next.values(), entry=>entry.row));
      if (focusId) {
        const match = next.get(focusId);
        const fallback = next.get(nextActive)?.select || add;
        const restore = match ? (focused===match.close && next.size>1 ? match.close : match.select) : fallback;
        restore.focus({preventScroll:true});
      }
    }
    if (activeId!==nextActive) {
      selectionRevision++;
      next.get(nextActive)?.select.scrollIntoView?.({block:"nearest",inline:"nearest"});
    }
    activeId=nextActive;
    for(const id of labels.keys())if(!next.has(id))labels.delete(id);
    buttons = next;
    atLimit = limit;
    strip.hidden = false;
    fresh=true;
    if(status.textContent===staleNotice||status.textContent===accessNotice)message("");
    controls();
    return true;
  }
  function choose(suffix,id) {
    if (!supported || action || !fresh || !ready()) return;
    if (suffix==="/new" && atLimit) { message("Tab limit reached."); return; }
    if (suffix==="/select" && (!buttons.has(id) || id===activeId)) return;
    if (suffix==="/close" && (!buttons.has(id) || buttons.size < 2)) return;
    action = {suffix,id,epoch};
    message("");
    controls();
    if (!polling) void apply();
  }
  async function apply() {
    const pending=action;
    if(!pending)return;
    const {suffix,id,epoch:expected}=pending;
    let refresh=false;
    applying=true;
    const generic = suffix==="/new" ? "New tab" : suffix==="/close" ? "Close tab" : "Switch tab";
    const uncertain = generic + ": result uncertain. Refreshing tabs; check before retrying.";
    try {
      if (!ready() || !supported || !fresh || epoch!==expected) { message(staleNotice);return; }
      // A GET may have changed state since the user's tap. Re-check before
      // sending, especially for a close or a concurrent new-tab request.
      if ((suffix==="/new" && atLimit) ||
          (suffix==="/close" && (!buttons.has(id) || buttons.size<2)) ||
          (suffix==="/select" && (!buttons.has(id) || id===activeId))) {
        message("Tabs changed. Check the current selection before retrying.");return;
      }
      const response = await fetchTabs("POST",suffix,id);
      if(!ready()||epoch!==expected){fresh=false;refresh=true;message(uncertain);return;}
      if (!response.ok) {
        if (response.status===409 && suffix==="/new") { atLimit=true; message("Tab limit reached."); }
        else if (response.status===409 && suffix==="/close") {
          const {error} = response.payload||{};
          message(error==="last" ? "The last tab cannot be closed." : "This tab could not be safely closed.");
          fresh=false;refresh=true;
        }
        else if (response.status===429) message("Terminal is busy. Try again.");
        else if (response.status===401 || response.status===403) {
          fresh=false;accessDenied=true;observedWorkspace=true;strip.hidden=false;message(accessNotice);
        }
        else {fresh=false;refresh=true;message(uncertain);}
        return;
      }
      if(!await render(response,expected)){fresh=false;refresh=true;message(uncertain);}
    } catch { fresh=false;refresh=true;message(uncertain); }
    finally {
      applying=false;
      if(action===pending)action=null;
      controls();
      if(refresh&&ready())void poll();
    }
  }
  async function poll() {
    if (!supported || accessDenied || polling || applying || !ready()) return;
    polling=true;
    const expected=epoch;
    controls();
    try {
      const response = await fetchTabs();
      if(!ready()||epoch!==expected)return;
      if (response.status===404) {
        fresh=false;
        // An initial absent workspace endpoint permits single-session mode.
        // A route already observed or denied must never silently downgrade.
        if(!observedWorkspace){supported=false;strip.hidden=true;return;}
        strip.hidden=false;message(staleNotice);return;
      }
      if(response.status===401||response.status===403){
        fresh=false;accessDenied=true;observedWorkspace=true;strip.hidden=false;message(accessNotice);return;
      }
      if (!response.ok) throw new Error("Tab lookup failed");
      await render(response,expected);
    } catch {
      // Do not present a failed refresh as verified state.
      if(epoch===expected){fresh=false;strip.hidden=false;if(!status.textContent)message(staleNotice);}
    }
    finally {
      polling=false;
      controls();
      if (action && !applying) {
        if(fresh&&ready()&&action.epoch===epoch)void apply();
        else {action=null;message(accessDenied?accessNotice:staleNotice);controls();}
      }
      else if(ready()&&epoch!==expected)void poll();
    }
  }
  const observe = () => {
    const connected=state.dataset.ready==="true";
    if(connected!==hadConnection){
      hadConnection=connected;accessDenied=false;
      // A new transport must discover capability again; a prior absent
      // endpoint must not stay trusted after a reconnect.
      if(connected)supported=true;
    }
    const next=ready();
    if(next!==wasReady){
      ++epoch;wasReady=next;fresh=false;
      labels.clear();
      for(const [id,entry] of buttons)paintLabel(entry,id,entry.index);
      if(!next&&!applying&&action){action=null;message(staleNotice);}
      if(!next&&!strip.hidden&&!status.textContent)message(staleNotice);
    }
    controls();if(next)void poll();
  };
  add.addEventListener("click",()=>choose("/new"));
  refresh?.addEventListener("click",()=>{if(!refresh.disabled&&!refresh.hidden)void poll();});
  new Observer(observe).observe(state,{attributes:true,attributeFilter:["data-ready"]});
  doc.addEventListener("visibilitychange",observe);
  repeat(poll,5000);
  observe();
  return {
    pasteScope,
    labelSnapshot(){
      return ready()&&fresh&&!action&&buttons.has(activeId)?{id:activeId,epoch,label:labels.get(activeId)||""}:null;
    },
    setActiveLabel(expected,value){
      const clean=normalizeWorkspaceLabel(value);
      if(clean===null||!expected||expected.epoch!==epoch||!ready()||!fresh||action||activeId!==expected.id||!buttons.has(activeId))return false;
      if(clean)labels.set(activeId,clean);else labels.delete(activeId);
      const entry=buttons.get(activeId);paintLabel(entry,activeId,entry.index);
      return true;
    }
  };
}
// Compare only observed local state. A remote workspace may change between
// polls; this is not an atomic guarantee of the remote shell's target.
export function samePasteContext(expected,current){
  return !!expected && !!current && expected.socket===current.socket &&
    expected.workspace===current.workspace && expected.visibility===current.visibility &&
    expected.bracketed===current.bracketed;
}
export const workspaceTabs = typeof document !== "undefined" && typeof MutationObserver !== "undefined" ? setupWorkspaceTabs() : null;

export function createConnectionDiagnostics(now=Date.now) {
  let phase="Not connected",ready=false,attempts=0,interruptions=0,connectedAt=null,lastTransition=now(),lastOutputAt=null,attemptAt=null,firstOutputDelay=null;
  return {
    record(text,nextReady) {
      if(text===phase && nextReady===ready)return;
      const at=now();
      if(text==="Connecting…"){attempts++;attemptAt=at;lastOutputAt=null;firstOutputDelay=null;}
      if(nextReady&&!ready)connectedAt=at;
      if(!nextReady&&ready){interruptions++;connectedAt=null;lastOutputAt=null;}
      phase=text;ready=nextReady;lastTransition=at;
    },
    output(){
      if(!ready)return;
      const at=now();lastOutputAt=at;
      if(firstOutputDelay===null&&attemptAt!==null)firstOutputDelay=Math.max(0,at-attemptAt);
    },
    snapshot() {
      const at=now();
      return {phase,ready,attempts,interruptions,connectedSeconds:ready&&connectedAt!==null?Math.max(0,Math.floor((at-connectedAt)/1000)):null,
        transition: new Date(lastTransition).toISOString(),captured:new Date(at).toISOString(),
        lastOutputSeconds:ready&&lastOutputAt!==null?Math.max(0,Math.floor((at-lastOutputAt)/1000)):null,
        firstOutputDelay:ready?firstOutputDelay:null};
    }
  };
}
export function terminalConnectionGuidance(phase,online,tabsFresh){
  if(!online||phase==="Offline")return "Browser is offline. Check your network; no terminal input is queued.";
  if(phase==="Reload to sign in"||phase==="Reload to reconnect")return "Use Reconnect to follow the normal sign-in flow. Authorization is never bypassed.";
  if(phase==="Render limit reached")return "Local renderer stopped after excessive output. Reconnect manually when ready; no input will be replayed.";
  if(phase==="Session closed"||phase==="Reconnect needed")return "Session is not connected. Use Reconnect to try again; no input is replayed.";
  if(phase==="Connecting…"||phase==="Opening terminal…"||phase==="Reconnecting…")return "Waiting for connection and terminal output. Do not send input until Live.";
  if(phase==="Connected"&&!tabsFresh)return "Terminal is connected, but workspace state is not verified. Refresh tabs before changing them.";
  if(phase==="Connected")return "Connected. A silent shell does not necessarily indicate a network failure.";
  return "Connection state is not confirmed yet.";
}
export function safeDiagnosticsText(snapshot,{online,rows,columns,theme,tabsFresh,renderQueue,geometryPending}) {
  return [
    "Osher Terminal | local diagnostics",
    "Captured (UTC): "+snapshot.captured,
    "Browser network: "+(online?"Online":"Offline"),
    "Terminal: "+snapshot.phase,
    "Connection attempts this page: "+snapshot.attempts,
    "Interruptions this page: "+snapshot.interruptions,
    "Connected seconds: "+(snapshot.connectedSeconds??"Not connected"),
    ...(Number.isSafeInteger(snapshot.lastOutputSeconds)?["Seconds since last terminal output: "+snapshot.lastOutputSeconds]:[]),
    ...(Number.isSafeInteger(snapshot.firstOutputDelay)?["Time to first output (ms): "+snapshot.firstOutputDelay]:[]),
    "Last state change (UTC): "+snapshot.transition,
    "Geometry: "+columns+" × "+rows,
    "Theme: "+theme,
    "Workspace list: "+(tabsFresh?"Verified on this connection":"Not verified"),
    ...(typeof geometryPending==="boolean"?["Geometry update pending: "+(geometryPending?"Yes":"No")]:[]),
    ...(renderQueue&&Number.isSafeInteger(renderQueue.queuedFrames)&&renderQueue.queuedFrames>=0&&
      Number.isSafeInteger(renderQueue.pendingBytes)&&renderQueue.pendingBytes>=0?
      ["Local renderer queued frames: "+renderQueue.queuedFrames,
       "Local renderer pending bytes: "+renderQueue.pendingBytes,
       "Local renderer capacity reached: "+(renderQueue.failed===true?"Yes":"No")]:[]),
  ].join("\n");
}

// Keep at most one xterm write in flight. On overload, close the current
// transport rather than dropping a prefix/suffix within a terminal stream.
// Queued bytes exist only in this page's memory and are never logged.
export function createOrderedRenderer({write,reset,overflow,maxBytes=4*1024*1024,maxFrames=256}) {
  let queue=[],queuedBytes=0,inFlight=0,writing=false,needsReset=true,failed=false;
  function clearPending(){queue=[];queuedBytes=0;needsReset=true;}
  function fail(){
    if(failed)return;
    failed=true;clearPending();overflow();
  }
  function drain(){
    if(writing||failed||!queue.length)return;
    const frame=queue.shift();
    queuedBytes-=frame.byteLength;
    writing=true;inFlight=frame.byteLength;
    let completed=false;
    const done=()=>{
      if(completed)return;completed=true;writing=false;inFlight=0;queueMicrotask(drain);
    };
    try {
      if(needsReset){needsReset=false;reset();}
      write(frame,done);
    } catch {
      if(!completed){completed=true;writing=false;inFlight=0;}
      fail();
    }
  }
  return {
    start(){clearPending();failed=false;},
    stop(){clearPending();failed=false;},
    enqueue(frame){
      if(failed||!(frame instanceof Uint8Array)||!frame.byteLength)return false;
      if(queue.length>=maxFrames||queuedBytes+inFlight+frame.byteLength>maxBytes){fail();return false;}
      queue.push(frame);queuedBytes+=frame.byteLength;drain();return true;
    },
    get stats(){return {queuedFrames:queue.length,pendingBytes:queuedBytes+inFlight,writing,failed};},
  };
}
