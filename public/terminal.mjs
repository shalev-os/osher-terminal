import { resilientConnection, mountKeyboard, backspaceRepeatIntervals, createConnectionDiagnostics, safeDiagnosticsText, createOrderedRenderer, quickKeyIds, normalizeQuickKeys, workspaceTabs, normalizeWorkspaceLabel, samePasteContext, createGeometrySync, serializeTerminalPreferences, parseTerminalPreferences, compareTerminalPreferences, normalizeLocalSearch, terminalConnectionGuidance } from "./connection.mjs";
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
  try { const n = Number(localStorage.getItem(fontKey)); return Number.isInteger(n) && n >= 10 && n <= 25 ? n : null; }
  catch { return null; }
})();
const defaultFace = '"SF Mono", SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace';
/* Bundled font notices (SIL OFL 1.1). Variable Latin and terminal-symbol subsets;
 * ligature shaping is intentionally disabled to preserve the terminal grid.
JetBrainsMono[wght].ttf (google/fonts blob aa310be8b717fe3774f9444dd89d5f4101cc6d10)
Copyright 2020 The JetBrains Mono Project Authors (https://github.com/JetBrains/JetBrainsMono)

This Font Software is licensed under the SIL Open Font License, Version 1.1.

This license is copied below, and is also available with a FAQ at: https://scripts.sil.org/OFL


-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.

FiraCode[wght].ttf (google/fonts blob 83f2b3875f734f135154f18bb4f13d4075186927)
Copyright 2014-2020 The Fira Code Project Authors (https://github.com/tonsky/FiraCode)

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
https://scripts.sil.org/OFL


-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded, 
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.

Inconsolata[wdth,wght].ttf (google/fonts blob 94747bd08d6314fa643f0bfbdf2ab70fd02f7aec)
Copyright 2006 The Inconsolata Project Authors

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
http://scripts.sil.org/OFL


-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded, 
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
*/
const bundledFonts = {
  "jetbrains": [
    "Osher JetBrains Mono",
    "100 800",
    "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"
  ],
  "inconsolata": [
    "Osher Inconsolata",
    "200 900",
    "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"
  ],
  "fira": [
    "Osher Fira Code",
    "300 700",
    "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"
  ]
};
const fonts = {system:defaultFace, menlo:'Menlo, Monaco, monospace', courier:'"Courier New", Courier, monospace', ...Object.fromEntries(Object.entries(bundledFonts).map(([key,[family]])=>[key,JSON.stringify(family) + ", " + defaultFace]))};
const defaults = {face:"system", keyboard:100, blink:true, theme:"system", lineHeight:1.3, repeatBackspace:true, repeatSpeed:"standard", cursorStyle:"block", scrollback:1500,screenReader:false,contrast:1,keyboardTargets:"compact",quickOrder:[...quickKeyIds],quickHidden:[]};
const cursorStyles = ["block","bar","underline"];
const scrollbackSizes = [500,1500,3000,5000];
const lineHeights = [1.15,1.3,1.5];
const themeChoices = ["light", "dark", "system"];
const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
const resolvedTheme = (theme) => theme === "system" ? (systemTheme.matches ? "dark" : "light") : theme;
const appearanceKey = "osher-terminal-appearance-v1";
function loadAppearance() {
  try {
    const p = JSON.parse(localStorage.getItem(appearanceKey));
    if (!p || typeof p !== "object" || Array.isArray(p)) return {...defaults};
    return {
      face: Object.hasOwn(fonts,p.face) ? p.face : defaults.face,
      keyboard:[90,100,110,120].includes(p.keyboard) ? p.keyboard : defaults.keyboard,
      blink:typeof p.blink==="boolean" ? p.blink : defaults.blink,
      theme:themeChoices.includes(p.theme) ? p.theme : defaults.theme,
      lineHeight:lineHeights.includes(p.lineHeight) ? p.lineHeight : defaults.lineHeight,
      repeatBackspace:typeof p.repeatBackspace === "boolean" ? p.repeatBackspace : defaults.repeatBackspace,
      repeatSpeed:Object.hasOwn(backspaceRepeatIntervals,p.repeatSpeed) ? p.repeatSpeed : defaults.repeatSpeed,
      cursorStyle:cursorStyles.includes(p.cursorStyle) ? p.cursorStyle : defaults.cursorStyle,
      scrollback:scrollbackSizes.includes(p.scrollback) ? p.scrollback : defaults.scrollback,
      screenReader:typeof p.screenReader==="boolean"?p.screenReader:false,
      contrast:[1,4.5,7].includes(p.contrast)?p.contrast:1,
      keyboardTargets:p.keyboardTargets==="large"?"large":"compact",
      quickOrder:normalizeQuickKeys(p.quickOrder,p.quickHidden).order,
      quickHidden:normalizeQuickKeys(p.quickOrder,p.quickHidden).hidden,
    };
  } catch { return {...defaults}; }
}
const palettes = {
  light: { background: "#f7f7f8", foreground: "#151820", cursor: "#2449e8", selectionBackground: "#d7e2ff", black: "#151820", red: "#9b293b", green: "#186548", yellow: "#80520c", blue: "#2449e8", magenta: "#764476", cyan: "#126379", white: "#4e5663", brightBlack: "#5d6471", brightRed: "#a72a3b", brightGreen: "#137752", brightYellow: "#82530b", brightBlue: "#1b48aa", brightMagenta: "#804c87", brightCyan: "#0e6b80", brightWhite: "#151820" },
  dark: {
    background:"#172032", foreground:"#edf1fa", cursor:"#a5b8ff", selectionBackground:"#394973",
    black:"#bbc3d1", red:"#ff8998", green:"#78dfb0", yellow:"#f2ca76", blue:"#96b2ff",
    magenta:"#e2a8df", cyan:"#7bd0e6", white:"#e4e8f1", brightBlack:"#aeb8c9", brightRed:"#ffa2ac",
    brightGreen:"#92ecc3", brightYellow:"#f9d795", brightBlue:"#adbeff", brightMagenta:"#efb5ec",
    brightCyan:"#9ee5f9", brightWhite:"#ffffff"
  }
};
let appearance = loadAppearance();
// The pinned xterm SearchAddon uses xterm's browser-local decoration API
// for bounded highlights. This does not add a transport or shell capability.
const terminal = new Terminal({ allowProposedApi:true, cursorBlink: appearance.blink, cursorStyle: appearance.cursorStyle, fontSize: savedSize ?? 14, fontFamily: Object.hasOwn(bundledFonts,appearance.face) ? defaultFace : fonts[appearance.face], fontWeight: "normal", fontWeightBold: "bold", lineHeight: appearance.lineHeight, scrollback: appearance.scrollback, macOptionIsMeta: true, screenReaderMode:appearance.screenReader, minimumContrastRatio:appearance.contrast, theme: palettes[resolvedTheme(appearance.theme)] });
const fit = new FitAddon(), search = new SearchAddon({highlightLimit:200});
terminal.loadAddon(fit); terminal.loadAddon(search); terminal.open(id("screen")); fit.fit();
const enc = new TextEncoder();
function sendFrame(socket, frame, hidden) {
  if (hidden || socket?.readyState !== 1) return "disconnected";
  if (socket.bufferedAmount + frame.byteLength > 65536) return "busy";
  try { socket.send(frame); } catch { return "disconnected"; }
  return "sent";
}
let privacyActive=false;
function workspaceInputVerified(){return !workspaceTabs||workspaceTabs.pasteScope()!==null;}
const send = (type, data) => {
  const socket=connection.socket;
  if(type==="0"&&privacyActive)return "concealed";
  if(type==="0"&&socket?.readyState===1&&!document.hidden&&!workspaceInputVerified())return "workspace";
  return sendFrame(socket,enc.encode(type + data),document.hidden);
};
const geometrySync=createGeometrySync({send:geometry=>send("1",geometry),visible:()=>!document.hidden});
const resize = () => {
  if(document.hidden)return;
  fit.fit();
  geometrySync.update(terminal.cols,terminal.rows);
};
const settingsButton = id("settings-button");
const settingsDialog = document.createElement("dialog");
settingsDialog.id = "settings-dialog";
settingsDialog.setAttribute("aria-labelledby","settings-heading");
settingsDialog.innerHTML = `
  <div class="settings-drawer-heading">
    <h2 id="settings-heading" tabindex="-1" autofocus>Terminal settings</h2>
    <button type="button" id="settings-close" aria-label="Close settings" title="Close settings"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="m6 6 12 12M18 6 6 18"/></svg></button>
  </div>
  <form method="dialog">
    <details class="settings-section" name="terminal-settings"><summary><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 19 9 5l6 14M5.5 14h7M16 16h5m-2.5-2.5v5"/></svg><span><strong>Appearance</strong><small>Theme, typeface, and text size</small></span></summary><div class="settings-fields"><div class="setting-row"><label for="setting-theme">Appearance</label><select id="setting-theme"><option value="light">Light</option><option value="dark">Dark</option><option value="system">System</option></select></div><div class="setting-row"><label for="setting-face">Terminal font</label><select id="setting-face"><option value="system">System Mono</option><option value="menlo">Menlo</option><option value="courier">Courier</option><option value="jetbrains">JetBrains Mono</option><option value="fira">Fira Code</option><option value="inconsolata">Inconsolata</option></select></div><div class="setting-row"><label for="setting-size">Terminal text size</label><output id="setting-size-label" for="setting-size"></output><input id="setting-size" type="range" min="10" max="25" step="1"></div></div></details>
    <details class="settings-section" name="terminal-settings"><summary><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 7 5 5-5 5m8 0h6"/></svg><span><strong>Terminal</strong><small>Line spacing, cursor, and scrollback</small></span></summary><div class="settings-fields"><div class="setting-row"><label for="setting-spacing">Line spacing</label><select id="setting-spacing"><option value="1.15">Compact</option><option value="1.3">Standard</option><option value="1.5">Relaxed</option></select></div><div class="setting-row"><label for="setting-blink">Blinking cursor</label><input type="checkbox" id="setting-blink"></div><div class="setting-row"><label for="setting-cursor">Cursor shape</label><select id="setting-cursor"><option value="block">Block</option><option value="bar">Bar</option><option value="underline">Underline</option></select></div><div class="setting-row"><label for="setting-scrollback">Scrollback lines</label><select id="setting-scrollback" aria-describedby="scrollback-hint"><option value="500">500</option><option value="1500">1,500</option><option value="3000">3,000</option><option value="5000">5,000</option></select></div><small id="scrollback-hint">Reducing this limit discards the oldest lines from this browser’s terminal history.</small></div></details>
    <details class="settings-section" name="terminal-settings"><summary><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 6h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2m2 4h1m3 0h1m3 0h1m-8 4h8"/></svg><span><strong>Keyboard</strong><small>Language, key labels, and repeat</small></span></summary><div class="settings-fields"><div class="setting-row"><label for="setting-keys">Keyboard text size</label><select id="setting-keys"><option value="90">90%</option><option value="100">100%</option><option value="110">110%</option><option value="120">120%</option></select></div><div class="setting-row"><label for="setting-language">Mobile keyboard language</label><select id="setting-language"><option value="en">English</option><option value="he">עברית</option></select></div><div class="setting-row"><label for="setting-repeat">Repeat Backspace on hold</label><input type="checkbox" id="setting-repeat"></div><div class="setting-row"><label for="setting-repeat-speed">Backspace repeat speed</label><select id="setting-repeat-speed"><option value="slow">Slow</option><option value="standard">Standard</option><option value="fast">Fast</option></select></div><div class="setting-row"><label for="setting-targets">Keyboard targets</label><select id="setting-targets"><option value="compact">Compact</option><option value="large">Large (scroll rows)</option></select></div><small>Large mode provides 44 px key targets. Swipe rows to reach all keys.</small><div class="quick-setting"><strong>Mobile quick keys</strong><small>Toggle or reorder fixed terminal keys on this device.</small><div id="quick-key-settings" role="group" aria-label="Mobile quick key order"></div></div></div></details>
    <details class="settings-section" name="terminal-settings"><summary><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M12 3v18M3 12h18M5 5l14 14M19 5 5 19"/></svg><span><strong>Accessibility &amp; navigation</strong><small>Contrast, screen reader, and scrollback controls</small></span></summary><div class="settings-fields"><div class="setting-row"><label for="setting-reader">Screen reader support</label><input type="checkbox" id="setting-reader"></div><div class="setting-row"><label for="setting-contrast">Text contrast</label><select id="setting-contrast"><option value="1">Original colors</option><option value="4.5">Enhanced (4.5:1)</option><option value="7">High (7:1)</option></select></div><small>These options affect this browser only.</small><div class="operator-grid" role="group" aria-label="Local scrollback navigation"><button type="button" id="scroll-top">Top</button><button type="button" id="scroll-page-up">Page up</button><button type="button" id="scroll-page-down">Page down</button><button type="button" id="scroll-bottom">Latest</button></div><div class="operator-grid" role="group" aria-label="Local privacy controls"><button type="button" id="privacy-conceal" aria-label="Conceal screen">Conceal</button><button type="button" id="scroll-clear-local" aria-label="Clear local scrollback">Clear history</button></div><small>Conceal pauses terminal input and hides this page, but is not a lock. Clearing scrollback removes only this page’s earlier output, not remote history.</small><small id="local-session-note" role="status"></small><div class="quick-setting"><strong>Local workspace label</strong><small>For the verified active tab only; cleared when this page loses connection or is hidden.</small><label for="workspace-label">Label (24 characters)</label><input id="workspace-label" maxlength="24" autocomplete="off" spellcheck="false" autocorrect="off"><div class="operator-grid"><button type="button" id="workspace-label-apply">Apply label</button><button type="button" id="workspace-label-reset">Reset label</button></div><small id="workspace-label-note" role="status"></small></div></div></details>
    <details id="settings-advanced" class="settings-section" name="terminal-settings"><summary><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M5 7h14M5 12h14M5 17h14M8 4v6m8 0v5M8 15v5"/></svg><span><strong>Advanced</strong><small>Diagnostics and device profiles</small></span></summary><div class="advanced-settings">
    <details id="settings-diagnostics" class="settings-section" name="terminal-advanced-settings"><summary><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M3 12h4l3-7 4 14 3-7h4"/></svg><span><strong>Connection diagnostics</strong><small>Session state and geometry, without terminal contents</small></span></summary><div class="settings-fields"><small>Local snapshot only; no commands, output, address, tokens or account details. Time since output is not a heartbeat: an idle shell can stay silent while connected.</small><p id="diagnostics-guidance"></p><textarea id="diagnostics-value" readonly rows="8" aria-label="Local connection diagnostics" spellcheck="false" autocorrect="off" autocomplete="off"></textarea><div class="operator-grid"><button type="button" id="diagnostics-refresh">Refresh</button><button type="button" id="diagnostics-copy" aria-label="Copy diagnostics">Copy</button><button type="button" id="diagnostics-save" aria-label="Save diagnostics">Save</button></div><small id="diagnostics-note" role="status"></small></div></details>
    <details id="settings-profile" class="settings-section" name="terminal-advanced-settings"><summary><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M4 5h16v14H4zM8 9h8M8 13h8"/></svg><span><strong>Preference profile</strong><small>Move settings between your devices</small></span></summary><div class="settings-fields"><small>Contains only UI preferences. No terminal text, commands, login details or workspace labels.</small><div class="operator-grid"><button type="button" id="preferences-show">Show current profile</button><button type="button" id="preferences-save">Save profile</button></div><label for="preferences-file">Open local profile</label><input id="preferences-file" type="file" accept=".json,application/json"><small>Only small preference files are read, without uploading.</small><label for="preferences-value">Preference JSON</label><textarea id="preferences-value" maxlength="8192" rows="6" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="Paste preference JSON here"></textarea><div class="operator-grid"><button type="button" id="preferences-preview" aria-label="Preview preference changes">Preview</button><button type="button" id="preferences-apply" aria-label="Apply reviewed settings" disabled>Apply</button><button type="button" id="preferences-undo" hidden>Undo import</button><button type="button" id="preferences-clear" aria-label="Clear preference profile">Clear</button></div><output id="preferences-note" role="status" aria-live="polite"></output><ul id="preferences-diff" hidden></ul></div></details>
    </div></details>
    <small id="font-note" role="status">Changes apply immediately and stay on this device.</small>
    <div class="settings-actions"><button type="button" id="settings-reset">Reset settings</button><button value="done">Done</button></div>
  </form>
`;
document.querySelector("main").append(settingsDialog);
function syncSettings() {
  id("setting-theme").value = appearance.theme;
  id("setting-face").value = appearance.face;
  id("setting-size").value = String(terminal.options.fontSize);
  id("setting-size-label").value = terminal.options.fontSize + " px";
  id("setting-keys").value = String(appearance.keyboard);
  id("setting-targets").value=appearance.keyboardTargets;
  id("setting-blink").checked = appearance.blink;
  id("setting-cursor").value = appearance.cursorStyle;
  id("setting-scrollback").value = String(appearance.scrollback);
  id("setting-spacing").value = String(appearance.lineHeight);
  id("setting-language").value = id("keys").dataset.language || "en";
  id("setting-repeat").checked = appearance.repeatBackspace;
  id("setting-repeat-speed").value = appearance.repeatSpeed;
  id("setting-repeat-speed").disabled = !appearance.repeatBackspace;
  id("setting-reader").checked=appearance.screenReader;
  id("setting-contrast").value=String(appearance.contrast);
  syncQuickSettings();
}
const fontLoads = new Map();
let faceRevision = 0;
function loadBundledFace(key) {
  if (!fontLoads.has(key)) {
    const [family,weight,encoded] = bundledFonts[key];
    const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
    const font = new FontFace(family, bytes, {weight});
    const pending = font.load().then(loaded => { document.fonts.add(loaded); });
    fontLoads.set(key,pending);
    pending.catch(() => { fontLoads.delete(key); });
  }
  return fontLoads.get(key);
}
async function applyTerminalFace() {
  const key = appearance.face;
  const revision = ++faceRevision;
  const note = id("font-note");
  note.textContent = "Changes apply immediately and stay on this device.";
  if (!Object.hasOwn(bundledFonts,key)) {
    terminal.options.fontFamily = fonts[key];
    return;
  }
  try {
    note.textContent = "Loading font…";
    await loadBundledFace(key);
    if (revision !== faceRevision) return;
    terminal.options.fontFamily = fonts[key];
    resize();
    terminal.refresh(0,terminal.rows-1);
    note.textContent = "Font loaded. Settings stay on this device.";
  } catch {
    if (revision !== faceRevision) return;
    terminal.options.fontFamily = defaultFace;
    resize();
    note.textContent = "Font unavailable. Using System Mono instead.";
  }
}
function applyTheme() {
  const theme = resolvedTheme(appearance.theme);
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#111827" : "#ffffff");
  terminal.options.theme = palettes[theme];
}
if (systemTheme.addEventListener) systemTheme.addEventListener("change", () => { if (appearance.theme === "system") applyTheme(); });
else systemTheme.addListener?.(() => { if (appearance.theme === "system") applyTheme(); });
function applyAppearance(save = true) {
  applyTheme();
  terminal.options.cursorBlink = appearance.blink;
  terminal.options.cursorStyle = appearance.cursorStyle;
  terminal.options.scrollback = appearance.scrollback;
  terminal.options.lineHeight = appearance.lineHeight;
  terminal.options.screenReaderMode=appearance.screenReader;
  terminal.options.minimumContrastRatio=appearance.contrast;
  document.querySelector("main").style.setProperty("--keyboard-size",String(appearance.keyboard / 100));
  id("keys").dataset.targets=appearance.keyboardTargets;
  if (save) {
    try { localStorage.setItem(appearanceKey,JSON.stringify(appearance)); } catch { /* Private browsing may disable storage. */ }
  }
}
settingsButton.addEventListener("click",() => {
  syncSettings();
  for (const section of settingsDialog.querySelectorAll("details")) section.open = false;
  settingsDialog.showModal();
  settingsButton.setAttribute("aria-expanded","true");
  settingsDialog.scrollTop = 0;refreshWorkspaceLabel();
  id("scroll-clear-local").disabled=terminal.buffer.active.type!=="normal";
  id("local-session-note").textContent="";
  id("settings-heading").focus({preventScroll:true});
});
id("settings-close").addEventListener("click",() => settingsDialog.close());
function isDrawerBackdrop(event) {
  if (event.target !== settingsDialog) return false;
  const {left,right,top,bottom} = settingsDialog.getBoundingClientRect();
  return event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom;
}
let pressedBackdrop = false;
settingsDialog.addEventListener("pointerdown",event => {
  pressedBackdrop = event.isPrimary && event.button === 0 && isDrawerBackdrop(event);
});
settingsDialog.addEventListener("pointercancel",() => { pressedBackdrop = false; });
settingsDialog.addEventListener("click",event => {
  if (pressedBackdrop && isDrawerBackdrop(event)) settingsDialog.close();
  pressedBackdrop = false;
});
settingsDialog.addEventListener("close",() => {
  pressedBackdrop = false;
  resetPreferenceReview();
  id("preferences-value").value="";
  preferenceUndo=null;id("preferences-undo").hidden=true;
  settingsButton.setAttribute("aria-expanded","false");
  id("diagnostics-value").value="";id("diagnostics-note").textContent="";
  if(!privacyActive)settingsButton.focus({preventScroll:true});
});
id("settings-diagnostics").addEventListener("toggle",event=>{
  if(event.target.open&&settingsDialog.open&&id("settings-advanced").open)refreshDiagnostics();
  else {id("diagnostics-value").value="";id("diagnostics-note").textContent="";}
});
id("settings-advanced").addEventListener("toggle",event=>{
  if(!event.target.open){id("settings-diagnostics").open=false;id("settings-profile").open=false;}
});
id("setting-reader").addEventListener("change",event=>{
  appearance.screenReader=event.target.checked;applyAppearance();
});
id("setting-contrast").addEventListener("change",event=>{
  const choice=Number(event.target.value);
  if(![1,4.5,7].includes(choice))return;
  appearance.contrast=choice;applyAppearance();
});
for(const [control,scroll] of [["scroll-top",()=>terminal.scrollToTop()],["scroll-page-up",()=>terminal.scrollPages(-1)],
    ["scroll-page-down",()=>terminal.scrollPages(1)],["scroll-bottom",()=>terminal.scrollToBottom()]]){
  id(control).addEventListener("click",()=>{settingsDialog.close();scroll();});
}
const privacyDialog=document.createElement("dialog");
privacyDialog.id="privacy-dialog";
privacyDialog.setAttribute("aria-labelledby","privacy-heading");
privacyDialog.innerHTML='<h2 id="privacy-heading" tabindex="-1">Terminal concealed</h2><p>Display and input are paused locally. The server session may continue running.</p><p>This is a visual cover for this browser, not an authentication lock or data protection guarantee. Reloading may reveal the terminal.</p><button type="button" id="privacy-reveal">Reveal terminal</button>';
document.querySelector("main").append(privacyDialog);
function concealTerminal(){
  if(privacyActive)return;
  settingsDialog.close();
  privacyActive=true;clipboardRevision++;clipboardReading=false;pasteButton.removeAttribute("aria-busy");
  pasteVisibility++;keyboard.clearTransient();terminal.clearSelection();terminal.blur();
  showSearchEntry(false);syncInputReadiness();pasteButton.disabled=true;copyButton.disabled=true;
  privacyDialog.showModal();id("privacy-heading").focus({preventScroll:true});
}
id("privacy-conceal").addEventListener("click",concealTerminal);
privacyDialog.addEventListener("cancel",event=>event.preventDefault());
id("privacy-reveal").addEventListener("click",()=>privacyDialog.close());
privacyDialog.addEventListener("close",()=>{
  privacyActive=false;
  const ready=id("state").dataset.ready==="true";
  syncInputReadiness();pasteButton.disabled=!ready;copyButton.disabled=false;
  settingsButton.focus({preventScroll:true});
});
id("scroll-clear-local").addEventListener("click",()=>{
  if(terminal.buffer.active.type!=="normal"){
    id("local-session-note").textContent="Unavailable in the alternate-screen buffer.";return;
  }
  if(!window.confirm("Clear earlier output in this browser only? Server history is unchanged. This local action cannot be undone."))return;
  if(terminal.buffer.active.type!=="normal"){
    id("local-session-note").textContent="Terminal buffer changed. Review again.";return;
  }
  terminal.clear();resetSearch();updateScrollNotice();
  id("local-session-note").textContent="Local scrollback cleared. Server history was not changed.";
});
let labelTarget=null;
function refreshWorkspaceLabel(message=""){
  const snapshot=workspaceTabs?.labelSnapshot();
  labelTarget=snapshot??null;
  id("workspace-label").value=snapshot?.label??"";
  id("workspace-label").disabled=id("workspace-label-apply").disabled=id("workspace-label-reset").disabled=!snapshot;
  id("workspace-label-note").textContent=message||(!snapshot?"Reconnect and refresh the workspace list first.":"Local only.");
}
function updateWorkspaceLabel(value){
  if(normalizeWorkspaceLabel(value)===null){id("workspace-label-note").textContent="Use up to 24 characters without control characters.";return;}
  if(!workspaceTabs?.setActiveLabel(labelTarget,value))refreshWorkspaceLabel("Active tab changed. Review before applying again.");
  else refreshWorkspaceLabel("Label updated on this connection only.");
}
id("workspace-label-apply").addEventListener("click",()=>updateWorkspaceLabel(id("workspace-label").value));
id("workspace-label-reset").addEventListener("click",()=>updateWorkspaceLabel(""));
id("setting-spacing").addEventListener("change",event => {
  const value = Number(event.target.value);
  if (!lineHeights.includes(value)) return;
  appearance.lineHeight = value; applyAppearance(); resize();
});
id("setting-language").addEventListener("change",event => keyboard.setLanguage(event.target.value));
id("setting-repeat").addEventListener("change",event => {
  appearance.repeatBackspace = event.target.checked;
  id("setting-repeat-speed").disabled = !appearance.repeatBackspace;
  applyAppearance();
});
id("setting-theme").addEventListener("change",event => {
  if (!themeChoices.includes(event.target.value)) return;
  appearance.theme = event.target.value; applyAppearance();
});
id("setting-face").addEventListener("change",event => {
  if (!Object.hasOwn(fonts,event.target.value)) return;
  appearance.face = event.target.value; applyAppearance(); void applyTerminalFace(); resize();
});
id("setting-targets").addEventListener("change",event=>{
  if(!["compact","large"].includes(event.target.value))return;
  appearance.keyboardTargets=event.target.value;applyAppearance();resize();
});
id("setting-keys").addEventListener("change",event => {
  const n = Number(event.target.value);
  if (![90,100,110,120].includes(n)) return;
  appearance.keyboard = n; applyAppearance();
});
id("setting-cursor").addEventListener("change",event => {
  if (!cursorStyles.includes(event.target.value)) return;
  appearance.cursorStyle = event.target.value; applyAppearance();
});
id("setting-scrollback").addEventListener("change",event => {
  const value = Number(event.target.value);
  if (!scrollbackSizes.includes(value)) return;
  appearance.scrollback = value; applyAppearance();
});
id("setting-blink").addEventListener("change",event => {
  appearance.blink = event.target.checked; applyAppearance();
});
id("setting-repeat-speed").addEventListener("change",event => {
  if (!Object.hasOwn(backspaceRepeatIntervals,event.target.value)) return;
  appearance.repeatSpeed = event.target.value; applyAppearance();
});
id("setting-size").addEventListener("input",event => setFontSize(Number(event.target.value)));
id("settings-reset").addEventListener("click",() => {
  appearance = {...defaults}; applyAppearance(false); void applyTerminalFace();
  keyboard.setLanguage("en");
  keyboard.setQuickKeys(appearance.quickOrder,appearance.quickHidden);
  setFontSize(14,false);
  try { localStorage.removeItem(appearanceKey); localStorage.removeItem(fontKey); } catch { /* Reset still applies. */ }
  syncSettings();
});
let preferenceReview=null,preferenceUndo=null,profileReadRevision=0;
const currentPreferences=()=>({...appearance,fontSize:terminal.options.fontSize,language:id("keys").dataset.language||"en"});
const snapshotPreferences=()=>serializeTerminalPreferences(currentPreferences());
function resetPreferenceReview(message=""){
  profileReadRevision++;preferenceReview=null;id("preferences-apply").disabled=true;
  id("preferences-diff").replaceChildren();id("preferences-diff").hidden=true;
  id("preferences-note").textContent=message;
}
function applyPreferences(profile){
  const {fontSize,language,...nextAppearance}=profile;
  appearance=nextAppearance;
  applyAppearance();void applyTerminalFace();
  keyboard.setLanguage(language);keyboard.setQuickKeys(appearance.quickOrder,appearance.quickHidden);
  setFontSize(fontSize);syncSettings();resize();
}
id("preferences-value").addEventListener("input",()=>resetPreferenceReview());
id("preferences-file").addEventListener("change",async event=>{
  const file=event.target.files?.[0];event.target.value="";
  if(!file)return;
  resetPreferenceReview();
  if(file.size>8192){resetPreferenceReview("Preference file exceeds 8 KB.");return;}
  const revision=profileReadRevision;
  try{
    const raw=await file.text();
    if(revision!==profileReadRevision||!settingsDialog.open)return;
    parseTerminalPreferences(raw);
    id("preferences-value").value=raw;
    resetPreferenceReview("Local profile loaded. Preview before applying.");
  }catch{
    if(revision===profileReadRevision&&settingsDialog.open)resetPreferenceReview("This is not a valid supported preference file.");
  }
});

