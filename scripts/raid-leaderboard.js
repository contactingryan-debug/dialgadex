let raidLeaderboardWorker = null;
let raidLeaderboardReject = null;
let raidLeaderboardRequest = 0;
let raidLeaderboardCache = new Map();
// Keep the other half of each download ready for the first filter switch.
let raidBoardPreloads = new Map();
const raidBoardReads = new Map();
let raidLeaderboardMatrix = null;
let raidLeaderboardResult = null;
let raidLeaderboardPreview = null;
let raidUpdateInProgress = false;
let pendingRaidUpdate;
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

function GetRaidLeaderboardSettings(includeMegas, includeUnreleased) {
    return {
        levels: [...settings_default_level], xlBudget: settings_xl_budget,
        team: settings_team_size_normal, megaTeam: settings_team_size_mega,
        includeMegas, relobby: settings_relobbytime, party: settings_party_size,
        newDps: settings_newdps, pveTurns: settings_pve_turns, megaLevel: settings_supermega_level,
        estimatedY: estimated_y_numerator,
        includeUnreleased, preview: includeUnreleased && settings_speculative,
    };
}

function GetRaidLeaderboardSnapshot(includeMegas = GetRaidLeaderboardIncludeMegas(), includeUnreleased = GetIncludeUnreleased()) {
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
        catchProfiles:typeof GetCatchXLManifest === 'function' ? structuredClone(GetCatchXLManifest()) : {},
        settings:GetRaidLeaderboardSettings(includeMegas, includeUnreleased)};
}

const RAID_WORKER_URL = 'scripts/raid-leaderboard-worker.js?v=def465a8cdac';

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

async function VerifyRaidBoard(saved, version, settings) {
    if (saved?.version !== version || !Number.isFinite(Date.parse(saved.updated))
        || !saved.matrix?.bosses?.length || !saved.matrix.attackers?.length
        || JSON.stringify(saved.matrix.settings) !== JSON.stringify(settings)
        || saved.digest !== await RaidFingerprint(saved.matrix)) return null;
    return {matrix:saved.matrix, updated:saved.updated, version, digest:saved.digest};
}

// A small, display-only copy can be read before the game data arrives. It never
// supplies calculator inputs, release evidence, Pokédex results or a live matrix.
function RaidPreviewKey(settings) {
    return 'palkiadex-raid-v1-' + (settings.includeMegas ? 'mega' : 'attacker')
        + (settings.includeUnreleased ? '-unreleased' : '-released');
}

function RaidPreviewScope(settings) {
    return JSON.stringify([settings, RAID_WORKER_URL, AUDIT_MANIFEST_URL, PLUS_PREDICTIONS_URL, CATCH_XL_URL,
        ...['raid-points', 'plus-projections', 'dataload'].map(name =>
            document.querySelector('script[src^="scripts/' + name + '.js"]')?.getAttribute('src'))]);
}

async function ReadRaidPreview(settings) {
    try {
        const {checksum, ...saved} = JSON.parse(localStorage.getItem(RaidPreviewKey(settings)) || '{}');
        if (saved.scope === RaidPreviewScope(settings) && Number.isFinite(Date.parse(saved.updated))
                && saved.bosses?.length && saved.result?.rows?.length
                && checksum === await RaidFingerprint(saved)) return saved;
    } catch { /* Storage is optional and a damaged entry is a cache miss. */ }
    return null;
}

function CompactRaidResult(matrix, superMaxOnly, moves) {
    const result = ScoreRaidMatrix(matrix, {scoring:matrix.settings.includeMegas ? 'mega-xl' : 'elite', superMaxOnly});
    // Only point-winning matchups are ever shown in Best Against.
    const rows = result.rows.map(({variants, xlProfile, matchups, ...row}) =>
        ({...row, matchups:RankedRaidMatchups({matchups})}));
    // Localize move names again on reload using just their display fields.
    for (const row of rows) for (const {fm, cm} of row.matchups) for (const name of [fm, cm]) {
        if (moves[name]) continue;
        const move = jb_fm.find(m => m.name === name) || FindChargedMove(name, true)
            || jb_future_moves.find(m => m.name === name);
        if (move) moves[name] = {id:move.id, type:move.type, mega_temp:move.mega_temp,
            _plus_projection:move._plus_projection, projection_base_id:move.projection_base_id,
            projection_label:move.projection_label};
    }
    return {...result, rows};
}

