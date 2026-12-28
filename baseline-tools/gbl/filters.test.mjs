import {test} from 'node:test';
import assert from 'node:assert/strict';
import {families, searches, refresh, validSnapshot} from '../../scripts/gbl/filters.js';
import fixture from './fixture.mjs';
import bundled from '../../data/gbl.json' with {type: 'json'};

test("sorts by score, follows parents and groups roots by Dex in first rank order", () => {
  const { rows, master } = fixture();
  const before = structuredClone(rows);
  const result = families(rows, master);
  assert.deepEqual(result.terms, ["florges", "solo", "wooper", "seed", "pumpkaboo"]);
  assert.equal(result.shadows, 1);
  assert.deepEqual(rows, before);
});

test("takes exactly 100 slots, keeping source order even for a tie at 99–101", () => {
  const { rows, master } = fixture();
  [rows[99], rows[100]] = [rows[100], rows[99]];
  const { terms, shadows } = families(rows, master);
  assert.deepEqual(terms.slice(-2), ["pumpkaboo", "froakie"]);
  assert.equal(shadows, 2);
});

test("builds complementary full-family searches without other restrictions", () => {
  const { rows, master } = fixture();
  const { terms } = families(rows, master);
  const { show, hide } = searches(terms);
  assert.equal(show, "+florges,+solo,+wooper,+seed,+pumpkaboo");
  assert.equal(hide, "!+florges&!+solo&!+wooper&!+seed&!+pumpkaboo");
  assert.deepEqual(show.split(",").map(term => "!" + term), hide.split("&"));
});

test("uses the earliest ancestor even when the ranked form has a suffix", () => {
  const { rows, master } = fixture();
  master.pokemon.push({ speciesId: "baby", dex: 1222, speciesName: "Baby" });
  master.pokemon.find(p => p.speciesId === "seed").family = { parent: "baby" };
  assert.equal(families(rows, master).terms[3], "baby");
});

for (const [reason, corrupt] of Object.entries({
  "incomplete rankings": ({rows}) => rows.splice(99),
  "unknown ID": ({rows}) => rows[4].speciesId = "absent_shadow",
  "duplicate ranking": ({rows}) => rows[4] = rows[2],
  "missing score below the cutoff": ({rows}) => delete rows[100].score,
  "nonnumeric score": ({rows}) => rows[0].score = "99",
  "infinite score": ({rows}) => rows[0].score = Infinity,
  "empty game master": ({master}) => master.pokemon = [],
  "duplicate species": ({master}) => master.pokemon.push(master.pokemon[0]),
  "missing parent": ({master}) => master.pokemon[2].family.parent = "missing",
  "empty parent": ({master}) => master.pokemon[2].family.parent = "",
  "cycle": ({master}) => master.pokemon[0].family = { parent: "quagsire" },
  "broken family metadata": ({master}) => master.pokemon[2].family = {},
  "bad Dex": ({master}) => master.pokemon[0].dex = 0,
  "search operator in name": ({master}) => master.pokemon[0].speciesName = "Wooper&4*",
  "conflicting regional names": ({master}) => master.pokemon[1].speciesName = "Other",
})) {
  test("rejects " + reason, () => {
    const data = fixture();
    corrupt(data);
    assert.throws(() => families(data.rows, data.master));
  });
}

const sha = "a".repeat(40);
function fakeFetch(head, paths) {
  const { rows, master } = fixture();
  master.pokemon.push({...master.pokemon.at(-1), speciesId:"solo_mega", dex:1200, tags:["mega"]});
  return async url => {
    paths.push(url);
    if (url.includes("/git/ref/")) return head;
    if (url.includes("/rankings/mega/")) return Response.json([...rows, {speciesId:"solo_mega", score:1}]);
    return Response.json(url.endsWith("gamemaster.min.json") ? master : rows);
  };
}

test("pins all three requests to one public revision and validates the snapshot", async () => {
  const paths = [];
  const data = await refresh(fakeFetch(Response.json({ object: { sha } }), paths));
  assert.equal(paths.length, 4);
  assert.ok(paths.slice(1).every(path => path.includes("/" + sha + "/src/data/")));
  assert.equal(data.revision, sha);
  assert.ok(validSnapshot(data));
  assert.equal(data.terms.length, 5);
  for (const bad of [{ terms: [] }, { terms: ["one", "one"] }, { terms: ["x&4*"] },
    { revision: "bad" }, { checkedAt: "yesterday" }, { checkedAt: "2999-01-01T00:00:00.000Z" }]) {
    assert.ok(!validSnapshot({ ...data, ...bad }));
  }
});

test("uses the public branch pair if GitHub rate-limits the optional revision lookup", async () => {
  const paths = [];
  const data = await refresh(fakeFetch(new Response(null, { status: 403 }), paths));
  assert.equal(data.revision, null);
  assert.ok(paths.slice(1).every(path => path.includes("/master/src/data/")));
});

test("rejects invalid revision data and incomplete downloads", async () => {
  await assert.rejects(refresh(fakeFetch(Response.json({ object: { sha: "broken" } }), [])));
  await assert.rejects(refresh(async () => new Response(null, { status: 500 })));
  await assert.rejects(refresh(async url => url.includes("api.github.com")
    ? Response.json({ object: { sha } }) : new Response("incomplete")));
});

