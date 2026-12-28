// Rebuild only the reduced public roster after reviewing an upstream revision.
import { writeFile } from "node:fs/promises";
import { refresh } from "../scripts/gbl/filters.js";
import { checkRoster } from "../scripts/gbl/iv.js";
import prior from "../data/gbl.json" with { type: "json" };

const revision = process.argv[2];
if (!revision) throw new Error("Supply the full PvPoke commit SHA.");
const next = await refresh(fetch, revision, prior);
const unknown = await checkRoster(next.targets);
if (unknown.length) throw new Error("Check encounter settings for " + unknown.join(", "));
const json = JSON.stringify(next, null, 2).replace(/"targets": \[[\s\S]*\]/,
    () => '"targets": [\n    ' + next.targets.map(t => JSON.stringify(t)).join(",\n    ") + "\n  ]");
await writeFile(new URL("../data/gbl.json", import.meta.url), json + "\n");
console.log(next.terms.length, "families,", next.targets.length, "targets from", revision);