async function SaveRaidPreview(board, settings, paired = false, origin = jb_data_origin) {
    try {
        const last = await ReadRaidPreview(settings);
        if (origin !== jb_data_origin) return;
        const source = origin.digest;
        if (last && last.version === board.version && last.digest === board.digest && last.source === source) return;
        // A change may affect only the opposite release state. Send that half
        // through the same input check and shared download as a tab selection.
        if (paired) {
            const snapshot = GetRaidLeaderboardSnapshot(settings.includeMegas, settings.includeUnreleased);
            if (JSON.stringify(snapshot.settings) !== JSON.stringify(settings)) return;
            return await GetSavedRaidBoard(snapshot, JSON.stringify(snapshot), 'low');
        }
        const {matrix, updated, version, digest} = board;
        const moves = {};
        const saved = {scope:RaidPreviewScope(settings), source, updated, version, digest, moves,
            bosses:matrix.bosses.map(({id, name, form}) => ({id, name, form})),
            result:CompactRaidResult(matrix, false, moves)};
        if (settings.includeMegas && !settings.includeUnreleased) saved.superMax = CompactRaidResult(matrix, true, moves);
        const checksum = await RaidFingerprint(saved);
        if (origin !== jb_data_origin) return;
        localStorage.setItem(RaidPreviewKey(settings), JSON.stringify({...saved, checksum}));
    } catch { /* A denied write, full storage or invalid sibling must not interrupt the page. */ }
}

function RememberRaidRankings(board) {
    if (jb_data_origin?.kind !== 'master') return;
    const settings = board.matrix.settings;
    const other = raidBoardPreloads.get(settings.includeMegas ? 'mega' : 'attacker');
    SaveRaidPreview(board, settings);
    if (other && other.matrix?.settings?.includeUnreleased === !settings.includeUnreleased) {
        const sibling = GetRaidLeaderboardSettings(settings.includeMegas, !settings.includeUnreleased);
        const origin = jb_data_origin;
        if (CanReadRaidSnapshot({settings:sibling})) setTimeout(() => SaveRaidPreview(other, sibling, true, origin), 0);
    }
}

async function ReadRaidBoardFile(response, mode, version, settings, preloads) {
    try {
        const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
        // Released stays at the root so earlier downloads and older clients still work.
        const {unreleased, ...released} = await new Response(stream).json();
        const selected = settings.includeUnreleased ? unreleased : released;
        if (selected?.version !== version && /^[a-f0-9]{64}$/.test(selected?.version)
                && JSON.stringify(selected.matrix?.settings) === JSON.stringify(settings)) return {stale:true};
        const board = await VerifyRaidBoard(selected, version, settings);
        const other = settings.includeUnreleased ? released : unreleased;
        if (board && other?.version) preloads.set(mode, other);
        return {board};
    } catch {
        return {};
    }
}

// Optional browser storage must never hold up a download or render indefinitely.
async function WithRaidStorage(operation) {
    let timer;
    try {
        return await Promise.race([operation(),
            new Promise(resolve => { timer = setTimeout(resolve, 350); })]);
    } catch { return null; }
    finally { clearTimeout(timer); }
}

