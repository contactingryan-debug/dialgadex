let raidLeaderboardWorker = null;
let raidLeaderboardReject = null;
let raidLeaderboardRequest = 0;
let raidLeaderboardCache = new Map();
let raidLeaderboardMatrix = null;
let raidLeaderboardResult = null;
let raidLeaderboardTiers = new Map();
let raidLeaderboardTierFrame = 0;
let raidLeaderboardTierObserver = null;
let raidLeaderboardState = {};
let raidLeaderboardIncludeMegas = false;
let raidLeaderboardSuperMaxOnly = true;
// Earlier sessions also saved the old automatic off default. Start the new default once.
const RAID_SUPER_MAX_STORAGE_KEY = 'dialgadex-raid-super-max-v2';
try { raidLeaderboardIncludeMegas = sessionStorage.getItem('dialgadex-raid-megas') === 'true'; } catch (_) {}
try { raidLeaderboardSuperMaxOnly = sessionStorage.getItem(RAID_SUPER_MAX_STORAGE_KEY) !== 'false'; } catch (_) {}

function GetRaidLeaderboardIncludeMegas() { return raidLeaderboardIncludeMegas; }

function SetRaidLeaderboardIncludeMegas(include) {
    raidLeaderboardIncludeMegas = !!include;
    try { sessionStorage.setItem('dialgadex-raid-megas', String(raidLeaderboardIncludeMegas)); } catch (_) {}
}

function GetRaidLeaderboardSuperMaxOnly() { return raidLeaderboardSuperMaxOnly; }

function SetRaidLeaderboardSuperMaxOnly(include) {
    raidLeaderboardSuperMaxOnly = !!include;
    try { sessionStorage.setItem(RAID_SUPER_MAX_STORAGE_KEY, String(raidLeaderboardSuperMaxOnly)); } catch (_) {}
}

function RaidLeaderboardText(key, params = {}) {
    return FormatTranslation('raid-leaderboard.' + key, params);
}

function CancelRaidLeaderboardLoad() {
    raidLeaderboardRequest++;
    CancelRaidWorker();
}

function CancelRaidWorker() {
    raidLeaderboardWorker?.terminate();
    raidLeaderboardWorker = null;
    if (raidLeaderboardReject) raidLeaderboardReject(new DOMException('Navigation changed', 'AbortError'));
    raidLeaderboardReject = null;
}

function GetRaidLeaderboardSnapshot(includeMegas = GetRaidLeaderboardIncludeMegas()) {
    const includeUnreleased = GetIncludeUnreleased();
    const pokemon = structuredClone(GetCalculationPokemon(includeUnreleased));
    if (typeof IsCatchXLProjection === 'function')
        for (const entry of pokemon) entry._catchXLProjected=IsCatchXLProjection(entry);
    // Include definitions attached to this calculation scope, including detached forecasts.
    const charged = new Map(ScopedMoveDefinitions(jb_cm, false, includeUnreleased).map(move => [move.name, move]));
    for (const entry of pokemon) for (const name of entry.temp_cm || []) {
        const move = FindChargedMove(name);
        if (move) charged.set(name, move);
    }
    return {pokemon, fastMoves: structuredClone(ScopedMoveDefinitions(jb_fm, true, includeUnreleased)), chargedMoves: structuredClone([...charged.values()]),
        catchProfiles:typeof GetCatchXLManifest === 'function' ? structuredClone(GetCatchXLManifest()) : {}, settings: {
        levels: [...settings_default_level], xlBudget: settings_xl_budget,
        team: settings_team_size_normal, megaTeam: settings_team_size_mega,
        includeMegas, relobby: settings_relobbytime, party: settings_party_size,
        newDps: settings_newdps, pveTurns: settings_pve_turns, megaLevel: settings_supermega_level,
        estimatedY: estimated_y_numerator,
        includeUnreleased, preview: includeUnreleased && settings_speculative,
    }};
}

const RAID_WORKER_URL = 'scripts/raid-leaderboard-worker.js?v=b5e4f85db685';
const RAID_SNAPSHOT_ROOT = 'https://raw.githubusercontent.com/contactingryan-debug/dialgadex/leaderboard-data/';

