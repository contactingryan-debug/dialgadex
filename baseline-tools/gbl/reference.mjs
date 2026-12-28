import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import * as IV from '../../scripts/gbl/iv.js';
import data from '../../data/gbl.json' with {type:'json'};
const {targets} = data;

test("both level caps match the rendered PvP IVs tables for every target", async t => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, chromiumSandbox: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ serviceWorkers: "block", acceptDownloads: false });
  const site = "https://pvpivs.com/";
  const allowed = new Set(["", "includes/calculate.js", "includes/pokeListObj.js",
    "includes/collapsible.js", "includes/darkLightThemes.js"].map(path => site + path));
  allowed.add("https://cdnjs.cloudflare.com/ajax/libs/awesomplete/1.1.5/awesomplete.min.js");
  const assets = new Map();
  await page.route("**/*", async route => {
    const { origin, pathname } = new URL(route.request().url());
    const url = origin + pathname;
    if (!allowed.has(url)) return route.abort();
    if (!assets.has(url)) {
      const response = await route.fetch({ url, maxRedirects: 0 });
      assert.equal(response.status(), 200, url);
      assets.set(url, {
        body: await response.body(), contentType: response.headers()["content-type"],
        headers: { "access-control-allow-origin": "*" },
      });
    }
    return route.fulfill(assets.get(url));
  });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  let checked = 0;
  for (const target of targets) {
    for (const cap of [50, 51]) {
      const { key, floor, min } = IV.profile(target.id);
      await page.goto(IV.url(target.id, 200, cap), { waitUntil: "load" });
      const expected = IV.rank(target, cap).slice(0, 200).map(p => [p.a, p.d, p.h, p.level, p.cp]);
      const result = await page.evaluate(key => {
        const [dex, ...stats] = pokeListObj[key].split(",").slice(0, 4).map(s => parseInt(s, 10));
        const rows = Array.from(document.querySelectorAll("#outTable tr"))
          .filter(tr => /^\d+$/.test(tr.cells[0].textContent))
          .map(tr => [3, 4, 5, 1, 2].map(i => Number(tr.cells[i].textContent)));
        const floor = document.getElementById("floor"), min = document.getElementById("minLvl");
        floor.value = "0";
        min.value = "1";
        adjustFloors(key);
        return { dex, stats, rows, floor: +floor.value, min: +min.value };
      }, key);
      assert.deepEqual(result, { dex: target.dexes.at(-1), stats: target.stats, rows: expected, floor, min },
        key + " at cap " + cap);
      checked += expected.length;
    }
  }
  assert.deepEqual(errors, []);
  t.diagnostic(checked + " spreads match across " + targets.length + " forms at caps 50 and 51");
});
