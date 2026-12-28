// Stable Open and Mega Great League rankings, evolution paths and English storage searches.
const LIMIT = 100;
const idPattern = /^[a-z0-9_]+$/;
const validRevision = value => typeof value === "string" && /^[0-9a-f]{40}$/.test(value);
const refUrl = "https://api.github.com/repos/pvpoke/pvpoke/git/ref/heads/master";

function check(condition, message) {
  if (!condition) throw new Error(message);
}

function validTerm(term) {
  return typeof term === "string" && /^[\p{Ll}]+(?:[ .’'-][\p{Ll}]+)*\.?$/u.test(term);
}

// Use a searchable member where PvPoke's spelling or punctuation differs in GO.
const aliases = new Map([
  [29, "nidorina"], [32, "nidorino"], [439, "mime jr."],
  [669, "florges"], [772, "silvally"],
]);

function familyTerm(root) {
  const name = root.speciesName.replace(/ \([^()]+\)$/, "").toLowerCase();
  const term = aliases.get(root.dex) ?? name;
  check(validTerm(term), "Invalid English family term");
  return term;
}

// A species may have several possible parents, including regional forms.
// Only check conflicts on the paths actually used by the top 100. Unrelated
// records in the public file can have incomplete or nonreciprocal links.
function indexParents(pokemon) {
  const parents = new Map();
  for (const entry of pokemon) {
    const children = entry.family?.evolutions;
    if (children === undefined) continue;
    check(Array.isArray(children), "Invalid evolution list");
    for (const child of children) {
      check(typeof child === "string" && idPattern.test(child), "Invalid evolution ID");
      const id = child.replace(/_shadow$/, "");
      if (!parents.has(id)) parents.set(id, new Set());
      parents.get(id).add(entry.dex);
    }
  }
  return parents;
}

function pathOf(speciesId, dex, parents) {
  let id = speciesId.replace(/_shadow$/, "");
  const seen = new Set();
  const path = [];
  while (true) {
    check(!seen.has(id), "Circular ancestry");
    seen.add(id);
    const entry = dex.get(id);
    check(entry, "Unknown species or parent");
    path.unshift(entry);
    const family = entry.family;
    const candidates = parents.get(id);
    if (family === undefined) {
      check(!candidates, "Missing parent link");
      return path;
    }
    check(family && typeof family === "object" && !Array.isArray(family), "Invalid family");
    if (!("parent" in family)) {
      check(!candidates && family.evolutions?.length, "Incomplete ancestry");
      return path;
    }
    check(typeof family.parent === "string" && idPattern.test(family.parent), "Invalid parent");
    id = family.parent.replace(/_shadow$/, "");
    check(!candidates || candidates.has(dex.get(id)?.dex), "Conflicting parent link");
  }
}

const megaId = /_mega(?:_[xy])?$/;

function ranked(rankings, dex) {
  check(Array.isArray(rankings) && rankings.length >= LIMIT, "Incomplete rankings");
  const ids = new Set();
  for (const row of rankings) {
    check(typeof row?.speciesId === "string" && !ids.has(row.speciesId) &&
      dex.has(row.speciesId.replace(/_shadow$/, "")) && Number.isFinite(row.score) &&
      row.score >= 0 && row.score <= 100, "Invalid ranking");
    ids.add(row.speciesId);
  }

  // Stable sort, exactly as in PvPoke's Overall view. Ties keep the file order.
  return rankings.slice().sort((a, b) => b.score - a.score).slice(0, LIMIT);
}

function families(rankings, gameMaster, requireAncestry = gameMaster?.id === "gamemaster", megaRankings) {
  check(Array.isArray(gameMaster?.pokemon), "Missing game master");
  const dex = new Map();
  for (const p of gameMaster.pokemon) {
    check(typeof p?.speciesId === "string" && idPattern.test(p.speciesId) &&
      !dex.has(p.speciesId) && Number.isInteger(p.dex) && p.dex > 0 &&
      typeof p.speciesName === "string" && p.speciesName.trim(), "Invalid species");
    dex.set(p.speciesId, p);
  }
  const parents = indexParents(gameMaster.pokemon);
  if (requireAncestry) {
    check(gameMaster.pokemon.some(p => p.family?.parent), "Missing evolution data");
  }
  const top = ranked(rankings, dex);
  // Cut off the entire Mega league before selecting Mega Evolutions.
  // Primals also carry PvPoke's mega tag, so require the form ID too.
  const extras = megaRankings === undefined ? [] : ranked(megaRankings, dex)
    .map(({ speciesId }, i) => ({ speciesId, mega: i + 1 }))
    .filter(({ speciesId }) => megaId.test(speciesId));
  // An Open file returned in place of the Mega file would silently remove
  // keepers. A real Mega field can still have zero Megas above the cutoff.
  if (megaRankings !== undefined) {
    check(megaRankings.some(row => megaId.test(row.speciesId) && dex.get(row.speciesId)?.tags?.includes("mega")),
      "Missing Mega rankings");
  }
  const roots = new Map();
  let shadows = 0;
  const targets = new Map();
  for (const [i, row] of [...top, ...extras].entries()) {
    const { speciesId } = row;
    const mega = i >= LIMIT ? row.mega : undefined;
    check(!!mega === megaId.test(speciesId), "Unexpected league form");
    const shadow = speciesId.endsWith("_shadow");
    if (shadow) shadows++;
    // Follow the permanent form's ancestry even if the temporary form
    // has no family links. Keep the Mega's own stats for its IV table.
    const baseId = mega ? speciesId.replace(megaId, "") : speciesId;
    const path = pathOf(baseId, dex, parents);
    const root = path[0];
    if (mega) {
      const form = dex.get(speciesId);
      check(form.tags?.includes("mega") && form.dex === path.at(-1).dex, "Invalid Mega form");
      const suffix = speciesId.match(/_mega_([xy])$/)?.[1];
      const speciesName = "Mega " + path.at(-1).speciesName + (suffix ? " " + suffix.toUpperCase() : "");
      path[path.length - 1] = { ...form, speciesName };
    }
    const { speciesId: id, baseStats } = path.at(-1);
    if (!targets.has(id)) {
      check(baseStats && [baseStats.atk, baseStats.def, baseStats.hp].every(validStat), "Invalid base stats");
      targets.set(id, {
        id, names: path.map(p => p.speciesName), dexes: path.map(p => p.dex),
        stats: [baseStats.atk, baseStats.def, baseStats.hp],
      });
    }
    if (mega) targets.get(id).mega = mega;
    else targets.get(id)[shadow ? "shadow" : "normal"] = i + 1;
    const term = familyTerm(root);
    check(!roots.has(root.dex) || roots.get(root.dex) === term, "Conflicting family names");
    roots.set(root.dex, term);
  }
  const terms = Array.from(roots.values());
  check(new Set(terms).size === terms.length, "Duplicate family term");
  return { terms, shadows, megaCount: extras.length, targets: [...targets.values()] };
}

function searches(terms) {
  return {
    show: terms.map(name => "+" + name).join(","),
    hide: terms.map(name => "!+" + name).join("&"),
  };
}

const validStat = n => Number.isInteger(n) && n > 0 && n <= 1000;

function validTargets(targets, count, megaCount) {
  if (!Number.isInteger(megaCount) || megaCount < 0 || megaCount > LIMIT) return false;
  const megaRanks = new Set();
  if (!Array.isArray(targets) || !targets.length || targets.length > LIMIT + megaCount) return false;
  const ids = new Set(), ranks = new Set(), roots = new Set();
  for (const t of targets) {
    if (typeof t?.id !== "string" || !idPattern.test(t.id) || ids.has(t.id) ||
        !Array.isArray(t.stats) || t.stats.length !== 3 || !t.stats.every(validStat) ||
        !Array.isArray(t.dexes) || !t.dexes.length || !t.dexes.every(n => Number.isInteger(n) && n > 0) ||
        !Array.isArray(t.names) || t.names.length !== t.dexes.length ||
        !t.names.every(s => typeof s === "string" && s.trim()) ||
        megaId.test(t.id) !== (t.mega !== undefined)) return false;
    if (t.mega !== undefined) {
      if (!Number.isInteger(t.mega) || t.mega < 1 || t.mega > LIMIT || megaRanks.has(t.mega) ||
          t.normal !== undefined || t.shadow !== undefined) return false;
      megaRanks.add(t.mega);
    } else if (t.normal === undefined && t.shadow === undefined) return false;
    ids.add(t.id);
    roots.add(t.dexes[0]);
    for (const n of [t.normal, t.shadow]) {
      if (n === undefined) continue;
      if (!Number.isInteger(n) || n < 1 || n > LIMIT || ranks.has(n)) return false;
      ranks.add(n);
    }
  }
  return megaRanks.size === megaCount && ranks.size === LIMIT && roots.size === count;
}

// A feed can lose both sides of an evolution link without leaving a
// contradiction in its own data. Compare complete paths to a trusted set.
function consistentPaths(targets, known) {
  const paths = new Map();
  for (const t of [...(known?.targets ?? []), ...targets]) {
    const id = t.id.replace(megaId, "");
    const path = t.dexes.join(",");
    if (paths.has(id) && paths.get(id) !== path) return false;
    if (new Set(t.dexes).size !== t.dexes.length) return false;
    paths.set(id, path);
  }
  return true;
}

function validSnapshot(data, known) {
  // A commit is immutable. Only the check time and the independent encounter
  // verification can change without a new ranking revision.
  if (data?.revision && data.revision === known?.revision &&
      (data.megaCount !== known.megaCount ||
       JSON.stringify(data.terms) !== JSON.stringify(known.terms) ||
       JSON.stringify(data.targets) !== JSON.stringify(known.targets))) return false;
  return Array.isArray(data?.terms) && data.terms.length > 0 && data.terms.length <= LIMIT + data.megaCount &&
    data.terms.every(validTerm) && new Set(data.terms).size === data.terms.length &&
    validTargets(data.targets, data.terms.length, data.megaCount) &&
    consistentPaths(data.targets, known) &&
    (data.unverified === undefined || (Array.isArray(data.unverified) &&
      data.unverified.every(id => data.targets.some(t => t.id === id)))) &&
    (data.revision === null || validRevision(data.revision)) &&
    typeof data.checkedAt === "string" && Date.parse(data.checkedAt) <= Date.now() &&
    new Date(data.checkedAt).toISOString() === data.checkedAt;
}

async function refresh(request = fetch, revision, known) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  const options = {
    signal: controller.signal, cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer",
  };
  try {
    if (revision === undefined) {
      const ref = await request(refUrl, options);
      if (ref.status === 403 || ref.status === 429) {
        // Public raw files remain available when the anonymous API quota runs out.
        revision = null;
      } else {
        check(ref.ok, "Could not check the PvPoke revision");
        revision = (await ref.json())?.object?.sha;
        check(revision !== null, "Missing PvPoke revision");
      }
    }
    check(revision === null || validRevision(revision), "Invalid PvPoke revision");
    const base = "https://raw.githubusercontent.com/pvpoke/pvpoke/" + (revision ?? "master") + "/src/data/";
    const load = async path => {
      let response;
      try {
        response = await request(base + path, options);
      } catch (error) {
        if (!revision || controller.signal.aborted) throw error;
      }
      // Retry a transport failure once via GitHub's API at the same SHA.
      if (revision && (!response || response.status >= 500)) {
        const url = "https://api.github.com/repos/pvpoke/pvpoke/contents/src/data/" + path + "?ref=" + revision;
        response = await request(url, { ...options, headers: { Accept: "application/vnd.github.raw+json" } });
      }
      check(response?.ok, "Could not download PvPoke data");
      return response.json();
    };
    const [rankings, master, mega] = await Promise.all([
      load("rankings/all/overall/rankings-1500.json"), load("gamemaster.min.json"),
      load("rankings/mega/overall/rankings-1500.json"),
    ]);
    const { terms, targets, megaCount } = families(rankings, master, true, mega);
    const result = { revision, checkedAt: new Date().toISOString(), terms, megaCount, targets };
    check(validSnapshot(result, known), "Incomplete IV targets or changed ancestry");
    return result;
  } finally {
    clearTimeout(timeout);
    controller.abort();
  }
}

export { families, searches, validSnapshot, refresh };