async function RaidFingerprint(value) {
    const bytes = new TextEncoder().encode(JSON.stringify(value, (key, item) =>
        key === 'search_name' ? undefined : item)); // Localized autocomplete labels never affect battles.
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

function RaidInputVersion(snapshot) {
    const scoring = document.querySelector('script[src^="scripts/raid-points.js"]').getAttribute('src');
    return RaidFingerprint([RAID_WORKER_URL, scoring, snapshot]);
}

async function ReadRaidSnapshot(snapshot) {
    if (snapshot.settings.includeUnreleased || !window.DecompressionStream || !window.crypto?.subtle) return null;
    const mode = snapshot.settings.includeMegas ? 'mega' : 'attacker';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2500);
    try {
        const response = await fetch(RAID_SNAPSHOT_ROOT + mode + '.json.gz', {
            signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer',
        });
        if (!response.ok) return null;
        const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
        const saved = await new Response(stream).json();
        if (saved.version !== await RaidInputVersion(snapshot)
            || !Number.isFinite(Date.parse(saved.updated))
            || !saved.matrix?.bosses?.length || !saved.matrix.attackers?.length
            || JSON.stringify(saved.matrix.settings) !== JSON.stringify(snapshot.settings)
            || saved.digest !== await RaidFingerprint(saved.matrix)) return null;
        return {matrix: saved.matrix, updated: saved.updated};
    } catch {
        // Missing, outdated or unreadable files must never prevent a live calculation.
        return null;
    } finally {
        clearTimeout(timeout);
    }
}

function BindRaidLeaderboard() {
    LoadPokemonIconSheet();
    $(window).off('.raidTierLabels').on('scroll.raidTierLabels resize.raidTierLabels', QueueRaidLeaderboardTierLabels);
    raidLeaderboardTierObserver?.disconnect();
    raidLeaderboardTierObserver = new ResizeObserver(QueueRaidLeaderboardTierLabels);
    raidLeaderboardTierObserver.observe(document.getElementById('raid-list'));
    // Match Type Rankings on hover while retaining touch and keyboard controls.
    const hoverFilters = () => matchMedia('(hover: hover) and (pointer: fine)').matches;
    $('#raid-filter-drawer').on('mouseenter', function() {
        if (hoverFilters()) this.open = true;
    }).on('mouseleave', function() {
        if (hoverFilters()) this.open = false;
    }).on('click', function(event) {
        event.stopPropagation();
        if (hoverFilters() && event.originalEvent?.detail && $(event.target).closest('#raid-filter-trigger').length) {
            event.preventDefault();
            this.open = true;
        }
        $('.drawer-popup').not('#raid-filters').css('display', '');
        $('.drawer-icon-focused').removeClass('drawer-icon-focused');
    }).on('keydown', function(event) {
        if (event.key === 'Escape') {
            this.open = false;
            $('#raid-filter-trigger').trigger('focus');
            event.preventDefault();
        }
    });
    $(document).off('click.raidSpeciesFilters').on('click.raidSpeciesFilters', function(event) {
        if (!$(event.target).closest('#raid-filter-drawer').length)
            $('#raid-filter-drawer').prop('open', false);
    });
    $('#raid-unreleased').on('change', function() {
        SetIncludeUnreleased(this.checked);
        raidLeaderboardState.unreleased = this.checked;
        UpdateRaidLeaderboardURL();
        LoadRaidLeaderboard();
    });
    $('.raid-modes input').on('change', function() {
        raidLeaderboardState.includeMegas = this.id === 'raid-megas';
        SetRaidLeaderboardIncludeMegas(raidLeaderboardState.includeMegas);
        raidLeaderboardState.superMaxOnly = GetRaidLeaderboardSuperMaxOnly();
        raidLeaderboardState.sort = 'score';
        UpdateRaidLeaderboardURL();
        LoadRaidLeaderboard();
    });
    $('#raid-progress').attr('aria-label', RaidLeaderboardText('progress-label'));
    $('#raid-shadows, #raid-legendaries').on('change', function() {
        raidLeaderboardState.shadows = $('#raid-shadows').is(':checked');
        raidLeaderboardState.legendaries = $('#raid-legendaries').is(':checked');
        UpdateRaidLeaderboardURL();
        RenderRaidLeaderboard();
    });
    $('#raid-retry').on('click', () => LoadRaidLeaderboard());
    $('#raid-super-max').on('change', function() {
        SetRaidLeaderboardSuperMaxOnly(this.checked);
        raidLeaderboardState.superMaxOnly = this.checked;
        UpdateRaidLeaderboardURL();
        RefreshRaidLeaderboardScores();
    });
    $('#raid-tier-toggle').attr('aria-label', RaidLeaderboardText('tier') + ' F').on('click', function() {
        const lower = document.getElementById('raid-lower-tiers');
        lower.hidden = !lower.hidden;
        this.setAttribute('aria-expanded', String(!lower.hidden));
        QueueRaidLeaderboardTierLabels();
    });
}

