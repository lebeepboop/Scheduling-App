import assert from "node:assert/strict";
import { stripResponseLine, messageFromWaUrl } from "./message-text";

const LINK = "https://app.example.com/r/tok123";

const tests: [string, () => void][] = [
  ["removes only the final response line and its blank line", () => {
    const msg = `Hai Mr Lim! Saya nak minta cuti.\n\nPlease respond here: ${LINK}`;
    assert.equal(stripResponseLine(msg), "Hai Mr Lim! Saya nak minta cuti.");
  }],
  ["leaves a message without the line alone", () => {
    assert.equal(stripResponseLine("Hai Mr Lim!"), "Hai Mr Lim!");
    assert.equal(stripResponseLine(""), "");
  }],
  ["keeps an identical line when it is NOT the final line", () => {
    const msg = `Please respond here: old-link\n\nKabar lain.\n\nPlease respond here: ${LINK}`;
    const out = stripResponseLine(msg);
    assert.ok(out.startsWith("Please respond here: old-link"));
    assert.ok(out.endsWith("Kabar lain."));
  }],
  ["leaves a Please-respond line alone when it is not final", () => {
    const msg = `Please respond here: ${LINK}\n\nMore text after.`;
    assert.equal(stripResponseLine(msg), msg.trimEnd());
  }],
  ["messageFromWaUrl decodes the text param", () => {
    const url = `https://wa.me/60123456789?text=${encodeURIComponent("Hai!\nLine 2 — ok 👍")}`;
    assert.equal(messageFromWaUrl(url), "Hai!\nLine 2 — ok 👍");
  }],
  ["messageFromWaUrl survives a bad URL", () => {
    assert.equal(messageFromWaUrl("not a url"), "");
  }],
];

for (const [name, fn] of tests) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (err) {
    console.error(`FAIL - ${name}`);
    throw err;
  }
}
console.log(`All ${tests.length} message-text tests passed`);
