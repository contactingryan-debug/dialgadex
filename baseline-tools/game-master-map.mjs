// Import PvE data only. A definition alone never establishes availability.
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {feeds, validate} from './freshness-model.mjs';
import {prepareDebuts, applyAttacks} from './game-release-apply.mjs';
import {legacyDugtrio} from './game-master-forms.mjs';

const [roster, preview, fast, charged] = feeds;
const plan = vm.runInNewContext(
    readFileSync(new URL('../scripts/dataload.js', import.meta.url), 'utf8') + '\nBattleReleasePlan();');
const formKey = p => p.id + '/' + p.form.toUpperCase();
const normalize = s => s.replace('♀', 'FEMALE').replace('♂', 'MALE').toUpperCase().replace(/[^A-Z0-9]/g, '');
const types = 'Bug Dark Dragon Electric Fairy Fighting Fire Flying Ghost Grass Ground Ice Normal Poison Psychic Rock Steel Water'.split(' ');
const transform = {MEGA:'Mega', MEGA_X:'Mega', MEGA_Y:'MegaY', MEGA_Z:'MegaZ', PRIMAL:'Mega'};
const statKeys = ['baseAttack', 'baseDefense', 'baseStamina'];

function gameType(value) {
    const result = types.find(t => 'POKEMON_TYPE_' + t.toUpperCase() === value);
    if (!result) throw new Error('Unknown Game Master type');
    return result;
}

function put(map, key, entry) {
    if (map.has(key)) throw new Error('Duplicate Game Master identity ' + key);
    map.set(key, entry);
}

export {index as indexGameMaster, plan, matchesForm};

function index(records) {
    if (!Array.isArray(records)) throw new Error('Missing Game Master records');
    const legacy = legacyDugtrio(records);
    const pokemon = new Map(), moves = new Map(), specials = new Map();
    const seen = new Set();
    const add = (id, form, item) => {
        const key = formKey({id, form});
        if (!pokemon.has(key)) pokemon.set(key, []);
        pokemon.get(key).push(item);
    };
    for (const record of records) {
        const {templateId, pokemonSettings: p, moveSettings: move} = record.data;
        if (typeof templateId !== 'string' || !templateId || (record.templateId && record.templateId !== templateId))
            throw new Error('Malformed Game Master template');
        const ordinary = /^V(\d+)_MOVE_(.+)$/.exec(templateId);
        const special = /^VM_MOVE_TEMP_EVOLUTION_(MEGA(?:_[XYZ])?)_V(\d+)_POKEMON_(.+)$/.exec(templateId);
        if (ordinary) {
            if (!move || (move.movementId !== ordinary[2] && move.movementId !== Number(ordinary[1])))
                throw new Error('Invalid PvE move identity ' + templateId);
            put(moves, Number(ordinary[1]), {...move, code:ordinary[2]});
        } else if (special) {
            if (!move || 'VM_MOVE_' + move.movementId !== templateId)
                throw new Error('Invalid Mega move identity ' + templateId);
            put(specials, formKey({id:+special[2], form:transform[special[1]]}), move);
        }
        const match = /^V(\d+)_POKEMON_(.+)$/.exec(templateId);
        if (!match || !p) continue;
        if (!p.pokemonId || seen.has(templateId)) throw new Error('Invalid Pokémon template ' + templateId);
        seen.add(templateId);
        const id = +match[1], name = p.pokemonId;
        // Nidoran uses gender-specific species IDs but a shared NIDORAN template name.
        const species = name.replace(/^NIDORAN_(FEMALE|MALE)$/, 'NIDORAN');
        if (match[2] !== (p.form || species)) throw new Error('Mismatched form identity ' + templateId);
        const form = p.form?.startsWith(name + '_') ? p.form.slice(name.length + 1) : p.form || 'Normal';
        if (record.data !== legacy)
            add(id, form, {name, raw:p, stats:p.stats, primary:p.type, secondary:p.type2});
        for (const evo of p.tempEvoOverrides || []) {
            const mode = evo.tempEvoId?.replace(/^TEMP_EVOLUTION_/, '');
            if (Object.hasOwn(transform, mode)) add(id, transform[mode], {
                name, mode, raw:p, stats:evo.stats, primary:evo.typeOverride1, secondary:evo.typeOverride2,
                special:evo.specialMove
            });
        }
    }
    return {pokemon, moves, specials};
}

