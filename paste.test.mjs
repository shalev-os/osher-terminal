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
    TextEncoder, document: { hidden }, pasteButton: { disabled },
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
