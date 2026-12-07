import assert from "node:assert/strict";
import { fitWithin, imageUploadMode } from "./image-size";

const tests: [string, () => void][] = [
  ["large landscape shrinks to a 2000px long side", () => {
    assert.deepEqual(fitWithin(4000, 3000), { width: 2000, height: 1500 });
  }],
  ["large portrait shrinks to a 2000px long side", () => {
    assert.deepEqual(fitWithin(3000, 4000), { width: 1500, height: 2000 });
  }],
  ["already small images are left alone", () => {
    assert.deepEqual(fitWithin(800, 600), { width: 800, height: 600 });
    assert.deepEqual(fitWithin(2000, 1200), { width: 2000, height: 1200 });
  }],
  ["square images and bad input", () => {
    assert.deepEqual(fitWithin(4000, 4000), { width: 2000, height: 2000 });
    assert.deepEqual(fitWithin(0, 100), { width: 0, height: 0 });
    assert.deepEqual(fitWithin(-5, 100), { width: 0, height: 0 });
  }],
  ["small JPEG is sent unchanged", () => {
    assert.equal(imageUploadMode({ type: "image/jpeg", name: "photo.jpg", size: 2_500_000 }), "send");
  }],
  ["large JPEG is converted", () => {
    assert.equal(imageUploadMode({ type: "image/jpeg", name: "photo.jpg", size: 4_000_000 }), "convert");
  }],
  ["small PNG is sent unchanged", () => {
    assert.equal(imageUploadMode({ type: "image/png", name: "shot.png", size: 1_000_000 }), "send");
  }],
  ["small HEIC is converted (type recognized)", () => {
    assert.equal(imageUploadMode({ type: "image/heic", name: "photo.heic", size: 500_000 }), "convert");
  }],
  ["empty type with a .heic name is converted", () => {
    assert.equal(imageUploadMode({ type: "", name: "IMG_1234.HEIC", size: 2_000_000 }), "convert");
  }],
  ["empty type with an unknown extension is converted", () => {
    assert.equal(imageUploadMode({ type: "", name: "photo.bin", size: 500_000 }), "convert");
  }],
  ["webp under the limit is sent; over the limit is converted", () => {
    assert.equal(imageUploadMode({ type: "image/webp", name: "p.webp", size: 1_000_000 }), "send");
    assert.equal(imageUploadMode({ type: "image/webp", name: "p.webp", size: 4_000_000 }), "convert");
  }],
  ["a normal PDF is sent unchanged", () => {
    assert.equal(imageUploadMode({ type: "application/pdf", name: "timetable.pdf", size: 2_000_000 }), "send");
  }],
  ["a PDF with an empty type is sent unchanged", () => {
    assert.equal(imageUploadMode({ type: "", name: "timetable.PDF", size: 2_000_000 }), "send");
  }],
  ["a small JPEG with no extension in its name is sent unchanged", () => {
    assert.equal(imageUploadMode({ type: "image/jpeg", name: "photo", size: 1_000_000 }), "send");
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
console.log(`All ${tests.length} image-size tests passed`);
