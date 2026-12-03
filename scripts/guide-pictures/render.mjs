// Draws the guide pictures for the Discord guide channels from the data files in
// scripts/guide-pictures/data and saves them as WebP files in public/discord/guides.
//
// Run:  npm run guides                 (every picture)
//       npm run guides -- game1-6      (just the pictures named)
//       npm run guides -- --html <dir> (also save each page as HTML, to look at in a browser)
//
// To change a picture, edit its data file and run this again. Each data file says which old
// picture it rebuilds ("replaces") and its "version"; the new files are named
// <old name>-v<version>.webp, or <old name>-v<version>-part<n>.webp when a long table is split.
// The old pictures are never overwritten. Discord keeps showing the copy it saw first, so once
// a picture has been posted, raise "version" for a changed picture and point the post at the
// new file.
//
// Data file fields:
//   replaces, version, guide (the small heading), title, subtitle, note (bottom left)
//   tables: [{ caption?, captionNote?, tone? ("win" | "loss"), columns, rows,
//              highlightFrom? (gold box on the highest number from this column on),
//              accentRows? (first cells of rows drawn in emerald, e.g. "Base"),
//              hideEmptyColumns? (leave out columns with nothing in that part) }]
//   cards: [{ tier, points, label }]  (instead of tables)
//   parts: [{ title?, from?, to? (first-cell values), tables? (captions) }]
//   columns: { label, key? (first column), group? (merge repeats, e.g. T1), tier? ("SSS 50+ pts"),
//              badge? (colour name), dot? (colour), sub? (small second line), tone? ("mint") }
//   cells: text; "" is an empty cell; null joins the cell to the one on its left.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const root = resolve(here, "../..");
const dataDir = join(here, "data");
const outDir = join(root, "public/discord/guides");
const crest = join(root, "public/turmoil-crest.png");

/** Bottom right of every picture: the clan and its server. */
export const FOOTER = "Turmoil · S27";
export const WIDTH = 1080;
/** Taller pictures are too small to read on a phone in Discord: split the table into parts. */
export const MAX_HEIGHT = 1600;

export function loadPictures(names = []) {
  const files = readdirSync(dataDir).filter((file) => file.endsWith(".json")).sort();
  const pictures = files.map((file) => ({ name: file.replace(/\.json$/, ""), ...JSON.parse(readFileSync(join(dataDir, file), "utf8")) }));
  const unknown = names.filter((name) => !pictures.some((picture) => picture.name === name));
  if (unknown.length) throw new Error(`No data file for: ${unknown.join(", ")}`);
  return names.length ? pictures.filter((picture) => names.includes(picture.name)) : pictures;
}

/** New file names: game1-6-v2.webp, or game1-6-v2-part1.webp, game1-6-v2-part2.webp … */
export function outputNames(picture) {
  const base = `${picture.name}-v${picture.version}`;
  return picture.parts.length === 1 ? [`${base}.webp`] : picture.parts.map((_, index) => `${base}-part${index + 1}.webp`);
}

const escape = (text) => String(text).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const slug = (text) => String(text).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
/** "42.17%" → 42.17, "1.5k" → 1500, "3M" → 3000000; anything else (times, words) is not a number. */
const number = (text) => {
  const match = typeof text === "string" ? text.replace(/[,%]/g, "").match(/^(\d+(?:\.\d+)?)([kM]?)$/) : null;
  return match ? Number(match[1]) * { "": 1, k: 1e3, M: 1e6 }[match[2]] : Number.NaN;
};

function rowsFor(table, part) {
  if (!part.from && !part.to) return table.rows;
  const start = part.from ? table.rows.findIndex((row) => row[0] === part.from) : 0;
  const end = part.to ? table.rows.findLastIndex((row) => row[0] === part.to) : table.rows.length - 1;
  if (start < 0 || end < start) throw new Error(`Part ${part.from ?? ""}–${part.to ?? ""} matches no rows`);
  return table.rows.slice(start, end + 1);
}