// Some WebKit sessions lose Cache Storage on reload. Keep the compressed
// public files in IndexedDB with one key per mode.
function RaidBoardBytes(mode, bytes) {
    return new Promise(resolve => {
        let open;
        try { open = indexedDB.open('palkiadex-raid-boards', 1); }
        catch { resolve(); return; }
        open.onerror = open.onblocked = () => resolve();
        open.onupgradeneeded = () => open.result.createObjectStore('boards');
        open.onsuccess = () => {
            const db = open.result;
            try {
                const tx = db.transaction('boards', bytes ? 'readwrite' : 'readonly');
                const store = tx.objectStore('boards');
                const request = bytes ? store.put(bytes, mode) : store.get(mode);
                tx.oncomplete = () => resolve(bytes ? true : request.result);
                tx.onabort = () => resolve();
            } catch { resolve(); }
            finally { db.close(); }
        };
    });
}

function CanReadRaidSnapshot({settings}) {
    return window.DecompressionStream && window.crypto?.subtle && (!settings.includeUnreleased || settings.preview);
}

async function ReadRaidSnapshot(snapshot, priority, preloads = raidBoardPreloads) {
    if (!CanReadRaidSnapshot(snapshot)) return null;
    const cacheAtStart = raidLeaderboardCache;
    const mode = snapshot.settings.includeMegas ? 'mega' : 'attacker';
    const url = RAID_SNAPSHOT_ROOT + mode + '.json.gz';
    try {
        const version = await RaidInputVersion(snapshot);
        // The other pool has its own inputs and digest. Verify it only when requested.
        const preload = preloads.get(mode);
        if (preload?.version === version) {
            preloads.delete(mode);
            const board = await VerifyRaidBoard(preload, version, snapshot.settings);
            if (board) return board;
        }
        // Recheck the current inputs and digest regardless of storage backend.
        let cache;
        const stored = await WithRaidStorage(async () => {
            const bytes = await RaidBoardBytes(mode);
            if (bytes instanceof ArrayBuffer) return new Response(bytes);
            // Keep working with earlier downloads and browsers that block IndexedDB.
            cache = await window.caches?.open('palkiadex-raid-boards-v1');
            return cache?.match(url);
        });
        const hit = stored && await ReadRaidBoardFile(stored, mode, version, snapshot.settings, preloads);
        if (hit?.board) return hit.board;
        // Mega includes all XL matchups and is several times larger than Attacker.
        let bytes = await FetchRaidFile(url, snapshot.settings.includeMegas ? 6000 : 2500, {priority});
        if (!bytes) return null;
        let result = await ReadRaidBoardFile(new Response(bytes), mode, version, snapshot.settings, preloads);
        // The short branch URL can lag behind a release. Check the full ref once,
        // with the same input and digest requirements, before calculating locally.
        if (result.stale && jb_data_origin?.kind === 'master') {
            bytes = await FetchRaidFile(url, 2000, {priority, fullRef:true});
            if (!bytes) return null;
            result = await ReadRaidBoardFile(new Response(bytes), mode, version, snapshot.settings, preloads);
        }
        const {board} = result;
        if (board && cacheAtStart === raidLeaderboardCache) await WithRaidStorage(async () => {
            if (!await RaidBoardBytes(mode, bytes)) await cache?.put(url, new Response(bytes));
        });
        return board || null;
    } catch {
        // Missing, outdated or unreadable files must never prevent a live calculation.
        return null;
    }
}

// Prepare the same inputs used on a fresh visit, without replacing the active
// calculator while its matching files are still in flight.
function PrepareRaidUpdate(battle) {
    const current = BattleDataState();
    try {
        ApplyBattleData(battle);
        const inputs = raidFileSettings.filter(settings => !settings.includeUnreleased || settings_speculative)
            .map(settings => ({...GetRaidLeaderboardSnapshot(false, settings.includeUnreleased), settings}));
        return {state:BattleDataState(), inputs, speculative:settings_speculative};
    } finally {
        UseBattleData(current);
    }
}