function UpdateRaidLeaderboardURL() {
    const params = new URLSearchParams();
    params.set('leaderboard', '');
    if (raidLeaderboardState.unreleased) params.set('unreleased', '');
    if (raidLeaderboardState.includeMegas) params.set('megas', '');
    if (raidLeaderboardState.includeMegas)
        params.set(raidLeaderboardState.superMaxOnly ? 'super-max' : 'no-super-max', '');
    if (!raidLeaderboardState.shadows) params.set('no-shadows', '');
    if (!raidLeaderboardState.legendaries) params.set('no-legendaries', '');
    UpdateURL('?' + params.toString());
}

function LoadRaidLeaderboardAndUpdateURL() {
    UpdateURL('?leaderboard' + (GetIncludeUnreleased() ? '&unreleased' : '')
        + (GetRaidLeaderboardIncludeMegas() ? '&megas' + (GetRaidLeaderboardSuperMaxOnly() ? '&super-max' : '&no-super-max') : ''));
    return LoadRaidLeaderboard();
}

async function LoadRaidMatrix(snapshot, request, onProgress) {
    const key = JSON.stringify(snapshot);
    if (!(raidLeaderboardCache instanceof Map)) raidLeaderboardCache = new Map();
    const hit = raidLeaderboardCache.has(key);
    const saved = raidLeaderboardCache.get(key) || await ReadRaidSnapshot(snapshot);
    if (request !== raidLeaderboardRequest) return;
    let matrix = saved?.matrix;
    if (!matrix) {
        try {
            matrix = await new Promise((resolve, reject) => {
                const worker = new Worker(RAID_WORKER_URL);
                raidLeaderboardWorker = worker;
                raidLeaderboardReject = reject;
                worker.onmessage = event => {
                    if (request !== raidLeaderboardRequest) return;
                    const data = event.data;
                    if (data.type === 'progress') {
                        onProgress?.(data);
                    } else if (data.type === 'complete') resolve(data.matrix);
                    else if (data.type === 'error') reject(new Error(data.message));
                };
                worker.onerror = event => reject(new Error(event.message));
                worker.postMessage(snapshot);
            });
        } finally {
            if (request === raidLeaderboardRequest) CancelRaidWorker();
        }
        if (request !== raidLeaderboardRequest) return;
    }
    if (!hit) {
        if (raidLeaderboardCache.size >= 4) raidLeaderboardCache.delete(raidLeaderboardCache.keys().next().value);
        raidLeaderboardCache.set(key, saved || {matrix});
    }
    if (request !== raidLeaderboardRequest) return;
    return matrix;
}

