import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";

// The Clan Hub's colours come from the Turmoil crest: charcoal, gold and emerald, with on-gold for
// text on gold buttons and danger for warnings. They are set once, in globals.css, and everything
// else uses them. These tests read every stylesheet and every inline colour in the components.

// Tests run from the project folder (npm test).
const root = process.cwd();

const CREST: Record<string, string> = {
  "--bg": "#080b09",
  "--sidebar": "#0d110f",
  "--panel": "#141a17",
  "--panel-hover": "#1c2520",
  "--border": "#2b3830",
  "--text": "#f3f1e9",
  "--muted": "#a3afa7",
  "--subtle": "#829188",
  "--gold": "#e6bd59",
  "--gold-hover": "#f8d67d",
  "--emerald": "#69d58b",
  "--on-gold": "#2a2117",
  "--danger": "#f19a91",
  "--danger-surface": "#3a1715",
};
const ALIASES = ["--orange", "--orange-hover", "--green"];

/**
 * Colours kept as they are, on purpose. Each entry is a file and (for stylesheets) the rules it
 * covers. Anything not listed here has to use the crest colours.
 */
const KEPT: { file: string; selector?: RegExp; why: string }[] = [
  { file: "src/app/globals.css", selector: /^\.rarity-name(\.(rare|epic|legendary|ultimate|mythic))? i$/, why: "game rarity colours (Common, Rare, Epic, Legendary, Ultimate, Mythic) mean what they mean in the game" },
  { file: "src/components/resource-icons.tsx", why: "resource icon artwork" },
  { file: "src/app/clan-theme.css", selector: /\.cosmetic-(accent|frame)-/, why: "name colours and frames members buy in the Reward Shop" },
  { file: "src/components/spending-order.css", selector: /^\.spend-(post-preview|discord|embed)/, why: "the preview of a Discord post looks like Discord" },
  { file: "src/components/builds.css", selector: /^\.builds-(discord|embed)/, why: "the preview of a Discord post looks like Discord" },
  { file: "src/components/guide-posts.css", selector: /^\.guide-(discord|message|embed|text|code|gallery)/, why: "the preview of the guide posts looks like Discord" },
];

type Rgba = { r: number; g: number; b: number; a: number };
type Found = { file: string; line: number; selector: string; property: string; literal: string };

const NAMED: Record<string, string> = {
  white: "#ffffff", black: "#000000", red: "#ff0000", blue: "#0000ff", green: "#008000", yellow: "#ffff00",
  orange: "#ffa500", purple: "#800080", pink: "#ffc0cb", gold: "#ffd700", grey: "#808080", gray: "#808080",
  silver: "#c0c0c0", navy: "#000080", teal: "#008080", cyan: "#00ffff", magenta: "#ff00ff", violet: "#ee82ee",
  indigo: "#4b0082", lime: "#00ff00", aqua: "#00ffff", fuchsia: "#ff00ff", lavender: "#e6e6fa", plum: "#dda0dd",
  royalblue: "#4169e1", skyblue: "#87ceeb", steelblue: "#4682b4", slategray: "#708090", slategrey: "#708090",
  dodgerblue: "#1e90ff", cornflowerblue: "#6495ed", blueviolet: "#8a2be2", mediumpurple: "#9370db",
};
const COLOUR = /#[0-9a-fA-F]{3,8}(?![0-9a-zA-Z_-])|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\([^()]*(?:\([^()]*\)[^()]*)*\)/g;
const NAMED_COLOUR = new RegExp(`(?<![-\\w#.$])(${Object.keys(NAMED).join("|")})(?![-\\w])`, "gi");
// Properties where a word like "white" isn't a colour, or where a colour only sets transparency.
const NOT_COLOURS = /^(font|animation|transition|white-space|content|grid|will-change|cursor|counter|list-style|text-transform|mask|-webkit-mask)/;