async function CheckRaidUpdates() {
    if (raidUpdateInProgress || battleDataEdited || !navigator.onLine) return;
    raidUpdateInProgress = true;
    try {
        ApplyPendingRaidUpdate();
        const battle = await ReadGameSnapshot('low');
        const previous = pendingRaidUpdate?.state.jb_data_origin || jb_data_origin;
        if (!battle || battleDataEdited || battle.origin.digest === previous?.digest) return;
        // A different CDN edge can still be serving an earlier import.
        if (previous?.kind === 'master' && ['master', 'resources'].some(key =>
            Date.parse(battle.origin[key].committedAt) < Date.parse(previous[key].committedAt))) return;
        if (!battleRules) await LoadBattleRules();
        const {state, inputs, speculative} = PrepareRaidUpdate(battle);
        const boards = new Map();
        const preloads = new Map();
        // Check both halves independently, even if only Unreleased changed.
        // A failed speculative download must never start a calculator worker.
        await Promise.all([false, true].map(async includeMegas => {
            for (const input of inputs) {
                const snapshot = {...input, settings:{...input.settings, includeMegas}};
                const key = JSON.stringify(snapshot);
                const saved = raidLeaderboardCache?.get(key);
                const board = saved?.updated ? saved : await ReadRaidSnapshot(snapshot, 'low', preloads);
                if (!board) return;
                boards.set(key, board);
            }
        }));
        if (boards.size !== 2 * inputs.length || battleDataEdited) return;
        pendingRaidUpdate = {state, boards, speculative};
        ApplyPendingRaidUpdate();
    } catch {
        // Keep the last complete set. A later return or reconnect can retry.
    } finally {
        raidUpdateInProgress = false;
    }
}

function ApplyPendingRaidUpdate(navigating = false) {
    if (!pendingRaidUpdate || battleDataEdited || made_edits || document.hidden
            || document.querySelector('#move-edit[open], #moveset-edit[open]')) return;
    const {state, boards, speculative} = pendingRaidUpdate;
    const params = new URLSearchParams(location.search);
    // Detail views and running searches hold references to their own roster.
    // Keep their results intact and switch data on the next navigation.
    if (!navigating && ['p','bosses','audit','strongest','moves'].some(key => params.has(key))) return;
    const showing = !navigating && params.has('leaderboard');
    if (showing && (!$('#raid-leaderboard').is(':visible') || $('#raid-leaderboard').attr('aria-busy') === 'true')) return;
    const settings = GetRaidLeaderboardSettings(GetRaidLeaderboardIncludeMegas(), GetIncludeUnreleased());
    const selected = [...boards.values()].find(board =>
        JSON.stringify(board.matrix.settings) === JSON.stringify(settings));
    // Keep custom calculations on screen until the next explicit navigation.
    if (showing && !selected) return;
    const old = raidLeaderboardPreview || [...raidLeaderboardCache.values()].find(board => board.matrix === raidLeaderboardMatrix);
    // A preview is interactive while the initial matrix is still loading. That
    // older request must not calculate or render over the new verified results.
    if (showing && raidLeaderboardPreview) CancelRaidLeaderboardLoad();
    pendingRaidUpdate = null;
    UseBattleData(state);
    if (speculative !== settings_speculative) PatchSpeculative(settings_speculative);
    else RefreshPlusMoveProjections(settings_include_unreleased);
    RememberSeasonExclusions(jb_data_origin);
    ClearTypeTiers();
    ClearMoveUserMap();
    ClearMoveData();
    InitializePokemonSearch();
    initialDataLoad = Promise.resolve(true);
    $('#loading-bar').hide();
    raidLeaderboardCache = boards;
    raidBoardPreloads = new Map();
    for (const board of boards.values()) SaveRaidPreview(board, board.matrix.settings);
    if (!showing) return;
    raidLeaderboardPreview = null;
    raidLeaderboardMatrix = selected.matrix;
    RefreshRaidLeaderboardScores({unchanged:old?.digest === selected.digest, restore:true});
    $('#raid-saved, #raid-retry').prop('hidden', true);
    ShowRaidResults();
}

