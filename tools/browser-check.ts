// Opens the dashboard in headless Edge, runs an experiment for a while and saves screenshots.
// Start the dev server first (npm run dev), then:
//
//   npx tsx tools/browser-check.ts <outDir> [experimentLabel] [realSecondsToRun] [url]
//
// Prints console errors from the page. Exit code 1 if there were any.

import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const outDir = process.argv[2];
const experiment = process.argv[3] ?? "";
const runSeconds = Number(process.argv[4] ?? 20);
const url = process.argv[5] ?? "http://localhost:5199/";
if (!outDir) { console.error("Usage: tsx tools/browser-check.ts <outDir> [experimentLabel] [seconds] [url]"); process.exit(1); }
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ channel: "msedge", headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const errors: string[] = [];
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
page.on("pageerror", (e) => errors.push(String(e)));

await page.goto(url, { waitUntil: "load" });
await page.waitForTimeout(1500);
const tag = (experiment || "start").replace(/[^a-z0-9]+/gi, "-").toLowerCase();
if (experiment) {
  await page.locator("#experiment-select").selectOption({ label: experiment });
  await page.waitForTimeout(1500);
}
await page.screenshot({ path: path.join(outDir, `${tag}-0.png`) });

if (runSeconds > 0) {
  await page.getByLabel("Simulation speed").selectOption({ label: "As fast as possible" }).catch(async () => {
    // Fall back to the first <select> that has that option.
    for (const sel of await page.locator("select").all()) {
      if ((await sel.locator("option", { hasText: "As fast as possible" }).count()) > 0) { await sel.selectOption({ label: "As fast as possible" }); break; }
    }
  });
  await page.getByRole("button", { name: /^Play/ }).click();
  await page.waitForTimeout(runSeconds * 1000);
  await page.screenshot({ path: path.join(outDir, `${tag}-1.png`) });
  const fit = page.getByRole("button", { name: /Fit scales/ });
  if (await fit.count()) { await fit.click(); await page.waitForTimeout(400); await page.screenshot({ path: path.join(outDir, `${tag}-2-fitted.png`) }); }
}

console.log(`Screenshots in ${outDir}`);
if (errors.length) { console.log("Page errors:\n" + errors.join("\n")); }
await browser.close();
process.exit(errors.length ? 1 : 0);
