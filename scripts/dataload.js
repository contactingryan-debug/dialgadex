const JB_URL = "https://raw.githubusercontent.com/mgrann03/pokemon-resources/main/";
const CDN_URL = "https://pokemon-resources.mgrann03.workers.dev/";
const POGO_PNGS_PATH = "graphics/pogo-256/"
const SHINY_POGO_PNGS_PATH = "graphics/pogo-shiny-256/"
const ICONS_URL = CDN_URL + "graphics/pokemonicons-sheet.png";

const LOADING_MAX_VAL = 5; // four local files plus one complete battle dataset
let loading_val = 0; // number of files loaded so far

// jb json objects
let jb_names, jb_pkm, jb_max_id, jb_fm, jb_cm, jb_spec, jb_unpatch;
let jb_source_pkm, jb_source_spec, jb_source_cm, jb_audit_manifest, jb_plus_predictions;
let jb_catch_profiles;
let jb_future_moves = [];
const CATCH_XL_URL = 'data/catch-xl-profiles.json?v=ebb12b28669b';
const PLUS_PREDICTIONS_URL = 'data/plus-move-projections.json?v=9608d29d3c9b';
const AUDIT_MANIFEST_URL = 'data/audit-overrides.json?v=167a805640b0';

// The refresh job publishes one complete, checked battle dataset beside both boards.
const RAID_SNAPSHOT_ROOT = 'https://raw.githubusercontent.com/contactingryan-debug/dialgadex/leaderboard-data/';
const GAME_DATA_URL = RAID_SNAPSHOT_ROOT + 'game-data.json.gz';
// A first visit during an outage must not ingest a prerelease roster.
const FALLBACK_REVISION = 'b9614b928c2e4f0942fc1932c840595ace151109';
const BATTLE_FILES = ['pogo_pkm.min.json', 'pogo_pkm_manual_announced.json', 'pogo_fm.json', 'pogo_cm.json'];
let jb_data_origin = null;

// Earliest announced windows are lower bounds. Only the importer can
// verify official news and Game Master identities. Never use a browser clock.
function BattleReleasePlan() {
    // https://www.pokemongo.com/en/news/type-null-and-silvally
    // https://pokemongo.com/gotour/kaohsiung — 09:00 GMT+8
    const tour = '2027-02-19T01:00:00Z';
    const types = 'Normal Fighting Flying Poison Ground Rock Bug Ghost Steel Fire Water Grass Electric Psychic Ice Dragon Dark Fairy'.split(' ');
    const moves = types.map((type, index) => ({
        id: 597 + index, name: 'Multi-Attack ' + type, type, power: 125, duration: 3000,
        damage_window_start: 1600, damage_window_end: 2000, energy_delta: -33,
        previewFor: '773/' + type, previewField: 'cm', event: 'type-null-and-silvally', since: tour
    }));
    // https://www.pokemongo.com/en/news/communityday-january-2027-charcadet
    const communityDay = '2027-01-16T00:00:00Z';
    moves.push(
        {id: 617, name: 'Armor Cannon', type: 'Fire', power: 160, duration: 1500,
            damage_window_start: 1500, damage_window_end: 1500, energy_delta: -100,
            previewFor: '936/Normal', previewField: 'elite_cm', event: 'communityday-january-2027-charcadet', since: communityDay},
        {id: 618, name: 'Bitter Blade', type: 'Fire', power: 75, duration: 2000,
            damage_window_start: 1800, damage_window_end: 2400, energy_delta: -33,
            previewFor: '937/Normal', previewField: 'elite_cm', event: 'communityday-january-2027-charcadet', since: communityDay});
    const forms = [
        // https://www.pokemongo.com/en/news/winter-holiday-2026
        {key: '362/Mega', event: 'winter-holiday-2026', since: '2026-12-21T20:00:00Z', move: 'Ice Beam+', power: 170},
        // https://www.pokemongo.com/en/news/froslass-super-mega-raid-day-2027
        {key: '478/Mega', event: 'froslass-super-mega-raid-day-2027', since: '2027-01-09T00:00:00Z', move: 'Weather Ball+', power: 125},
        // https://www.pokemongo.com/en/news/gone-fishing-2027
        {key: '746/Solo', event: 'gone-fishing-2027', since: '2027-01-18T20:00:00Z'},
        {key: '746/Normal', since: null}, // alias for Solo
        {key: '746/School', since: null}, // Trainer Battle transformation
        {key: '772/Normal', event: 'type-null-and-silvally', since: tour},
        ...types.map(type => ({key: '773/' + type, event: 'type-null-and-silvally', since: tour}))
    ];
    return {moves, forms};
}