function BindRaidFilterDrawer(id) {
    const drawer = $('#' + id);
    const trigger = drawer.children('summary');
    // Match Type Rankings on hover while retaining touch and keyboard controls.
    const hoverFilters = () => matchMedia('(hover: hover) and (pointer: fine)').matches;
    drawer.on('mouseenter', function() {
        if (hoverFilters()) this.open = true;
    }).on('mouseleave', function() {
        if (hoverFilters()) this.open = false;
    }).on('click', function(event) {
        event.stopPropagation();
        if (hoverFilters() && event.originalEvent?.detail && $(event.target).closest(trigger).length) {
            event.preventDefault();
            this.open = true;
        }
        $('.drawer-popup').not(drawer.children('.drawer-popup')).css('display', '');
        $('.drawer-icon-focused').removeClass('drawer-icon-focused');
    }).on('keydown', function(event) {
        if (event.key === 'Escape') {
            this.open = false;
            trigger.trigger('focus');
            event.preventDefault();
        }
    });
    $(document).off('click.' + id).on('click.' + id, function(event) {
        if (!drawer[0].contains(event.target)) drawer.prop('open', false);
    });
}

function BindRaidLeaderboard() {
    LoadPokemonIconSheet();
    $(window).off('.raidTierLabels').on('scroll.raidTierLabels resize.raidTierLabels', QueueRaidLeaderboardTierLabels);
    raidLeaderboardTierObserver?.disconnect();
    raidLeaderboardTierObserver = new ResizeObserver(QueueRaidLeaderboardTierLabels);
    raidLeaderboardTierObserver.observe(document.getElementById('raid-list'));
    BindRaidFilterDrawer('raid-filter-drawer');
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
    $('#move-edit, #moveset-edit').on('close', () => ApplyPendingRaidUpdate());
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

function CacheRaidBoard(key, board) {
    if (raidLeaderboardCache.size >= 4) raidLeaderboardCache.delete(raidLeaderboardCache.keys().next().value);
    raidLeaderboardCache.set(key, board);
}

async function GetSavedRaidBoard(snapshot, key, priority) {
    if (!(raidLeaderboardCache instanceof Map)) raidLeaderboardCache = new Map();
    if (raidLeaderboardCache.has(key)) return raidLeaderboardCache.get(key);

    // One file per tab. A different release state can use the other half once
    // this read finishes, but must still pass its own input and digest checks.
    const mode = snapshot.settings.includeMegas;
    const pending = raidBoardReads.get(mode);
    if (pending) {
        if (pending.key === key) return pending.promise;
        // An unsupported preview configuration should calculate immediately.
        if (!CanReadRaidSnapshot(snapshot)) return null;
        await pending.promise;
        return GetSavedRaidBoard(snapshot, key, priority);
    }
    const cache = raidLeaderboardCache;
    const promise = ReadRaidSnapshot(snapshot, priority).then(saved => {
        // A reset during the read also invalidates its pending result.
        if (cache !== raidLeaderboardCache) return null;
        if (saved) {
            CacheRaidBoard(key, saved);
            RememberRaidRankings(saved);
        }
        return saved;
    }).finally(() => raidBoardReads.delete(mode));
    raidBoardReads.set(mode, {key, promise});
    return promise;
}

function QueueRaidBoardPreload(selected, request) {
    // Let the opening page paint and apply URL filters. Startup covers both tabs
    // across navigation. Later filter changes only need the unselected tab.
    const origin = jb_data_origin;
    requestAnimationFrame(() => setTimeout(() => {
        if (origin !== jb_data_origin) return;
        if (request !== undefined && request !== raidLeaderboardRequest) return;
        if (!selected) LoadPokemonIconSheet('low');
        const snapshot = selected || GetRaidLeaderboardSnapshot();
        const modes = selected ? [!selected.settings.includeMegas] : [false, true];
        for (const includeMegas of modes) {
            const board = {...snapshot, settings:{...snapshot.settings, includeMegas}};
            GetSavedRaidBoard(board, JSON.stringify(board), 'low');
        }
    }, 0));
}

async function LoadRaidMatrix(snapshot, request, {onProgress, preloadOther} = {}) {
    const key = JSON.stringify(snapshot);
    const saved = await GetSavedRaidBoard(snapshot, key);
    if (request !== raidLeaderboardRequest) return;
    if (preloadOther && saved?.updated) QueueRaidBoardPreload(snapshot, request);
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
        CacheRaidBoard(key, {matrix});
    }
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
    $('#raid-loading, #raid-saved').prop('hidden', true);
    $('#raid-progress').prop('hidden', false).val(0);
    $('#raid-status').attr('role', 'status').text(RaidLeaderboardText('preparing'));
    $('#raid-leaderboard').attr('aria-busy', 'true');
    raidLeaderboardMatrix = null;
    raidLeaderboardResult = null;
    raidLeaderboardPreview = null;
    try {
        // Do not substitute a previous ranking for in-session calculator edits.
        if (!battleDataEdited && (jb_data_origin?.kind !== 'master' || raidPreloadPending || raidBoardReads.has(includeMegas))) {
            const settings = GetRaidLeaderboardSettings(includeMegas, raidLeaderboardState.unreleased);
            const saved = await ReadRaidPreview(settings);
            if (request !== raidLeaderboardRequest) return;
            if (saved) {
                raidLeaderboardPreview = saved;
                RefreshRaidLeaderboardScores();
                const date = new Date(saved.updated).toLocaleString(currentLocale, {dateStyle:'medium', timeStyle:'short'});
                $('#raid-saved').text(RaidLeaderboardText('updated', {date})).prop('hidden', false);
                $('#loading-bar').hide();
                ShowRaidResults();
            }
        }
        if (!raidLeaderboardPreview) $('#raid-loading').prop('hidden', false);
        const ready = await initialDataLoad;
        if (request !== raidLeaderboardRequest) return;
        // A backup feed is not evidence that a verified ranking has changed.
        if (raidLeaderboardPreview && (!ready || jb_data_origin.kind !== 'master')) return;
        const snapshot = GetRaidLeaderboardSnapshot();
        // On a direct visit, start the other tab without waiting for the first download.
        // Later visits may have custom settings. Only preload after finding a matching board.
        const direct = PreloadRaidPage(snapshot);
        const matrix = await LoadRaidMatrix(snapshot, request, {
            preloadOther:!direct,
            onProgress(data) {
                $('#raid-progress').attr('max', data.total).val(data.completed);
                $('#raid-status').text(RaidLeaderboardText('progress', data));
            },
        });
        if (!matrix || request !== raidLeaderboardRequest) return;
        const previous = raidLeaderboardPreview;
        raidLeaderboardPreview = null;
        raidLeaderboardMatrix = matrix;
        const unchanged = previous && previous.digest === raidLeaderboardCache?.get(JSON.stringify(snapshot))?.digest;
        RefreshRaidLeaderboardScores({unchanged, restore:!!previous});
        $('#raid-saved').prop('hidden', true);
        ShowRaidResults();
    } catch (error) {
        if (request !== raidLeaderboardRequest || error.name === 'AbortError') return;
        if (raidLeaderboardPreview) return;
        $('#raid-status').attr('role', 'alert').text(RaidLeaderboardText('error'));
        $('#raid-loading').prop('hidden', false);
        $('#raid-progress').prop('hidden', true);
        $('#raid-retry').prop('hidden', false);
        $('#raid-leaderboard').attr('aria-busy', 'false');
        console.error('Raid leaderboard:', error);
    } finally {
        if (request === raidLeaderboardRequest) ApplyPendingRaidUpdate();
    }
}