function copyMove(m, g, isFast) {
    const fields = {power:g.power ?? 0, duration:g.durationMs, energy_delta:g.energyDelta ?? 0,
        damage_window_start:g.damageWindowStartMs ?? 0, damage_window_end:g.damageWindowEndMs ?? 0};
    if (!Object.values(fields).every(Number.isSafeInteger) || fields.duration <= 0 || fields.duration > 60000
        || fields.power < 0 || fields.power > 10000 || (m.power > 0 && !fields.power)
        || Math.abs(fields.energy_delta) > 100 || (m.energy_delta !== 0 && !fields.energy_delta)
        || (fields.energy_delta !== m.energy_delta && (isFast ? fields.energy_delta < 0 : fields.energy_delta > 0))
        || fields.damage_window_start < 0 || fields.damage_window_end < 0
        // Thunder Punch has historically had reversed windows in both inputs.
        || (fields.damage_window_end < fields.damage_window_start
            && (fields.damage_window_start !== m.damage_window_start || fields.damage_window_end !== m.damage_window_end)))
        throw new Error('Invalid PvE move fields for ' + m.name);
    const type = gameType(g.pokemonType);
    // All Hidden Power variants share one PvE ID, but each has its own local type.
    if (!m.name.startsWith('Hidden Power ')) m.type = type;
    Object.assign(m, fields);
}

// Preserve legacy moves, special unlocks and availability windows. A new regular
// move needs an explicit permanent review and agreement across every GM alias.
function addReviewedMoves(p, entries, review, byName) {
    let additions = 0;
    for (const [field, pool] of [['fm','quickMoves'], ['cm','cinematicMoves']]) {
        for (const name of review?.[field] || []) {
            const movement = byName.get(field + '/' + name);
            if (!movement || !p[field]?.length || p[field].includes(name) || p['elite_' + field]?.includes(name)) continue;
            if (entries.every(e => e.raw[pool]?.includes(movement))) {
                p[field] = [...p[field], name];
                additions++;
            }
        }
    }
    return additions;
}

const rosterKey = p => p.id + '/' + p.form;
const started = (rule, confirmedAt) => !!rule.since && Date.parse(rule.since) <= confirmedAt;

function releaseSource(rule, confirmedAt, official) {
    const status = official?.releases[rule.event]?.status;
    if (status === 'held') return null;
    if (official) {
        const claims = (official.reviews || []).filter(r => r.reviewed && r.slug === rule.event &&
            (rule.previewFor ? r.key === rule.previewFor && r.move === rule.name :
                r.key === rule.key && r.kind !== 'move'));
        if (!claims.some(r => r.status === 'Live')) return null;
        return started(rule, official.now) ? 'official' : null;
    }
    return started(rule, confirmedAt) ? 'fallback' : null;
}

// A reviewed event can supply the acquisition method while DialgaDex is stale.
// Grant a specific form only when every Game Master alias agrees.
function matchesForm(p, entries) {
    return entries?.length && entries.every(e => normalize(e.name) === normalize(p.name.replace(/^Mega /, '').replace(/ [XYZ]$/, ''))
        && e.primary && e.stats && statKeys.every(k => e.stats[k] > 0 && e.stats[k] === entries[0].stats[k])
        && e.primary === entries[0].primary && e.secondary === entries[0].secondary
        && (p.id !== 773 || gameType(e.primary) === p.form));
}

