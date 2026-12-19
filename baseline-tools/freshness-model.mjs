// Run the site's own loader, release rules and optional leaderboard worker against fixed inputs.
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

export const feeds = ['pogo_pkm.min.json', 'pogo_pkm_manual_announced.json', 'pogo_fm.json', 'pogo_cm.json'];
export const manifests = ['audit-overrides.json', 'plus-move-projections.json', 'catch-xl-profiles.json'];
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
export const rules = Object.fromEntries(manifests.map(file => [file, JSON.parse(read('data/' + file))]));
const nameOf = entry => entry.name;
const formKey = p => p.id + '/' + p.form;

function index(records, key, file) {
    if (!Array.isArray(records)) throw new Error(file + ' must be an array');
    const byKey = new Map();
    for (const record of records) {
        if (!Number.isSafeInteger(record?.id) || record.id <= 0 || !record.name?.trim())
            throw new Error(file + ' has a malformed record');
        const id = key(record);
        if (byKey.has(id)) throw new Error(file + ' has duplicate ' + id);
        byKey.set(id, record);
    }
    return byKey;
}

export function validate(data) {
    for (const file of feeds) {
        const rows = data[file];
        const pokemon = file.startsWith('pogo_pkm');
        const table = index(rows, pokemon ? formKey : nameOf, file);
        if (!table.size && file !== feeds[1]) throw new Error(file + ' is empty');
        for (const [key, row] of table) {
            if (pokemon) {
                // Announcements may be partial patches, including missing moves or stats.
                if (!row.form?.trim() || (file === feeds[0] && typeof row.released !== 'boolean') ||
                    ['released', 'super_max_released', 'raid_released'].some(k => k in row && typeof row[k] !== 'boolean') ||
                    (row.raid_tier != null && !Number.isInteger(row.raid_tier)) ||
                    ['fm', 'cm', 'elite_fm', 'elite_cm', 'temp_cm', 'types'].some(k =>
                        k in row && (!Array.isArray(row[k]) || row[k].some(v => typeof v !== 'string'))))
                    throw new Error(file + ' has invalid form ' + key);
            } else if (!row.type || ![row.duration, row.power, row.energy_delta].every(Number.isFinite)) {
                throw new Error(file + ' has invalid move ' + key);
            }
        }
    }
    const main = data[feeds[0]];
    if (main.some(p => p.id > main.at(-1).id)) throw new Error('Main feed must end with its highest species ID');
    if (!data[feeds[2]].some(move => move.name === 'Hidden Power')) throw new Error('Missing Hidden Power');
}

function load(ctx, path) {
    vm.runInContext(read(path), ctx, {filename: path});
}

export async function model(data, local = rules, snapshot = false) {
    validate(data);
    // Keep raw comparisons stable even when the caller reuses a feed for a scenario.
    data = structuredClone(data);
    // The only code executed is from this checkout. The four remote inputs are JSON.
    const files = {...data, ...local, 'en.json': {species: {}}};
    const site = vm.createContext({structuredClone, performance, setTimeout, console,
        $: () => ({css() {}}),
        fetch: async url => {
            const name = url.split('?')[0].split('/').at(-1);
            if (!Object.hasOwn(files, name)) throw new Error('Unexpected loader input ' + name);
            return {ok: true, json: async () => structuredClone(files[name])};
        }
    });
    for (const file of ['dataload', 'settings', 'pokemon_enums', 'data-rules', 'catch-xl',
        'plus-projections', 'pokemon_utils', 'calc', 'raid-points', 'raid-leaderboard'])
        load(site, 'scripts/' + file + '.js');
    load(site, 'lib/jenks.js');
    if (snapshot) {
        // Match ReadGameSnapshot. Simulation data may differ from the snapshot
        // while retaining its verified release evidence.
        const {master, resources, coverage, conflicts, digest, seasonRaids, superMegaRaids, releaseReviews} = snapshot;
        const origin = {kind:'master', master, resources, coverage, conflicts, digest, seasonRaids, superMegaRaids, releaseReviews};
        site.LoadBattleData = async () => structuredClone({origin, data});
    }
    if (!await site.LoadJSONData()) throw new Error('Site could not load the supplied data');
    const current = await scope(site, false);
    const preview = await scope(site, true);
    const source = index(data[feeds[0]], formKey, feeds[0]);
    const announced = index(data[feeds[1]], formKey, feeds[1]);
    const forms = new Map();
    for (const key of new Set([...source.keys(), ...announced.keys()])) {
        forms.set(key, {source: source.get(key), announced: announced.get(key),
            current: current.forms.get(key), preview: preview.forms.get(key)});
    }
    const moves = new Map();
    for (const file of feeds.slice(2)) for (const move of data[file])
        moves.set((file === feeds[2] ? 'Fast' : 'Charged') + ' · ' + move.name, move);
    const powerCorrections = (local['audit-overrides.json'].chargedMoveCorrections || []).map(rule => {
        const raw = data[feeds[3]].find(m => m.id === rule.when.id && m.name === rule.when.name);
        const move = site.FindChargedMove(rule.when.name);
        return {key: rule.key, name: rule.when.name, source: raw?.power, target: rule.power,
            active: move?._powerCorrection === rule.key, base: move?.power,
            level4: move && Number(site.ProcessPower(move).toFixed(4))};
    });
    for (const raw of data[feeds[3]].filter(move => move.mega_temp)) {
        const move = site.FindChargedMove(raw.name);
        const review = move?._basePowerReview;
        if (!review) continue;
        const item = {key: review.key, name: raw.name, source: raw.power, target: review.power,
            base: move.power, active: true, held: true, level4: Number(site.ProcessPower(move).toFixed(4))};
        const existing = powerCorrections.find(entry => entry.name === raw.name);
        if (existing) Object.assign(existing, item);
        else powerCorrections.push(item);
    }
    return {forms, moves, local, powerCorrections, counts: {current: current.counts, preview: preview.counts},
        rank: future => rank(site, future)};
}