function parseColour(literal: string): Rgba | null {
  const text = literal.trim().toLowerCase();
  if (NAMED[text]) return parseColour(NAMED[text]);
  if (text.startsWith("#")) {
    let hex = text.slice(1);
    if (hex.length === 3 || hex.length === 4) hex = [...hex].map((digit) => digit + digit).join("");
    if (hex.length !== 6 && hex.length !== 8) return null;
    const byte = (at: number) => parseInt(hex.slice(at, at + 2), 16);
    return { r: byte(0), g: byte(2), b: byte(4), a: hex.length === 8 ? byte(6) / 255 : 1 };
  }
  const rgb = text.match(/^rgba?\(\s*([\d.]+%?)[\s,]+([\d.]+%?)[\s,]+([\d.]+%?)(?:[\s,/]+([\d.]+%?))?\s*\)$/);
  if (rgb) {
    const channel = (value: string, scale: number) => (value.endsWith("%") ? (parseFloat(value) / 100) * scale : parseFloat(value));
    return { r: channel(rgb[1], 255), g: channel(rgb[2], 255), b: channel(rgb[3], 255), a: rgb[4] ? channel(rgb[4], 1) : 1 };
  }
  return null; // hsl(), template strings and the rest: not checked here, so not allowed either
}

/** Lightness, chroma and hue (OKLCH), the way people see colour. */
function oklch({ r, g, b }: Rgba) {
  const linear = (value: number) => { const c = value / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const [R, G, B] = [linear(r), linear(g), linear(b)];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const hue = (Math.atan2(bb, a) * 180) / Math.PI;
  return { lightness: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, chroma: Math.hypot(a, bb), hue: hue < 0 ? hue + 360 : hue };
}

/** Blue, indigo, purple, magenta, or a grey tinted with any of them (blue-grey, slate). */
function isCool(colour: Rgba) {
  const { chroma, hue } = oklch(colour);
  return chroma >= 0.02 && hue >= 195 && hue < 345;
}

const hex6 = ({ r, g, b }: Rgba) => "#" + [r, g, b].map((n) => Math.round(n).toString(16).padStart(2, "0")).join("");
const CREST_RGB = new Set(Object.values(CREST));
const isCrest = (colour: Rgba) => CREST_RGB.has(hex6(colour));

function files(folder: string, ending: RegExp): string[] {
  return readdirSync(join(root, folder)).flatMap((name) => {
    const path = join(folder, name);
    if (statSync(join(root, path)).isDirectory()) return name === "server" ? [] : files(path, ending);
    return ending.test(name) ? [path] : [];
  });
}

/** Every colour in a stylesheet, with the rule and property it sits in. */
function stylesheetColours(file: string): Found[] {
  const source = readFileSync(join(root, file), "utf8");
  // Blank out comments, strings and url(...) so their text is never mistaken for a colour.
  const css = source
    .replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, " "))
    .replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, (match) => " ".repeat(match.length))
    .replace(/url\([^)]*\)/g, (match) => " ".repeat(match.length));
  const found: Found[] = [];
  const rules: string[] = [];
  let start = -1;
  const lineOf = (at: number) => css.slice(0, at).split("\n").length;
  const declaration = (from: number, to: number) => {
    const text = css.slice(from, to);
    const colon = text.indexOf(":");
    if (colon < 0) return;
    const property = text.slice(0, colon).trim().toLowerCase();
    if (NOT_COLOURS.test(property)) return;
    const value = text.slice(colon + 1);
    const selector = rules.filter((rule) => !rule.startsWith("@")).join(" ");
    for (const pattern of [COLOUR, NAMED_COLOUR])
      for (const match of value.matchAll(pattern))
        found.push({ file, line: lineOf(from), selector, property, literal: match[0] });
  };
  for (let at = 0; at < css.length; at++) {
    const character = css[at];
    if (character === "{") {
      rules.push(css.slice(start < 0 ? at : start, at).trim().replace(/\s+/g, " "));
      start = -1;
    } else if (character === "}" || character === ";") {
      if (start >= 0) declaration(start, at);
      start = -1;
      if (character === "}") rules.pop();
    } else if (start < 0 && character.trim()) start = at;
  }
  return found;
}

/** Colours written into components and app code (inline styles, SVG attributes, theme colour). */
function codeColours(file: string): Found[] {
  const source = readFileSync(join(root, file), "utf8");
  return source.split("\n").flatMap((text, index) =>
    [...text.matchAll(COLOUR)].map((match) => ({ file, line: index + 1, selector: "", property: "", literal: match[0] })),
  );
}

