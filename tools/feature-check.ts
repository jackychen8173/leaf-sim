// Checks the parts of the page that the tests cannot reach: saving files, the link, video,
// drawing a leaf, the corn-leaf controls, and the layout at several window sizes.
//
//   npx tsx tools/feature-check.ts <outDir> [edge|firefox]
//
// The dev server must be running on port 5199. Prints one line per check: ok or FAILED.

import * as fs from "node:fs";
import { chromium, firefox, type Download, type Page } from "playwright-core";

const out = process.argv[2];
const which = process.argv[3] ?? "edge";
if (!out) throw new Error("Give an output folder.");
fs.mkdirSync(out, { recursive: true });
const URL = "http://localhost:5199/";

const browser = which === "firefox"
  ? await firefox.launch({ headless: true })
  : await chromium.launch({ channel: "msedge", headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  acceptDownloads: true,
  ...(which === "firefox" ? {} : { permissions: ["clipboard-read", "clipboard-write"] }),
});
const errors: string[] = [];
let failed = 0;

function report(name: string, ok: boolean, detail = ""): void {
  if (!ok) failed++;
  console.log(`${ok ? "ok    " : "FAILED"}  ${name}${detail ? "  (" + detail + ")" : ""}`);
}

async function open(hash = ""): Promise<Page> {
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(URL + hash, { waitUntil: "load" });
  await page.waitForTimeout(1500);
  return page;
}

async function saved(page: Page, button: string): Promise<{ name: string; size: number }> {
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 15000 }) as Promise<Download>,
    page.getByRole("button", { name: button, exact: true }).click(),
  ]);
  const file = `${out}/${which}-${download.suggestedFilename()}`;
  await download.saveAs(file);
  return { name: download.suggestedFilename(), size: fs.statSync(file).size };
}

async function attempt(name: string, run: () => Promise<string | void>): Promise<void> {
  try {
    const detail = await run();
    report(name, true, detail ?? "");
  } catch (e) {
    report(name, false, String(e).split("\n")[0].slice(0, 160));
  }
}

// ---- saving ------------------------------------------------------------------------------
{
  const page = await open();
  await page.locator("#param-transport").fill("2");
  await page.locator("#param-transport").press("Tab");
  await page.getByRole("button", { name: "Step", exact: true }).click();
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "Save…" }).click();

  for (const [button, ext, min] of [
    ["Save picture", ".png", 5000], ["Save cell data", ".csv", 2000],
    ["Save wall data", ".csv", 2000], ["Save parameters", ".toml", 200],
  ] as const) {
    await attempt(button, async () => {
      const f = await saved(page, button);
      if (!f.name.endsWith(ext) || f.size < min) throw new Error(`${f.name}, ${f.size} bytes`);
      return `${f.name}, ${f.size} bytes`;
    });
  }

  await attempt("Keep a snapshot", async () => {
    await page.getByRole("button", { name: "Keep a snapshot", exact: true }).click();
    await page.waitForTimeout(400);
    const n = await page.locator(".stage-foot img").count();
    if (n < 1) throw new Error("no snapshot picture under the leaf");
  });

  await attempt("Record video", async () => {
    await page.getByRole("button", { name: "Record video", exact: true }).click();
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.waitForTimeout(4000);
    await page.getByRole("button", { name: "Pause", exact: true }).click();
    await page.getByRole("button", { name: "Save…" }).click();
    const f = await saved(page, "Stop recording");
    if (!f.name.endsWith(".webm") || f.size < 2000) throw new Error(`${f.name}, ${f.size} bytes`);
    return `${f.name}, ${f.size} bytes`;
  });

  await attempt("Copy link, and the link reopens the same state", async () => {
    await page.getByRole("button", { name: "Copy link", exact: true }).click();
    await page.waitForTimeout(300);
    let link: string;
    if (which === "firefox") {
      // Headless Firefox gives no clipboard access to read back: take the link from the page address instead.
      link = page.url();
      if (!link.includes("#")) throw new Error("the page address carries no state");
    } else {
      link = await page.evaluate(() => navigator.clipboard.readText());
    }
    if (!link.includes("transport=2")) throw new Error(`link is ${link}`);
    const again = await open(link.slice(link.indexOf("#")));
    const value = await again.locator("#param-transport").inputValue();
    await again.close();
    if (value !== "2") throw new Error(`reopened with T = ${value}`);
    return link.slice(link.indexOf("#"));
  });
  await page.close();
}

