// Screenshots of the dashboard at several window sizes, to check layout and spacing.
// Start the dev server first, then:
//
//   npx tsx tools/layout-check.ts <outDir> [url]
//
// For each size: the page as it opens, and the left column scrolled to its end.

import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const outDir = process.argv[2];
const url = process.argv[3] ?? "http://localhost:5199/";
if (!outDir) { console.error("Usage: tsx tools/layout-check.ts <outDir> [url]"); process.exit(1); }
fs.mkdirSync(outDir, { recursive: true });

const SIZES: Array<[number, number]> = [[1920, 1080], [1440, 900], [1280, 720], [900, 1000]];

const browser = await chromium.launch({ channel: "msedge", headless: true });
for (const [width, height] of SIZES) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  await page.goto(url, { waitUntil: "load" });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(outDir, `${width}x${height}-top.png`) });
  await page.evaluate(() => {
    const side = document.querySelector(".side");
    if (side) side.scrollTop = side.scrollHeight;
    window.scrollTo(0, document.body.scrollHeight);
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(outDir, `${width}x${height}-end.png`) });
  await page.close();
}
await browser.close();
console.log(`Screenshots in ${outDir}`);