function headerCell(column) {
  let label = escape(column.label);
  if (column.badge) label = `<span class="badge c-${slug(column.badge)}">${label}</span>`;
  if (column.dot) label = `<span class="dot" style="background:${escape(column.dot)}"></span>${label}`;
  if (column.sub) label += `<small>${escape(column.sub)}</small>`;
  return `<th${column.key ? ' class="key"' : ""}>${label}</th>`;
}

function bodyCell(column, value, classes, span) {
  const names = [...classes];
  let html = escape(value);
  if (value === "") { names.push("empty"); html = "·"; }
  else if (column.tier) {
    const [tier, ...rest] = value.split(" ");
    html = `<span class="tier c-${slug(tier)}">${escape(tier)}</span>${escape(rest.join(" "))}`;
  }
  if (column.key) names.push("key");
  if (column.tone) names.push(column.tone);
  const attributes = `${names.length ? ` class="${names.join(" ")}"` : ""}${span > 1 ? ` colspan="${span}"` : ""}`;
  return `<td${attributes}>${html}</td>`;
}

function tableHtml(table, rows) {
  const visible = table.columns
    .map((column, index) => ({ ...column, index }))
    .filter((column) => !table.hideEmptyColumns || column.key || rows.some((row) => row[column.index]));
  const from = table.highlightFrom ? table.columns.findIndex((column) => column.label === table.highlightFrom) : -1;
  if (table.highlightFrom && from < 0) throw new Error(`highlightFrom: no column called ${table.highlightFrom}`);
  const grouped = table.columns[0].group;
  const body = rows.map((row, rowIndex) => {
    const accent = (table.accentRows ?? []).includes(row[0]);
    // Gold box: the highest value from the highlightFrom column on (the first one if two are equal).
    let best = -1;
    if (from >= 0 && !accent) {
      for (const column of visible) {
        if (column.index < from) continue;
        const value = number(row[column.index]);
        if (!Number.isNaN(value) && (best < 0 || value > number(row[best]))) best = column.index;
      }
    }
    const cells = [];
    for (const column of visible) {
      const value = row[column.index];
      if (value === null) { if (cells.length) cells[cells.length - 1].span++; continue; }
      if (column.group && !accent) {
        if (rowIndex > 0 && rows[rowIndex - 1][0] === value) continue;
        let span = 1;
        while (rows[rowIndex + span]?.[0] === value) span++;
        cells.push({ html: `<td class="group" rowspan="${span}">${escape(value)}</td>`, span: 1, raw: true });
        continue;
      }
      cells.push({ column, value, classes: column.index === best ? ["best"] : [], span: 1 });
    }
    const html = cells.map((cell) => (cell.raw ? cell.html : bodyCell(cell.column, cell.value, cell.classes, cell.span))).join("");
    const starts = grouped && rowIndex > 0 && rows[rowIndex - 1][0] !== row[0];
    const classes = [accent && "accent", starts && "group-start"].filter(Boolean);
    return `<tr${classes.length ? ` class="${classes.join(" ")}"` : ""}>${html}</tr>`;
  });
  const tone = table.tone ? ` class="tone-${slug(table.tone)}"` : "";
  const caption = table.caption
    ? `<div class="caption"><h2>${escape(table.caption)}</h2>${table.captionNote ? `<p>${escape(table.captionNote)}</p>` : ""}</div>`
    : "";
  const style = table.caption ? ` l-${slug(table.caption)}` : "";
  return `<section class="block${style}">${caption}<table${tone}><thead><tr>${visible.map(headerCell).join("")}</tr></thead><tbody>${body.join("")}</tbody></table></section>`;
}

function cardsHtml(cards) {
  return `<section class="cards">${cards.map((card) => `<div class="card"><span class="tier c-${slug(card.tier)}">${escape(card.tier)}</span><div class="card-text"><strong>${escape(card.points)}</strong><span>${escape(card.label)}</span></div></div>`).join("")}</section>`;
}