function gateForms(out, gm, reviewed, confirmedAt, official) {
    for (const rule of plan.forms) {
        const source = releaseSource(rule, confirmedAt, official);
        const direct = source === 'official';
        const proven = kind => !official?.reviews || official.reviews.some(r => r.key === rule.key &&
            r.slug === rule.event && r.kind === kind && r.status === 'Live');
        let p = out[roster].find(p => rosterKey(p) === rule.key);
        const patch = out[preview].find(a => rosterKey(a) === rule.key);
        if (patch) {
            patch.released = false;
            if (rule.move) {
                patch.super_max_released = false;
                if (patch.temp_cm) patch.temp_cm = patch.temp_cm.filter(name => name !== rule.move);
            }
        }
        // Mega Froslass may still exist only as a complete announced record.
        const fromPatch = !p && direct && rule.key === '478/Mega' && patch?.fm?.length && patch.cm?.length;
        if (fromPatch) p = structuredClone(patch);
        if (!p) {
            if (rule.move) out[charged] = out[charged].filter(m => m.name !== rule.move);
            continue;
        }
        const key = formKey(p), entries = gm.pokemon.get(key);
        delete p._officialRelease;
        let available = source && (direct || p.released) && matchesForm(p, entries);
        if (rule.move) {
            const assignment = reviewed.find(r => formKey(r) === key && r.move === rule.move && !r.hypothesis);
            const parent = out[charged].find(m => m.name === assignment?.baseMove && m.type === assignment?.type);
            const effect = gm.moves.get(parent?.id)?.vfxName;
            const special = gm.specials.get(key);
            const formOnly = available && direct && rule.key === '478/Mega' && proven('form');
            available = available && (!direct || rule.key !== '478/Mega' || formOnly) &&
                proven('mega') && effect && special?.vfxName === effect &&
                gameType(special.pokemonType) === assignment.type &&
                entries.every(e => e.special === special.movementId);
            if (available && direct) {
                if (!out[charged].some(m => m.name === rule.move)) {
                    // Synthetic display IDs are outside both native and forecast ranges.
                    const move = {id:2000000 + p.id, name:rule.move, mega_temp:true, power:1, energy_delta:-1};
                    copyMove(move, special, false);
                    out[charged].push(move);
                }
                p.temp_cm = [...new Set([...(p.temp_cm || []), rule.move])];
                p.super_max_released = true;
            }
            available = available && p.temp_cm?.includes(rule.move) && p.super_max_released !== false &&
                out[charged].some(m => m.name === rule.move && m.mega_temp && m.type === assignment.type);
            if (!available) {
                if (p.temp_cm) p.temp_cm = p.temp_cm.filter(name => name !== rule.move);
                out[charged] = out[charged].filter(m => m.name !== rule.move);
                if (p.super_max_released || [8,9].includes(p.raid_tier)) p.super_max_released = false;
                // Glalie was already available in ordinary Mega raids.
                if (rule.key === '362/Mega') {
                    p.raid_tier = 4;
                    continue;
                }
                available = formOnly;
            } else p.super_max_released = true;
        }
        if (!available) p.released = false;
        else {
            if (direct) {
                p.released = true;
                p._officialRelease = rule.event;
                if (fromPatch) {
                    const index = out[roster].findIndex(x => x.id > p.id);
                    out[roster].splice(index < 0 ? out[roster].length : index, 0, p);
                }
                // A Super Max unlock alone does not grant a Super Mega raid.
                if ((p.id === 478 || p.id === 772) && proven('raid') && (p.id !== 478 || proven('mega'))) {
                    p.raid_tier = p.id === 478 ? 8 : 5;
                    p.raid_released = true;
                } else if (p.id === 362) p.raid_tier = 4;
                else p.raid_released = false;
            }
            out[preview] = out[preview].filter(a => rosterKey(a) !== rule.key);
        }
    }
}