async function scope(site, future) {
    const roster = site.GetCalculationPokemon(future);
    const bosses = site.GetRaidBosses(null, null, future);
    const bossKeys = new Set(bosses.map(formKey));
    const levels = new Map();
    await site.SearchAll({...site.GetDefaultSearchParams(), unreleased: future}, (p, shadow, level) => {
        if (!shadow) levels.set(formKey(p), level);
    });
    const forms = new Map();
    for (const p of roster) {
        const key = formKey(p);
        const mega = site.IsMegaPrimalUltraForm(p);
        const boss = bossKeys.has(key);
        const caught = boss && site.GetRaidCatchEncounter(p, roster);
        const boost = mega && site.GetCatchXLBoostProfile(p);
        const plus = mega && site.GetPlusMoveProjectionInfo(p, future);
        const hp = boss ? site.GetRaidStats(p).hp : null;
        if (boss && !(hp > 0)) throw new Error('Unknown raid HP for ' + key);
        forms.set(key, {
            quality: site.GetPokemonDataQuality(p).code, level: levels.get(key) ?? null,
            tier: p.raid_tier ?? null, boss, hp,
            catch: caught ? [caught.form, caught.types.join('/'), caught.status].join(' ') : null,
            xl: boost ? [boost.types.join('/'), boost.minLevel, boost.status].join(' ') : null,
            superMax: mega && site.IsSuperMaxAvailable(p),
            superMaxPool: !future && levels.has(key) && site.HasSuperMaxUnlocked(p),
            plus: plus && (future || plus.status === 'source') ? {
                move: plus.rule.move, status: plus.status, power: plus.move?.power,
                level4: plus.move && Number(site.ProcessPower(plus.move).toFixed(4)),
                kind: plus.powerKind, duration: plus.move?.duration} : null,
            corrections: Array.from(p._auditCorrections || [], c => c.key)
        });
    }
    const counts = {bosses: bosses.length, groups: site.GetRaidBossWeights(bosses).groupCount,
        attackers: levels.size, transformations: [...forms.values()].filter(p => p.level && p.xl).length};
    if (!future) counts.superMax = [...forms.values()].filter(p => p.superMaxPool).length;
    return {forms, counts};
}

// Use the same message boundary as the browser. Never load code from the feed.
async function rank(site, future) {
    site.SetRaidLeaderboardIncludeMegas(true);
    site.GetIncludeUnreleased = () => future;
    const snapshot = site.GetRaidLeaderboardSnapshot();
    let matrix;
    const self = {postMessage(message) {
        if (message.type === 'error') throw new Error(message.message);
        if (message.type === 'complete') matrix = message.matrix;
    }};
    // Avoid a proxy lookup for each arithmetic operation in the battle loop.
    const worker = vm.createContext(vm.constants?.DONT_CONTEXTIFY);
    Object.assign(worker, {performance, setTimeout, structuredClone, self,
        importScripts: (...paths) => {
            for (const path of paths) load(worker, 'scripts/' + path.split('?')[0]);
        }});
    load(worker, 'scripts/raid-leaderboard-worker.js');
    await self.onmessage({data: snapshot});
    if (!matrix?.bosses.length) throw new Error('Empty raid matrix');
    const result = site.ScoreRaidMegaXLMatrix(matrix, {superMaxOnly: true});
    const tiers = site.GetRaidLeaderboardTiers(result.rows);
    // Return plain host arrays so two worker realms can compare equal.
    return Array.from(result.rows, (row, i) => ({
        key: formKey(row) + (row.hiddenPowerType ? '/' + row.hiddenPowerType : ''),
        name: row.name + (row.hiddenPowerType ? ' (Hidden Power ' + row.hiddenPowerType + ')' : ''),
        level: row.level, rank: i + 1, tier: tiers.get(row.key), score: Number(row.score.toFixed(3)),
        wins: Array.from(row.matchups.filter(m => m.won), m => formKey(matrix.bosses[m.bossIndex])).sort(),
        bonus: Array.from(row.matchups.filter(m => m.won && m.points === 10),
            m => formKey(matrix.bosses[m.bossIndex])).sort()
    }));
}
