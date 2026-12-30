import {legacyDugtrio} from './game-master-forms.mjs';

// Only PvE templates. Combat (PvP), level multipliers and event modifiers are separate records.
const moveFields = {power: 'power', duration: 'durationMs', energy_delta: 'energyDelta',
    damage_window_start: 'damageWindowStartMs', damage_window_end: 'damageWindowEndMs'};
const forms = {MEGA: 'Mega', MEGA_X: 'Mega', MEGA_Y: 'MegaY', MEGA_Z: 'MegaZ', PRIMAL: 'Mega', ULTRA: 'Ultra'};
const types = (...values) => values.filter(Boolean).map(v => v.replace(/^POKEMON_TYPE_/, '')).sort().join('/');
const stats = s => [s?.baseAttack, s?.baseDefense, s?.baseStamina].join('/');
const label = s => s.toLowerCase().split('_').map(word => word[0]?.toUpperCase() + word.slice(1)).join(' ');

function indexMaster(records) {
    if (!Array.isArray(records)) throw new Error('Expected a Game Master template list');
    const legacy = legacyDugtrio(records);
    const moves = new Map(), specials = new Map(), pokemon = new Map();
    for (const {data} of records) {
        const id = data?.templateId || '';
        const move = data?.moveSettings;
        const ordinary = /^V(\d+)_MOVE_/.exec(id);
        const special = /^VM_MOVE_TEMP_EVOLUTION_(MEGA(?:_[XYZ])?|PRIMAL|ULTRA)_V(\d+)_POKEMON_(.+)$/.exec(id);
        if (ordinary || special) {
            const map = ordinary ? moves : specials;
            const key = ordinary ? +ordinary[1] : +special[2] + '/' + forms[special[1]];
            if (!move?.pokemonType || !Number.isFinite(move.durationMs) || !move.movementId || map.has(key)
                || (special && !(move.power > 0))) throw new Error('Invalid or duplicate PvE template ' + id);
            map.set(key, {...move, template: id});
        }
        const match = /^V(\d+)_POKEMON_(.+)$/.exec(id);
        const p = data?.pokemonSettings;
        if (!match || !p?.stats) continue;
        const dex = +match[1];
        // A species template and an explicit NORMAL template occasionally disagree.
        // Prefer the concrete form and surface both values for human review.
        if (data !== legacy && (match[2] === p.pokemonId || match[2] === p.pokemonId + '_NORMAL')) {
            const key = dex + '/Normal';
            const item = {stats: p.stats, types: types(p.type, p.type2)};
            const old = pokemon.get(key);
            const selected = match[2] === p.pokemonId || !old ? (old || item) : item;
            if (old && stats(old.stats) !== stats(item.stats))
                selected.alternate = stats(selected === old ? item.stats : old.stats);
            pokemon.set(key, selected);
        }
        for (const mega of p.tempEvoOverrides || []) {
            const form = forms[mega.tempEvoId?.replace(/^TEMP_EVOLUTION_/, '')];
            if (!form || !mega.stats) continue;
            pokemon.set(dex + '/' + form, {stats: mega.stats, types: types(mega.typeOverride1, mega.typeOverride2),
                name: label(p.pokemonId)});
        }
    }
    if (!moves.size || !specials.size || !pokemon.size) throw new Error('Missing Game Master PvE templates');
    return {moves, specials, pokemon};
}

export function verifyMaster(records, app) {
    const gm = indexMaster(records);
    const site = new Map();
    for (const move of app.moves.values()) {
        if (!move.mega_temp && !move.name.startsWith('Hidden Power ')) site.set(move.id, move);
    }
    // A partial download or schema change must never produce a clean comparison.
    if (gm.moves.size < site.size * .9 || gm.pokemon.size < app.counts.current.transformations)
        throw new Error('Incomplete Game Master coverage');
    const findings = [], pending = [], confirmed = [], powers = new Map();
    let regular = 0, mega = 0, matched = 0;
    const issue = (name, field, site, master) => findings.push({name, field, site, master});
    function compareMove(m, g, effective = m.power) {
        const type = types(g.pokemonType);
        if (m.type.toUpperCase() !== type) issue(m.name, 'Type', m.type, type);
        for (const [k, field] of Object.entries(moveFields)) {
            const value = k === 'power' ? effective : m[k] ?? 0;
            if (value !== (g[field] ?? 0)) issue(m.name, k, value, g[field] ?? 0);
        }
    }
    for (const [id, m] of site) {
        const g = gm.moves.get(id);
        if (!g) issue(m.name, 'PvE definition', id, 'Missing');
        else {
            compareMove(m, g);
            powers.set(m.name, g.power ?? 0);
            matched++;
        }
    }
    for (const [id, move] of gm.moves) {
        if (site.has(id)) continue;
        const name = label(move.template.replace(/^V\d+_MOVE_/, '').replace(/_FAST$/, ''));
        pending.push({id, move: name, power: move.power ?? 0});
        powers.set(name, move.power ?? 0);
    }

    for (const [key, record] of gm.pokemon) {
        const entry = app.forms.get(key);
        const current = entry?.source;
        if (!current?.released && key.endsWith('/Normal')) continue;
        const p = current || entry?.announced;
        if (!p) {
            if (record.name) pending.push({key, form: record.name});
            continue;
        }
        if (key.endsWith('/Normal')) regular++; else mega++;
        const name = p.name + ' (' + key + ')';
        const siteStats = stats(p.stats), gameStats = stats(record.stats);
        if (record.alternate) issue(name, 'Conflicting Game Master stats', siteStats, gameStats + ' or ' + record.alternate);
        else if (siteStats !== gameStats) issue(name, 'Attack/Defense/HP', siteStats, gameStats);
        if (record.types && types(...p.types.map(t => t.toUpperCase())) !== record.types)
            issue(name, 'Types', p.types.join('/'), record.types);
    }
    const assignments = app.local['plus-move-projections.json'].assignments;
    for (const [key, g] of gm.specials) {
        const entry = app.forms.get(key);
        const rule = assignments.find(r => r.id + '/' + r.form === key);
        const name = rule?.pokemon || entry?.source?.name || key;
        powers.set(key, g.power);
        const plus = entry?.current?.plus;
        const m = plus && app.moves.get('Charged · ' + plus.move);
        const evidence = {key, form: name, move: g.vfxName || g.movementId, power: g.power};
        if (!m) {
            if (rule?.move === null) evidence.reservedMoveId = rule.gameMoveId;
            pending.push({...evidence, forecast: entry?.preview?.plus?.power});
            continue;
        }
        const before = findings.length;
        compareMove(m, g, plus.power);
        const base = app.moves.get('Charged · ' + rule?.baseMove);
        const effect = gm.moves.get(base?.id)?.vfxName;
        if (effect && g.vfxName && effect !== g.vfxName) issue(name, '+move assignment', m.name, g.vfxName);
        if (before === findings.length) confirmed.push({...evidence, move: m.name, source: m.power});
    }
    for (const [key, {current}] of app.forms)
        if (current?.plus?.status === 'source' && !gm.specials.has(key))
            issue(key, 'Mega move', current.plus.move, 'Missing');
    const staged = [...site.values()].filter(m => m._unreleased)
        .map(({name, power, previewFor}) => ({name, power, previewFor}));
    return {matched, regular, mega, confirmed, findings, pending, staged, powers};
}
