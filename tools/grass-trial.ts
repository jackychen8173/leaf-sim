// Runs the growing corn-style leaf in headless Edge with chosen values and saves pictures.
//   npx tsx tools/grass-trial.ts <outDir> <name> [key=value ...]   (keys: parameter names, or growth=<speed>)
// The dev server must be running on port 5199.
import { chromium } from "playwright-core";
const [out, name, ...pairs] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "msedge", headless: true });
const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(String(e)));
await page.goto("http://localhost:5199/", { waitUntil: "load" });
await page.waitForTimeout(1200);
await page.locator("#experiment-select").selectOption("growing-grass");
await page.waitForTimeout(1500);
for (const pair of pairs) {
  const [key, value] = pair.split("=");
  const box = page.locator(key === "growth" ? "#param-growth_scale" : `#param-${key}`);
  await box.fill(value);
  await box.press("Tab");
}
await page.locator("#speed-select").selectOption({ label: "Maximum" });
await page.getByRole("button", { name: "Play" }).click();
for (const i of [1, 2, 3]) {
  await page.waitForTimeout(20000);
  await page.getByRole("button", { name: "Fit", exact: true }).click();
  await page.waitForTimeout(300);
  await page.locator(".stage").screenshot({ path: `${out}/${name}-${i}.png` });
  console.log(name, i, (await page.locator(".status").innerText()).replace(/\n/g, " | ").slice(0, 60));
}
if (errors.length) console.log(errors);
await browser.close();