// Discover regular PvE records without treating event modifiers, a future
// learnset, or an announcement patch as evidence of a live move.
function stageMoves(out, gm, previous, confirmedAt, matched, conflicts, official) {
    const rules = new Map(plan.moves.map(m => [m.id, m]));
    const known = new Map();
    for (const file of [fast, charged]) for (const m of out[file]) known.set(m.id, m);
    const prior = new Map([fast, charged].flatMap(file =>
        (previous?.[file] || []).map(m => [m.id, m])));
    const monitored = id => rules.has(id) || prior.get(id)?._unreleased || prior.get(id)?._verified ||
        (previous && !prior.has(id));
    for (const [id, m] of known) {
        if (!m.mega_temp && monitored(id) && !matched.has(id))
            throw new Error('No Game Master match for new move ' + m.name);
    }
    for (const [id, g] of gm.moves) {
        const rule = rules.get(id);
        let m = known.get(id);
        if (!m) {
            if (!/^[A-Z0-9]+(?:_[A-Z0-9]+)*$/.test(g.code) || !id || !g.energyDelta) continue;
            const isFast = g.code.endsWith('_FAST');
            const name = rule?.name || g.code.replace(/_FAST$/, '').split('_')
                .map(word => word[0] + word.slice(1).toLowerCase()).join(' ');
            m = {id, name, power:1, energy_delta:isFast ? 1 : -1, _unreleased:true};
            copyMove(m, g, isFast);
            out[isFast ? fast : charged].push(m);
            known.set(id, m);
        }
        if (!m._unreleased && !monitored(id)) continue;
        if (rule) {
            if (m.name !== rule.name || normalize(g.code) !== normalize(rule.name) ||
                m.type !== rule.type || m.energy_delta >= 0 || m.mega_temp)
                throw new Error('Mismatched planned move ' + id);
            if (m.power > rule.power) {
                m.power = rule.power;
                conflicts.push({key:m.name, reason:'Higher move power held for permanent review'});
            }
        }
        const field = m.energy_delta > 0 ? 'fm' : 'cm';
        const fields = [field, 'elite_' + field, field + '_add', 'temp_' + field];
        const source = rule && releaseSource(rule, confirmedAt, official);
        const owner = source === 'official' && out[roster].find(p => rosterKey(p) === rule.previewFor);
        if (owner?.released && matchesForm(owner, gm.pokemon.get(formKey(owner)))) {
            if (!owner.cm?.includes(m.name) && !owner.elite_cm?.includes(m.name))
                owner[rule.previewField] = [...(owner[rule.previewField] || []), m.name];
            delete m._unreleased;
            matched.add(id);
        }
        let live = false;
        for (const p of [...out[roster], ...out[preview]]) {
            if (!fields.some(f => p[f]?.includes(m.name))) continue;
            const entries = gm.pokemon.get(formKey(p));
            const assigned = rule ? source && rosterKey(p) === rule.previewFor && (source !== 'official' || matchesForm(p, entries)) :
                (!official || prior.get(id)?._verified) &&
                entries?.every(e => e.raw[field === 'fm' ? 'quickMoves' : 'cinematicMoves']?.includes(g.movementId));
            if (!m._unreleased && matched.has(id) && p.released && out[roster].includes(p) &&
                entries?.every(e => normalize(e.name) === normalize(p.name.replace(/^(Mega|Primal) /, '').replace(/ [XYZ]$/, ''))) &&
                assigned && (p[field]?.includes(m.name) || p['elite_' + field]?.includes(m.name))) {
                live = true;
                continue;
            }
            for (const f of fields) if (p[f]) p[f] = p[f].filter(name => name !== m.name);
        }
        if (live) m._verified = true;
        else {
            m._unreleased = true;
            delete m._verified;
            if (rule) Object.assign(m, {previewFor:rule.previewFor, previewField:rule.previewField});
        }
    }
}