test("rejects a missing or conflicting Quagsire parent while Wooper lists that child", () => {
  const { rows, master } = fixture();
  master.pokemon[0].family = { evolutions: ["quagsire"] };
  assert.ok(families(rows, master).terms.includes("wooper"));
  delete master.pokemon[2].family;
  assert.throws(() => families(rows, master), /Missing parent/);
  master.pokemon[2].family = { parent: "solo" };
  assert.throws(() => families(rows, master), /Conflicting parent/);
});

test("allows multiple parents, regional roots, and unrelated incomplete branches", () => {
  const { rows, master } = fixture();
  master.pokemon[1].family = { evolutions: ["quagsire", "clodsire"] };
  master.pokemon[7].family = { evolutions: ["gourgeist_large", "quagsire"] };
  master.pokemon[13].family = { evolutions: ["unlisted", "greninja"] };
  assert.deepEqual(families(rows, master).terms, ["florges", "solo", "wooper", "seed", "pumpkaboo"]);
});

test("rejects a full game master missing ancestry even if all IDs remain valid", async () => {
  const { rows, master } = fixture();
  for (const p of master.pokemon) delete p.family;
  master.id = "gamemaster";
  assert.throws(() => families(rows, master), /Missing evolution data/);
  await assert.rejects(refresh(async url => Response.json(
    url.endsWith("gamemaster.min.json") ? master : rows), sha), /Missing evolution data/);
});

test("Mega top 100 adds only Mega forms, preserving their original rank and base family", () => {
  const {rows, master} = fixture();
  const extra = (speciesId, dex) => ({
    speciesId, dex, speciesName: speciesId, tags: ["mega"], baseStats: { atk: 216, def: 180, hp: 170 },
  });
  master.pokemon.push(extra("greninja_mega",658), extra("solo_mega",1200), extra("other_primal",1300));
  const mega = rows.slice(0,97).concat([
    {speciesId: "other_primal", score: 93},
    {speciesId: "greninja", score: 92},
    {speciesId: "greninja_mega", score: 91},
    {speciesId: "solo_mega", score: 91},
  ]);
  const result = families(rows, master, true, mega);
  assert.equal(result.megaCount, 1);
  assert.deepEqual(result.terms, ["florges","solo","wooper","seed","pumpkaboo","froakie"]);
  assert.deepEqual(result.targets.at(-1), {
    id:"greninja_mega", names:["Froakie","Frogadier","Mega Greninja"],
    dexes:[656,657,658], stats:[216,180,170], mega:100,
  });
  assert.ok(!result.targets.some(t => ["greninja","other_primal","solo_mega"].includes(t.id)));
  assert.throws(() => families(rows, master, true, mega.slice(0,99)), /Incomplete rankings/);
  master.pokemon.find(p => p.speciesId === "greninja_mega").dex = 1;
  assert.throws(() => families(rows, master, true, mega), /Invalid Mega form/);
});

test("a failed Mega download rejects the whole refresh", async () => {
  const fallback = fakeFetch(null, []);
  await assert.rejects(refresh(url => url.includes("/rankings/mega/")
    ? new Response(null, { status: 503 }) : fallback(url), sha), /download/);
});

test("neither a substitute Open feed nor a changed evolution path may lose a keeper", () => {
  const {rows, master} = fixture();
  master.pokemon.push({...master.pokemon.at(-1), speciesId:"solo_mega", dex:1200, tags:["mega"]});
  assert.throws(() => families(rows, master, true, rows), /Mega/);
  const below = rows.concat({speciesId:"solo_mega", score:1});
  assert.equal(families(rows, master, true, below).megaCount, 0);
  for (const id of ["malamar", "malamar_mega"]) {
    const changed = structuredClone(bundled);
    changed.targets.find(t => t.id === id).dexes[0] = 194;
    assert.equal(validSnapshot(changed, bundled), false);
  }
  const lost = structuredClone(bundled);
  for (const target of lost.targets.filter(t => t.id.startsWith("malamar"))) {
    target.dexes.shift();
    target.names.shift();
  }
  assert.equal(validSnapshot(lost, bundled), false);
});

test("a temporary raw-file failure uses the same pinned GitHub contents, never a different revision", async () => {
  const fake = fakeFetch(null, []);
  const data = await refresh(async (url, options) => {
    if (url.includes("raw.githubusercontent.com") && url.includes("/rankings/mega/")) {
      return new Response(null, {status:503});
    }
    if (url.includes("/contents/")) {
      assert.equal(new URL(url).searchParams.get("ref"), sha);
      assert.equal(options.headers.Accept, "application/vnd.github.raw+json");
      return fake(url);
    }
    return fake(url);
  }, sha);
  assert.equal(data.revision, sha);
});

test("a known source revision cannot lose both Megas or change its terms and stats", () => {
  const cached = structuredClone(bundled);
  cached.checkedAt = new Date().toISOString();
  cached.unverified = ["sableye_mega"];
  assert.ok(validSnapshot(cached, bundled));
  cached.unverified = [];
  cached.targets.at(-1).stats[0]++;
  assert.equal(validSnapshot(cached, bundled), false);
  cached.targets.at(-1).stats[0]--;
  cached.terms[0] = "other";
  assert.equal(validSnapshot(cached, bundled), false);
  cached.terms[0] = bundled.terms[0];
  cached.targets = cached.targets.filter(t => !t.mega);
  cached.megaCount = 0;
  assert.equal(validSnapshot(cached, bundled), false);
  cached.revision = "f".repeat(40);
  assert.ok(validSnapshot(cached, bundled));
});