async function LoadRaidLeaderboard() {
    CancelRaidLeaderboardLoad();
    const request = raidLeaderboardRequest;
    if (!await LoadPage('raid-leaderboard') || request !== raidLeaderboardRequest) return;
    const params = new URLSearchParams(location.search);
    if (!params.has('leaderboard')) return;
    const includeMegas = params.has('megas') || params.has('xl');
    raidLeaderboardState = {
        unreleased: params.has('unreleased'),
        includeMegas,
        superMaxOnly: includeMegas ? params.has('super-max')
            || (!params.has('no-super-max') && GetRaidLeaderboardSuperMaxOnly()) : GetRaidLeaderboardSuperMaxOnly(),
        floor: 80, weighting: 'groups',
        shadows: !params.has('no-shadows'), legendaries: !params.has('no-legendaries'),
        sort: 'score',
    };
    SetIncludeUnreleased(raidLeaderboardState.unreleased);
    SetRaidLeaderboardIncludeMegas(raidLeaderboardState.includeMegas);
    if (includeMegas) SetRaidLeaderboardSuperMaxOnly(raidLeaderboardState.superMaxOnly);
    $(includeMegas ? '#raid-megas' : '#raid-attackers').prop('checked', true);
    $('.raid-modes').attr('title', RaidLeaderboardText('mode-help'));
    $('#raid-title').text(RaidLeaderboardText(includeMegas ? 'mega-title' : 'title'));
    $('.raid-mega-control').prop('hidden', !raidLeaderboardState.includeMegas);
    $('#raid-super-max').prop('checked', raidLeaderboardState.superMaxOnly);
    $('#raid-shadows-control, #raid-shadows-label').prop('hidden', raidLeaderboardState.includeMegas);
    $('#raid-filter-trigger').attr('aria-label', GetTranslation('filters.species.title', 'Species Filters'));
    $('#raid-shadows').prop('checked', raidLeaderboardState.shadows);
    $('#raid-legendaries').prop('checked', raidLeaderboardState.legendaries);
    document.title = RaidLeaderboardText(raidLeaderboardState.includeMegas ? 'mega-meta-title' : 'meta-title');
    $('meta[name=description]').attr('content', RaidLeaderboardText(raidLeaderboardState.includeMegas ? 'mega-meta-description' : 'meta-description'));
    $('#raid-results, #raid-retry').prop('hidden', true);
    $('#raid-loading').prop('hidden', false);
    $('#raid-progress').prop('hidden', false).val(0);
    $('#raid-status').attr('role', 'status').text(RaidLeaderboardText('preparing'));
    $('#raid-leaderboard').attr('aria-busy', 'true');
    raidLeaderboardMatrix = null;
    raidLeaderboardResult = null;
    try {
        const matrix = await LoadRaidMatrix(GetRaidLeaderboardSnapshot(), request, data => {
            $('#raid-progress').attr('max', data.total).val(data.completed);
            $('#raid-status').text(RaidLeaderboardText('progress', data));
        });
        if (!matrix || request !== raidLeaderboardRequest) return;
        raidLeaderboardMatrix = matrix;
        RefreshRaidLeaderboardScores();
        $('#raid-progress').prop('hidden', true);
        $('#raid-results').prop('hidden', false);
        $('#raid-loading').prop('hidden', true);
        $('#raid-leaderboard').attr('aria-busy', 'false');
    } catch (error) {
        if (request !== raidLeaderboardRequest || error.name === 'AbortError') return;
        $('#raid-status').attr('role', 'alert').text(RaidLeaderboardText('error'));
        $('#raid-progress').prop('hidden', true);
        $('#raid-retry').prop('hidden', false);
        $('#raid-leaderboard').attr('aria-busy', 'false');
        console.error('Raid leaderboard:', error);
    }
}

function RefreshRaidLeaderboardScores() {
    if (!raidLeaderboardMatrix) return;
    raidLeaderboardResult = ScoreRaidMatrix(raidLeaderboardMatrix, {...raidLeaderboardState,
        scoring:raidLeaderboardState.includeMegas ? 'mega-xl' : 'elite'});
    raidLeaderboardTiers = GetRaidLeaderboardTiers(raidLeaderboardResult.rows.filter(row =>
        !!row.transformed === !!raidLeaderboardState.includeMegas));
    $('#raid-status').text(RaidLeaderboardText('pool', {
        forms: raidLeaderboardResult.bossCount, groups: raidLeaderboardResult.groupCount,
    }));
    RenderRaidLeaderboard();
}