// ---- drawing a leaf ----------------------------------------------------------------------
await attempt("Draw a leaf, mark it and run it", async () => {
  const page = await open();
  await page.getByRole("button", { name: "Draw…" }).click();
  await page.getByRole("button", { name: "Long", exact: true }).click();
  await page.getByRole("button", { name: "Fill", exact: true }).click();
  await page.waitForTimeout(600);
  const canvas = page.locator("dialog[open] canvas, [aria-labelledby='se-title'] canvas").first();
  const tools = page.locator("input[name='se-tool']");
  await tools.nth(0).check();
  await canvas.focus();
  await page.keyboard.press("Enter");
  await page.locator("input[name='se-tool'][value='sink']").check();
  await canvas.focus();
  for (let i = 0; i < 12; i++) await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  const use = page.getByRole("button", { name: "Use this leaf" });
  if (await use.isDisabled()) throw new Error(`cannot use the leaf: ${await page.locator("#se-why").innerText()}`);
  await use.click();
  await page.waitForTimeout(1200);
  await page.getByRole("button", { name: "Step", exact: true }).click();
  await page.waitForTimeout(1500);
  const status = (await page.locator(".status").innerText()).replace(/\n/g, " | ");
  await page.locator(".stage").screenshot({ path: `${out}/${which}-drawn.png` });
  await page.close();
  if (/t = 0 s/.test(status)) throw new Error(`time did not advance: ${status}`);
  return status.slice(0, 70);
});

// ---- corn-leaf controls ------------------------------------------------------------------
await attempt("Corn leaf: zone controls change the growth", async () => {
  const cells = async (division: string): Promise<number> => {
    const page = await open();
    await page.locator("#experiment-select").selectOption("growing-grass");
    await page.waitForTimeout(1200);
    await page.locator("#param-grass_division").fill(division);
    await page.locator("#param-grass_division").press("Tab");
    await page.locator("#param-growth_scale").fill("4");
    await page.locator("#param-growth_scale").press("Tab");
    await page.locator("#speed-select").selectOption({ label: "Maximum" });
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.waitForFunction(() => /t = [2-9] h/.test(document.querySelector(".status")?.textContent ?? ""), null, { timeout: 90000 });
    const text = await page.locator(".status").innerText();
    await page.locator(".stage").screenshot({ path: `${out}/${which}-corn-division-${division}.png` });
    await page.close();
    return Number(/(\d+) cells/.exec(text)?.[1] ?? 0);
  };
  const short = await cells("1.5"), long = await cells("6");
  if (!(long > short)) throw new Error(`division zone 1.5 gave ${short} cells, 6 gave ${long}`);
  return `at 2 h: ${short} cells with a 1.5-cell zone, ${long} with a 6-cell zone`;
});

// ---- layout ------------------------------------------------------------------------------
for (const [w, h] of [[1920, 1080], [1440, 900], [1280, 720], [1024, 768], [768, 1024], [390, 844]] as const) {
  await attempt(`Layout at ${w} × ${h}`, async () => {
    const page = await open();
    await page.setViewportSize({ width: w, height: h });
    await page.locator("#experiment-select").selectOption("growing-halfdisc");
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${out}/${which}-layout-${w}.png` });
    const m = await page.evaluate(() => {
      const bar = document.querySelector(".toolbar")!.getBoundingClientRect();
      const leaf = document.querySelector(".leaf-area")!.getBoundingClientRect();
      const doc = document.documentElement;
      return { table: Math.round(document.querySelector(".ptable")!.getBoundingClientRect().height), bar: Math.round(bar.height), leafW: Math.round(leaf.width), leafH: Math.round(leaf.height), sideways: doc.scrollWidth > doc.clientWidth + 1 };
    });
    await page.close();
    if (m.table < 150) throw new Error(`the parameter table is only ${m.table}px tall`);
    if (m.sideways) throw new Error("the page scrolls sideways");
    if (m.leafW < 250 || m.leafH < 200) throw new Error(`leaf area is only ${m.leafW} × ${m.leafH}`);
    if (w >= 1280 && m.bar > 44) throw new Error(`toolbar takes ${m.bar}px (more than one row)`);
    return `toolbar ${m.bar}px, leaf area ${m.leafW} × ${m.leafH}`;
  });
}

report("No page errors", errors.length === 0, errors.slice(0, 3).join(" ; ").slice(0, 300));
await browser.close();
console.log(failed === 0 ? "All checks passed." : `${failed} check(s) failed.`);
process.exit(failed === 0 ? 0 : 1);