// With no verified bundle, keep the reviewed previews available even if
// upstream has already populated a future learnset or changed a display name.
function StageFallbackReleases(roster, announced, charged) {
    const {moves, forms} = BattleReleasePlan();
    const normalize = name => name.toLowerCase().replace(/[^a-z0-9+]/g, '');
    const held = new Set(moves.map(m => normalize(m.name)));
    for (const gate of forms) if (gate.move) {
        held.add(normalize(gate.move));
        held.add(normalize(gate.move.replace(/\+$/, ' Plus')));
    }
    const ids = new Set(moves.map(m => m.id));
    const retained = charged.filter(m => {
        if (!ids.has(m.id) && !held.has(normalize(m.name))) return true;
        held.add(normalize(m.name));
        return false;
    });
    // A backup feed cannot confirm a new seasonal debut. Keep the current
    // season's known preview safe even on a first visit during an outage.
    let pending = new Set(['780/Mega']); // Daydream Destinations
    try {
        const saved = JSON.parse(localStorage.getItem('pending-season-raids'));
        if (Array.isArray(saved) && saved.every(key => /^\d+\/Mega[YZ]?$/.test(key)))
            pending = new Set(saved);
    } catch { /* Storage is optional. */ }
    for (const p of [...roster, ...announced]) {
        if (pending.has(p.id + '/' + p.form)) p.released = false;
        const gate = forms.find(f => f.key === p.id + '/' + p.form);
        if (gate && gate.key !== '362/Mega') p.released = false;
        if (gate?.move) {
            p.super_max_released = false;
            if (gate.key === '362/Mega') p.raid_tier = 4;
        }
        for (const field of ['cm', 'elite_cm', 'temp_cm', 'cm_add']) {
            if (p[field]) p[field] = p[field].filter(name => !held.has(normalize(name)));
        }
    }
    // The pinned backup predates the verified Dec 22 unlock. Supply the
    // reviewed raid definition only to the existing regular Mega boss.
    // https://github.com/pvpoke/pvpoke/commit/0af1aa7832c1ac5b26343037ade2a4fbe7194fbb
    const glalie = roster.find(p => p.id === 362 && p.form === 'Mega' && p.name === 'Mega Glalie');
    if (glalie?.released && retained.some(m => m.id === 39 && m.name === 'Ice Beam' && m.type === 'Ice') &&
            !retained.some(m => m.id === 2000362)) {
        glalie.super_max_released = true;
        glalie.temp_cm = ['Ice Beam+'];
        retained.push({id:2000362, name:'Ice Beam+', type:'Ice', mega_temp:true, power:170, energy_delta:-100,
            duration:3500, damage_window_start:1500, damage_window_end:3000});
    }
    return retained.concat(moves.map(m => ({...m, _unreleased: true})));
}

// Only verified battle snapshots carry automatic reviews. Never interpret a
// marker from a roster record, announcement patch or fallback as raid evidence.
function ValidRaidAnnouncement(event) {
    return Number.isSafeInteger(event?.id) && event.id > 0 && /^Mega[YZ]?$/.test(event.form)
        && event.key === event.id + '/' + event.form && typeof event.name === 'string'
        && [8,9].includes(event.tier) && ['matched','confirmed','held'].includes(event.status)
        && typeof event.priorRaid === 'boolean' && Number.isFinite(Date.parse(event.since))
        && typeof event.slug === 'string' && /^[a-z0-9_-]{1,128}$/.test(event.slug)
        && Array.isArray(event.sources) && event.sources.length === 1
        && event.sources[0] === 'https://www.pokemongo.com/en/news/' + event.slug;
}