function RaidLeaderboardName(pokemon, compactMega = false) {
    let species = pokemon.name;
    let form = GetFormText(pokemon.id, pokemon.form);
    if (pokemon.id === 905 && pokemon.form === 'Incarnate') form = '';
    if (IsMegaPrimalUltraForm(pokemon)) {
        species = species.replace(/^(?:Mega |Primal )/, '').replace(/ [XYZ]$/, '');
        if (pokemon.form === 'Primal' || pokemon.name.startsWith('Primal ')) form = GetTranslation('terms.primal', 'Primal');
        else if (/^Mega/.test(pokemon.form)) {
            const suffix = pokemon.name.match(/ [XYZ]$/)?.[0] || ({MegaY:' Y',MegaZ:' Z'}[pokemon.form] || '');
            form = compactMega ? suffix.trim() : GetTranslation('terms.mega', 'Mega') + suffix;
        } else if (pokemon.form === 'Ultra') form = 'Ultra';
    }
    const speciesText = TranslatedSpeciesName(pokemon.id, species);
    const escapedSpecies = speciesText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    form = form.replace(/\bForme?\b/gi, '')
        .replace(new RegExp('(^|\\s)' + escapedSpecies + '(?=\\s|$)', 'gi'), '$1')
        .replace(/\s+/g, ' ').trim();
    const hiddenPowerType = GetRaidLeaderboardHiddenPowerType(pokemon);
    if (hiddenPowerType) form = [form, TranslatedTypeName(hiddenPowerType)].filter(Boolean).join(', ');
    const name = $('<span class="raid-name"></span>').append($('<span class="raid-species"></span>')
        .html(TranslatedSpeciesName(pokemon.id, species, pokemon.shadow)));
    if (form) name.append(' ', $('<span class="raid-form"></span>').text('(' + form + ')'));
    return name;
}

function GetRaidLeaderboardHiddenPowerType(row) {
    return row.hiddenPowerType && row.matchups?.some(matchup =>
        matchup.points > 1e-10 && /^Hidden Power(?: |$)/.test(matchup.fm)) ? row.hiddenPowerType : null;
}

function QueueRaidLeaderboardTierLabels() {
    if (raidLeaderboardTierFrame) return;
    raidLeaderboardTierFrame = requestAnimationFrame(() => {
        raidLeaderboardTierFrame = 0;
        if (!document.getElementById('raid-list')?.checkVisibility()) return;
        const top = Math.max(0, document.querySelector('header').getBoundingClientRect().bottom);
        const labels = [...document.querySelectorAll('#raid-list .raid-tier-band')].map(band => {
            const rect = band.getBoundingClientRect();
            const start = Math.max(rect.top, top), end = Math.min(rect.bottom, innerHeight);
            const label = band.firstElementChild, half = label.offsetHeight / 2;
            const center = end > start ? (start + end) / 2 - rect.top : rect.height / 2;
            return {label, offset:Math.max(half, Math.min(rect.height - half, center))};
        });
        for (const {label, offset} of labels) label.style.top = offset + 'px';
    });
}

/** Use the native Jenks implementation and tier palette without changing Type Rankings. */
function GetRaidLeaderboardTiers(rows) {
    const scored = rows.filter(row => Number.isFinite(row.score) && row.score >= 0)
        .map(row => ({key:row.key, score:Number(row.score.toFixed(9))})).sort((a,b) => b.score - a.score);
    if (!scored.length) return new Map();
    const labels = ['S','A','B','C','D','F'];
    const count = Math.min(labels.length, new Set(scored.map(row => row.score)).size);
    const breaks = jenks_wrapper(scored.map(row => row.score), count);
    return new Map(scored.map(row => {
        const index = breaks.findIndex(boundary => row.score > boundary);
        return [row.key, labels[index < 0 ? count - 1 : index]];
    }));
}

function RaidLeaderboardNumber(number, digits = 1) {
    return number.toLocaleString(currentLocale, {minimumFractionDigits: digits, maximumFractionDigits: digits});
}

function RaidLeaderboardWeight(number) {
    return number.toLocaleString(currentLocale, {maximumFractionDigits:3});
}

