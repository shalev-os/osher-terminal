export function resilientConnection({ connect, visible, online, now = Date.now, set = setTimeout, clear = clearTimeout, status, restored, stopped, probeAfter = 12000 }) {
  let socket, timer, retry = 0, generation = 0, suspendedAt = null, ended = false, policyStop = false, connecting = false, deadline;
  let ready = false, unexplainedFailures = 0;
  const delays = [350, 900, 2000, 4000, 8000, 15000, 30000];
  const cancel = () => { clear(timer); timer = undefined; };
  const current = () => ready && socket?.readyState === 1;
  function schedule() {
    if (ended || policyStop || connecting || !visible() || !online() || timer !== undefined || current()) return;
    if (retry >= delays.length) { status("Reconnect needed", false); return; }
    timer = set(() => { timer = undefined; open(); }, delays[retry++]);
  }
  function discard() {
    ++generation;
    clear(deadline);
    connecting = ready = false;
    const previous = socket; socket = undefined;
    if (previous && previous.readyState < 2) previous.close(1000, "Resume terminal");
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
    background() { if (suspendedAt === null) suspendedAt = now(); cancel(); },
    foreground() {
      const gap = suspendedAt === null ? 0 : now() - suspendedAt;
      suspendedAt = null;
      if (ended || policyStop || !visible()) return;
      if (gap >= probeAfter) { discard(); stopped(); }
      retry = 0;
      if (!current()) open();
    },
    offline() { cancel(); discard(); stopped(); if (!policyStop) status("Offline", false); },
    online() { if (!ended && !policyStop) { retry = 0; open(); } },
    manual() { if (!ended) { policyStop = false; retry = 0; unexplainedFailures = 0; discard(); stopped(); open(); } },
    stop() { ended = true; cancel(); discard(); stopped(); },
    get socket() { return current() ? socket : undefined; },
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
export function terminalKeyBytes(item, mods) {
  if (item.bytes !== undefined) {
    const param = 1 + Number(mods.shift) + 2*Number(mods.alt) + 4*Number(mods.ctrl);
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
  Space:["","Space"],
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
      const face = keyFaces[item.label];
      const legend = document.createElement("span");
      legend.className = "key-legend";
      legend.textContent = face ? face[0] : item.label;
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
        if (item.layer === "language") { setLanguage(language === "en" ? "he" : "en",button.matches(":focus-visible")); return; }
        if (item.layer) { showLayer(item.layer, button.matches(":focus-visible")); return; }
        if (item.mod) mods[item.mod] = !mods[item.mod];
        else {
          if (mods.fn && fnCodes[item.label]) send(fnCodes[item.label]);
          else if (mods.cmd && item.label === "c") shortcuts.copy?.();
          else if (mods.cmd && item.label === "v") shortcuts.paste?.();
          else if (!mods.cmd) send(terminalKeyBytes(item,mods));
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
  navigation.setAttribute("aria-label","Arrow keys");
  mountRows([arrowKeys],navigation);
  mobile.prepend(navigation);
  root.append(back,desktop,mobile);
  paint();
  document.addEventListener("visibilitychange",() => { if (document.hidden) clearTransient(); });
  return {setLanguage,clearTransient,setReady(ready) {
    if (!ready) clearTransient();
    for (const [,button] of tracked) button.disabled = !ready;
  }};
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
  const status = strip.querySelector("[data-workspace-status]");
  let polling = false, supported = true, atLimit = false;
  let action = null, buttons = new Map();
  const ready = () => state.dataset.ready === "true" && !doc.hidden;
  const message = text => { status.textContent = text; status.hidden = !text; };
  const controls = () => {
    const blocked = !ready() || !!action;
    for (const {select,close} of buttons.values()) {
      select.setAttribute("aria-disabled",String(blocked));
      close.setAttribute("aria-disabled",String(blocked || buttons.size < 2));
      close.hidden = buttons.size < 2;
    }
    add.setAttribute("aria-disabled",String(blocked || atLimit));
    add.title = atLimit ? "Tab limit reached" : "New tab";
    strip.setAttribute("aria-busy",String(!!action));
  };
  async function fetchTabs(method="GET",suffix="",id) {
    const headers = method === "POST" ? {"X-Osher-Workspace":"1"} : {};
    if (id) headers["X-Osher-Window"] = id;
    return request("/workspace-tabs"+suffix,{
      method,headers,mode:"same-origin",credentials:"same-origin",cache:"no-store",
      // Origin is required for mutations. The document's no-referrer policy
      // can serialize a same-origin POST's Origin as null in Safari.
      referrerPolicy:method === "POST" ? "origin" : "no-referrer",
      redirect:"error",signal:typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(4500) : undefined
    });
  }
  async function render(response) {
    const {tabs,atLimit:limit} = await response.json();
    if (!Array.isArray(tabs)) throw new Error("Invalid tab list");
    const focused = doc.activeElement;
    const focusId = focused?.dataset?.workspaceId;
    const next = new Map();
    for (const tab of tabs) {
      if (!/^@[0-9]{1,10}$/.test(tab.id) || !Number.isSafeInteger(tab.index) || tab.index < 0) continue;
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
        close.addEventListener("click",()=>{
          if (!supported || action || !ready() || buttons.size < 2) return;
          if (confirmClose("Close "+select.textContent+"? Any jobs running in this tab will be terminated.")) {
            choose("/close",tabId);
          }
        });
        row.replaceChildren(select,close);
        entry = {row,select,close};
      }
      entry.select.textContent = "Tab " + (tab.index + 1);
      entry.close.setAttribute("aria-label","Close "+entry.select.textContent);
      entry.close.title = "Close "+entry.select.textContent;
      entry.select.setAttribute("aria-pressed",String(tab.active===true));
      next.set(tab.id,entry);
    }
    if (Array.from(buttons.keys()).join(",") !== Array.from(next.keys()).join(",")) {
      list.replaceChildren(...Array.from(next.values(), entry=>entry.row));
      if (focusId) {
        const match = next.get(focusId);
        const fallback = next.get(tabs.find(tab=>tab.active)?.id)?.select || add;
        const restore = match ? (focused===match.close && next.size>1 ? match.close : match.select) : fallback;
        restore.focus({preventScroll:true});
      }
    }
    buttons = next;
    atLimit = limit===true;
    strip.hidden = false;
    controls();
  }
  function choose(suffix,id) {
    if (!supported || action || !ready()) return;
    if (suffix==="/new" && atLimit) { message("Tab limit reached."); return; }
    if (suffix==="/close" && (!buttons.has(id) || buttons.size < 2)) return;
    action = {suffix,id};
    message("");
    controls();
    // Let a periodic GET finish before sending a write. Never drop the click
    // merely because a read is in flight, or race the backend's busy guard.
    if (!polling) void apply();
  }
  async function apply() {
    const {suffix,id} = action;
    const generic = suffix==="/new" ? "Could not open tab. Try again." :
      suffix==="/close" ? "Could not close tab. Try again." : "Could not switch tab. Try again.";
    try {
      if (!ready() || !supported) throw new Error(generic);
      const response = await fetchTabs("POST",suffix,id);
      if (!response.ok) {
        if (response.status===409 && suffix==="/new") { atLimit=true; message("Tab limit reached."); }
        else if (response.status===409 && suffix==="/close") {
          const {error} = await response.json();
          message(error==="last" ? "The last tab cannot be closed." : "This tab could not be safely closed.");
        }
        else if (response.status===429) message("Terminal is busy. Try again.");
        else if (response.status===401 || response.status===403) message("Access denied. Reconnect and try again.");
        else message(generic);
        return;
      }
      await render(response);
    } catch { message(generic); }
    finally { action=null; controls(); }
  }
  async function poll() {
    if (!supported || polling || action || !ready()) return;
    polling=true;
    try {
      const response = await fetchTabs();
      if (response.status===404) { supported=false; strip.hidden=true; return; }
      if (response.ok) await render(response);
    } catch { /* Keep the last known tabs and any action error. */ }
    finally {
      polling=false;
      if (action) void apply();
    }
  }
  const observe = () => { controls(); if (ready()) void poll(); };
  add.addEventListener("click",()=>choose("/new"));
  new Observer(observe).observe(state,{attributes:true,attributeFilter:["data-ready"]});
  doc.addEventListener("visibilitychange",observe);
  repeat(poll,5000);
  observe();
}
if (typeof document !== "undefined" && typeof MutationObserver !== "undefined") setupWorkspaceTabs();