const STYLESHEETS = [...files("src/app", /\.css$/), ...files("src/components", /\.css$/)];
const CODE = [...files("src/app", /\.tsx?$/), ...files("src/components", /\.tsx?$/), ...files("src/lib", /\.tsx?$/)];
const ALL = [...STYLESHEETS.flatMap(stylesheetColours), ...CODE.flatMap(codeColours)];

const keptBy = (found: Found) =>
  KEPT.find((entry) => entry.file === found.file && (!entry.selector || entry.selector.test(found.selector)));
const isToken = (found: Found) => found.file === "src/app/globals.css" && found.selector === ":root" && found.property in CREST;
const where = (found: Found) => `${found.file}:${found.line} ${found.selector} { ${found.property}: ${found.literal} }`;

test("the colour checks tell crest colours from blue, purple and slate", () => {
  // Hand-checked examples, so the checks below can be trusted.
  for (const cool of ["#a9bad6", "#2a4552", "#22363a", "#c9d4e3", "#a6acfe", "#8b90f0", "#3fbfff", "#a070ff", "#ff7ad9", "#00a8fc", "rgb(88, 101, 242)"])
    assert.equal(isCool(parseColour(cool)!), true, `${cool} is blue, purple or slate`);
  for (const warm of Object.values(CREST).concat(["#000", "#fff", "#f19a91", "#d63a4d", "#2fe46c", "#9cfee5", "#ffd56b"]))
    assert.equal(isCool(parseColour(warm)!), false, `${warm} is not blue, purple or slate`);
  assert.equal(isCrest(parseColour("#e6bd5933")!), true, "gold with transparency is still gold");
  assert.equal(isCrest(parseColour("#2fe46c")!), false, "a brighter green than the crest's emerald");
  assert.equal(isCrest(parseColour("#ffffff")!), false, "pure white isn't the crest's warm white");
  assert.equal(parseColour("hsl(210 22% 25%)"), null, "hsl() colours aren't allowed: they're unchecked");
});

test("the crest colours are set once, in globals.css", () => {
  const tokens = stylesheetColours("src/app/globals.css").filter(isToken);
  for (const [token, value] of Object.entries(CREST))
    assert.deepEqual(tokens.filter((found) => found.property === token).map((found) => found.literal.toLowerCase()), [value], `${token} in globals.css :root`);
  const redefined = STYLESHEETS.flatMap((file) => {
    const css = readFileSync(join(root, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    return [...css.matchAll(/(?:^|[;{\s])(--[\w-]+)\s*:/g)]
      .map((match) => match[1])
      .filter((token) => token in CREST || ALIASES.includes(token))
      .map((token) => `${file} sets ${token}`);
  }).filter((entry) => !entry.startsWith("src/app/globals.css "));
  assert.deepEqual(redefined, [], "a later stylesheet changes a crest colour");
});

test("no blue, indigo, purple or blue-grey outside the colours kept on purpose", () => {
  const cool = ALL.filter((found) => !keptBy(found) && isCool(parseColour(found.literal) ?? { r: 0, g: 0, b: 0, a: 1 })).map(where);
  assert.deepEqual(cool, [], "blue, indigo, purple or slate colours");
  const unchecked = ALL.filter((found) => !keptBy(found) && !parseColour(found.literal)).map(where);
  assert.deepEqual(unchecked, [], "colours written in a way this test can't check (such as hsl())");
});

test("every other colour is a crest colour", () => {
  const off = ALL.filter((found) => !keptBy(found) && !isToken(found))
    .filter((found) => { const colour = parseColour(found.literal); return colour && !isCrest(colour); })
    .map(where);
  assert.deepEqual(off, [], "use var(--gold), var(--emerald), var(--panel)… or a color-mix() of them");
});

test("every colour kept on purpose is still there", () => {
  for (const entry of KEPT) assert.ok(ALL.some((found) => keptBy(found) === entry), `${entry.file} ${entry.selector ?? ""} (${entry.why}) no longer has colours: remove it from KEPT`);
});
