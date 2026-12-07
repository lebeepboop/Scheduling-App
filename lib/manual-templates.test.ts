import assert from "node:assert/strict";
import { manualRequestMessage, nudgeFallbackMessage } from "./manual-templates";

const DATE = "Sat, 9 Jan 2027";
const tests: [string, () => void][] = [
  ["manual request template, no cover, all languages", () => {
    for (const lang of ["en", "bm", "manglish"] as const) {
      const msg = manualRequestMessage(lang, { dateFormatted: DATE, reason: "replacement class", bossName: "Mr Lim" });
      assert.ok(msg.includes("Mr Lim"), `${lang} missing boss`);
      assert.ok(msg.includes(DATE), `${lang} missing date`);
      assert.ok(msg.includes("replacement class"), `${lang} missing reason`);
      assert.ok(!msg.includes("cover"), `${lang} mentions cover without one`);
    }
    assert.ok(manualRequestMessage("en", { dateFormatted: DATE, reason: "r", bossName: "B" }).startsWith("Hi B!"));
    assert.ok(manualRequestMessage("bm", { dateFormatted: DATE, reason: "r", bossName: "B" }).startsWith("Hai B!"));
    assert.ok(manualRequestMessage("manglish", { dateFormatted: DATE, reason: "r", bossName: "B" }).startsWith("Hi B!"));
  }],
  ["manual request template mentions the cover when there is one", () => {
    for (const lang of ["en", "bm", "manglish"] as const) {
      const msg = manualRequestMessage(lang, { dateFormatted: DATE, reason: "r", bossName: "B", coverName: "Carmen" });
      assert.ok(msg.includes("Carmen"), `${lang} missing cover name`);
    }
    // and still works without
    const noCover = manualRequestMessage("en", { dateFormatted: DATE, reason: "r", bossName: "B", coverName: null });
    assert.ok(!noCover.includes("Carmen"));
  }],
  ["nudge fallback template, all languages, uses the request's details", () => {
    for (const lang of ["en", "bm", "manglish"] as const) {
      const msg = nudgeFallbackMessage(lang, "Mr Lim", DATE, "replacement class");
      assert.ok(msg.includes("Mr Lim"), `${lang} missing boss`);
      assert.ok(msg.includes(DATE), `${lang} missing date`);
      assert.ok(msg.includes("replacement class"), `${lang} missing reason`);
    }
    assert.ok(nudgeFallbackMessage("bm", "B", DATE, "r").startsWith("Hai B!"));
    assert.ok(nudgeFallbackMessage("manglish", "B", DATE, "r").startsWith("Hi B!"));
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
console.log(`All ${tests.length} manual-template tests passed`);