function ValidSeasonRaid(event) {
    return Number.isSafeInteger(event?.id) && event.id > 0 && /^Mega[YZ]?$/.test(event.form)
        && event.key === event.id + '/' + event.form && typeof event.name === 'string'
        && event.status === 'announced' && typeof event.priorAttacker === 'boolean'
        && typeof event.slug === 'string' && /^[a-z0-9][a-z0-9-]{0,127}$/.test(event.slug)
        && Array.isArray(event.sources) && event.sources.length === 1
        && event.sources[0] === 'https://www.pokemongo.com/en/seasons/' + event.slug;
}

function ValidReleaseReview(row) {
    if (!['form','raid','move','mega'].includes(row?.kind) ||
            !['Live','Needs review','Scheduled','Announced','Discovered'].includes(row.status)) return false;
    if (row.status === 'Discovered') return row.kind === 'move' && Number.isSafeInteger(row.moveId);
    if (typeof row.slug !== 'string' || !/^[a-z0-9_-]{1,128}$/.test(row.slug) ||
            (row.field && !['fm','cm','elite_fm','elite_cm'].includes(row.field))) return false;
    if (row.status === 'Needs review' && !row.awaitingProof) return true;
    if (typeof row.key !== 'string' || !/^\d+\/[A-Za-z0-9_]+$/.test(row.key) ||
            typeof row.name !== 'string' || !row.name || !Number.isFinite(Date.parse(row.since))) return false;
    if (row.kind === 'raid' && ![1,3,4,5,6,8,9].includes(row.raidTier)) return false;
    if (row.kind === 'move' || row.kind === 'mega') {
        if (!Number.isSafeInteger(row.power) || row.power <= 0 ||
                typeof row.move !== 'string' || !/^[\p{L}\d ':\-]+\+?$/u.test(row.move)) return false;
    }
    if (row.status !== 'Live') return true;
    if (!(Date.parse(row.observedAt) >= Date.parse(row.since))) return false;
    if (row.evidence === 'Pokémon GO')
        return /^https:\/\/www\.pokemongo\.com\/en\/news\/[a-z0-9_-]{1,128}$/.test(row.source)
            && !row.source.endsWith('/' + row.slug) && Date.parse(row.observedAt) > Date.parse(row.since);
    if (row.evidence === 'PvPoke') {
        if (!/^https:\/\/github\.com\/pvpoke\/pvpoke\/commit\/[a-f0-9]{40}$/.test(row.source)) return false;
        if (row.kind === 'form') return !row.move;
        return row.kind === 'mega' && /^\d+\/Mega[YZ]?$/.test(row.key) &&
            row.move.endsWith('+') && typeof row.type === 'string' && !!row.type &&
            [row.move.slice(0,-1), row.move.slice(0,-1) + ' ' + row.type].includes(row.baseMove);
    }
    return row.evidence === 'DialgaDex' &&
        /^https:\/\/github\.com\/mgrann03\/pokemon-resources\/blob\/[a-f0-9]{40}\/pogo_pkm\.min\.json$/.test(row.source);
}

function ValidGameSnapshot(payload) {
    const {master, resources, data, coverage, conflicts} = payload;
    const pinned = (ref, repo) => ref?.repository === repo && /^[0-9a-f]{40}$/.test(ref.revision)
        && typeof ref.committedAt === 'string' && Number.isFinite(Date.parse(ref.committedAt));
    const minimum = {normal:800, transformed:50, other:300, moves:300, plus:15};
    if (payload.schema !== 1 || !pinned(master, 'alexelgt/game_masters')
            || !pinned(resources, 'mgrann03/pokemon-resources') || !data
            || !BATTLE_FILES.every(file => Array.isArray(data[file]))
            || !Object.keys(minimum).every(k => Number.isSafeInteger(coverage?.[k]) && coverage[k] >= minimum[k])
            || !Array.isArray(conflicts) || !conflicts.every(c => typeof c?.key === 'string' && typeof c.reason === 'string'))
        return false;
    if (payload.seasonRaids !== undefined && (!Array.isArray(payload.seasonRaids)
            || !payload.seasonRaids.every(ValidSeasonRaid))) return false;
    if (payload.releaseReviews !== undefined && (!Array.isArray(payload.releaseReviews)
            || !payload.releaseReviews.every(ValidReleaseReview))) return false;
    if (payload.superMegaRaids !== undefined && (!Array.isArray(payload.superMegaRaids)
            || !payload.superMegaRaids.every(ValidRaidAnnouncement))) return false;
    const [roster, preview, fast, charged] = BATTLE_FILES.map(file => data[file]);
    const validId = entry => Number.isSafeInteger(entry.id) && entry.id > 0 && typeof entry.name === 'string' && entry.name.trim();
    const validForm = p => validId(p) && typeof p.form === 'string' && p.form.trim();
    const validMove = m => validId(m) && typeof m.type === 'string' &&
        [m.power, m.duration, m.energy_delta].every(Number.isFinite) && m.power >= 0 && m.duration > 0;
    return roster.length >= 1000 && fast.length >= 80 && charged.length >= 200
        && fast.some(move => move.name === 'Hidden Power')
        && roster.every(p => validForm(p) && p.id <= roster.at(-1).id && typeof p.released === 'boolean')
        && preview.every(validForm) && fast.every(validMove) && charged.every(validMove);
}

// Retry transport failures once using GitHub's other public representation
// of the same file. A missing file or failed validation must still fall back.
async function FetchRaidFile(url, timeout, {priority = 'auto', fullRef = false} = {}) {
    const api = 'https://api.github.com/repos/contactingryan-debug/dialgadex/contents/' +
        url.slice(RAID_SNAPSHOT_ROOT.length) + '?ref=leaderboard-data';
    const sources = fullRef ? [url.replace('/leaderboard-data/', '/refs/heads/leaderboard-data/')] : [url, api];
    for (const source of sources) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), source === api ? 2000 : timeout);
        try {
            const response = await fetch(source, {
                signal:controller.signal, priority, cache:'no-cache', credentials:'omit', referrerPolicy:'no-referrer',
                headers:source === api ? {Accept:'application/vnd.github.raw+json'} : {},
            });
            if (response.ok) return await response.arrayBuffer();
            if (response.status < 500) return null;
        } catch {
            // Network errors and aborted downloads both use the bounded retry.
        } finally {
            clearTimeout(timer);
        }
    }
    return null;
}