id("preferences-show").addEventListener("click",()=>{
  id("preferences-value").value=snapshotPreferences();
  resetPreferenceReview("Current local profile shown. Select or save it.");
});
id("preferences-save").addEventListener("click",()=>{
  try{
    saveLocalText(snapshotPreferences(),{filename:"osher-terminal-preferences.json",mediaType:"application/json"});
    id("preferences-note").textContent="Local preference profile download requested.";
  }catch{id("preferences-note").textContent="Download unavailable. Show the profile and copy it instead.";}
});
id("preferences-clear").addEventListener("click",()=>{
  id("preferences-value").value="";resetPreferenceReview("Profile cleared.");id("preferences-value").focus({preventScroll:true});
});
id("preferences-preview").addEventListener("click",()=>{
  resetPreferenceReview();
  try{
    const raw=id("preferences-value").value,current=snapshotPreferences(),next=parseTerminalPreferences(raw);
    const changes=compareTerminalPreferences(parseTerminalPreferences(current),next);
    if(!changes.length){resetPreferenceReview("Profile already matches your settings.");return;}
    const format=value=>Array.isArray(value)?value.join(", ")||"None":String(value);
    for(const change of changes){
      const item=document.createElement("li");
      item.textContent=change.key+": "+format(change.before)+" → "+format(change.after);
      id("preferences-diff").append(item);
    }
    id("preferences-diff").hidden=false;
    preferenceReview={raw,current,next};
    id("preferences-apply").disabled=false;
    id("preferences-note").textContent=next.scrollback<appearance.scrollback
      ?"Review "+changes.length+" changes. Reducing scrollback discards local history."
      :"Review "+changes.length+" changes before applying.";
  }catch(error){resetPreferenceReview(error.message);}
});
id("preferences-apply").addEventListener("click",()=>{
  if(!preferenceReview||preferenceReview.raw!==id("preferences-value").value||
     preferenceReview.current!==snapshotPreferences()){
    resetPreferenceReview("Settings or input changed. Preview again.");return;
  }
  const before=parseTerminalPreferences(preferenceReview.current),after=preferenceReview.next;
  applyPreferences(after);
  preferenceUndo={before,applied:snapshotPreferences()};
  id("preferences-undo").hidden=false;
  resetPreferenceReview("Reviewed settings applied locally.");
});
id("preferences-undo").addEventListener("click",()=>{
  if(!preferenceUndo)return;
  if(preferenceUndo.applied!==snapshotPreferences()){
    preferenceUndo=null;id("preferences-undo").hidden=true;
    resetPreferenceReview("Settings changed since import. Undo is no longer available.");return;
  }
  applyPreferences(preferenceUndo.before);
  preferenceUndo=null;id("preferences-undo").hidden=true;
  resetPreferenceReview("Previous preferences restored; discarded terminal history cannot be recovered.");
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
copyDialog.innerHTML = '<h2 id="copy-heading">Copy from terminal</h2><label for="copy-value">Select a passage or edit this copy</label><textarea id="copy-value" rows="6" spellcheck="false" autocorrect="off" autocapitalize="off" autocomplete="off"></textarea><output id="copy-count" class="text-count" aria-live="off"></output><p id="copy-note" role="status"></p><details id="copy-more"><summary>More copy tools</summary><div class="copy-extras"><button type="button" id="copy-scrollback">Scrollback</button><button type="button" id="copy-visible">Visible text</button><button type="button" id="copy-select-all">Select all</button><button type="button" id="copy-find">Find selection</button><button type="button" id="copy-save">Save .txt</button></div></details><div class="paste-actions"><button type="button" id="copy-clear">Clear draft</button><button type="button" id="copy-redact">Redact</button><button type="button" id="copy-redact-undo" hidden>Undo redaction</button><button type="button" id="copy-confirm">Copy</button><button type="button" id="copy-close">Done</button></div>';
document.querySelector("main").append(copyDialog);
const copyValue = id("copy-value");
const copyNote = id("copy-note");
const copyConfirm = id("copy-confirm");
const copySave = id("copy-save");
let copyRevision=0, copyWriting=false, redactionUndo=null,copySearchTerm=null;
function textStats(value) {
  return {lines:value ? value.split(/\r\n|\r|\n/).length : 0, bytes:enc.encode(value).byteLength};
}
function textCount(value) {
  const {lines,bytes}=textStats(value);
  return lines + (lines===1 ? " line • " : " lines • ") + bytes.toLocaleString("en-US") + " UTF-8 bytes";
}
function selectedText(field) {
  const start=field.selectionStart,end=field.selectionEnd;
  return start<end ? field.value.slice(start,end) : field.value;
}
function redactSensitiveText(value) {
  if(value.length>262144)return {text:value,count:0,limited:true};
  let count=0;
  const replace=()=>{count++;return "[REDACTED]";};
  // Best-effort local preview: obvious structured examples only. No data
  // is submitted and terminal buffer is unchanged. User must review.
  const parts=value.split(/(\r\n|\n|\r)/),masked=[];
  for(let i=0;i<parts.length;i+=2){
    const begin=parts[i].trim().match(/^-----BEGIN ((?:[A-Z0-9]+ )*PRIVATE KEY)-----$/);
    if(!begin){masked.push(parts[i],parts[i+1]||"");continue;}
    count++;masked.push("[REDACTED PRIVATE KEY BLOCK]");
    const end="-----END "+begin[1]+"-----";
    let j=i+2;while(j<parts.length&&parts[j].trim()!==end)j+=2;
    if(j>=parts.length)break; // Partial block: mask the rest rather than leaking a fragment.
    masked.push(parts[j+1]||"");i=j;
  }
  let text=masked.join("");
  text=text.replace(/(\bAuthorization\s*:\s*(?:Bearer|Basic)\s+)([^\s]+)/gi,(_match,prefix,secret)=>secret==="[REDACTED]"?prefix+secret:prefix+replace());
  text=text.replace(/(\b(?:[A-Z0-9_]*(?:PASSWORD|TOKEN|SECRET|API_KEY|ACCESS_KEY)[A-Z0-9_]*)\s*=\s*)("[^"\r\n]*"|'[^'\r\n]*'|[^\s;]+)/gi,
    (_match,prefix,secret)=>secret==="[REDACTED]"?prefix+secret:prefix+replace());
  // Cover common structured logs and config formats. Preserve labels and
  // punctuation; this is a preview, never a claim that all secrets are caught.
  text=text.replace(/("(?:password|token|secret|api[_-]?key|access[_-]?key|client[_-]?secret)"\s*:\s*)"(?:[^"\\\r\n]|\\.)*"/gi,
    (match,prefix)=>match===prefix+'"[REDACTED]"'?match:prefix+'"'+replace()+'"');
  text=text.replace(/(^|[\r\n])(\s*(?:Cookie|Set-Cookie)\s*:\s*)([^\r\n]+)/gi,
    (match,line,prefix,secret)=>secret==="[REDACTED]"?match:line+prefix+replace());
  text=text.replace(/(\b(?:https?|ftp|postgres(?:ql)?|mysql|redis):\/\/[^\s:/@]+:)([^\s/@]+)(@)/gi,
    (match,prefix,secret,suffix)=>secret==="[REDACTED]"?match:prefix+replace()+suffix);
  text=text.replace(/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,replace);
  return {text,count};
}
function updateCopyControls() {
  copyConfirm.disabled = copySave.disabled = id("copy-redact").disabled = id("copy-clear").disabled = !copyValue.value || copyWriting;
  id("copy-redact-undo").hidden=!redactionUndo;
  id("copy-redact-undo").disabled=copyWriting;
  id("copy-count").textContent=textCount(selectedText(copyValue));
}
function localTextFilename(now=new Date()) {
  return "osher-terminal-" + now.toISOString().replace(/[:.]/g,"-") + ".txt";
}
function saveLocalText(value,{doc=document,urls=URL,now=new Date(),delay=setTimeout,filename,mediaType="text/plain;charset=utf-8"}={}) {
  if (!value) return false;
  const href=urls.createObjectURL(new Blob([value],{type:mediaType}));
  const link=doc.createElement("a");
  try {
    link.href=href;link.download=filename||localTextFilename(now);link.rel="noopener";doc.body.append(link);link.click();
  } finally { link.remove();delay(()=>urls.revokeObjectURL(href),1000); }
  return true;
}
const copyHint = "Review the visible text before copying. More copy tools includes scrollback and local export. Copy stays on this device.";
function visibleTerminalText(includeScrollback = false) {
  const buffer = terminal.buffer.active, lines = [];
  const start = includeScrollback ? 0 : buffer.viewportY;
  const end = includeScrollback ? buffer.length : Math.min(buffer.length,buffer.viewportY + terminal.rows);
  for (let n = start; n < end; n++) {
    const line = buffer.getLine(n);
    if (!line) continue;
    const followsWrapped= n+1<end && buffer.getLine(n+1)?.isWrapped;
    const text=line.translateToString(!followsWrapped);
    if (line.isWrapped && lines.length) lines[lines.length-1] += text;
    else lines.push(text);
  }
  return lines.join("\n").replace(/\n+$/,"");
}
function chooseText(text, selectAll) {
  copyValue.value = text;
  copyNote.textContent = copyHint;
  copyRevision++;redactionUndo=null;updateCopyControls();
  if(!copyDialog.open){id("copy-more").open=false;copyDialog.showModal();}
  if (selectAll) {
    copyValue.focus({preventScroll:true});
    copyValue.select();
  } else {
    copyValue.setSelectionRange(0,0);
    copyConfirm.focus({preventScroll:true});
  }
}
function copyFromTerminal() {
  if(privacyActive||copyDialog.open || copyWriting)return;
  const selected=terminal.getSelection();
  chooseText(selected || visibleTerminalText(),!!selected);
  if(selected)copyNote.textContent="Review selected terminal text. Nothing is copied until you choose Copy.";
}
copyButton.addEventListener("click",copyFromTerminal);
id("copy-scrollback").addEventListener("click", () => {
  // User initiated. Only the already-loaded in-memory buffer is included.
  copyValue.value = visibleTerminalText(true);
  copyRevision++;redactionUndo=null;updateCopyControls();
  copyNote.textContent = "Loaded local scrollback. Review potentially sensitive output before copying.";
  copyValue.setSelectionRange(0, 0);
});
id("copy-visible").addEventListener("click",()=>{
  copyValue.value=visibleTerminalText(false);copyRevision++;redactionUndo=null;updateCopyControls();
  copyValue.setSelectionRange(0,0);copyNote.textContent="Loaded currently visible terminal text. Review before copying.";
});
id("copy-clear").addEventListener("click",()=>{
  copyValue.value="";copyRevision++;redactionUndo=null;updateCopyControls();copyValue.focus({preventScroll:true});
  copyNote.textContent="Local copy draft cleared. Terminal contents are unchanged.";
});
id("copy-find").addEventListener("click",()=>{
  if(copyWriting||privacyActive)return;
  const start=copyValue.selectionStart,end=copyValue.selectionEnd;
  const value=start<end?normalizeLocalSearch(copyValue.value.slice(start,end)):null;
  if(!value){copyNote.textContent="Select a single-line passage of 1–256 characters to search.";return;}
  copySearchTerm=value;copyDialog.close();
});
id("copy-select-all").addEventListener("click",() => {
  copyValue.focus({preventScroll:true});
  copyValue.select();updateCopyControls();
});
copyValue.addEventListener("input",() => {
  copyRevision++;redactionUndo=null;updateCopyControls();copyNote.textContent = copyHint;
});
copyValue.addEventListener("select",updateCopyControls);
id("copy-redact").addEventListener("click",()=>{
  if(copyWriting)return;
  const before=copyValue.value,start=copyValue.selectionStart,end=copyValue.selectionEnd,selected=start<end;
  const result=redactSensitiveText(selected?before.slice(start,end):before);
  if(result.limited){copyNote.textContent="Select a smaller passage (up to 262,144 characters) for local redaction preview.";return;}
  if(!result.count){
    copyNote.textContent="No additional obvious patterns found. Review all text before sharing.";return;
  }
  redactionUndo={value:before,start,end};
  copyValue.value=selected?before.slice(0,start)+result.text+before.slice(end):result.text;copyRevision++;
  copyValue.setSelectionRange(selected?start:0,selected?start+result.text.length:0);updateCopyControls();
  copyNote.textContent=result.count+" pattern(s) masked in this local copy. Best effort only; review before sharing.";
});
id("copy-redact-undo").addEventListener("click",()=>{
  if(!redactionUndo||copyWriting)return;
  const {value,start,end}=redactionUndo;copyValue.value=value;redactionUndo=null;copyRevision++;
  copyValue.setSelectionRange(start,end);updateCopyControls();copyNote.textContent="Original local copy restored.";
});
copySave.addEventListener("click",()=>{
  try {
    if(saveLocalText(selectedText(copyValue)))copyNote.textContent="Text download requested on this device.";
  } catch {copyNote.textContent="This browser could not save the file. Use Copy instead.";}
});
copyConfirm.addEventListener("click",async () => {
  const value = copyValue.value;
  const start = copyValue.selectionStart;
  const end = copyValue.selectionEnd;
  const revision=copyRevision;
  if (!value || copyWriting) return;
  copyWriting=true;updateCopyControls();
  const hasSelection = start < end;
  const contents = hasSelection ? value.slice(start,end) : value;
  // Call the clipboard directly from this tap so Safari retains user activation.
  try {
    await navigator.clipboard.writeText(contents);
    if (copyDialog.open && revision===copyRevision) copyNote.textContent = "Copied.";
  } catch {
    if (!copyDialog.open || revision!==copyRevision || copyValue.value !== value) return;
    copyValue.focus({preventScroll:true});
    copyValue.setSelectionRange(hasSelection ? start : 0,hasSelection ? end : value.length);
    copyNote.textContent = "Clipboard access was blocked. Use Copy in the selection menu.";
  } finally {copyWriting=false;updateCopyControls();}
});
id("copy-close").addEventListener("click",() => copyDialog.close());
copyDialog.addEventListener("close",() => {
  copyRevision++;redactionUndo=null;copyValue.value="";copyNote.textContent="";updateCopyControls();
  if(copySearchTerm!==null){
    const value=copySearchTerm;copySearchTerm=null;
    showSearchEntry(true);query.value=value;runSearch();query.focus({preventScroll:true});
  }else if(document.activeElement===document.body||copyDialog.contains(document.activeElement)||document.activeElement===copyButton)copyButton.focus({preventScroll:true});
});
const pasteDialog = document.createElement("dialog");
pasteDialog.id = "paste-dialog";
pasteDialog.setAttribute("aria-labelledby","paste-heading");
pasteDialog.innerHTML = '<h2 id="paste-heading">Paste into terminal</h2><label for="paste-value">Text to paste</label><textarea id="paste-value" rows="4" spellcheck="false" autocapitalize="off" autocorrect="off" autocomplete="off"></textarea><output id="paste-count" class="text-count" aria-live="off"></output><p id="paste-target" class="text-count"></p><p id="paste-normalization" class="text-count"></p><p id="paste-note" role="status">Paste text here, then choose Insert.</p><div class="paste-actions"><button type="button" id="paste-clear">Clear</button><button type="button" id="paste-review-target" hidden>Review current target</button><button type="button" id="paste-cancel">Cancel</button><button type="button" id="paste-insert">Insert</button></div>';
document.querySelector("main").append(pasteDialog);
const pasteValue = id("paste-value");
const pasteNote = id("paste-note");
const pasteInsert=id("paste-insert");
pasteValue.maxLength=32768;
pasteValue.setAttribute("aria-describedby","paste-target paste-normalization paste-note");
let pasteTarget=null, pasteVisibility=0;
function currentPasteContext(){
  if(document.hidden || pasteButton.disabled || !connection.socket)return null;
  const workspace=workspaceTabs?workspaceTabs.pasteScope():"single";
  if(workspace===null)return null;
  return {socket:connection.socket,workspace,visibility:pasteVisibility,
    bracketed:!!terminal.modes.bracketedPasteMode && !terminal.options.ignoreBracketedPasteMode};
}
function pasteTargetMessage(){
  const current=currentPasteContext();
  if(!current)return "Wait for the terminal and workspace to reconnect. Your text stays here.";
  if(!samePasteContext(pasteTarget,current))return "Terminal, workspace or paste mode changed. Review the current target first.";
  return "";
}
function updatePasteContext(){
  if(!pasteDialog.open)return;
  const current=currentPasteContext();
  if(!samePasteContext(pasteTarget,current))pasteTarget=null;
  const message=pasteTargetMessage();
  const observedTab=id("workspace-tabs").querySelector('button[aria-pressed="true"]')?.textContent;
  const target=current?(observedTab||"Active terminal")+" · "+(current.bracketed?"Bracketed paste available":"One-line paste only"):"Terminal target not verified";
  id("paste-target").textContent=target;
  const button=id("paste-review-target");
  button.hidden=!message;button.disabled=!current;
  updatePasteControls();
  if(message)pasteNote.textContent=message;
}
function updatePasteControls() {
  const value=pasteValue.value;
  const result=preparePaste(value, terminal.modes.bracketedPasteMode && !terminal.options.ignoreBracketedPasteMode);
  const normalized=typeof result.value==="string" ? result.value : value.length<=32768 ? value.replace(/\r\n?/g,"\n").replace(/\n+$/,"") : null;
  id("paste-count").textContent=(normalized===null?"Draft too large":textCount(normalized))+" / 16,384 byte limit";
  id("paste-normalization").textContent=normalized!==null&&value!==normalized?"Line endings normalized; trailing newlines removed before insertion.":"";
  pasteInsert.disabled = pasteButton.disabled || !!result.message || !!pasteTargetMessage();
  pasteValue.setAttribute("aria-invalid",String(!!value && !!result.message));
  return result;
}
function preparePaste(input, bracketed) {
  if(input.length>32768)return {message:"This text is too long. Paste it in smaller parts."};
  const value = input.replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  if (!value) return {message:"No text to paste."};
  if (/[\x00-\x08\x0b-\x1f\x7f-\x9f]/.test(value)) return {message:"Control characters cannot be pasted. Review the text."};
  if (/[\u202a-\u202e\u2066-\u2069]/u.test(value)) return {message:"Invisible direction controls are not allowed in terminal paste. Remove them and try again."};
  if (!bracketed && /[\n\t]/.test(value)) return {message:"This shell accepts one line at a time. Review the text."};
  if (enc.encode(value).length > 16384) return {message:"This text is too long. Paste it in smaller parts."};
  return {value};
}
let pasteAttempt;
function insertPaste(text) {
  if (pasteButton.disabled) return "Reconnect, then tap Insert again. Your text is kept here.";
  const targetError=pasteTargetMessage();
  if(targetError)return targetError;
  const result = preparePaste(text, terminal.modes.bracketedPasteMode && !terminal.options.ignoreBracketedPasteMode);
  if (result.message) return result.message;
  // xterm emits onData synchronously from paste(); keep its terminal-safe encoding.
  const attempt = {outcome: null};
  pasteAttempt = attempt;
  try { terminal.paste(result.value); }
  finally { pasteAttempt = undefined; }
  if (attempt.outcome === "sent") return null;
  if (attempt.outcome === "workspace") return "Workspace changed. Review the current target before inserting.";
  if (attempt.outcome === "busy") return "Connection is busy. Wait a moment, then tap Insert again.";
  if (attempt.outcome === "disconnected") return "Reconnect, then tap Insert again. Your text is kept here.";
  return "Paste did not reach the terminal. Tap Insert to try again.";
}
function reviewPaste(text = "", message = "Paste text here, then choose Insert.", target=currentPasteContext()) {
  if (privacyActive||pasteDialog.open)return;
  clipboardRevision++;clipboardReading=false;pasteButton.removeAttribute("aria-busy");
  pasteTarget=target;
  pasteDialog.showModal();
  if(text.length>32768){text="";message="Clipboard text exceeds the review limit. Select a smaller passage; nothing was inserted.";}
  pasteValue.value = text;
  const error=updatePasteControls().message;
  pasteNote.textContent = text && error ? error : message;
  updatePasteContext();
  pasteValue.focus();
}
let clipboardReading = false, clipboardRevision=0;
async function readClipboard() {
  if (privacyActive||pasteButton.disabled || pasteDialog.open) return;
  const target=currentPasteContext();
  if(clipboardReading){
    // A second explicit tap can recover from an unresolved browser permission
    // prompt. Its old promise is ignored even if it later resolves.
    clipboardReading=false;clipboardRevision++;
    pasteButton.removeAttribute("aria-busy");
    reviewPaste("", "Paste text here manually; previous clipboard request ignored.",target);
    return;
  }
  clipboardReading = true;
  const revision=++clipboardRevision;
  pasteButton.setAttribute("aria-busy","true");
  try {
    const text = await navigator.clipboard.readText();
    // Always review before insertion, including single-line text. Clipboard
    // permission can resolve after switching tmux tabs or reconnecting.
    if(revision===clipboardRevision&&!pasteDialog.open)reviewPaste(text, "Review the text and active tab, then choose Insert.",target);
  } catch { if(revision===clipboardRevision&&!pasteDialog.open)reviewPaste("", "Clipboard access unavailable. Paste text here manually.",target); }
  finally { if(revision===clipboardRevision){clipboardReading=false;pasteButton.removeAttribute("aria-busy");} }
}
pasteButton.addEventListener("click", readClipboard);
pasteValue.addEventListener("input",()=>{
  pasteNote.textContent=updatePasteControls().message || pasteTargetMessage() || "Review text, then choose Insert.";
});
id("paste-review-target").addEventListener("click",()=>{
  const current=currentPasteContext();
  if(!current)return;
  pasteTarget=current; updatePasteContext();
  pasteNote.textContent="Current observed target reviewed. Check the text, then choose Insert.";
  pasteValue.focus({preventScroll:true});
});
id("paste-clear").addEventListener("click",()=>{
  pasteValue.value="";pasteNote.textContent="Paste draft cleared.";updatePasteControls();pasteValue.focus();
});
// xterm handles native clipboard events itself. Capture at the terminal only
// so hardware/OS paste uses the same explicit review and safety checks.
const terminalScreen=id("screen");
terminalScreen.addEventListener("paste",event=>{
  event.preventDefault();event.stopImmediatePropagation();
  if(!privacyActive&&!pasteDialog.open)reviewPaste(event.clipboardData?.getData("text/plain") || "", "Review pasted text before inserting.");
}, true);
terminalScreen.addEventListener("dragover",event=>event.preventDefault());
terminalScreen.addEventListener("drop",event=>{
  event.preventDefault();event.stopImmediatePropagation();
  if(privacyActive)return;
  if(event.dataTransfer?.files?.length){if(!pasteDialog.open)reviewPaste("", "File drops cannot be uploaded through terminal paste.");return;}
  const text=event.dataTransfer?.getData("text/plain");
  if(text&&!pasteDialog.open)reviewPaste(text,"Review dropped text before inserting.");
});
id("paste-cancel").addEventListener("click", () => pasteDialog.close());
id("paste-insert").addEventListener("click", () => {
  const error = insertPaste(pasteValue.value);
  if (error) {updatePasteContext();pasteNote.textContent = error;}
  else pasteDialog.close();
});
pasteDialog.addEventListener("close", () => {
  pasteTarget=null;
  pasteValue.value="";pasteNote.textContent="";updatePasteControls();
  if(!pasteButton.disabled && (document.activeElement===document.body || pasteDialog.contains(document.activeElement) || document.activeElement===pasteButton))pasteButton.focus({preventScroll:true});
});
const keys = id("keys");
const keyboardToggle = id("keyboard-toggle");
keyboardToggle.addEventListener("click", () => {
  keys.hidden = !keys.hidden;
  if (keys.hidden) keyboard.clearTransient();
  keyboardToggle.setAttribute("aria-expanded", String(!keys.hidden));
});
const inputNotice = document.createElement("output");
inputNotice.id = "input-notice";
inputNotice.className = "input-notice";
inputNotice.setAttribute("role", "status");
inputNotice.hidden = true;
document.querySelector("main").append(inputNotice);
let inputNoticeTimer;
function showTransientNotice(message) {
  inputNotice.textContent=message;
  inputNotice.hidden = false;
  clearTimeout(inputNoticeTimer);
  inputNoticeTimer = setTimeout(() => { inputNotice.hidden = true; inputNotice.textContent = ""; }, 3000);
}
function reportInput(outcome) {
  // Never include the user's input in the notice or retry it automatically.
  if(outcome!=="sent"&&outcome!=="concealed")showTransientNotice(outcome==="busy"?"Connection busy. Input not sent.":outcome==="workspace"?"Tab not verified. Input not sent.":"Disconnected. Input not sent.");
}
const keyboard = mountKeyboard(keys, data => reportInput(send("0", data)), {
  copy: copyFromTerminal,
  paste: readClipboard,
  canRepeat: () => appearance.repeatBackspace,
  repeatSpeed: () => appearance.repeatSpeed,
  applicationCursor:()=>terminal.modes.applicationCursorKeysMode,
});
const quickLabels={escape:"Escape",tab:"Tab",interrupt:"Control+C", "clear-screen":"Control+L",delete:"Delete"};
function syncQuickSettings(focusKey=null,focusAction=null){
  const root=id("quick-key-settings");
  const rows=appearance.quickOrder.map((key,index)=>{
    const row=document.createElement("div");row.className="quick-setting-row";
    const label=document.createElement("label");
    const toggle=document.createElement("input");toggle.type="checkbox";
    toggle.checked=!appearance.quickHidden.includes(key);toggle.dataset.quickPreference=key;
    label.append(toggle,document.createTextNode(quickLabels[key]));
    toggle.addEventListener("change",()=>{
      appearance.quickHidden=toggle.checked?appearance.quickHidden.filter(id=>id!==key):[...appearance.quickHidden,key];
      keyboard.setQuickKeys(appearance.quickOrder,appearance.quickHidden);applyAppearance();
    });
    const move=(delta,title)=>{
      const button=document.createElement("button");button.type="button";button.textContent=delta<0?"↑":"↓";
      button.disabled=index+delta<0||index+delta>=appearance.quickOrder.length;
      button.setAttribute("aria-label",title+" "+quickLabels[key]);
      button.dataset.quickPreference=key;button.dataset.quickAction=String(delta);
      button.addEventListener("click",()=>{
        if(button.disabled)return;
        const order=[...appearance.quickOrder],other=index+delta;
        [order[index],order[other]]=[order[other],order[index]];
        appearance.quickOrder=order;keyboard.setQuickKeys(order,appearance.quickHidden);applyAppearance();syncQuickSettings(key,String(delta));
      });
      return button;
    };
    row.append(label,move(-1,"Move up"),move(1,"Move down"));return row;
  });
  root.replaceChildren(...rows);
  if(focusKey!==null){
    const row=rows[appearance.quickOrder.indexOf(focusKey)];
    const target=[...row.querySelectorAll("button")].find(b=>b.dataset.quickAction===focusAction&&!b.disabled);
    (target||row.querySelector("input"))?.focus({preventScroll:true});
  }
}
keyboard.setQuickKeys(appearance.quickOrder,appearance.quickHidden);
function syncInputReadiness(){
  const state=id("state"),live=state.dataset.ready==="true",verified=workspaceInputVerified();
  const enabled=live&&verified&&!privacyActive&&!document.hidden;
  keyboard.setReady(enabled);state.dataset.inputReady=String(enabled);
  if(live){state.textContent=verified?"Live":"Tab unverified";state.title=verified?"Terminal connected":"Input paused until the workspace is verified";}
  else state.removeAttribute("title");
}
let reloadForAccess = false,rendererOverloaded=false;
const diagnostics=createConnectionDiagnostics();
function refreshDiagnostics() {
  const snapshot=diagnostics.snapshot(),tabsFresh=id("workspace-tabs").dataset.fresh==="true";
  id("diagnostics-guidance").textContent=terminalConnectionGuidance(snapshot.phase,navigator.onLine,tabsFresh);
  const value=safeDiagnosticsText(snapshot,{
    online:navigator.onLine,rows:terminal.rows,columns:terminal.cols,theme:resolvedTheme(appearance.theme),
    tabsFresh,renderQueue:renderer.stats,geometryPending:geometrySync.pending,
  });
  id("diagnostics-value").value=value;id("diagnostics-note").textContent="";
  return value;
}
id("diagnostics-refresh").addEventListener("click",refreshDiagnostics);
id("diagnostics-copy").addEventListener("click",async()=>{
  const value=refreshDiagnostics();
  try {await navigator.clipboard.writeText(value);if(settingsDialog.open)id("diagnostics-note").textContent="Local diagnostics copied.";}
  catch{if(settingsDialog.open){id("diagnostics-value").select();id("diagnostics-note").textContent="Use the selection menu to copy this snapshot.";}}
});
id("diagnostics-save").addEventListener("click",()=>{
  const value=refreshDiagnostics();
  try {
    if(saveLocalText(value,{filename:"osher-terminal-diagnostics-"+new Date().toISOString().replace(/[:.]/g,"-")+".txt"}))
      id("diagnostics-note").textContent="Local diagnostics download requested.";
  } catch {id("diagnostics-note").textContent="This browser could not save the snapshot. Use Copy instead.";}
});
const reconnectButton = id("reconnect");
const retryCountdown=document.createElement("output");
retryCountdown.id="retry-countdown";retryCountdown.hidden=true;
retryCountdown.setAttribute("aria-live","off");
clock?.after(retryCountdown);
let retryDeadline=null,retryTick=null;
function clearRetryCountdown(){
  clearInterval(retryTick);retryTick=null;retryDeadline=null;
  retryCountdown.hidden=true;retryCountdown.textContent="";
  if(clock)clock.hidden=false;
  id("state").removeAttribute("aria-describedby");
}
function updateRetryCountdown(){
  if(retryDeadline===null||document.hidden)return;
  const sec=Math.max(0,Math.ceil((retryDeadline-Date.now())/1000));
  retryCountdown.textContent=sec?"Retry in "+sec+"s":"Retrying…";
}
function showRetryCountdown(delay){
  clearRetryCountdown();
  if(delay===null||document.hidden)return;
  retryDeadline=Date.now()+delay;
  retryCountdown.hidden=false;if(clock)clock.hidden=true;
  id("state").setAttribute("aria-describedby","retry-countdown");
  updateRetryCountdown();retryTick=setInterval(updateRetryCountdown,250);
}
const renderer=createOrderedRenderer({
  write:(bytes,done)=>terminal.write(bytes,done),
  reset(){
    terminal.reset();resetSearch();resize();
  },
  overflow(){
    // Browser WebSocket has no read-backpressure API. Stop the transport
    // and require an explicit reconnect so sustained output cannot loop.
    // The tmux workspace remains on the server; no command is replayed.
    const socket=connection.socket;
    rendererOverloaded=true;
    showTransientNotice("Output exceeded local render capacity. Reconnect manually.");
    if(socket?.readyState===1){try{socket.close(1000,"Local renderer busy");}catch{/* Controller will handle transport failure. */}}
  },
});
const connection = resilientConnection({
  visible: () => !document.hidden, online: () => navigator.onLine,
  onRetry:showRetryCountdown,
  status(text, ready, reload = false) {
    diagnostics.record(rendererOverloaded&&text==="Session closed"?"Render limit reached":text,ready);
    id("state").textContent = ready ? "Live" : rendererOverloaded&&text==="Session closed"?"Render limit reached":text;
    id("state").dataset.ready = String(ready);
    id("state").dataset.offline = String(text === "Offline");
    syncInputReadiness();
    if(!ready)geometrySync.reset();
    pasteButton.disabled = !ready||privacyActive;
    if(pasteDialog.open)updatePasteContext();
    reloadForAccess = reload;
    const label = reload ? "Reload page to reconnect to terminal" : "Reconnect terminal";
    reconnectButton.title = label;
    reconnectButton.setAttribute("aria-label", label);
  },
  restored(socket) {
    rendererOverloaded=false;renderer.start();
    fit.fit();
    socket.send(enc.encode(JSON.stringify({AuthToken:"",columns:terminal.cols,rows:terminal.rows})));
    geometrySync.markSent(terminal.cols,terminal.rows);
  },
  stopped() { geometrySync.reset();renderer.stop(); },
  connect(callbacks) {
    const uri = new URL("/ws", location.href);
    uri.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(uri, ["tty"]);
    socket.binaryType = "arraybuffer";
    socket.addEventListener("open", callbacks.opened);
    socket.addEventListener("close", event => callbacks.closed(event.code));
    socket.addEventListener("message", event => {
      if (!(event.data instanceof ArrayBuffer)) return;
      const frame = new Uint8Array(event.data);
      if (frame.length < 2 || frame[0] !== 48 || !callbacks.received()) return; // Only actual ttyd output; never render server HTML.
      diagnostics.output();renderer.enqueue(frame.subarray(1));
    });
    return socket;
  },
});
terminal.onData(data => {
  const outcome = send("0", data);
  if (pasteAttempt) pasteAttempt.outcome = outcome;
  else reportInput(outcome);
});
new ResizeObserver(()=>{
  if(document.hidden||resizeQueued)return;
  resizeQueued=true;
  requestAnimationFrame(()=>{resizeQueued=false;if(!document.hidden)resize();});
}).observe(id("screen"));
let resizeQueued=false;
function setFontSize(size,save = true) {
  if (!Number.isFinite(size)) return;
  terminal.options.fontSize = Math.min(25, Math.max(10, Math.round(size)));
  if (save) {
    try { localStorage.setItem(fontKey, String(terminal.options.fontSize)); } catch { /* Size still works. */ }
  }
  syncSettings();
  resize();
}
const query = id("query");
const searchToggle=id("search-toggle");
const searchForm=id("find");
function showSearchEntry(show){
  searchForm.hidden=!show;searchToggle.setAttribute("aria-expanded",String(show));
  const label=show?"Hide search":"Find in terminal";searchToggle.setAttribute("aria-label",label);searchToggle.title=label;
  if(!show)resetSearch();
}
searchToggle.addEventListener("click",()=>{
  const show=searchForm.hidden;showSearchEntry(show);
  if(show)query.focus({preventScroll:true});else searchToggle.focus({preventScroll:true});
});
query.maxLength=256;
query.setAttribute("autocomplete","off");
query.setAttribute("autocorrect","off");
query.setAttribute("autocapitalize","off");
query.spellcheck=false;
query.dir="auto";
query.setAttribute("aria-controls","search-panel");
query.setAttribute("aria-expanded","false");
const searchPanel=document.createElement("section");
searchPanel.id="search-panel";searchPanel.setAttribute("aria-label","Search controls");searchPanel.hidden=true;
searchPanel.innerHTML='<div class="search-controls"><button type="button" id="search-prev" aria-label="Previous match">←</button><button type="button" id="search-next" aria-label="Next match">→</button><output id="search-match" role="status"></output><button type="button" id="search-clear">Clear</button><button type="button" id="search-hide" aria-label="Hide search controls">×</button></div><details id="search-options"><summary id="search-options-summary">Options</summary><div class="search-options"><label><input id="search-case" type="checkbox">Match case</label><label><input id="search-whole" type="checkbox">Whole word</label></div></details>';
terminalScreen.append(searchPanel);
const searchStatus = id("search-match");
let searchEngaged=false,searchResult=false,currentCount=null,searchRunning=false,highlightUnavailable=false,searchFailed=false;
const searchOptions=()=>({
  regex:false,
  caseSensitive:id("search-case").checked,
  wholeWord:id("search-whole").checked,
  decorations:{matchBackground:resolvedTheme(appearance.theme)==="dark"?"#574C28":"#FCE7A8",matchOverviewRuler:"#B18C31",
    activeMatchBackground:resolvedTheme(appearance.theme)==="dark"?"#536A9E":"#BCD3FF",activeMatchColorOverviewRuler:"#4470D4",activeMatchBorder:"#4470D4"}
});
function showSearchPanel(show) {
  searchPanel.hidden=!show;
  query.setAttribute("aria-expanded",String(show));
  if(show)query.setAttribute("aria-describedby","search-match");else query.removeAttribute("aria-describedby");
  if(!show)id("search-options").open=false;
  const empty=!query.value;
  id("search-prev").disabled=id("search-next").disabled=id("search-clear").disabled=empty;
}
function clearSearchResult() {
  searchEngaged=false;searchResult=false;currentCount=null;highlightUnavailable=false;searchFailed=false;
  try{search.clearDecorations();}catch{/* A failed decoration must not trap search controls. */}
  query.removeAttribute("aria-invalid");searchStatus.textContent="";
}
function paintSearchResult() {
  if(!searchEngaged)return;
  let text=searchFailed?"Search unavailable":searchResult?(highlightUnavailable?"Match found (highlights unavailable)":"Match found"):"No match found";
  if(searchResult&&!highlightUnavailable&&currentCount?.resultCount>0) {
    const {resultIndex,resultCount}=currentCount;
    text=resultCount>=200?"200+ matches (highlight capped)":
      resultIndex>=0 ? (resultIndex+1)+" / "+resultCount : resultCount+" matches";
  }
  if(searchStatus.textContent!==text)searchStatus.textContent=text;
  if(searchFailed)query.removeAttribute("aria-invalid");else query.setAttribute("aria-invalid",String(!searchResult));
}
search.onDidChangeResults(result=>{
  if(!searchEngaged)return;
  currentCount=result;
  if(!searchRunning)paintSearchResult();
});
function runSearch(previous = false) {
  if (!query.value) { clearSearchResult();showSearchPanel(false);return; }
  showSearchPanel(true);
  searchEngaged=true;currentCount=null;highlightUnavailable=false;searchFailed=false;
  if(query.value.length>256){searchResult=false;searchStatus.textContent="Search term too long";query.setAttribute("aria-invalid","true");return;}
  const opts=searchOptions();
  const find=options=>previous ? search.findPrevious(query.value,options) : search.findNext(query.value,options);
  searchRunning=true;
  try {searchResult=find(opts);}
  catch {
    // A decoration/render incompatibility must never turn a valid literal
    // search into a misleading "No match". Retry once without highlights.
    highlightUnavailable=true;currentCount=null;
    try{search.clearDecorations();}catch{}
    const {decorations,...plain}=opts;
    try{searchResult=find(plain);}
    catch{searchResult=false;searchFailed=true;}
  }
  finally {searchRunning=false;}
  paintSearchResult();
}
function resetSearch(){
  query.value="";clearSearchResult();showSearchPanel(false);
}
id("find").addEventListener("submit", event => { event.preventDefault(); runSearch(); });
query.addEventListener("keydown", event => {
  if(event.isComposing || event.keyCode===229)return;
  if (event.key === "Enter" && event.shiftKey) { event.preventDefault(); runSearch(true); }
  if (event.key === "Escape") { event.preventDefault();if(query.value)resetSearch();else{showSearchEntry(false);searchToggle.focus({preventScroll:true});} }
});
query.addEventListener("input", () => {clearSearchResult();showSearchPanel(!!query.value);});
query.addEventListener("focus",()=>{if(query.value)showSearchPanel(true);});
id("search-prev").addEventListener("click",()=>runSearch(true));
id("search-next").addEventListener("click",()=>runSearch());
id("search-clear").addEventListener("click",()=>{resetSearch();query.focus();});
id("search-hide").addEventListener("click",()=>{showSearchEntry(false);searchToggle.focus({preventScroll:true});});
searchPanel.addEventListener("keydown",event=>{if(!event.isComposing && event.keyCode!==229 && event.key==="Escape"){event.preventDefault();resetSearch();query.focus();}});
for(const key of ["search-case","search-whole"])id(key).addEventListener("change",()=>{
  const count=Number(id("search-case").checked)+Number(id("search-whole").checked);
  id("search-options-summary").textContent=count ? "Options ("+count+")" : "Options";
  clearSearchResult();if(query.value)runSearch();
});
query.title = "Find next: Enter · Find previous: Shift+Enter · Clear: Escape";

