import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as IV from '../../scripts/gbl/iv.js';
import {families, validSnapshot} from '../../scripts/gbl/filters.js';
import fixture from './fixture.mjs';
import data from '../../data/gbl.json' with {type:'json'};

test("offline targets account for 100 slots and preserve every ranked route", () => {
  assert.ok(validSnapshot(data));
  assert.equal(data.targets.filter(t => !t.mega).length, 74);
  assert.deepEqual(data.targets.filter(t => t.mega).map(t => [t.id,t.mega]), [["sableye_mega",1],["malamar_mega",38]]);
  assert.equal(data.targets.filter(t => t.shadow).length, 29);
  const get = id => data.targets.find(t => t.id === id);
  assert.deepEqual(get("quagsire").dexes, [194, 195]);
  assert.deepEqual(get("clodsire").dexes, [194, 980]);
  assert.equal(get("quagsire").normal, 5);
  assert.equal(get("quagsire").shadow, 4);
  assert.equal(get("gourgeist_large").normal, 99);
  assert.equal(get("gourgeist_super").normal, 100);
  assert.equal(get("greninja"), undefined);
  assert.deepEqual(get("aegislash_shield").dexes, [679, 680, 681]);
  assert.deepEqual(get("umbreon").dexes, [133, 197]);
});

test("invalid cached IV data or a corrupt new source cannot replace the last usable searches", () => {
  for (const change of [
    targets => targets.pop(),
    targets => targets.at(-1).mega = 101,
    targets => targets.at(-1).mega = 1,
    targets => targets.at(-1).normal = 1,
    targets => targets[1].normal = 1,
    targets => targets[0].stats[0] = 0,
    targets => targets[0].dexes[0] = "808,1-",
    targets => targets[0].names.pop(),
  ]) {
    const copy = structuredClone(data);
    change(copy.targets);
    assert.equal(validSnapshot(copy), false);
  }
  const { rows, master } = fixture();
  delete master.pokemon[2].baseStats;
  assert.throws(() => families(rows, master), /Invalid base stats/);
  assert.throws(() => IV.prepare(data.targets, 0, 50));
  assert.throws(() => IV.prepare(data.targets, 10, 52));
  assert.throws(() => IV.searches([]));
});

test("all ordered Open IV, level and CP results match PvP IVs reference digests", () => {
  // Captured independently from the public calculator for the pinned field.
  // reference.mjs also compares the live calculator without saving it.
  const expected = {
    50: "c142dd6524aab15aca9dcf834e0316e65d7e29f5a6e4939b4c7408f102b772a7",
    51: "d68ba714b896bb6b0592beb738cde7274215db3851dbfe84fdd42e45292c37b0",
  };
  for (const cap of [50, 51]) {
    const field = data.targets.filter(t => !t.mega).map(t => [t.id, IV.rank(t, cap).map(p => [p.a, p.d, p.h, p.level, p.cp])]);
    assert.equal(createHash("sha256").update(JSON.stringify(field)).digest("hex"), expected[cap]);
  }
});

// Evaluate the emitted strings independently of the generator. Enumerate
// raw IV triples, including spreads that cannot be obtained at a given floor.
function bars(n) {
  return n === 0 ? 0 : n <= 5 ? 1 : n <= 10 ? 2 : n < 15 ? 3 : 4;
}

function appraisal({ a, d, h }) {
  const total = a + d + h;
  const star = total <= 22 ? 0 : total <= 29 ? 1 : total <= 36 ? 2 : total <= 44 ? 3 : 4;
  return [bars(a), bars(d), bars(h), star].join("");
}

const signatures = new Map();
for (let a = 0; a < 16; a++) for (let d = 0; d < 16; d++) for (let h = 0; h < 16; h++) {
  const key = appraisal({ a, d, h });
  signatures.set(key, (signatures.get(key) ?? 0) + 1);
}