async function ReadGameSnapshot(priority) {
    if (!globalThis.DecompressionStream || !globalThis.crypto?.subtle) return null;
    try {
        const bytes = await FetchRaidFile(GAME_DATA_URL, 4000, {priority});
        if (!bytes) return null;
        const stream = new Response(bytes).body.pipeThrough(new DecompressionStream('gzip'));
        const {digest, ...payload} = await new Response(stream).json();
        if (!ValidGameSnapshot(payload)) return null;
        const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(payload)));
        const computed = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2,'0')).join('');
        if (digest !== computed) return null;
        const {master, resources, coverage, conflicts, seasonRaids, superMegaRaids, releaseReviews, data} = payload;
        return {origin:{kind:'master', master, resources, coverage, conflicts, seasonRaids, superMegaRaids, releaseReviews, digest}, data};
    } catch {
        return null;
    }
}

async function LoadBattleData() {
    const snapshot = await ReadGameSnapshot();
    if (snapshot) {
        RememberSeasonExclusions(snapshot.origin);
        return snapshot;
    }
    // Discard the entire failed candidate before requesting the fallback set.
    const files = await Promise.all(BATTLE_FILES.map(file => FetchJSONPokeData(file)));
    return {origin:{kind:'fallback',resources:{revision:FALLBACK_REVISION}}, data:Object.fromEntries(BATTLE_FILES.map((k,i) => [k,files[i]]))};
}

