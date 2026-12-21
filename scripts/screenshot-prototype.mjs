// Renders prototypes/rule-ticks.html headlessly and screenshots one tab's
// stage element, for docs/images/*.png. See CLAUDE.md's prototype-first workflow.
//
// Usage: node scripts/screenshot-prototype.mjs <bar|tooltip|panel> <output-path> [--uncheck id1,id2] [--check id1,id2] [--set "<css selector>=value" ...]
// --uncheck/--check toggle the given prototype checkbox ids (e.g. showModel,showSeverityTag)
// before capturing, for screenshots of a non-default toggle state. --set (repeatable) overwrites the text of
// every element matching the selector (or the value of a range input, e.g. #slider=62), for varying the sample numbers.
import { chromium } from "playwright";
import path from "path";
import { fileURLToPath } from "url";

const TABS = {
  bar: "#panel-bar .barwrap",
  tooltip: "#panel-tooltip .tooltip-stage",
  panel: "#panel-panel .panel-stage",
};

const [, , tab, outPath, ...rest] = process.argv;
if (!TABS[tab] || !outPath) {
  console.error(
    `Usage: node scripts/screenshot-prototype.mjs <${Object.keys(TABS).join("|")}> <output-path> [--uncheck id1,id2]`
  );
  process.exit(1);
}

let uncheckIds = [];
const uncheckFlagIndex = rest.indexOf("--uncheck");
if (uncheckFlagIndex !== -1 && rest[uncheckFlagIndex + 1]) {
  uncheckIds = rest[uncheckFlagIndex + 1].split(",");
}

let checkIds = [];
const checkFlagIndex = rest.indexOf("--check");
if (checkFlagIndex !== -1 && rest[checkFlagIndex + 1]) {
  checkIds = rest[checkFlagIndex + 1].split(",");
}

const sets = [];
rest.forEach((arg, i) => {
  if (arg === "--set" && rest[i + 1]) sets.push(rest[i + 1]);
});

const repoRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const protoPath = path.join(repoRoot, "prototypes", "rule-ticks.html");

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 2 });
await page.setViewportSize({ width: 900, height: 1000 });
await page.goto("file://" + protoPath);
// The toggle checkboxes only live in the "bar" tab's controls panel, so flip
// them while it's active (the default) before switching to the target tab.
for (const id of uncheckIds) {
  await page.uncheck(`#${id}`);
}
for (const id of checkIds) {
  await page.check(`#${id}`);
}
for (const spec of sets) {
  const eq = spec.lastIndexOf("=");
  const selector = spec.slice(0, eq);
  const value = spec.slice(eq + 1);
  await page.evaluate(
    ([sel, val]) => {
      document.querySelectorAll(sel).forEach((el) => {
        if (el instanceof HTMLInputElement) {
          el.value = val;
          el.dispatchEvent(new Event("input", { bubbles: true }));
        } else {
          el.textContent = val;
        }
      });
    },
    [selector, value]
  );
}
await page.click(`[data-tab="${tab}"]`);
await page.waitForTimeout(150);
await page.locator(TABS[tab]).screenshot({ path: path.resolve(outPath) });
await browser.close();
console.log("saved", outPath);