function RenderRaidLeaderboard() {
    if (!raidLeaderboardResult) return;
    $('#raid-results').toggleClass('raid-mega-view',!!raidLeaderboardState.includeMegas);
    const rows = raidLeaderboardResult.rows.filter(row => {
        // Both calculation pools retain ordinary attackers for the fixed benchmark.
        // Each visible leaderboard shows only its own category.
        if (!!row.transformed !== !!raidLeaderboardState.includeMegas) return false;
        if (!raidLeaderboardState.shadows && row.shadow) return false;
        if (!raidLeaderboardState.legendaries && row.legendary) return false;
        return true;
    });
    rows.sort((a, b) => b.points - a.points || a.key.localeCompare(b.key));
    const top = $('#raid-top-tiers').empty();
    const lower = $('#raid-lower-tiers').empty().prop('hidden', true);
    let group, previousTier;
    for (const [index, row] of rows.entries()) {
        const tier = raidLeaderboardTiers.get(row.key) || 'F';
        if (tier !== previousTier) {
            group = $('<div class="raid-tier-group" role="group"></div>')
                .attr({'data-tier':tier, 'aria-label':RaidLeaderboardText('tier') + ' ' + tier});
            group.append($('<div class="raid-tier-band tier-label" aria-hidden="true"></div>')
                .addClass('tier-' + tier).append($('<span class="raid-tier-letter"></span>').text(tier)));
            (tier === 'F' ? lower : top).append(group);
            previousTier = tier;
        }
        const entry = $('<details class="raid-entry"></details>').attr('data-key', row.key)
            .toggleClass('raid-entry-even', index % 2 === 1);
        const summary = $('<summary class="raid-grid"></summary>');
        summary.append($('<span class="raid-tier" aria-hidden="true"></span>'));
        summary.append($('<span class="raid-rank"></span>').text(index + 1));
        summary.append($('<span class="raid-sprite-slot" aria-hidden="true"></span>').append(
            SetPokemonIcon($('<span class="raid-sprite pokemon-icon"></span>'), row.id, row.form)));
        const name = RaidLeaderboardName(row, raidLeaderboardState.includeMegas);
        summary.append(name);
        const score = $('<span class="raid-score"></span>').attr('title', RaidLeaderboardText('points-title', {
            points: RaidLeaderboardNumber(row.points, 2),
        }));
        score.append($('<span class="raid-score-fill"></span>').css('width', Math.min(100, row.score) + '%'));
        score.append($('<strong></strong>').text(RaidLeaderboardNumber(row.score)));
        summary.append(score);
        entry.append(summary);
        entry.on('toggle', function() {
            if (this.open) {
                if (!this.querySelector('.raid-breakdown'))
                    entry.append(BuildRaidProfileLink(row), BuildRaidLeaderboardBreakdown(row));
                this.scrollIntoView({block:'nearest', behavior:'instant'});
            }
            QueueRaidLeaderboardTierLabels();
        });
        group.append(entry);
    }
    $('#raid-tier-toggle').prop('hidden', !lower.children().length).attr('aria-expanded', 'false');
    $('#raid-empty').prop('hidden', rows.length > 0);
    QueueRaidLeaderboardTierLabels();
}

function RankedRaidMatchups(row) {
    return row.matchups.filter(matchup => matchup.points > 1e-10)
        .sort((a, b) => b.weightedPoints - a.weightedPoints || b.ratio - a.ratio || a.bossIndex - b.bossIndex);
}

function RaidSpriteWithFallback(pokemon) {
    const icon = SetPokemonIcon($('<span class="pokemon-icon"></span>'), pokemon.id, pokemon.form);
    const image = BuildPokemonSprite(pokemon.id, pokemon.form, false, '', () => icon.hide(), () => icon.show());
    return [icon, image];
}

function BuildRaidProfileLink(row) {
    const params = new URLSearchParams({p:row.id, f:row.form, lvl:row.level});
    if (currentLocale !== 'en') params.set('lang', currentLocale);
    const label = RaidLeaderboardText('open-pokemon', {pokemon:RaidLeaderboardName(row).text()});
    return $('<a class="raid-pokemon-link"></a>').attr({href:'?' + params, 'aria-label':label, title:label})
        .append(...RaidSpriteWithFallback(row)).on('click', event => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button) return;
            event.preventDefault();
            LoadPokedexAndUpdateURL(GetPokeDexMon(row.id, row.form, row.level));
        });
}