export function mapGameMaster(records, data, rules, previous, confirmedAt = 0, official) {
    validate(data);
    const gm = index(records);
    const out = structuredClone(data);
    const coverage = {normal:0, transformed:0, other:0, moves:0, plus:0, learnsets:0};
    const conflicts = [];
    const old = new Map((previous?.[roster] || []).map(p => [formKey(p), p]));
    const oldMoves = new Map((previous?.[charged] || []).map(m => [m.name, m]));
    const reviewed = [...rules['plus-move-projections.json'].assignments];
    const reviews = official?.reviews || [];
    prepareDebuts(out, previous, reviews);
    gateForms(out, gm, reviewed, confirmedAt, official);
    const learnsets = new Map((rules['audit-overrides.json'].permanentLearnsets || []).map(p => [formKey(p), p]));
    const byName = new Map(), specialMoves = new Map(), ceilings = new Map();
    const allIds = new Set(), matched = new Set();
    for (const file of [fast, charged]) for (const m of out[file]) {
        if (m.mega_temp) {
            specialMoves.set(m.name, m);
            const prior = oldMoves.get(m.name);
            const fallback = prior?.mega_temp && prior.type === m.type ? prior.power : m.power;
            const candidates = reviewed.filter(r => r.move === m.name && r.type === m.type && !r.hypothesis);
            ceilings.set(m.name, candidates.length === 1 ? candidates[0].publishedPower ?? fallback : fallback);
            continue;
        }
        if (m._unreleased) continue;
        allIds.add(m.id);
        const g = gm.moves.get(m.id);
        const name = m.name.startsWith('Hidden Power ') ? 'Hidden Power' : m.name.replace(/^Vise Grip$/, 'Vice Grip');
        if (!g || normalize(g.code.replace(/_FAST$/, '')) !== normalize(name)) {
            conflicts.push({key:m.name, reason:'No matching PvE move identity'});
            continue;
        }
        copyMove(m, g, file === fast);
        byName.set((file === fast ? 'fm/' : 'cm/') + m.name, g.movementId);
        matched.add(m.id);
    }
    for (const file of [fast, charged]) out[file] = out[file].filter(m => !m._unreleased);
    const inputMatches = matched.size;
    stageMoves(out, gm, previous, confirmedAt, matched, conflicts, official);
    applyAttacks(out, previous, reviews, gm, copyMove, reviewed);
    for (const file of [fast,charged]) for (const m of out[file]) if (m._verified && !m._unreleased) matched.add(m.id);
    coverage.moves = matched.size;
    for (const file of [fast, charged]) for (const m of out[file])
        if (m._unreleased) byName.delete((file === fast ? 'fm/' : 'cm/') + m.name);

    let released = 0, found = 0, expectedPlus = 0;
    const assigned = new Set();
    for (const m of out[charged]) if (m.mega_temp && !specialMoves.has(m.name)) {
        specialMoves.set(m.name,m);
        ceilings.set(m.name,m.power);
    }
    for (const p of out[roster]) {
        if (!p.released) continue;
        released++;
        const key = formKey(p), entries = gm.pokemon.get(key);
        const species = p.name.replace(/^(Mega|Primal) /, '').replace(/ [XYZ]$/, '');
        if (!entries || !entries.every(e => normalize(e.name) === normalize(species))) {
            conflicts.push({key, field:'stats', reason:'No matching Game Master form'});
            continue;
        }
        found++;
        const variants = entries.map(e => {
            const stats = statKeys.map(k => e.stats?.[k]);
            if (!stats.every(n => Number.isSafeInteger(n) && n > 0 && n < 2000))
                throw new Error('Invalid Game Master stats for ' + key);
            const types = [gameType(e.primary)];
            if (e.secondary) types.push(gameType(e.secondary));
            return {stats, types};
        });
        if (new Set(variants.map(v => JSON.stringify(v))).size !== 1) {
            const prior = old.get(key);
            if (prior?.released && prior.name === p.name) {
                p.stats = structuredClone(prior.stats);
                p.types = [...prior.types];
            }
            conflicts.push({key, field:'stats', reason:'Conflicting Game Master stats or types'});
            continue;
        }
        const first = variants[0];
        p.stats = {...p.stats};
        statKeys.forEach((k,i) => p.stats[k] = first.stats[i]);
        p.types = first.types;
        coverage[entries[0].mode ? 'transformed' : p.form === 'Normal' ? 'normal' : 'other']++;
        coverage.learnsets += addReviewedMoves(p, entries, learnsets.get(key), byName);

        for (const name of p.temp_cm || []) {
            const m = specialMoves.get(name);
            const g = gm.specials.get(key);
            const rule = reviewed.find(r => formKey(r) === key && r.move === name && !r.hypothesis);
            if (m && rule) expectedPlus++;
            const parent = out[charged].find(x => x.name === rule?.baseMove && x.type === rule?.type);
            const parentEffect = gm.moves.get(parent?.id)?.vfxName;
            if (!m || !g || !rule || m.type !== rule.type || gameType(g.pokemonType) !== rule.type
                || !entries.every(e => e.special === g.movementId) || !parentEffect || g.vfxName !== parentEffect) {
                conflicts.push({key, reason:'Unverified Mega move assignment'});
                continue;
            }
            if (assigned.has(name)) throw new Error('Ambiguous Mega move ' + name);
            assigned.add(name);
            copyMove(m, g, false);
            coverage.plus++;
        }
    }
    // Even when a mapping is missing, an unreviewed power increase is not
    // evidence for a permanent change to a previously served +move.
    for (const [name, m] of specialMoves) {
        const limit = ceilings.get(name);
        if (m.power > limit) {
            m.power = limit;
            conflicts.push({key:name, reason:'Higher Mega move power held for permanent review'});
        }
    }
    if (!released || !allIds.size || inputMatches < .98 * allIds.size
        || found < .98 * released || coverage.plus < .98 * expectedPlus
        || (specialMoves.size && !gm.specials.size))
        throw new Error('Incomplete Game Master coverage');
    // Preserve a completed debut on later news outages. A partial match
    // stays under observation until all scheduled assignments are present.
    for (const [slug, evidence] of Object.entries(official?.releases || {})) {
        const forms = plan.forms.filter(r => r.event === slug);
        const moves = plan.moves.filter(r => r.event === slug);
        if (evidence.status === 'matched' && (forms.length || moves.length)
            && official.reviews?.filter(r => r.slug === slug).every(r => r.status === 'Live')
            && forms.every(r => out[roster].some(p => rosterKey(p) === r.key && p._officialRelease === slug))
            && moves.every(r => out[charged].some(m => m.id === r.id && m._verified)))
            evidence.status = 'confirmed';
    }
    return {data:out, coverage, conflicts};
}