/** Keeps the last piece of a title ("Lv 51–75") on one line when the title wraps. */
function titleHtml(title) {
  const cut = title.lastIndexOf(" · ");
  if (cut < 0) return escape(title);
  return `${escape(title.slice(0, cut + 3))}<span class="keep">${escape(title.slice(cut + 3))}</span>`;
}

/** One HTML page per part of a picture. */
export function pages(picture, css) {
  const names = outputNames(picture);
  return picture.parts.map((part, index) => {
    let content;
    if (picture.cards) content = cardsHtml(picture.cards);
    else {
      const tables = part.tables ? part.tables.map((caption) => {
        const table = picture.tables.find((item) => item.caption === caption);
        if (!table) throw new Error(`${picture.name}: no table called ${caption}`);
        return table;
      }) : picture.tables;
      content = tables.map((table) => tableHtml(table, rowsFor(table, part))).join("");
    }
    const title = part.title ?? picture.title;
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escape(title)}</title><style>${css}</style></head>
<body><div class="frame">
<header class="head"><img class="crest" src="${pathToFileURL(crest).href}" alt="">
<div class="head-text"><p class="kicker">Turmoil Guides · ${escape(picture.guide)}</p><h1 class="title">${titleHtml(title)}</h1><p class="subtitle">${escape(picture.subtitle)}</p></div></header>
${content}
<footer class="foot"><p class="note">${escape(picture.note)}</p><p class="brand"><span class="gem"></span>${escape(FOOTER.toUpperCase())}<span class="gem"></span></p></footer>
</div></body></html>`;
    return { file: names[index], title, html };
  });
}

async function launch() {
  const { chromium } = await import("@playwright/test");
  try {
    return await chromium.launch();
  } catch (error) {
    const fallback = process.env.CHROMIUM_PATH ?? "/opt/pw-browsers/chromium";
    if (!existsSync(fallback)) throw error;
    return chromium.launch({ executablePath: fallback });
  }
}

/** Chromium makes the WebP file itself: PNG screenshot → canvas → toDataURL("image/webp"). */
async function toWebp(page, png, width, height) {
  const { url, size } = await page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    canvas.getContext("2d").drawImage(image, 0, 0);
    return { url: canvas.toDataURL("image/webp", 0.9), size: [image.naturalWidth, image.naturalHeight] };
  }, png.toString("base64"));
  if (!url.startsWith("data:image/webp;base64,")) throw new Error("This Chromium could not make a WebP picture");
  if (size[0] !== width || size[1] !== height) throw new Error(`The screenshot is ${size.join("×")}, not ${width}×${height}`);
  return Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
}

/**
 * In tables of rarities or eras (columns with a coloured badge), every column after the first
 * gets the same width, so a column of short values like "15%" is not squeezed between wider
 * ones. A column that needs more room than an equal share keeps its own width.
 * Runs inside the page.
 */
function evenColumns() {
  for (const table of document.querySelectorAll("table")) {
    const cells = [...table.querySelectorAll("thead th")];
    if (cells.filter((cell) => cell.querySelector(".badge")).length < 2) continue;
    const full = cells.reduce((sum, cell) => sum + cell.getBoundingClientRect().width, 0);
    table.style.width = "auto";
    const natural = new Map(cells.map((cell) => [cell, cell.getBoundingClientRect().width]));
    table.style.width = "";
    let even = cells.slice(1);
    let room = full - natural.get(cells[0]);
    for (;;) {
      const wide = even.filter((cell) => natural.get(cell) > room / even.length);
      if (!wide.length || wide.length === even.length) break;
      even = even.filter((cell) => !wide.includes(cell));
      room -= wide.reduce((sum, cell) => sum + natural.get(cell), 0);
    }
    const share = Math.floor(room / even.length);
    if (even.length < 2 || even.some((cell) => natural.get(cell) > share)) continue;
    for (const cell of even) cell.style.width = `${share}px`;
  }
}

async function main() {
  const args = process.argv.slice(2);
  const htmlAt = args.indexOf("--html");
  const htmlDir = htmlAt >= 0 ? resolve(args[htmlAt + 1]) : null;
  const names = args.filter((arg, index) => !arg.startsWith("--") && (htmlAt < 0 || index !== htmlAt + 1));
  const css = readFileSync(join(here, "guide.css"), "utf8");
  const pictures = loadPictures(names);
  const work = mkdtempSync(join(tmpdir(), "guide-pictures-"));
  if (htmlDir) mkdirSync(htmlDir, { recursive: true });

  const browser = await launch();
  const page = await browser.newPage({ viewport: { width: WIDTH, height: 1200 }, deviceScaleFactor: 1 });
  const encoder = await browser.newPage();
  let failed = false;
  try {
    for (const picture of pictures) {
      for (const { file, html } of pages(picture, css)) {
        if (!/-v\d+(-part\d+)?\.webp$/.test(file)) throw new Error(`Refusing to write ${file}: new pictures need a -v<version> name`);
        const htmlFile = join(work, file.replace(/\.webp$/, ".html"));
        writeFileSync(htmlFile, html);
        if (htmlDir) writeFileSync(join(htmlDir, file.replace(/\.webp$/, ".html")), html);
        await page.setViewportSize({ width: WIDTH, height: 1200 });
        await page.goto(pathToFileURL(htmlFile).href);
        await page.evaluate(async () => {
          await document.fonts.ready;
          await Promise.all([...document.images].map((image) => image.decode()));
        });
        await page.evaluate(evenColumns);
        const check = await page.evaluate((width) => {
          const problems = [];
          const missing = [["Carlito", "Calibri"], ["Liberation Serif", "Times New Roman"], ["Liberation Sans", "Arial"]]
            .filter((families) => !families.some((family) => {
              const context = document.createElement("canvas").getContext("2d");
              context.font = "40px monospace";
              const plain = context.measureText("Turmoil 0123456789%").width;
              context.font = `40px "${family}", monospace`;
              return context.measureText("Turmoil 0123456789%").width !== plain;
            }))
            .map((families) => families.join(" or "));
          if (missing.length) problems.push(`missing fonts: ${missing.join(", ")}`);
          const pageWidth = document.documentElement.scrollWidth;
          if (pageWidth > width) problems.push(`the page is ${pageWidth}px wide (the most is ${width}px)`);
          for (const element of document.querySelectorAll("table, .caption, .head-text, .foot")) {
            if (element.scrollWidth > element.clientWidth + 1) problems.push(`"${element.textContent.trim().slice(0, 40)}…" does not fit across`);
          }
          return { problems, height: Math.ceil(document.querySelector(".frame").getBoundingClientRect().height) };
        }, WIDTH);
        if (check.height > MAX_HEIGHT) check.problems.push(`${check.height}px tall (the most is ${MAX_HEIGHT}px): split the table into more parts`);
        if (check.problems.length) {
          failed = true;
          console.error(`✗ ${file}: ${check.problems.join("; ")}`);
          continue;
        }
        // The screenshot only covers the window, so make the window as tall as the picture.
        await page.setViewportSize({ width: WIDTH, height: check.height });
        const png = await page.screenshot({ clip: { x: 0, y: 0, width: WIDTH, height: check.height }, type: "png" });
        const webp = await toWebp(encoder, png, WIDTH, check.height);
        const target = join(outDir, file);
        const changed = existsSync(target) && !readFileSync(target).equals(webp);
        writeFileSync(target, webp);
        console.log(`✓ ${file}  ${WIDTH}×${check.height}  ${Math.round(webp.length / 1024)} KB`);
        if (changed) console.log(`  ${file} changed. If Discord already shows it, raise "version" in data/${picture.name}.json.`);
      }
    }
  } finally {
    await browser.close();
    rmSync(work, { recursive: true, force: true });
  }
  if (failed) process.exit(1);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(error.message ?? error);
    process.exit(1);
  });
}
