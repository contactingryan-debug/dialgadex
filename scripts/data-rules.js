/* Shared data eligibility and corrections. GPL-3.0. No DOM dependencies. */

function PokemonDataKey(pokemon) {
    return `${pokemon.id}/${pokemon.form || 'Normal'}`;
}

/** Ultra means an Ultra transformation, not the Ultra Beast species class. */
function IsMegaPrimalUltraForm(pokemon) {
    return /^(Mega(?:Y|Z)?|Primal|Ultra)$/i.test(pokemon?.form || '')
        || /^(Mega |Primal |Ultra Necrozma$)/i.test(pokemon?.name || '');
}

/** Super Max can remain available after a form returns in ordinary Mega raids. */
function IsSuperMaxAvailable(pokemon) {
    return typeof pokemon?.super_max_released === 'boolean' ? pokemon.super_max_released
        : [8, 9].includes(pokemon?.raid_tier);
}

/** A usable form can debut through research before ever appearing as a raid boss. */
function IsRaidBossReleased(pokemon) {
    return !!pokemon?.released && pokemon.raid_tier > 0 && pokemon.raid_released !== false;
}

function GetAttackerLevelBoost(pokemon, includeUnreleased = false) {
    if (settings_supermega_level !== 4 || !pokemon) return 0;
    const currentBoost = IsSuperMaxAvailable(pokemon);
    const projectedBoost = includeUnreleased && IsMegaPrimalUltraForm(pokemon);
    return currentBoost || projectedBoost ? 2 : 0;
}

function UsesProjectedAttackerLevel(pokemon, includeUnreleased = false) {
    return !!GetAttackerLevelBoost(pokemon, includeUnreleased) && !IsSuperMaxAvailable(pokemon);
}

/** Accept a base level; explicit calculator levels are already effective levels. */
function GetAttackerLevel(pokemon, baseLevel, includeUnreleased = false) {
    const selected = pokemon && !pokemon.class && settings_xl_budget ? 50 : Number(baseLevel);
    return selected + GetAttackerLevelBoost(pokemon, includeUnreleased);
}

function PokemonAuditRuleMatches(rule, pokemon) {
    return rule.id === pokemon.id && (rule.form === pokemon.form || rule.forms?.includes(pokemon.form));
}

function PokemonAuditConditionMatches(value, expected) {
    if (expected === null) return value == null;
    if (typeof expected === 'object' && !Array.isArray(expected))
        return value != null && Object.entries(expected).every(([key, item]) => PokemonAuditConditionMatches(value[key], item));
    return value === expected;
}

// Only replace a reviewed, stale base value. The native calculator handles Mega levels.
function ApplyChargedMoveCorrections(source, manifest, assignments = []) {
    const moves = structuredClone(source);
    for (const rule of manifest.chargedMoveCorrections || []) {
        const move = moves.find(entry => PokemonAuditConditionMatches(entry, rule.when));
        if (!move) continue;
        move.power = rule.power;
        move._powerCorrection = rule.key;
    }
    // The live feed can include an event bonus in the base power itself. Hold
    // increases to a reviewed +move until its permanent value is confirmed.
    for (const move of moves) {
        if (!move.mega_temp || move._powerCorrection) continue;
        const matches = assignments.filter(rule => rule.move === move.name.replace(/ Plus$/, '+')
            && rule.type === move.type && !rule.hypothesis && rule.publishedPower > 0);
        if (matches.length !== 1 || move.power <= matches[0].publishedPower) continue;
        const rule = matches[0];
        move._basePowerReview = {
            key: 'published-power-' + rule.registryRow, power: rule.publishedPower,
            reason: `Using the reviewed raid base of ${rule.publishedPower}. The higher feed value (${move.power}) is pending permanent confirmation.`,
            sources: rule.sources || []
        };
        move.power = rule.publishedPower;
    }
    return moves;
}

function FindChargedMove(name, includeUnreleased = false) {
    return (typeof GetProjectedPlusMove === 'function' && GetProjectedPlusMove(name))
        || jb_cm.find(move => move.name === name)
        || (includeUnreleased && typeof jb_future_moves !== 'undefined'
            ? jb_future_moves.find(move => move.name === name && move.energy_delta < 0) : undefined);
}

function MarkPokemonMovePlaceholder(pokemon, previewOnly = false) {
    const charged = [...(pokemon.cm || []), ...(pokemon.elite_cm || [])];
    if ((!pokemon.released || previewOnly) && charged.length && charged.every(move => move === 'Struggle'))
        pokemon._movesPending = true;
    return pokemon;
}

