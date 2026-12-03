import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { FOOTER, MAX_HEIGHT, WIDTH, loadPictures, outputNames } from "../scripts/guide-pictures/render.mjs";

// Tests run from the project folder (npm test).
const root = process.cwd();
const guides = join(root, "public/discord/guides");
const templates = join(root, "scripts/guide-pictures");

const isNewName = (file: string) => /-v\d+(-part\d+)?\.webp$/.test(file);
const isHeader = (file: string) => file.endsWith("-0.webp");
const oldPictures = readdirSync(guides).filter((file) => file.endsWith(".webp") && !isNewName(file));
const pictures = loadPictures();

/** Width and height from a WebP file's header (lossy, lossless or extended). */
function webpSize(file: string) {
  const bytes = readFileSync(file);
  assert.equal(bytes.toString("ascii", 0, 4), "RIFF", `${file} is not a WebP picture`);
  assert.equal(bytes.toString("ascii", 8, 12), "WEBP", `${file} is not a WebP picture`);
  const chunk = bytes.toString("ascii", 12, 16);
  if (chunk === "VP8X") return { width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1 };
  if (chunk === "VP8L") {
    const bits = bytes.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  assert.equal(chunk, "VP8 ", `${file} has an unknown WebP layout`);
  return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
}

function filesIn(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesIn(join(folder, entry.name)) : [join(folder, entry.name)],
  );
}

test("every guide picture except the painted headers has a template", () => {
  const rebuilt = pictures.map((picture) => picture.replaces).sort();
  const needed = oldPictures.filter((file) => !isHeader(file)).sort();
  assert.ok(needed.length >= 18, "the old guide pictures should still be there");
  assert.deepEqual(rebuilt, needed);
  for (const picture of pictures) assert.equal(picture.replaces, `${picture.name}.webp`, picture.name);
});

test("the templates say the clan's current server, S27, and never the old S30", () => {
  assert.equal(FOOTER, "Turmoil · S27");
  for (const file of filesIn(templates)) {
    assert.doesNotMatch(readFileSync(file, "utf8"), /\bS\s*30\b/i, file);
  }
});

test("new pictures get new -v names, so the posted pictures are never overwritten", () => {
  for (const picture of pictures) {
    const names = outputNames(picture);
    assert.equal(names.length, picture.parts.length, picture.name);
    for (const name of names) {
      assert.ok(name.startsWith(`${picture.name}-v${picture.version}`), name);
      assert.ok(isNewName(name), name);
      assert.ok(!oldPictures.includes(name), `${name} would replace an old picture`);
    }
  }
  assert.deepEqual(outputNames({ name: "game1-6", version: 2, parts: [{}, {}] }), ["game1-6-v2-part1.webp", "game1-6-v2-part2.webp"]);
  assert.deepEqual(outputNames({ name: "game1-2", version: 2, parts: [{}] }), ["game1-2-v2.webp"]);
});

test("every new picture is drawn, 1080 px wide and short enough to read on a phone", () => {
  for (const picture of pictures) {
    for (const name of outputNames(picture)) {
      const file = join(guides, name);
      assert.ok(existsSync(file), `${name} is missing: run npm run guides`);
      const { width, height } = webpSize(file);
      assert.equal(width, WIDTH, name);
      assert.ok(height > 600 && height <= MAX_HEIGHT, `${name} is ${height}px tall`);
    }
  }
});