function ShowRaidResults() {
    $('#raid-progress, #raid-loading').prop('hidden', true);
    $('#raid-results').prop('hidden', false);
    $('#raid-leaderboard').attr('aria-busy', 'false');
}

function DisplayedRaidResult() {
    if (raidLeaderboardState.superMaxOnly && raidLeaderboardPreview?.superMax) return raidLeaderboardPreview.superMax;
    return raidLeaderboardPreview?.result || raidLeaderboardResult;
}

function RefreshRaidLeaderboardScores({unchanged, restore} = {}) {
    if (raidLeaderboardMatrix) {
        raidLeaderboardResult = ScoreRaidMatrix(raidLeaderboardMatrix, {...raidLeaderboardState,
            scoring:raidLeaderboardState.includeMegas ? 'mega-xl' : 'elite'});
    }
    const result = DisplayedRaidResult();
    if (!result) return;
    raidLeaderboardTiers = GetRaidLeaderboardTiers(result.rows.filter(row =>
        !!row.transformed === !!raidLeaderboardState.includeMegas));
    $('#raid-status').text(RaidLeaderboardText('pool', {
        forms: result.bossCount, groups: result.groupCount,
    }));
    if (unchanged) {
        // Preserve the user's scroll position, open rows, focus and selected boss.
        $('#raid-list .raid-saved-move').each(function() {
            $(this).replaceWith(GetMoveLink(...$(this).data('move'), true));
        });
    } else RenderRaidLeaderboard(restore);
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
        .html(TranslatedSpeciesName(pokemon.id, species.replaceAll('&', '&amp;').replaceAll('<', '&lt;'), pokemon.shadow)));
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

