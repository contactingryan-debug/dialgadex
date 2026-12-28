// Great League IV ranks and Pokémon GO appraisal searches. Reference tables at https://pvpivs.com/.
const multipliers = [
  0.0939999967813491, 0.135137430784308, 0.166397869586944, 0.192650914456886, 0.215732470154762,
  0.236572655026622, 0.255720049142837, 0.273530381100769, 0.29024988412857, 0.306057381335773,
  0.321087598800659, 0.335445032295077, 0.349212676286697, 0.36245774877879, 0.375235587358474,
  0.387592411085168, 0.399567276239395, 0.41119354951725, 0.422500014305114, 0.432926413410414,
  0.443107545375824, 0.453059953871985, 0.46279838681221, 0.472336077786704, 0.481684952974319,
  0.490855810259008, 0.499858438968658, 0.508701756943992, 0.517393946647644, 0.525942508771329,
  0.534354329109191, 0.542635762230353, 0.550792694091796, 0.558830599438087, 0.566754519939422,
  0.574569148039264, 0.582278907299041, 0.589887911977272, 0.59740000963211, 0.604823657502073,
  0.61215728521347, 0.61940411056605, 0.626567125320434, 0.633649181622743, 0.640652954578399,
  0.647580963301656, 0.654435634613037, 0.661219263506722, 0.667934000492096, 0.674581899290818,
  0.681164920330047, 0.687684905887771, 0.694143652915954, 0.700542893277978, 0.706884205341339,
  0.713169102333341, 0.719399094581604, 0.725575616972598, 0.731700003147125, 0.734741011137376,
  0.737769484519958, 0.740785574597326, 0.743789434432983, 0.746781208702482, 0.749761044979095,
  0.752729105305821, 0.75568550825119, 0.758630366519684, 0.761563837528228, 0.764486065255226,
  0.767397165298461, 0.77029727397159, 0.77318650484085, 0.776064945942412, 0.778932750225067,
  0.781790064808426, 0.784636974334716, 0.787473583646825, 0.790300011634826, 0.792803950958807,
  0.795300006866455, 0.79780392148697, 0.800300002098083, 0.802803892322847, 0.805299997329711,
  0.807803863460723, 0.81029999256134, 0.812803834895026, 0.815299987792968, 0.817803806620319,
  0.820299983024597, 0.822803778631297, 0.825299978256225, 0.827803750922782, 0.830299973487854,
  0.832803753381377, 0.835300028324127, 0.837803755931569, 0.840300023555755, 0.842803729034748,
  0.845300018787384,
];

// The calculator's non-wild encounter settings for this field. PvPoke
// shadow slots share the underlying IVs, level and CP with the normal form.
function profile(id) {
  const key = id.replace(/^(.+)_mega(_[xy])?$/, "mega_$1$2").replace(/_alolan$/, "_alola").replace(/^morpeko_full_belly$/, "morpeko")
    .replace(/^castform_sunny$/, "castform").replace(/(^|_)[a-z]/g, s => s.toUpperCase());
  if (id === "deoxys_defense") return { key, floor: 10, min: 20 };
  if (id === "guzzlord") return { key, floor: 1, min: 15 };
  return { key, floor: 0, min: 1 };
}