const latestButton=document.createElement("button");
latestButton.id="scroll-latest";latestButton.type="button";latestButton.hidden=true;terminalScreen.append(latestButton);
let scrollUpdatePending=false;
function updateScrollNotice() {
  if(scrollUpdatePending||document.hidden)return;
  scrollUpdatePending=true;
  requestAnimationFrame(()=>{
    scrollUpdatePending=false;
    const {baseY,viewportY}=terminal.buffer.active;
    const lines=Math.max(0,baseY-viewportY);
    latestButton.hidden=lines===0;
    const label=lines ? "↓ Latest ("+lines+" lines)" : "↓ Latest";
    if(latestButton.textContent!==label){
      latestButton.textContent=label;
      latestButton.setAttribute("aria-label",lines ? "Jump to latest output, "+lines+" lines below" : "Jump to latest output");
    }
  });
}
latestButton.addEventListener("click",()=>{terminal.scrollToBottom();updateScrollNotice();});
terminal.onScroll(updateScrollNotice);
terminal.onWriteParsed(updateScrollNotice);
let observedPasteMode=false;
terminal.onWriteParsed(()=>{
  const next=!!terminal.modes.bracketedPasteMode && !terminal.options.ignoreBracketedPasteMode;
  if(next!==observedPasteMode){observedPasteMode=next;updatePasteContext();}
});
document.addEventListener("osher-workspace-context-change",()=>{syncInputReadiness();updatePasteContext();if(query.value)resetSearch();});
document.addEventListener("visibilitychange",updateScrollNotice);
reconnectButton.addEventListener("click", () => {
  if (reloadForAccess) location.reload();
  else connection.manual();
});
document.addEventListener("visibilitychange", () => {
  if(document.hidden){pasteVisibility++;geometrySync.suspend();connection.background();}
  else {connection.foreground();resize();}
  updatePasteContext();
});
window.addEventListener("pagehide", () => {pasteVisibility++;geometrySync.suspend();connection.background();updatePasteContext();});
window.addEventListener("pageshow", () => {connection.foreground();updatePasteContext();});
window.addEventListener("online", () => connection.online());
window.addEventListener("offline", () => connection.offline());
connection.start();
void applyTerminalFace();