// Only a reviewed raid event can use the official or fallback Game Master
// release gate. Never promote from an announced patch or fallback feed.
function ConfirmScheduledRaids(audit, origin, roster) {
    if (origin.kind !== 'master') return audit;
    const {forms} = BattleReleasePlan();
    const superMegaRaids = (audit.superMegaRaids || []).map(review => {
        if (review.status !== 'scheduled') return review;
        const gate = forms.find(rule => rule.key === PokemonDataKey(review));
        const boss = roster.find(p => PokemonAuditRuleMatches(review, p));
        if (gate?.move && (boss?._officialRelease === gate.event ||
                Date.parse(origin.resources?.committedAt) >= Date.parse(gate.since))
                && IsRaidBossReleased(boss) && boss.raid_tier === review.tier
                && boss.super_max_released === true && boss.temp_cm?.includes(gate.move))
            return {...review, status:'verified'};
        return review;
    });
    const automatic = origin.superMegaRaids || [];
    for (const event of automatic) {
        if (!ValidRaidAnnouncement(event) || event.status !== 'confirmed'
                || automatic.some(other => other !== event && other.key === event.key && other.status === 'confirmed')
                || ![origin.master,origin.resources].every(ref => Date.parse(ref?.committedAt) >= Date.parse(event.since)))
            continue;
        const boss = roster.find(p => PokemonAuditRuleMatches(event,p));
        if (IsRaidBossReleased(boss) && boss.name === event.name && boss.raid_tier === event.tier
                && boss.super_max_released !== false)
            superMegaRaids.push({...event, status:'verified'});
    }
    // Retire only the previous regular profile or research-only exclusion for
    // this exact confirmed form. Keep its level, moves and other corrections.
    const corrections = (audit.corrections || []).filter(rule =>
        !((rule.when?.raid_tier === 8 && rule.values.raid_tier === 4) || rule.values.raid_released === false)
        || !superMegaRaids.some(r => r.status === 'verified' && PokemonAuditRuleMatches(rule,r)));
    // A debut is still a preview if a release flag arrives ahead of the event
    // or the matching game data. Do not hide an existing regular raid.
    for (const event of automatic) {
        if (event.status === 'confirmed' || event.priorRaid !== false || superMegaRaids.some(r => r.status === 'verified'
                && PokemonAuditRuleMatches(r,event))) continue;
        corrections.push({id:event.id, form:event.form, key:'pending-super-mega-' + event.slug,
            values:{raid_released:false}, sources:event.sources,
            reason:'Awaiting confirmation of the Super Mega raid debut.'});
    }
    for (const event of origin.seasonRaids || []) {
        if (!ValidSeasonRaid(event) || superMegaRaids.some(r => r.status === 'verified'
                && PokemonAuditRuleMatches(r,event))) continue;
        // Keep both the main roster and applied previews behind the same gate.
        // Existing attackers can still be used before their raid debut.
        corrections.push({id:event.id,form:event.form,key:'season-raid-' + event.key,
            values:event.priorAttacker ? {raid_released:false} : {released:false,raid_released:false},
            sources:event.sources,reason:'Seasonal Raid Day awaiting release evidence.'});
    }
    return {...audit, corrections, superMegaRaids};
}

function RememberSeasonExclusions(origin) {
    // Only cache exclusions. A browser cache can never grant a release.
    if (origin.seasonRaids) {
        try {
            localStorage.setItem('pending-season-raids', JSON.stringify(origin.seasonRaids
                .filter(e => !e.priorAttacker).map(e => e.key)));
        } catch { /* Storage is optional. */ }
    }
}

let battleRules;

async function LoadBattleRules(onLoad) {
    const local = url => FetchJSON(url, null, onLoad);
    const [names, audit, predictions, catchProfiles] = await Promise.all([
        local('locales/pokedata/en.json'), local(AUDIT_MANIFEST_URL),
        local(PLUS_PREDICTIONS_URL), local(CATCH_XL_URL)
    ]);
    jb_names = names.species;
    jb_catch_profiles = catchProfiles;
    battleRules = {audit, predictions};
}

async function LoadJSONData() {
    try {
        const [battle] = await Promise.all([LoadBattleData(), LoadBattleRules(IncreaseLoadingVal)]);
        ApplyBattleData(battle);
        IncreaseLoadingVal();
        $("#loading-bar").css("display", "none");
        return true;
    } catch (err) {
        console.error("Fatal error in JSON data load.", err);
        return false;
    }
}