/** Bring reviewed release records from the announced feed into current calculations. */
function ApplyPokemonReleaseReviews(pokemon, announced = [], manifest = {}) {
    for (const review of manifest.releaseReviews || []) {
        // Require verified raid history or an explicit local release override.
        if (review.raidStatus !== 'verified' && review.includeAsReleased !== true) continue;
        const patch = announced.find(entry => PokemonAuditRuleMatches(review, entry));
        if (!patch?.released) continue;
        const index = pokemon.findIndex(entry => PokemonAuditRuleMatches(review, entry));
        if (index >= 0 && pokemon[index].released) continue; // Prefer released main-feed data.
        const entry = MarkPokemonMovePlaceholder({...(index >= 0 ? pokemon[index] : {}),
            ...structuredClone(patch)}, true);
        entry._releaseReview = review.key || PokemonDataKey(entry);
        entry._auditCorrections = [...(entry._auditCorrections || []), {
            key: entry._releaseReview,
            fields: Object.keys(patch).filter(key => !['id', 'name', 'form', 'eff_date'].includes(key))
        }];
        if (index < 0) pokemon.push(entry);
        else pokemon[index] = entry;
    }
    return pokemon;
}

function VerifiedSuperMegaRaid(entry, manifest) {
    return manifest.superMegaRaids?.find(review => PokemonAuditRuleMatches(review, entry)
        && review.tier === entry.raid_tier && review.status === 'verified'
        && review.sources?.some(url => /^https:\/\//.test(url)));
}

// A feed promotion can mean only a level unlock. Keep unreleased projections
// and research-only raid debuts separate from the released boss roster.
function ReviewMegaRaidTier(entry, manifest) {
    if (!IsRaidBossReleased(entry) || !/^Mega(?:Y|Z)?$/.test(entry.form)
            || ![8, 9].includes(entry.raid_tier) || VerifiedSuperMegaRaid(entry, manifest)) return;
    const fields = ['raid_tier'];
    if (typeof entry.super_max_released !== 'boolean') {
        entry.super_max_released = IsSuperMaxAvailable(entry);
        fields.push('super_max_released');
    }
    entry.raid_tier = entry.raid_tier === 9 || entry.class === 'POKEMON_CLASS_LEGENDARY' ? 6 : 4;
    const key = 'unconfirmed-super-mega';
    if (!entry._auditCorrections?.some(change => change.key === key))
        entry._auditCorrections = [...(entry._auditCorrections || []), {key, fields}];
}

/** Apply narrow, documented corrections before preview patches, preserving raw source data. */
function ApplyPokemonAuditOverrides(pokemon, manifest = {}) {
    for (const entry of pokemon) {
        MarkPokemonMovePlaceholder(entry);
        for (const rule of manifest.corrections || []) {
            if (!PokemonAuditRuleMatches(rule, entry)) continue;
            if (rule.when && !PokemonAuditConditionMatches(entry, rule.when)) continue;
            const applied = [];
            for (const [key, value] of Object.entries(rule.values || {})) {
                if (JSON.stringify(entry[key]) !== JSON.stringify(value)) {
                    entry[key] = structuredClone(value);
                    applied.push(key);
                }
            }
            if (applied.length) entry._auditCorrections = [...(entry._auditCorrections || []), {key: rule.key, fields: applied}];
        }
        ReviewMegaRaidTier(entry, manifest);
        for (const rule of manifest.restrictions || []) {
            if (PokemonAuditRuleMatches(rule, entry)) {
                entry._raidRestriction = rule.reason;
                entry._raidRestrictionCode = rule.code || 'raid-restricted';
            }
        }
    }
    return pokemon;
}

/** Zero-power fast moves can be genuine learnsets. Only incomplete data is excluded. */
function GetPokemonDataQuality(pokemon) {
    if (!pokemon) return {usable: false, code: 'missing-record'};
    if (!['baseAttack', 'baseDefense', 'baseStamina'].every(key =>
            Number.isFinite(pokemon.stats?.[key]) && pokemon.stats[key] > 0))
        return {usable: false, code: 'missing-stats'};
    const fast = [...(pokemon.fm || []), ...(pokemon.elite_fm || []), ...(pokemon.fm_add || [])]
        .filter(move => !(pokemon.fm_rem || []).includes(move));
    const charged = [...(pokemon.cm || []), ...(pokemon.elite_cm || []), ...(pokemon.cm_add || []), ...(pokemon.temp_cm || [])]
        .filter(move => !(pokemon.cm_rem || []).includes(move));
    if ((!pokemon.released || pokemon._movesPending) && charged.length && charged.every(move => move === 'Struggle'))
        return {usable: false, code: 'placeholder-moves'};
    if (!fast.some(name => jb_fm.some(move => move.name === name && Number.isFinite(move.duration) && move.duration > 0))
            || !charged.some(name => jb_cm.some(move => move.name === name && Number.isFinite(move.duration) && move.duration > 0)))
        return {usable: false, code: 'missing-moves'};
    return {usable: true, code: 'usable'};
}

function IsPokemonCalculationEligible(pokemon, includeUnreleased = false) {
    return !!pokemon && !pokemon._raidRestriction && (includeUnreleased || !!pokemon.released)
        && GetPokemonDataQuality(pokemon).usable;
}
