import assert from "node:assert/strict";
import { normalizeMyPhone, buildWaUrl } from "./whatsapp";

const tests: [string, () => void][] = [
  ["common format 012-345 6789 -> 60123456789", () => {
    assert.equal(normalizeMyPhone("012-345 6789"), "60123456789");
  }],
  ["plain digits 0123456789 -> 60123456789", () => {
    assert.equal(normalizeMyPhone("0123456789"), "60123456789");
  }],
  ["+60123456789 -> 60123456789", () => {
    assert.equal(normalizeMyPhone("+60123456789"), "60123456789");
  }],
  ["60123456789 stays 60123456789", () => {
    assert.equal(normalizeMyPhone("60123456789"), "60123456789");
  }],
  ["0060123456789 -> 60123456789", () => {
    assert.equal(normalizeMyPhone("0060123456789"), "60123456789");
  }],
  ["spaces and dashes are stripped", () => {
    assert.equal(normalizeMyPhone("(+60) 12-345 6789"), "60123456789");
  }],
  ["8-digit subscriber number is rejected", () => {
    assert.throws(() => normalizeMyPhone("012345678"), /Not a valid Malaysian mobile/);
  }],
  ["landline-style number is rejected", () => {
    assert.throws(() => normalizeMyPhone("03-7980 1234"), /Not a valid Malaysian mobile/);
  }],
  ["empty string is rejected", () => {
    assert.throws(() => normalizeMyPhone(""), /Not a valid Malaysian mobile/);
  }],
  ["non-Malaysian country code is rejected", () => {
    assert.throws(() => normalizeMyPhone("+6591234567"), /Not a valid Malaysian mobile/);
  }],
  ["buildWaUrl builds the encoded wa.me link", () => {
    assert.equal(
      buildWaUrl("012-345 6789", "Hi boss, can I take leave?"),
      "https://wa.me/60123456789?text=" + encodeURIComponent("Hi boss, can I take leave?"),
    );
  }],
  ["buildWaUrl encodes newlines and emoji-ish chars safely", () => {
    const url = buildWaUrl("0123456789", "line1\nline2 & stuff");
    assert.ok(url.startsWith("https://wa.me/60123456789?text="));
    assert.ok(!url.includes("\n"));
    assert.ok(url.includes(encodeURIComponent("&")));
  }],
  ["buildWaUrl rejects bad numbers", () => {
    assert.throws(() => buildWaUrl("12345", "hi"), /Not a valid Malaysian mobile/);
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
console.log(`All ${tests.length} whatsapp tests passed`);
