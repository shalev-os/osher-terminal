import { resilientConnection, mountKeyboard } from "./connection.mjs";
import { Terminal } from "/vendor/xterm.mjs";
import { FitAddon } from "/vendor/addon-fit.mjs";
import { SearchAddon } from "/vendor/addon-search.mjs";
const id = name => document.getElementById(name);
const clock = id("local-time");
if (clock) {
  const timeFormat = new Intl.DateTimeFormat("en-GB", {timeZone:"Asia/Jerusalem", hour:"2-digit", minute:"2-digit", hourCycle:"h23"});
  let clockTimer;
  function updateClock() {
    clearTimeout(clockTimer);
    const now = new Date();
    clock.textContent = timeFormat.format(now);
    clock.dateTime = now.toISOString();
    if (!document.hidden) clockTimer = setTimeout(updateClock, 60000 - now.getTime() % 60000 + 25);
  }
  document.addEventListener("visibilitychange", updateClock);
  updateClock();
}
const fontKey = "osher-terminal-font-size-v2";
const savedSize = (() => {
  try { const n = Number(localStorage.getItem(fontKey)); return n >= 10 && n <= 25 ? n : null; }
  catch { return null; }
})();
const defaultFace = '"SF Mono", SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace';
const fonts = {system:defaultFace, menlo:'Menlo, Monaco, monospace', courier:'"Courier New", Courier, monospace'};
const defaults = {face:"system", keyboard:100, blink:true};
const appearanceKey = "osher-terminal-appearance-v1";
function loadAppearance() {
  try {
    const p = JSON.parse(localStorage.getItem(appearanceKey));
    if (!p || typeof p !== "object") return {...defaults};
    return {
      face: Object.hasOwn(fonts,p.face) ? p.face : defaults.face,
      keyboard:[90,100,110,120].includes(p.keyboard) ? p.keyboard : defaults.keyboard,
      blink:typeof p.blink==="boolean" ? p.blink : defaults.blink,
    };
  } catch { return {...defaults}; }
}
let appearance = loadAppearance();
const terminal = new Terminal({ cursorBlink: appearance.blink, fontSize: savedSize ?? 14, fontFamily: fonts[appearance.face], fontWeight: "normal", fontWeightBold: "bold", lineHeight: 1.30, scrollback: 1500, macOptionIsMeta: true, theme: { background: "#f7f7f8", foreground: "#151820", cursor: "#2449e8", selectionBackground: "#d7e2ff", black: "#151820", red: "#9b293b", green: "#186548", yellow: "#80520c", blue: "#2449e8", magenta: "#764476", cyan: "#126379", white: "#4e5663", brightBlack: "#5d6471", brightRed: "#a72a3b", brightGreen: "#137752", brightYellow: "#82530b", brightBlue: "#1b48aa", brightMagenta: "#804c87", brightCyan: "#0e6b80", brightWhite: "#151820" } });
const fit = new FitAddon(), search = new SearchAddon();
terminal.loadAddon(fit); terminal.loadAddon(search); terminal.open(id("screen")); fit.fit();
const enc = new TextEncoder();
const send = (type, data) => {
  const socket = connection.socket;
  if (!socket || socket.bufferedAmount > 65536 || document.hidden) return;
  socket.send(enc.encode(type + data));
};
const resize = () => { fit.fit(); send("1", JSON.stringify({columns:terminal.cols, rows:terminal.rows})); };
const settingsButton = document.createElement("button");
settingsButton.type = "button";
settingsButton.id = "settings-button";
settingsButton.className = "icon-action";
settingsButton.setAttribute("aria-label","Terminal settings");
settingsButton.setAttribute("aria-haspopup","dialog");
settingsButton.title = "Terminal settings";
settingsButton.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2l2 3 3.5-.2.8 3.4 3 1.8-1 3.3 1 3.3-3 1.8-.8 3.4L14 22l-2-3-2 3-3.5-.2-.8-3.4-3-1.8 1-3.3-1-3.3 3-1.8.8-3.4L10 5z"/><circle cx="12" cy="12" r="3"/></svg>';
id("find").before(settingsButton);
const settingsDialog = document.createElement("dialog");
settingsDialog.id = "settings-dialog";
settingsDialog.setAttribute("aria-labelledby","settings-heading");
settingsDialog.innerHTML = '<h2 id="settings-heading">Terminal settings</h2><form method="dialog"><div class="setting-row"><label for="setting-face">Terminal font</label><select id="setting-face"><option value="system">System Mono</option><option value="menlo">Menlo</option><option value="courier">Courier</option></select></div><div class="setting-row"><label for="setting-size">Terminal text size</label><output id="setting-size-label" for="setting-size"></output><input id="setting-size" type="range" min="10" max="25" step="1"></div><div class="setting-row"><label for="setting-keys">Keyboard text size</label><select id="setting-keys"><option value="90">90%</option><option value="100">100%</option><option value="110">110%</option><option value="120">120%</option></select></div><div class="setting-row"><label for="setting-blink">Blinking cursor</label><input type="checkbox" id="setting-blink"></div><small>Changes apply immediately and stay on this device.</small><div class="settings-actions"><button type="button" id="settings-reset">Reset</button><button value="done">Done</button></div></form>';
document.querySelector("main").append(settingsDialog);
function syncSettings() {
  id("setting-face").value = appearance.face;
  id("setting-size").value = String(terminal.options.fontSize);
  id("setting-size-label").value = terminal.options.fontSize + " px";
  id("setting-keys").value = String(appearance.keyboard);
  id("setting-blink").checked = appearance.blink;
}
function applyAppearance(save = true) {
  terminal.options.fontFamily = fonts[appearance.face];
  terminal.options.cursorBlink = appearance.blink;
  document.querySelector("main").style.setProperty("--keyboard-size",String(appearance.keyboard / 100));
  if (save) {
    try { localStorage.setItem(appearanceKey,JSON.stringify(appearance)); } catch { /* Private browsing may disable storage. */ }
  }
}
settingsButton.addEventListener("click",() => { syncSettings(); settingsDialog.showModal(); });
id("setting-face").addEventListener("change",event => {
  if (!Object.hasOwn(fonts,event.target.value)) return;
  appearance.face = event.target.value; applyAppearance(); resize();
});
id("setting-keys").addEventListener("change",event => {
  const n = Number(event.target.value);
  if (![90,100,110,120].includes(n)) return;
  appearance.keyboard = n; applyAppearance();
});
id("setting-blink").addEventListener("change",event => {
  appearance.blink = event.target.checked; applyAppearance();
});
id("setting-size").addEventListener("input",event => setFontSize(Number(event.target.value)));
id("settings-reset").addEventListener("click",() => {
  appearance = {...defaults}; applyAppearance(false);
  setFontSize(14,false);
  try { localStorage.removeItem(appearanceKey); localStorage.removeItem(fontKey); } catch { /* Reset still applies. */ }
  syncSettings();
});
applyAppearance(false);
const pasteButton = document.createElement("button");
pasteButton.type = "button";
pasteButton.id = "paste-button";
pasteButton.className = "icon-action";
pasteButton.setAttribute("aria-label", "Paste into terminal");
pasteButton.title = "Paste into terminal";
pasteButton.disabled = true;
pasteButton.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="3" width="8" height="4" rx="1"/><path d="M8 5H6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2m-8 8h8m-8 4h5"/></svg>';
id("reconnect").before(pasteButton);
const copyButton = document.createElement("button");
copyButton.type = "button";
copyButton.id = "copy-button";
copyButton.className = "icon-action";
copyButton.setAttribute("aria-label","Copy from terminal");
copyButton.title = "Copy from terminal";
copyButton.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>';
pasteButton.before(copyButton);
const copyDialog = document.createElement("dialog");
copyDialog.id = "copy-dialog";
copyDialog.setAttribute("aria-labelledby","copy-heading");
copyDialog.innerHTML = '<h2 id="copy-heading">Copy from terminal</h2><label for="copy-value">Select the text you want to copy</label><textarea id="copy-value" rows="6" readonly></textarea><div class="paste-actions"><button type="button" id="copy-close">Done</button></div>';
document.querySelector("main").append(copyDialog);
const copyValue = id("copy-value");
const copyConfirmation = document.createElement("div");
copyConfirmation.className = "sr-only";
copyConfirmation.setAttribute("role","status");
copyButton.after(copyConfirmation);
function visibleTerminalText() {
  const buffer = terminal.buffer.active, lines = [];
  for (let n = buffer.viewportY; n < Math.min(buffer.length,buffer.viewportY + terminal.rows); n++) {
    const line = buffer.getLine(n);
    if (!line) continue;
    if (line.isWrapped && lines.length) lines[lines.length-1] += line.translateToString(true);
    else lines.push(line.translateToString(true));
  }
  return lines.join("\n").trimEnd();
}
function chooseText(text, selectAll) {
  copyValue.value = text;
  copyDialog.showModal();
  copyValue.focus({preventScroll:true});
  if (selectAll) copyValue.select();
  else copyValue.setSelectionRange(0,0);
}
let confirmationTimer;
async function copyFromTerminal() {
  const selected = terminal.getSelection();
  if (!selected) { chooseText(visibleTerminalText(),false); return; }
  try { await navigator.clipboard.writeText(selected); }
  catch { chooseText(selected,true); return; }
  copyButton.dataset.copied = "true";
  copyConfirmation.textContent = "Copied";
  clearTimeout(confirmationTimer);
  confirmationTimer = setTimeout(() => {
    delete copyButton.dataset.copied;
    copyConfirmation.textContent = "";
  },1500);
}
copyButton.addEventListener("click",copyFromTerminal);
id("copy-close").addEventListener("click",() => copyDialog.close());
copyDialog.addEventListener("close",() => { copyValue.value = ""; });
const pasteDialog = document.createElement("dialog");
pasteDialog.id = "paste-dialog";
pasteDialog.setAttribute("aria-labelledby","paste-heading");
pasteDialog.innerHTML = '<h2 id="paste-heading">Paste into terminal</h2><label for="paste-value">Text to paste</label><textarea id="paste-value" rows="4" spellcheck="false" autocapitalize="off"></textarea><p id="paste-note" role="status">Paste text here, then choose Insert.</p><div class="paste-actions"><button type="button" id="paste-cancel">Cancel</button><button type="button" id="paste-insert">Insert</button></div>';
document.querySelector("main").append(pasteDialog);
const pasteValue = id("paste-value");
const pasteNote = id("paste-note");
function preparePaste(input, bracketed) {
  const value = input.replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  if (!value) return {message:"No text to paste."};
  if (/[\x00-\x08\x0b-\x1f\x7f-\x9f]/.test(value)) return {message:"Control characters cannot be pasted. Review the text."};
  if (!bracketed && /[\n\t]/.test(value)) return {message:"This shell accepts one line at a time. Review the text."};
  if (enc.encode(value).length > 16384) return {message:"This text is too long. Paste it in smaller parts."};
  return {value};
}
function insertPaste(text) {
  if (pasteButton.disabled) return "Reconnect before pasting.";
  const result = preparePaste(text, terminal.modes.bracketedPasteMode && !terminal.options.ignoreBracketedPasteMode);
  if (result.message) return result.message;
  terminal.paste(result.value);
  return null;
}
function reviewPaste(text = "", message = "Paste text here, then choose Insert.") {
  if (!pasteDialog.open) pasteDialog.showModal();
  pasteValue.value = text;
  pasteNote.textContent = message;
  pasteValue.focus();
}
async function readClipboard() {
  if (pasteButton.disabled) return;
  let text;
  try { text = await navigator.clipboard.readText(); }
  catch { reviewPaste(); return; }
  const error = insertPaste(text);
  if (error) reviewPaste(text, error);
}
pasteButton.addEventListener("click", readClipboard);
id("paste-cancel").addEventListener("click", () => pasteDialog.close());
id("paste-insert").addEventListener("click", () => {
  const error = insertPaste(pasteValue.value);
  if (error) pasteNote.textContent = error;
  else pasteDialog.close();
});
pasteDialog.addEventListener("close", () => { pasteValue.value = ""; });
const keys = id("keys");
const keyboardToggle = id("keyboard-toggle");
keyboardToggle.addEventListener("click", () => {
  keys.hidden = !keys.hidden;
  keyboardToggle.setAttribute("aria-expanded", String(!keys.hidden));
});
const keyboard = mountKeyboard(keys, data => send("0", data), {
  copy: copyFromTerminal,
  paste: readClipboard,
});
let clearOnFrame = true;
const connection = resilientConnection({
  visible: () => !document.hidden, online: () => navigator.onLine,
  status(text, ready) { id("state").textContent = ready ? "Live" : text; id("state").dataset.ready = String(ready); id("state").dataset.offline = String(text === "Offline"); keyboard.setReady(ready); pasteButton.disabled = !ready; },
  restored(socket) {
    clearOnFrame = true;
    fit.fit();
    socket.send(enc.encode(JSON.stringify({AuthToken:"",columns:terminal.cols,rows:terminal.rows})));
  },
  stopped() {},
  connect(callbacks) {
    const uri = new URL("/ws", location.href);
    uri.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(uri, ["tty"]);
    socket.binaryType = "arraybuffer";
    socket.addEventListener("open", callbacks.opened);
    socket.addEventListener("close", event => callbacks.closed(event.code));
    socket.addEventListener("message", event => {
      if (connection.socket !== socket || !(event.data instanceof ArrayBuffer)) return;
      const frame = new Uint8Array(event.data);
      if (frame[0] !== 48) return; // Only ttyd output; never render server HTML.
      if (clearOnFrame) { terminal.reset(); clearOnFrame = false; }
      terminal.write(frame.subarray(1));
    });
    return socket;
  },
});
terminal.onData(data => send("0", data));
new ResizeObserver(resize).observe(id("screen"));
function setFontSize(size,save = true) {
  if (!Number.isFinite(size)) return;
  terminal.options.fontSize = Math.min(25, Math.max(10, size));
  if (save) {
    try { localStorage.setItem(fontKey, String(terminal.options.fontSize)); } catch { /* Size still works. */ }
  }
  syncSettings();
  resize();
}
function changeFont(amount) { setFontSize(terminal.options.fontSize + amount); }
id("up").addEventListener("click", () => changeFont(1));
id("down").addEventListener("click", () => changeFont(-1));
id("find").addEventListener("submit", event => { event.preventDefault(); if(id("query").value) search.findNext(id("query").value,{regex:false}); });
id("reconnect").addEventListener("click", () => connection.manual());
document.addEventListener("visibilitychange", () => document.hidden ? connection.background() : connection.foreground());
window.addEventListener("pagehide", () => connection.background());
window.addEventListener("pageshow", () => connection.foreground());
window.addEventListener("online", () => connection.online());
window.addEventListener("offline", () => connection.offline());
connection.start();