function RenderRaidLeaderboard(restore = false) {
    const result = DisplayedRaidResult();
    if (!result) return;
    const open = new Map();
    const focus = restore && document.activeElement;
    const focusKey = focus && focus.closest('.raid-entry')?.dataset.key;
    if (restore) for (const entry of document.querySelectorAll('#raid-list .raid-entry[open]')) {
        open.set(entry.dataset.key, entry.querySelector('[aria-pressed="true"]')?.dataset.boss);
    }
    const showLower = restore && !$('#raid-lower-tiers').prop('hidden');
    $('#raid-results').toggleClass('raid-mega-view',!!raidLeaderboardState.includeMegas);
    const rows = result.rows.filter(row => {
        // Both calculation pools retain ordinary attackers for the fixed benchmark.
        // Each visible leaderboard shows only its own category.
        if (!!row.transformed !== !!raidLeaderboardState.includeMegas) return false;
        if (!raidLeaderboardState.shadows && row.shadow) return false;
        if (!raidLeaderboardState.legendaries && row.legendary) return false;
        return true;
    });
    rows.sort((a, b) => b.points - a.points || a.key.localeCompare(b.key));
    const top = $('#raid-top-tiers').empty();
    const lower = $('#raid-lower-tiers').empty().prop('hidden', !showLower);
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
        let restoring = open.has(row.key);
        if (restoring) entry.append(BuildRaidProfileLink(row), BuildRaidLeaderboardBreakdown(row, open.get(row.key)));
        entry.prop('open', restoring).on('toggle', function() {
            if (this.open) {
                if (!this.querySelector('.raid-breakdown'))
                    entry.append(BuildRaidProfileLink(row), BuildRaidLeaderboardBreakdown(row));
                if (!restoring) this.scrollIntoView({block:'nearest', behavior:'instant'});
            }
            restoring = false;
            QueueRaidLeaderboardTierLabels();
        });
        group.append(entry);
        if (row.key === focusKey) {
            const target = focus.matches('.raid-pokemon-link') ? entry.find('.raid-pokemon-link')[0]
                : entry.find('.raid-matchup').toArray().find(el => el.dataset.boss === focus.dataset.boss);
            (target || summary[0]).focus({preventScroll:true});
        }
    }
    $('#raid-tier-toggle').prop('hidden', !lower.children().length).attr('aria-expanded', String(!!showLower));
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
            if (!jb_pkm || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button) return;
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