// Keep local rules pristine. A later review can supersede or withdraw an assignment.
function ApplyBattleData(battle) {
    const {audit} = battleRules;
    const predictions = structuredClone(battleRules.predictions);
    jb_unpatch = undefined;
    projectedPlusMoveCache = new Map();
    jb_plus_predictions = predictions;
    // An exact official and GM match replaces an estimate for this form only.
    for (const review of battle.origin.releaseReviews || []) {
        if (review.kind !== 'mega' || review.reviewed || !review.baseMove ||
                !['Live','Scheduled'].includes(review.status) && !review.awaitingProof) continue;
        const [id,form] = review.key.split('/');
        const prior = predictions.assignments.find(r => r.id === +id && r.form === form);
        const rule = {id:+id, form, pokemon:review.name, move:review.move, publishedPower:review.power,
            type:review.type, baseMove:review.baseMove, hypothesis:false,
            registryRow:prior?.registryRow ?? 10000 + predictions.assignments.length,
            sources:['https://www.pokemongo.com/en/news/' + review.slug]};
        if (prior) Object.assign(prior,rule);
        else predictions.assignments.push(rule);
    }
    jb_data_origin = battle.origin;
    const [roster, announced, fast, charged] = BATTLE_FILES.map(file => battle.data[file]);
    jb_audit_manifest = ConfirmScheduledRaids(audit, battle.origin, roster);
    jb_source_pkm = structuredClone(roster);
    jb_source_spec = structuredClone(announced);
    jb_source_cm = charged;
    const definitions = battle.origin.kind === 'fallback'
        ? StageFallbackReleases(roster, announced, charged) : charged;
    // DialgaDex can still supply the generic Dugtrio stats. Preserve the raw
    // input for comparisons and leave future Game Master updates alone.
    if (battle.origin.kind === 'fallback') {
        const dugtrio = roster.find(p => p.id === 51 && p.form === 'Normal' && p.name === 'Dugtrio');
        const stats = dugtrio?.stats;
        if (stats?.baseAttack === 167 && stats.baseDefense === 134 && stats.baseStamina === 111)
            stats.baseDefense = 136;
    }
    jb_max_id = roster.at(-1).id;
    jb_pkm = roster.filter(p => GetPokemonForms(p.id).includes(p.form));
    jb_spec = announced;
    jb_future_moves = [...fast, ...definitions].filter(m => m._unreleased);
    jb_fm = fast.filter(m => !m._unreleased);
    jb_fm.find(move => move.name === 'Hidden Power').type = 'None';
    jb_cm = ApplyChargedMoveCorrections(definitions.filter(m => !m._unreleased), jb_audit_manifest, jb_plus_predictions.assignments);
    ApplyPokemonReleaseReviews(jb_pkm, jb_spec, jb_audit_manifest);
    ApplyPokemonAuditOverrides(jb_pkm, jb_audit_manifest);
    if (settings_speculative) PatchSpeculative(settings_speculative);
    RefreshPlusMoveProjections(settings_include_unreleased);
}

// Calculation helpers read these globals synchronously. Capture references so
// preparing new inputs never exposes a half-updated roster during a download.
function BattleDataState() {
    return {jb_data_origin, jb_plus_predictions, jb_audit_manifest, jb_source_pkm, jb_source_spec,
        jb_source_cm, jb_max_id, jb_pkm, jb_spec, jb_future_moves, jb_fm, jb_cm, jb_unpatch, projectedPlusMoveCache};
}

function UseBattleData(state) {
    ({jb_data_origin, jb_plus_predictions, jb_audit_manifest, jb_source_pkm, jb_source_spec,
        jb_source_cm, jb_max_id, jb_pkm, jb_spec, jb_future_moves, jb_fm, jb_cm, jb_unpatch, projectedPlusMoveCache} = state);
}

/**
 * Fetch JSON from a URL, with automatic fallback to CDN on failure. Additionally calls a function
 * with the returned JSON for processing or other steps.
 */
async function FetchJSON(URL, fallbackURL, onSuccess, onFallback, onFailure) {
    let json;

    try { // check direct URL
        const response = await fetch(URL);
        if (!response.ok) throw new Error(`Primary failed: ${response.status}`);
        json = await response.json();
        if (onSuccess) onSuccess(json);
    } catch (primaryError) {
        if (fallbackURL) {
            console.warn("Primary fetch failed, trying fallback...", primaryError.message);
            
            try { // fallback to CDN URL
                const fallbackResponse = await fetch(fallbackURL);
                if (!fallbackResponse.ok) throw new Error(`Fallback failed: ${fallbackResponse.status}`);
                json = await fallbackResponse.json();
                if (onFallback) onFallback(json);
            } catch (fallbackError) {
                console.error("Critical Error: Both primary and fallback failed.");
                if (onFailure) onFailure(fallbackError);
                throw fallbackError;
            }
        }
        else {
            throw "No fallback URL provided";
        }
    }

    // Success path
    return json;
}