const types = {
  quagsire: "water", clodsire: "poison", marowak: "ground", ninetales: "fire",
  ninetales_alolan: "ice", castform_sunny: "fire", electrode_hisuian: "grass",
  moltres_galarian: "dark", muk_alolan: "dark", corsola_galarian: "ghost",
  stunfisk: "electric", stunfisk_galarian: "steel",
};

function parse(string) {
  const terms = string.split("&").map(group => group.split(",").map(token => {
    if (/^!(favorite|shiny|lucky|costume|#)$/.test(token)) return p => token !== "!" + p.flag;
    if (token === "!4*") return p => p.key[3] !== "4";
    if (/^[0-4]\*$/.test(token)) return p => p.key[3] === token[0];
    if (Object.values(types).includes(token)) return p => p.type === token;
    const match = /^(\d*)(?:-(\d*))?(attack|defense|hp)?$/.exec(token);
    assert.ok(match, "Unexpected token " + token);
    assert.ok(match[1] || match[2]);
    const stat = match[3];
    const first = match[1] || (stat ? 0 : 1);
    const last = match[2] === undefined ? first : match[2] || (stat ? 4 : 9999);
    const i = ["attack", "defense", "hp"].indexOf(stat);
    assert.ok(+last >= +first && (stat ? +last <= 4 : +first >= 1));
    return p => {
      const value = stat ? +p.key[i] : p.dex;
      return value >= +first && value <= +last;
    };
  }));
  return p => terms.every(group => group.some(term => term(p)));
}

function evaluate(pair) {
  assert.ok(pair.scan.length <= 1950 && pair.review.length <= 1950);
  assert.ok(pair.review.endsWith("&!favorite"));
  return { scan: parse(pair.scan), review: parse(pair.review) };
}

// Parse the actual copy strings both with and without the deliberate collection exclusions.
function rawReview(text) {
  const excluded = ["!shiny", "!lucky", "!4*", "!costume", "!#", "1-4attack,1-4defense,1-4hp", "!favorite"];
  const clauses = text.split("&");
  for (const guard of excluded) assert.ok(clauses.includes(guard), guard);
  return parse(clauses.filter(c => !excluded.includes(c)).join("&"));
}

function reviewsByDex(reviews, raw = false) {
  const result = new Map();
  for (const text of reviews) {
    assert.ok(text.length <= 1950 && text.endsWith("&!favorite"));
    const review = raw ? rawReview(text) : parse(text);
    for (const dex of text.split("&")[0].split(",").map(Number)) {
      assert.ok(!result.has(dex));
      result.set(dex, review);
    }
  }
  return result;
}

test("three default reviews retain the exact two Mega-inclusive scans", () => {
  const { scans, reviews } = IV.batches(IV.prepare(data.targets, 100, "both"));
  assert.deepEqual(scans.map(s => createHash("sha256").update(s.scan).digest("hex")), [
    "c74e9093b66a2107a3e9a4abbceff345cbd192273423ca4c4c601dfc5127db82",
    "9ae617e26fabe839f06396a5b225559a39ab6d5247cb100e56da1039552fb341",
  ]);
  assert.equal(reviews.length, 3);
  assert.equal(reviewsByDex(reviews).size, 138);
});

test("a changed roster falls back to extra reviews without losing coverage", () => {
  const rows = IV.prepare(data.targets.slice(1), 100, "both");
  const { scans, reviews } = IV.batches(rows);
  assert.equal(reviews.length, 4);
  const inverse = reviewsByDex(reviews, true);
  assert.deepEqual(new Set(inverse.keys()), new Set(rows.flatMap(r => r.dexes)));
  for (const { scan, scope } of scans) {
    const accepts = parse(scan);
    for (const dex of scope) {
      for (const row of rows.filter(r => r.dexes.includes(dex))) {
        for (const key of signatures.keys()) {
          const p = { dex, key, type: types[row.id] };
          assert.notEqual(accepts(p), inverse.get(dex)(p));
        }
      }
    }
  }
});

test("the original Open-only scans still pair with three exact reviews", () => {
  const { scans, reviews } = IV.batches(IV.prepare(data.targets.filter(t => !t.mega), 100, "both"));
  assert.deepEqual(scans.map(s => createHash("sha256").update(s.scan).digest("hex")), [
    "dd3ddf72d64624872333b67cd4040b59af7f7dda9d0bffdc0be859e403196299",
    "9450aec36a12859b54e5ea9befcc28e2449f272a7bb0f2f5f8214e9e077a6f57",
  ]);
  assert.equal(reviews.length, 3);
  assert.equal(scans[0].matches + scans[1].matches, 103416);
});

test("every review omits common valuables and regional filters narrow both searches", () => {
  const rows = IV.prepare(data.targets, 100, "both");
  const { scans, reviews } = IV.batches(rows, 1);
  const all = { scan: parse(scans[0].scan), review: reviewsByDex(reviews).get(222) };
  const single = evaluate(IV.searches(rows, "corsola_galarian"));
  for (const { scan, review } of [all, single]) {
    const ordinary = { dex: 222, type: "ghost", key: "3311" };
    assert.ok(review(ordinary));
    for (const flag of ["favorite", "shiny", "lucky", "costume", "#"]) {
      assert.ok(!review({ ...ordinary, flag }));
    }
    for (const key of ["4444", "0000"]) assert.ok(!review({ ...ordinary, key }));
    for (const key of signatures.keys()) {
      const wrongForm = { ...ordinary, type: "water", key };
      assert.ok(!scan(wrongForm) && !review(wrongForm));
    }
  }
});

for (const cap of ["both", 50, 51]) {
  test("exhaustive search membership at cap " + cap + " across all cutoffs and stages", t => {
    assert.equal(signatures.size, 200);
    let checks = 0;
    for (const limit of [1, 10, 25, 50, 100, 200]) {
      const rows = IV.prepare(data.targets, limit, cap);

      const protect = new Map();
      const candidates = new Map();
      for (const row of rows) {
        const keys = new Set([...row.top, ...row.buddy].map(appraisal));
        candidates.set(row.id, keys);
        for (const dex of row.dexes) {
          if (!protect.has(dex)) protect.set(dex, new Set());
          for (const k of keys) protect.get(dex).add(k);
        }
      }
      for (const parts of [1, 2, 3]) {
        const { scans: bulk, reviews } = IV.batches(rows, parts);
        const byDex = reviewsByDex(reviews);
        const beforeGuards = reviewsByDex(reviews, true);
        assert.deepEqual(new Set(byDex.keys()), new Set(protect.keys()));
        assert.equal(bulk.length, parts);
        const seen = new Set();
        let matches = 0;
        for (const batch of bulk) {
          const scan = parse(batch.scan);
          assert.ok(batch.scan.length <= 1950);
          assert.deepEqual(batch.scan.split("&")[0].split(",").map(Number), batch.scope);
          let count = 0;
          for (const dex of batch.scope) {
            const review = byDex.get(dex), inverse = beforeGuards.get(dex);
            assert.ok(!seen.has(dex) && protect.has(dex));
            seen.add(dex);
            const routes = rows.filter(row => row.dexes.includes(dex));
            for (const [key, weight] of signatures) {
              for (const row of routes) {
                const p = { dex, key, type: types[row.id] };
                const candidate = scan(p), other = review(p);
                if (inverse(p) === candidate || (protect.get(dex).has(key) && !candidate) || other !== (!candidate && key !== "0000" && key !== "4444")) {
                  assert.fail(JSON.stringify({ limit, cap, parts, id: row.id, p, candidate, other }));
                }
                if (row === routes[0] && candidate) count += weight;
              }
            }
          }
          assert.equal(count, batch.matches);
          assert.equal(batch.total, batch.scope.length * 4096);
          matches += count;
        }
        assert.deepEqual(seen, new Set(protect.keys()));
        if (limit === 100 && cap === "both") {
          assert.equal(matches, [0, 125966, 104863, 101323][parts]);
          t.diagnostic(reviews.length + " reviews for " + parts + " scan(s) match " + matches + " of " + seen.size * 4096 + " possibilities");
        }
      }
      for (const row of rows) {
        const pair = IV.searches(rows, row.id);
        const single = evaluate(pair);
        const inverse = rawReview(pair.review);
        for (const dex of row.dexes) {
          let count = 0;
          for (const [key, weight] of signatures) {
            const p = { dex, key, type: types[row.id] };
            const scan = single.scan(p), review = single.review(p);
            const rare = key === "0000" || key === "4444";
            const covered = protect.get(dex).has(key);
            if (inverse(p) === covered || scan !== candidates.get(row.id).has(key) || review !== (!covered && !rare)) {
              assert.fail(JSON.stringify({ limit, cap, id: row.id, p, scan, review, covered }));
            }
            if (scan) count += weight;
            checks += weight;
          }
          assert.equal(count, row.matches);
        }
        const outside = { dex: 1, key: "0331", type: types[row.id] };
        assert.ok(!single.scan(outside) && !single.review(outside));
      }
    }
    t.diagnostic(checks + " stage/spread cases checked in individual and combined mode");
  });
}

test("roster parsing checks exact forms, base stats and encounter floors without executing code", async () => {
  const catalog = 'var boxRewrd=["Guzzlord"],raidOnly=[],boxMyth=[],raidMyth=["Deoxys_Defense"],' +
    'shadowLegend=[],pokeListObj={Azumarill:"184,112,152,225",Guzzlord:"799b,188,99,440",' +
    'Deoxys_Defense:"386b,144,330,137",Muk_Alola:"89&dark,190,172,233"};throw Error("ignored");';
  const rows = data.targets.filter(t => ["azumarill", "guzzlord", "deoxys_defense", "muk_alolan"].includes(t.id));
  assert.equal(rows.length, 4);
  assert.deepEqual(IV.compareRoster(rows, catalog), []);
  assert.deepEqual(IV.compareRoster(rows, catalog.replace("112,152", "113,152")), ["azumarill"]);
  assert.deepEqual(IV.compareRoster(rows, catalog.replace("Muk_Alola", "Muk")), ["muk_alolan"]);
  assert.deepEqual(IV.compareRoster(rows, catalog.replace('["Guzzlord"]', '[]')), ["guzzlord"]);
  assert.throws(() => IV.compareRoster(rows, "<html></html>"));
  await assert.rejects(IV.checkRoster(rows, async () => new Response("", { status: 503 })));
});

test("Inkay and Sableye qualify through their Mega alone and never enter transfer review", () => {
  const rows = IV.prepare(data.targets, 100, "both");
  const { scans, reviews } = IV.batches(rows);
  const checks = scans.map(s => parse(s.scan));
  const transfers = reviews.map(parse);
  for (const [id, dex, example, expected] of [
    ["malamar", 686, [6,14,13], 92], ["sableye", 302, [0,7,15], 54],
  ]) {
    const base = rows.find(t => t.id === id);
    const mega = rows.find(t => t.id === id + "_mega");
    const single = evaluate(IV.searches(rows, id));
    const key = t => [t.a,t.d,t.h].join("/");
    const regular = new Set([...base.top, ...base.buddy].map(key));
    const megaOnly = new Set();
    for (const t of [...mega.top, ...mega.buddy]) {
      const p = { dex, key: appraisal(t) };
      assert.equal(checks.filter(match => match(p)).length, 1);
      assert.ok(!transfers.some(match => match(p)) && !single.review(p));
      if (!regular.has(key(t))) megaOnly.add(key(t));
      if (key(t) === example.join("/")) assert.ok(!single.scan(p));
    }
    assert.equal(megaOnly.size, expected);
    assert.ok(megaOnly.has(example.join("/")));
  }
});