// Insertion order keeps the strongest matchup first at both levels.
function GroupRaidMatchups(matches, keyFor) {
    const groups = new Map();
    for (const matchup of matches) {
        const key = keyFor(matchup);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(matchup);
    }
    return groups;
}

function RaidPointFormatter() {
    const options = {maximumFractionDigits:2};
    const format = new Intl.NumberFormat(currentLocale, options);
    const plurals = new Intl.PluralRules(currentLocale, options);
    return points => RaidLeaderboardText(plurals.select(points) === 'one' ? 'point-title' : 'points-title',
        {points:format.format(points)});
}

function BuildRaidPointGuide(rows, bosses, result) {
    const guide = $('<div class="raid-point-guide"></div>');
    function explain(label, description) {
        guide.append($('<span></span>').append($('<b></b>').text(label), document.createTextNode(' ' + description)));
    }
    const label = RaidPointFormatter();
    const mega = result.scoring === 'mega-xl';
    if (mega) {
        guide.addClass('raid-xl-guide');
        explain(RaidLeaderboardText('top-xl'), RaidLeaderboardText('xl-points'));
    } else {
        explain(label(2), RaidLeaderboardText('best-edps'));
        explain(label(1), RaidLeaderboardText('near-edps'));
    }

    // All included forms share the award, even when only some appear in this panel.
    const seen = new Set();
    for (const row of rows) for (const matchup of RankedRaidMatchups(row)) {
        const weight = result.weights[matchup.bossIndex];
        if (weight === 1) continue;
        const boss = bosses[matchup.bossIndex];
        const key = mega ? boss.id : boss.id + '/' + matchup.points;
        if (seen.has(key)) continue;
        seen.add(key);
        const species = TranslatedSpeciesName(boss.id, boss.name);
        const forms = Math.round(1 / weight);
        if (mega) explain(species, RaidLeaderboardText('split-forms', {forms}));
        else explain(label(matchup.weightedPoints),
            RaidLeaderboardText('split-points', {points:matchup.points, forms, species}));
    }
    return guide;
}

// The two views share the same ranking and artwork. Only the tile action differs.
function BuildRaidMatchupGroups(row, bosses, createTile) {
    const groups = $('<div class="raid-matchup-groups"></div>');
    const formatPoints = RaidPointFormatter();
    const byMoveset = GroupRaidMatchups(RankedRaidMatchups(row), m => JSON.stringify([m.fm, m.cm]));
    for (const matches of byMoveset.values()) {
        const first = matches[0];
        const moves = $('<h3 class="raid-matchup-moves"></h3>').append(
            GetMoveLink(first.fm, first.fmType, first.fmElite, true),
            GetMoveLink(first.cm, first.cmType, first.cmElite, true));
        const bands = $('<div class="raid-point-groups"></div>');
        groups.append($('<section class="raid-moveset-group"></section>').append(moves, bands));

        // Group fractional scores at the same precision shown to players.
        const byPoints = GroupRaidMatchups(matches, m => formatPoints(m.weightedPoints));
        for (const [label, matchups] of byPoints) {
            const grid = $('<div class="raid-matchups" role="group"></div>').attr('aria-label', label);
            bands.append($('<div class="raid-point-group"></div>').css('--boss-count', matchups.length)
                .append($('<strong class="raid-points"></strong>').text(label), grid));
            for (const matchup of matchups) {
                const boss = bosses[matchup.bossIndex];
                const art = $('<span class="counter-art"></span>').append(...RaidSpriteWithFallback(boss));
                const tile = createTile(boss, matchup).addClass('raid-matchup')
                    .attr('data-boss', boss.id + '/' + boss.form).append(art, RaidLeaderboardName(boss));
                grid.append(tile);
            }
        }
    }
    return groups;
}