function RaidPointDescription(matchup, boss, result) {
    // Use the original award and weight. Different rules can round to the same displayed value.
    const forms = Math.round(1 / result.weights[matchup.bossIndex]);
    if (result.scoring === 'mega-xl') {
        const rule = RaidLeaderboardText(matchup.points === 10 ? 'xl-strong' : 'xl-proportional');
        return forms > 1 ? rule + ' · ' + RaidLeaderboardText('split-forms', {forms}) : rule;
    }
    if (forms > 1) return RaidLeaderboardText('split-points', {
        points:matchup.points, forms, species:TranslatedSpeciesName(boss.id, boss.name),
    });
    return RaidLeaderboardText(matchup.points === 2 ? 'best-edps' : 'near-edps');
}

// The two views share the same ranking and artwork. Only the tile action differs.
function BuildRaidMatchupGroups(row, bosses, result, createTile, savedMoves) {
    // Cached rankings include move names. The move editor needs current definitions.
    function moveLabel(name, type, elite) {
        if (!savedMoves) return GetMoveLink(name, type, elite, true);
        return GetMoveLabel({name, ...savedMoves[name]}, type, elite, true)
            .addClass('raid-saved-move').data('move', [name, type, elite]);
    }
    const groups = $('<div class="raid-matchup-groups"></div>');
    const formatPoints = RaidPointFormatter();
    const byMoveset = GroupRaidMatchups(RankedRaidMatchups(row), m => JSON.stringify([m.fm, m.cm]));
    for (const matches of byMoveset.values()) {
        const first = matches[0];
        const moves = $('<h3 class="raid-matchup-moves"></h3>').append(
            moveLabel(first.fm, first.fmType, first.fmElite),
            moveLabel(first.cm, first.cmType, first.cmElite));
        const bands = $('<div class="raid-point-groups"></div>');
        groups.append($('<section class="raid-moveset-group"></section>').append(moves, bands));

        // Group fractional scores at the same precision shown to players.
        const byPoints = GroupRaidMatchups(matches, m => formatPoints(m.weightedPoints));
        for (const [label, matchups] of byPoints) {
            const descriptions = new Set(matchups.map(m => RaidPointDescription(m, bosses[m.bossIndex], result)));
            const description = [...descriptions].join(' / ');
            const caption = $('<h4 class="raid-point-description"></h4>').text(description);
            const points = $('<small class="raid-points"></small>').text('(' + label + ')');
            const grid = $('<div class="raid-matchups" role="group"></div>')
                .attr({'aria-label':label, 'aria-description':description});
            if (result.scoring === 'mega-xl') {
                const formula = RaidLeaderboardText('xl-points');
                caption.attr('title', formula);
                grid.attr('aria-description', description + '. ' + formula);
            }
            bands.append($('<div class="raid-point-group"></div>').css('--boss-count', matchups.length)
                .append(caption, points, grid));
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

function BuildRaidLeaderboardBreakdown(row, selectedBoss) {
    const container = $('<div class="raid-breakdown"></div>');
    const header = $('<h2 class="raid-preview-header"></h2>').text(GetTranslation('dex.counters.best-against', 'Best Against'));
    let selected;
    const bosses = raidLeaderboardPreview?.bosses || raidLeaderboardMatrix.bosses;
    const groups = BuildRaidMatchupGroups(row, bosses, DisplayedRaidResult(), boss => {
        const button = $('<button type="button"></button>').attr('aria-pressed', 'false');
        if (!selected || selectedBoss === boss.id + '/' + boss.form) selected = button;
        return button.on('click', () => {
            selected.attr('aria-pressed', 'false');
            selected = button.attr('aria-pressed', 'true');
        });
    }, raidLeaderboardPreview?.moves);
    selected?.attr('aria-pressed', 'true');
    container.append(header, groups);
    if (row.transformed && row.xlProjected)
        container.append($('<p class="raid-muted"></p>').text(XLText('projected-count',{count:row.xlProjected})));
    if (row.projectedLevel) container.append($('<p class="raid-muted"></p>').text(AuditText('projected-level-note')));
    return container;
}