// Read public catalogue entries as data. Never evaluate a remote script.
// A new form must agree on its name, number, stats and encounter settings.
function compareRoster(targets, source) {
  const groups = ["boxRewrd", "raidOnly", "boxMyth", "raidMyth", "shadowLegend"].map(name => {
    const match = source.match(new RegExp("\\b" + name + "\\s*=\\s*(\\[[^\\]]*\\])"));
    if (!match) throw new Error("Missing encounter group");
    return new Set(JSON.parse(match[1]).flatMap(entry => entry.split(",")));
  });
  const catalog = new Map();
  for (const [, key, dex, a, d, h] of source.matchAll(/(\w+):"(\d+)[^,"]*,(\d+),(\d+),(\d+)[,"]/g)) {
    catalog.set(key, [dex, a, d, h].join(","));
  }
  if (!catalog.size) throw new Error("Missing PvP IVs data");
  const floors = [[1, 15], [1, 20], [10, 15], [10, 20]];
  return targets.filter(t => {
    const { key, floor, min } = profile(t.id);
    const group = groups.findIndex(set => set.has(key));
    const [expectedFloor, expectedMin] = floors[group] ?? [0, 1];
    return catalog.get(key) !== [t.dexes.at(-1), ...t.stats].join(",") ||
      (t.shadow && groups[4].has(key)) || expectedFloor !== floor || expectedMin !== min;
  }).map(t => t.id);
}

async function checkRoster(targets, request = fetch) {
  const response = await request("https://pvpivs.com/includes/pokeListObj.js", {
    cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("Could not check PvP IVs");
  return compareRoster(targets, await response.text());
}

function url(id, limit, cap) {
  const { key, floor, min } = profile(id);
  const query = new URLSearchParams({ mon: key, r: limit, cp: 1500, f: floor, min, max: cap, set: "00000000" });
  return "https://pvpivs.com/?" + query;
}

function rank(target, cap) {
  const { floor, min } = profile(target.id);
  const [attack, defense, stamina] = target.stats;
  if (![50, 51].includes(cap) || ![attack, defense, stamina].every(n => Number.isInteger(n) && n > 0 && n <= 1000)) {
    throw new Error("Invalid ranking inputs");
  }
  const rows = [];
  for (let a = floor; a <= 15; a++) {
    for (let d = floor; d <= 15; d++) {
      for (let h = floor; h <= 15; h++) {
        const base = (attack + a) * Math.sqrt(defense + d) * Math.sqrt(stamina + h);
        // Find the highest half-level whose displayed CP fits the cap.
        let lo = (min - 1) * 2, hi = (cap - 1) * 2;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          const m = multipliers[mid];
          if (base * m * m / 10 < 1501) lo = mid + 1;
          else hi = mid - 1;
        }
        if (hi < (min - 1) * 2) continue;
        const m = multipliers[hi];
        const cp = Math.max(10, Math.floor(base * m * m / 10));
        const atk = (attack + a) * m;
        const hp = Math.max(10, Math.floor((stamina + h) * m));
        const product = Math.round(atk * ((defense + d) * m) * hp);
        rows.push({ a, d, h, level: 1 + hi / 2, cp, product, attack: Math.round(atk * 1e5), hp });
      }
    }
  }
  if (!rows.length) throw new Error("No eligible spreads for " + target.id);
  return rows.sort((x, y) => y.product - x.product || y.attack - x.attack ||
    y.hp - x.hp || y.cp - x.cp || y.h - x.h);
}

// Storage can distinguish just 200 combinations of the three appraisal
// ranges and the star rating. Each bit represents one whole combination.
const bucket = n => n === 15 ? 4 : Math.ceil(n / 5);
const stars = n => n < 23 ? 0 : n < 30 ? 1 : n < 37 ? 2 : n < 45 ? 3 : 4;
const cells = new Map();
const bySpread = [];
const fields = Array.from({ length: 4 }, () => Array(5).fill(0n));
for (let a = 0; a <= 15; a++) {
  for (let d = 0; d <= 15; d++) {
    for (let h = 0; h <= 15; h++) {
      const bins = [bucket(a), bucket(d), bucket(h), stars(a + d + h)];
      const key = bins.join("");
      if (!cells.has(key)) {
        const bit = 1n << BigInt(cells.size);
        cells.set(key, { bit, count: 0 });
        bins.forEach((n, i) => fields[i][n] |= bit);
      }
      const cell = cells.get(key);
      cell.count++;
      bySpread.push(cell.bit);
    }
  }
}
const all = (1n << BigInt(cells.size)) - 1n;

function mask(rows) {
  return rows.reduce((m, row) => m | bySpread[256 * row.a + 16 * row.d + row.h], 0n);
}

function count(bits) {
  let total = 0;
  for (const cell of cells.values()) if (bits & cell.bit) total += cell.count;
  return total;
}

// GO evaluates commas inside each & clause. Veto an entire empty box
// by allowing any stat outside it OR any star value to keep inside it.
// No negated IV terms, parentheses or HP-at-current-level assumptions.
function intervals(index, name) {
  const result = [];
  const range = (low, high) => (low === high ? low : low + "-" + high) + name;
  for (let lo = 0; lo <= 4; lo++) {
    let bits = 0n;
    for (let hi = lo; hi <= 4; hi++) {
      bits |= fields[index][hi];
      const terms = [];
      if (lo > 0) terms.push(range(0, lo - 1));
      if (hi < 4) terms.push(range(hi + 1, 4));
      result.push({ bits, terms });
    }
  }
  return result;
}

const boxes = [];
const axes = ["attack", "defense", "hp"].map((name, i) => intervals(i, name));
for (const a of axes[0]) for (const d of axes[1]) for (const h of axes[2]) {
  boxes.push({ bits: a.bits & d.bits & h.bits, terms: [...a.terms, ...d.terms, ...h.terms] });
}

function size(bits) {
  let n = 0;
  for (; bits; bits &= bits - 1n) n++;
  return n;
}

// Prefer short clauses covering many remaining cells. Singleton boxes
// always exist, so compacting changes length only, never membership.
function clauses(wanted) {
  if (!wanted) throw new Error("Refusing an empty IV search");
  let missing = all ^ wanted;
  const choices = new Map();
  for (const box of boxes) {
    let veto = box.bits;
    if (!(veto & missing)) continue;
    const terms = box.terms.slice();
    for (let s = 0; s <= 4; s++) {
      if (veto & fields[3][s] & wanted) {
        veto &= ~fields[3][s];
        terms.push(s + "*");
      }
    }
    if (!veto) continue;
    const text = terms.join(",");
    if (!choices.has(veto) || choices.get(veto).length > text.length) choices.set(veto, text);
  }
  const picked = [];
  while (missing) {
    let best = 0, selected = 0n;
    for (const [veto, text] of choices) {
      const score = size(veto & missing) / (text.length + 1);
      if (score > best) {
        best = score;
        selected = veto;
      }
    }
    if (!selected) throw new Error("Incomplete IV search");
    missing &= ~selected;
    picked.push(selected);
  }
  for (let i = picked.length - 1; i >= 0; i--) {
    const covered = picked.reduce((v, bits, j) => i === j ? v : v | bits, 0n);
    if (covered === (all ^ wanted)) picked.splice(i, 1);
  }
  return picked.map(bits => choices.get(bits));
}

const guards = ["!shiny", "!lucky", "!4*", "!costume", "!#", "1-4attack,1-4defense,1-4hp"];

function prepare(targets, limit, cap) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new Error("Invalid rank limit");
  return targets.map(target => {
    const top = rank(target, cap === "both" ? 50 : cap).slice(0, limit);
    const buddy = cap === "both" ? rank(target, 51).slice(0, limit) : [];
    const bits = mask(top) | mask(buddy);
    return { ...target, bits, top, buddy, matches: count(bits) };
  });
}

// A number selects every form. For each catchable stage, protect every
// ranked destination it can reach, including other branches and sizes.
function stages(rows) {
  const result = new Map();
  for (const row of rows) {
    for (const dex of row.dexes) result.set(dex, (result.get(dex) || 0n) | row.bits);
  }
  return result;
}

// Within the initial Dex allowlist only, express the other group's numbers
// with ranges. This makes one paste possible even with many evolution lines.
function otherNumbers(scope, group) {
  const result = [];
  let start, last;
  function flush() {
    if (start) result.push(start === last ? String(start) : start + "-" + last);
    start = undefined;
  }
  for (const dex of scope) {
    if (group.has(dex)) flush();
    else {
      start ??= dex;
      last = dex;
    }
  }
  flush();
  return result;
}

// A type disambiguates these regional forms at every searched stage.
// If two targets use the same Dex with different types, keep both.
const types = new Map(Object.entries({
  quagsire: "water", clodsire: "poison", marowak: "ground",
  ninetales: "fire", ninetales_alolan: "ice", castform_sunny: "fire",
  electrode_hisuian: "grass", moltres_galarian: "dark", muk_alolan: "dark",
  corsola_galarian: "ghost", stunfisk: "electric", stunfisk_galarian: "steel",
}));

function formClauses(scope, rows) {
  const required = new Map();
  for (const row of rows) {
    const type = types.get(row.id);
    for (const dex of row.dexes) {
      if (!required.has(dex)) required.set(dex, type);
      else if (required.get(dex) !== type) required.set(dex, undefined);
    }
  }
  const clauses = [];
  for (const type of new Set(required.values())) {
    if (!type) continue;
    const subset = new Set(scope.filter(n => required.get(n) === type));
    clauses.push([type, ...otherNumbers(scope, subset)].join(","));
  }
  return clauses;
}

function pair(groups, rows) {
  const scope = groups.flatMap(g => [...g.dexes]).sort((a, b) => a - b);
  if (!scope.length || new Set(scope).size !== scope.length) throw new Error("Invalid IV scope");
  const scan = [scope.join(","), ...formClauses(scope, rows)];
  const review = [...scan, ...guards];
  let matches = 0;
  for (const { dexes, bits } of groups) {
    const others = otherNumbers(scope, dexes);
    for (const clause of clauses(bits)) scan.push([clause, ...others].join(","));
    for (const clause of clauses(all ^ bits)) review.push([clause, ...others].join(","));
    matches += count(bits) * dexes.size;
  }
  review.push("!favorite");
  return { scan: scan.join("&"), review: review.join("&"), matches, total: 4096 * scope.length };
}

// A possible clause vetoes a box of appraisal values. Include only
// the shortest spelling for each distinct veto, with optional stars.
let options;
function vetoOptions() {
  if (options) return options;
  const compact = new Map();
  function visit(bits, text, start) {
    if (!bits) return;
    if (text && (!compact.has(bits) || compact.get(bits).length > text.length)) compact.set(bits, text);
    for (let i = start; i < 5; i++) {
      const rest = bits & ~fields[3][i];
      if (rest !== bits) visit(rest, (text ? text + "," : "") + i + "*", i + 1);
    }
  }
  for (const box of boxes) visit(box.bits, box.terms.join(","), 0);
  options = Array.from(compact, ([bits, text]) => ({ bits, text }));
  return options;
}

// For each veto, any Dex with even one required cell inside the box
// gets an explicit OR exception. No veto may drop a required spread.
// Rank the safe vetoes by remaining false positives removed per character.
const budget = 1950;
function compile(scope, required, prefix, inverse) {
  const kept = scope.map(() => all);
  const possible = required.reduce((bits, m) => bits | (all ^ m), 0n);
  const weights = new Map([[0n, 0]]);
  function weight(bits) {
    if (!weights.has(bits)) weights.set(bits, inverse ? size(bits) : count(bits));
    return weights.get(bits);
  }
  const queue = [];
  for (const option of vetoOptions()) {
    const { bits, text } = option;
    // Short boxes suffice for narrowing a scan. An inverse must cover
    // every scan cell, so also consider long, single-cell vetoes.
    if (inverse ? (bits & possible) !== bits : text.length > 32) continue;
    const affected = [];
    for (let i = 0; i < scope.length; i++) if (!(required[i] & bits)) affected.push(i);
    if (!affected.length) continue;
    const exceptions = otherNumbers(scope, new Set(affected.map(i => scope[i])));
    const cost = exceptions.reduce((n, s) => n + s.length + 1, text.length + 1);
    queue.push({ bits, text, affected, exceptions, cost, score: weight(bits) * affected.length / cost });
  }
  const chosen = [];
  const suffix = inverse ? "&!favorite" : "";
  let length = prefix.length + suffix.length;
  while (true) {
    // Old scores are upper bounds because kept sets can only shrink.
    queue.sort((a, b) => b.score - a.score);
    let best;
    for (const item of queue) {
      if (item.score <= (best?.score ?? 0)) break;
      if (!inverse && length + item.cost > budget) {
        item.score = 0;
        continue;
      }
      let gain = 0;
      for (const i of item.affected) gain += weight(kept[i] & item.bits);
      item.score = gain / item.cost;
      if (item.score > (best?.score ?? 0)) best = item;
    }
    if (!best) break;
    for (const i of best.affected) kept[i] &= ~best.bits;
    length += best.cost;
    best.score = 0;
    chosen.push(best);
  }

  if (inverse) {
    compactReview(chosen, scope);
    kept.fill(all);
    for (const item of chosen) for (const i of item.affected) kept[i] &= ~item.bits;
    if (kept.some((bits, i) => bits !== required[i])) throw new Error("Incomplete review");
  } else if (length > budget) throw new Error("Scan too long");
  const terms = chosen.filter(c => c.affected.length).map(c => [c.text, ...c.exceptions].join(","));
  const text = [prefix, ...terms].join("&") + suffix;
  return { text, kept, matches: kept.reduce((n, bits) => n + count(bits), 0) };
}

function compactReview(chosen, scope) {
  // Recheck after each change so two overlapping clauses cannot both
  // relinquish responsibility for the same appraisal cell.
  chosen.sort((a, b) => b.cost - a.cost);
  for (const item of chosen) {
    const covered = scope.map(() => 0n);
    for (const other of chosen) {
      if (other !== item) for (const i of other.affected) covered[i] |= other.bits;
    }
    const needed = new Set(item.affected.filter(i => (covered[i] & item.bits) !== item.bits));
    if (!needed.size) {
      item.affected = [];
      continue;
    }
    // Bridge two exceptions only where intervening vetoes are redundant.
    const active = new Set(item.affected);
    let start;
    for (let i = 0; i < scope.length; i++) {
      if (needed.has(i)) start = undefined;
      else if (!active.has(i)) {
        if (start !== undefined) for (let j = start + 1; j < i; j++) active.delete(j);
        start = i;
      }
    }
    item.affected = [...active];
    // The leading Dex list bounds open ranges to this group's scope.
    item.exceptions = otherNumbers(scope, new Set(item.affected.map(i => scope[i]))).map(term => {
      if (term.startsWith(scope[0] + "-")) return term.slice(term.indexOf("-"));
      if (term.endsWith("-" + scope.at(-1))) return term.slice(0, term.indexOf("-") + 1);
      return term;
    });
    item.text = item.text.replace(/0-([1-3])/g, "-$1").replace(/([1-3])-4/g, "$1-");
  }
}

function batch(entries, rows, inverse = false) {
  entries.sort((a, b) => a[0] - b[0]);
  const scope = entries.map(([dex]) => dex);
  const relevant = rows.filter(t => t.dexes.some(n => scope.includes(n)));
  const prefix = [scope.join(","), ...formClauses(scope, relevant), ...(inverse ? guards : [])].join("&");
  const result = compile(scope, entries.map(([, bits]) => inverse ? all ^ bits : bits), prefix, inverse);
  if (inverse) return result.text;
  return { scope, kept: result.kept, scan: result.text, matches: result.matches, total: 4096 * scope.length };
}

function reviewGroups(scans, rows) {
  // Invert the emitted scans, including their false positives. Group
  // similar masks independently of the original scan boundaries.
  const entries = scans.flatMap(s => s.scope.map((dex, i) => [dex, s.kept[i], count(s.kept[i])]));
  entries.sort((a, b) => a[2] - b[2]);
  const encode = group => batch(group.slice(), rows, true);
  function split(group, text = encode(group)) {
    if (text.length <= budget) return [text];
    if (group.length === 1) throw new Error("Review too long");
    const mid = Math.floor(group.length / 2);
    return [...split(group.slice(0, mid)), ...split(group.slice(mid))];
  }
  const n = entries.length;
  // Try one or two first. For three, reserve more space per Dex for
  // selective scans, whose exceptions can be more expensive to encode.
  for (const cuts of [[n], [Math.floor(n / 2), n]]) {
    if (!cuts[0]) continue;
    const texts = cuts.map((end, i) => batch(entries.slice(cuts[i - 1] || 0, end), rows, true));
    if (texts.every(text => text.length <= budget)) return texts;
  }
  const a = Math.ceil(n * 0.3), b = Math.ceil(n * 0.6);
  const groups = [entries.slice(0, a), entries.slice(a, b), entries.slice(b)].filter(g => g.length);
  const texts = groups.map(encode);
  if (groups.length === 3 && texts.some(t => t.length > budget)) {
    const balanced = balanceReviews(groups, texts, encode);
    if (balanced) return balanced;
  }
  return groups.flatMap((group, i) => split(group, texts[i]));
}

function balanceReviews(groups, texts, encode) {
  // The least selective group can be expensive. Use the shortest
  // review as a destination and keep the original groups for fallback.
  const order = [0, 1, 2].sort((i, j) => texts[i].length - texts[j].length);
  const dest = order.shift();
  if (texts[dest].length >= budget) return;
  const result = texts.slice();
  let pool = groups[dest];
  for (const i of order.reverse()) {
    if (texts[i].length <= budget) continue;
    // Reunite masks split by a percentage cut. Repeated single-number
    // exceptions suggest expensive masks. Try at most two per source.
    const masks = new Set(groups[i].map(e => e[1]));
    const source = groups[i].concat(pool.filter(e => masks.has(e[1])));
    const rest = pool.filter(e => !masks.has(e[1]));
    const costs = new Map();
    const byDex = new Map(groups[i].map(([dex, bits]) => [String(dex), bits]));
    for (const token of texts[i].split(/[&,]/)) {
      const bits = byDex.get(token);
      if (bits !== undefined) costs.set(bits, (costs.get(bits) || 0) + token.length + 1);
    }
    let best;
    for (const [bits] of [...costs].sort((a, b) => b[1] - a[1]).slice(0, 2)) {
      const left = source.filter(e => e[1] !== bits);
      if (!left.length) continue;
      const from = encode(left);
      if (from.length > budget) continue;
      const next = rest.concat(source.filter(e => e[1] === bits));
      const to = encode(next);
      if (!best || to.length < best.to.length) best = { next, from, to };
    }
    if (!best) return;
    pool = best.next;
    result[i] = best.from;
    result[dest] = best.to;
  }
  if (result.every(t => t.length <= budget)) return result;
}

function batches(rows, parts = 2) {
  const entries = [...stages(rows)];
  if (!entries.length || ![1, 2, 3].includes(parts)) throw new Error("Invalid scan size");
  // Group stages with similar numbers of matching spreads. A shared
  // stage is indivisible and always retains every ranked destination.
  const sizes = new Map(entries.map(([dex, bits]) => [dex, count(bits)]));
  entries.sort(([a], [b]) => sizes.get(a) - sizes.get(b) || a - b);
  parts = Math.min(parts, entries.length);
  const scans = Array.from({ length: parts }, (_, i) => batch(entries.slice(
    Math.floor(i * entries.length / parts), Math.floor((i + 1) * entries.length / parts)), rows));
  const reviews = reviewGroups(scans, rows);
  return { scans: scans.map(({ kept, ...scan }) => scan), reviews };
}

function searches(rows, id) {
  const byDex = stages(rows);
  const row = rows.find(r => r.id === id);
  if (!row) throw new Error("Unknown IV target");
  const dexes = new Set(row.dexes);
  const result = pair([{ dexes, bits: row.bits }], [row]);
  // Keep the individual scan as tight as possible. When a stage is
  // shared, its review must also veto the other targets' good IVs.
  const shared = new Map();
  for (const dex of dexes) {
    const bits = byDex.get(dex);
    if (!shared.has(bits)) shared.set(bits, new Set());
    shared.get(bits).add(dex);
  }
  if (shared.size !== 1 || !shared.has(row.bits)) {
    result.review = pair([...shared].map(([bits, dexes]) => ({ bits, dexes })), [row]).review;
    result.shared = rows.filter(other => other.id !== id && other.dexes.some(d => dexes.has(d)))
      .map(other => other.names.at(-1));
  }
  return result;
}

export { profile, url, rank, prepare, searches, batches, compareRoster, checkRoster };