/**
 * Fetch template from a URL and return as a temporary div (not yet loaded into page)
 */
async function FetchTemplate(URL, {preload = false} = {}) {
    const controller = preload && new AbortController();
    const timer = preload && setTimeout(() => controller.abort(), 2500);
    try {
        const response = await fetch(URL, preload ? {signal:controller.signal, priority:'low'} : undefined);
        if (!response.ok) throw new Error(`Template load request failed: ${response.status}`);

        const innerHTML = await response.text();
        const temporaryElement = $('<div>');
        temporaryElement.html(innerHTML);
        return temporaryElement
    } catch (err) {
        // A speculative read must leave the normal navigation path free to retry.
        if (preload) return null;
        console.error("Critical Error: Template load failed", err.message);
        throw err;
    } finally {
        if (preload) clearTimeout(timer);
    }
}

/**
 * Automatically builds URL and fallback for pokemon-resources data loads
 */
async function FetchJSONPokeData(path, onSuccess) {
    return FetchJSON('https://raw.githubusercontent.com/mgrann03/pokemon-resources/' + FALLBACK_REVISION + '/' + path,
        'https://cdn.jsdelivr.net/gh/mgrann03/pokemon-resources@' + FALLBACK_REVISION + '/' + path, onSuccess, onSuccess);
}

/**
 * Increases value that represents number of files loaded so far
 * and updates its html loading bar on the page.
 */
function IncreaseLoadingVal() {
    loading_val++;
    let pct = 100 * loading_val / LOADING_MAX_VAL;
    $("#loading-bar").css("width", pct + "%");
}

/**
 * Removes duplicate objects (matching JSON strings)
 */
function DeDuplicate(arr, keyGen = JSON.stringify) {
    let seen = new Set();
    
    return arr.filter((item) => {
        let k = keyGen(item);
        return seen.has(k) ? false : seen.add(k);
    });
}


/**
 * Modifies jb_pkm either direction (applying or un-applying patches)
 */
function PatchSpeculative(useUpcoming) {
    if (!jb_pkm) return; // Startup applies the selected setting when the roster arrives.
    if (typeof RefreshPlusMoveProjections === 'function') RefreshPlusMoveProjections(false);
    if (useUpcoming && jb_spec) {
        jb_unpatch = [];

        for (const patch of jb_spec) {
            let pkm_obj = jb_pkm.find(e=>e.id==patch.id&&e.form==patch.form);
            if (!pkm_obj) {
                jb_pkm.push(MarkPokemonMovePlaceholder(structuredClone(patch), true));

                jb_unpatch.push({
                    id: patch.id,
                    name: patch.name,
                    form: patch.form,
                    delete: true
                });
                continue;
            }

            let unpatch_obj = {
                id: pkm_obj.id,
                name: pkm_obj.name,
                form: pkm_obj.form,
                // A release or tier patch can also change derived raid fields.
                raid_tier: pkm_obj.raid_tier,
                super_max_released: pkm_obj.super_max_released,
                _auditCorrections: pkm_obj._auditCorrections
            };

            for (const k of Object.keys(patch)) {
                if (!["id", "name", "form"].includes(k)) {
                    unpatch_obj[k] = pkm_obj[k];
                    pkm_obj[k] = patch[k];
                }
            }

            jb_unpatch.push(unpatch_obj);
        }
    }
    else if (!useUpcoming && jb_unpatch) {
        for (const unpatch of jb_unpatch) {
            const pkm_obj = jb_pkm.find(e=>e.id==unpatch.id&&e.form==unpatch.form);
            if (!pkm_obj)
                continue;

            if (unpatch.delete) {
                jb_pkm.splice(jb_pkm.findIndex(e=>e.id==unpatch.id&&e.form==unpatch.form), 1);
                continue;
            }
            
            for (const k of Object.keys(unpatch)) {
                if (!["id", "name", "form"].includes(k)) {
                    pkm_obj[k] = unpatch[k];
                }
            }
        }
    }
    ApplyPokemonAuditOverrides(jb_pkm, jb_audit_manifest);
    if (typeof RefreshPlusMoveProjections === 'function') RefreshPlusMoveProjections(settings_include_unreleased);
}
