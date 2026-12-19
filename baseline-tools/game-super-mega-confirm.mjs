// The announcement supplies raid history. A level-4 definition or feed tier
// alone cannot establish an appearance, even when its special move is known.
import {feeds} from './freshness-model.mjs';
import {indexGameMaster} from './game-master-map.mjs';

const [roster, preview] = feeds;
const normalize = name => name.toUpperCase().replace(/[^A-Z0-9]/g, '');
const stats = ['baseAttack', 'baseDefense', 'baseStamina'];

function supported(p, gm) {
    const key = p.id + '/' + p.form.toUpperCase();
    const entries = gm.pokemon.get(key);
    const move = gm.specials.get(key);
    if (!entries?.length || !move || !(move.power > 0 && move.durationMs > 0 && move.energyDelta < 0)) return false;
    const mode = p.form === 'Mega' ? (/ X$/.test(p.name) ? 'MEGA_X' : 'MEGA') : 'MEGA_' + p.form.at(-1);
    const species = normalize(p.name.replace(/^Mega /, '').replace(/ [XYZ]$/, ''));
    // Check the exact transformation, including X/Y/Z, across all aliases.
    // This identity check is independent of the site's reviewed +move powers.
    return entries.every(e => e.mode === mode && normalize(e.name) === species &&
        e.special === move.movementId && e.special.startsWith('TEMP_EVOLUTION_' + mode + '_V') &&
        e.special.endsWith('_POKEMON_' + e.name) &&
        stats.every(k => e.stats?.[k] > 0 && e.stats[k] === p.stats?.[k]) &&
        e.primary === 'POKEMON_TYPE_' + p.types?.[0]?.toUpperCase() &&
        (e.secondary ?? null) === (p.types?.[1] ? 'POKEMON_TYPE_' + p.types[1].toUpperCase() : null));
}

export function confirmSuperMegaRaids(mapped, records, official, confirmedAt) {
    for (const file of [roster, preview]) for (const p of mapped.data[file])
        delete p._verifiedSuperMegaRaid;
    if (official?.complete === false) return mapped;
    const events = official?.superMegaRaids || [];
    let gm;
    for (const event of events) {
        if (event.status !== 'matched') continue;
        const {id, form, tier, slug, sources} = event;
        const key = id + '/' + form;
        const hold = reason => mapped.conflicts.push({key, field:'superMegaRaid', reason});
        const since = Date.parse(event.since);
        if (since > official.now) continue;
        if (official.reviews && !official.reviews.some(r => r.kind === 'raid' && r.slug === slug &&
                r.key === key && r.raidTier === tier && r.status === 'Live')) {
            hold('Waiting for independent post-start raid confirmation');
            continue;
        }
        // An applied announcement or a previous snapshot is not raw roster evidence.
        if (official.roster && !official.roster.some(p => p.id === id && p.form === form &&
                p.name === event.name && p.released && p.raid_tier === tier &&
                p.raid_released !== false && p.super_max_released !== false)) {
            hold('Waiting for a matching released raid in the source roster');
            continue;
        }
        if (!Number.isFinite(since) || ![official.now, official.masterAt, confirmedAt].every(t =>
                Number.isFinite(t) && t >= since && t <= official.now)) {
            hold('Waiting for post-event Game Master and roster revisions');
            continue;
        }
        if (event.key !== key || !Number.isSafeInteger(id) || id <= 0 || !/^Mega[YZ]?$/.test(form) || ![8,9].includes(tier)
                || typeof slug !== 'string' || !/^[a-z0-9_-]{1,128}$/.test(slug) || !Array.isArray(sources)
                || !sources.includes('https://www.pokemongo.com/en/news/' + slug)
                || events.some(other => other !== event && other.id === id && other.form === form &&
                    (other.status === 'held' || (other.status === 'matched' && other.tier !== tier)))) {
            hold('Missing or conflicting Super Mega raid evidence');
            continue;
        }
        const rows = mapped.data[roster].filter(p => p.id === id && p.form === form);
        const p = rows[0];
        if (rows.length !== 1 || p.name !== event.name || p.released !== true || p.raid_released === false
                || p.raid_tier !== tier || p.super_max_released === false) {
            hold('No unique released roster match for Super Mega raid');
            continue;
        }
        gm ??= indexGameMaster(records);
        if (!supported(p, gm)) {
            hold('Game Master does not uniquely support the Super Mega form and special move');
            continue;
        }
        event.status = 'confirmed';
    }
    return mapped;
}