function BuildRaidLeaderboardBreakdown(row) {
    const container = $('<div class="raid-breakdown"></div>');
    const header = $('<h2 class="raid-preview-header"></h2>').text(GetTranslation('dex.counters.best-against', 'Best Against'));
    const item = $('<div class="raid-selected" aria-live="polite"></div>');
    const guide = BuildRaidPointGuide([row], raidLeaderboardMatrix.bosses, raidLeaderboardResult);
    container.append(header, guide, item);
    if (row.transformed) {
        container.append($('<p class="raid-xl-summary"></p>').text(RaidLeaderboardText('mega-coverage-detail',{
            strong:RaidLeaderboardWeight(row.near), positive:RaidLeaderboardWeight(row.positive)})));
        if (row.xlProjected) container.append($('<p class="raid-muted"></p>').text(XLText('projected-count',{count:row.xlProjected})));
    }
    if (row.projectedLevel) container.append($('<p class="raid-muted"></p>').text(AuditText('projected-level-note')));
    if (GetRaidLeaderboardHiddenPowerType(row)) {
        container.append($('<p class="raid-fixed-note"></p>').text(RaidLeaderboardText('hp-note', {
            type: TranslatedTypeName(row.hiddenPowerType),
        })));
        const variants = $('<details class="raid-variants"></details>');
        variants.append($('<summary></summary>').text(RaidLeaderboardText('other-hp')));
        const list = $('<ul></ul>');
        for (const variant of row.variants) list.append($('<li></li>').text(
            `${TranslatedTypeName(variant.hiddenPowerType)}: ${RaidLeaderboardNumber(variant.points, 2)} ${RaidLeaderboardText('points')}`));
        variants.append(list);
        container.append(variants);
    }
    const notes = $('<details class="raid-scoring"></details>');
    notes.append($('<summary></summary>').text(RaidLeaderboardText('score-details')));
    if (row.level !== 50) notes.append($('<p></p>').text(RaidLeaderboardText('build-level', {level:row.level})));
    notes.append($('<p></p>').text(RaidLeaderboardText('entry-summary', {
        points: RaidLeaderboardNumber(row.points, 2), lead: RaidLeaderboardNumber(row.lead),
    })));
    notes.append($('<p class="raid-muted"></p>').text(RaidLeaderboardText('moves-note', {
        reference: RaidLeaderboardText('reference-non-mega')})));
    const weight = $('<p></p>');
    notes.find('summary').after(weight);
    container.append(notes);

    let selected;
    function select(button, boss, matchup) {
        selected?.attr('aria-pressed', 'false');
        selected = button;
        button.attr('aria-pressed', 'true');
        const link = $('<a class="raid-boss-link"></a>').attr('href', `?p=${boss.id}&f=${boss.form}`)
            .append(RaidLeaderboardName(boss));
        link.on('click', event => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button) return;
            event.preventDefault();
            LoadPokedexAndUpdateURL(GetPokeDexMon(boss.id, boss.form));
        });
        item.empty().append(link);
        item.append($('<span class="raid-matchup-rating"></span>').text(
            `${RaidLeaderboardNumber(100 * matchup.ratio)}% · eDPS ${RaidLeaderboardNumber(matchup.edps, 2)}`));
        weight.text(RaidLeaderboardText('boss-weight', {
            weight: RaidLeaderboardNumber(raidLeaderboardResult.weights[matchup.bossIndex], 3),
            group: GetRaidGroupLabel(boss, raidLeaderboardState.weighting)}));
        item.append($('<span class="raid-catch-label"></span>').text(XLText('catch-label',{pokemon:RaidCatchEncounterText(boss.catch)})));
        if (row.xlProfile?.types.length || row.xlProfile?.status === 'unknown')
            item.append($('<span class="raid-xl-status"></span>').text(CatchXLMatchText(matchup.xl))
                .toggleClass('xl-projected',!!matchup.xl?.projected));
        QueueRaidLeaderboardTierLabels();
    }

    guide.after(BuildRaidMatchupGroups(row, raidLeaderboardMatrix.bosses, (boss, matchup) => {
        const button = $('<button type="button" aria-pressed="false"></button>')
            .on('click', () => select(button, boss, matchup));
        if (!selected) select(button, boss, matchup);
        return button;
    }));
    return container;
}
