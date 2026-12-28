function mon(speciesId, dex, speciesName, parent) {
  const family = parent === undefined ? {} : { family: { parent } };
  return { speciesId, dex, speciesName, baseStats: { atk: 150, def: 160, hp: 180 }, ...family };
}

// Each form gets its own place. The synthetic field deliberately arrives unsorted.
function fixture() {
  const pokemon = [
    mon("wooper", 194, "Wooper"),
    mon("wooper_paldean", 194, "Wooper (Paldean)"),
    mon("quagsire", 195, "Quagsire", "wooper"),
    mon("clodsire", 980, "Clodsire", "wooper_paldean"),
    mon("flabebe", 669, "Flabébé"),
    mon("floette", 670, "Floette", "flabebe"),
    mon("florges", 671, "Florges", "floette"),
    mon("pumpkaboo_large", 710, "Pumpkaboo (Large)"),
    mon("pumpkaboo_super", 710, "Pumpkaboo (Super)"),
    mon("gourgeist_large", 711, "Gourgeist (Large)", "pumpkaboo_large"),
    mon("gourgeist_super", 711, "Gourgeist (Super)", "pumpkaboo_super"),
    mon("greninja", 658, "Greninja", "frogadier"),
    mon("frogadier", 657, "Frogadier", "froakie"),
    mon("froakie", 656, "Froakie"),
    mon("solo", 1200, "Solo"),
    mon("seed", 1201, "Seed"),
  ];
  const rows = [
    { speciesId: "clodsire", score: 97 },
    { speciesId: "solo", score: 99 },
    { speciesId: "quagsire_shadow", score: 98 },
    { speciesId: "florges", score: 100 },
    { speciesId: "quagsire", score: 96 },
  ];
  for (let i = 0; i < 93; i++) {
    pokemon.push(mon("leaf_" + i, 1202, "Leaf", "seed"));
    rows.push({ speciesId: "leaf_" + i, score: 95 });
  }
  for (const speciesId of ["gourgeist_large", "gourgeist_super", "greninja_shadow"]) {
    rows.push({ speciesId, score: 90 });
  }
  return { rows, master: { pokemon } };
}

export default fixture;
