import {searches, validSnapshot, refresh} from './filters.js?v=a95bca8123b2';
import {checkRoster, profile, url} from './iv.js?v=71599155265b';
import {createPlanner, readSettings, searchURL} from './planner.js?v=42cf711db5d1';
import {clearCopies, displayCopies} from './copy.js?v=b7692d55f447';

const $ = id => document.getElementById('gbl-' + id);
const cacheKey = 'palkiadex.gbl.roster.v1';
// Detect accidental damage to later, previously checked rosters. Without
// Web Crypto the page can still use the bundle and refresh for this tab.
async function checksum(snapshot) {
    const bytes = new TextEncoder().encode(JSON.stringify(snapshot));
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

const spread = row => [row.a, row.d, row.h].join('/');
const name = target => target.names.at(-1);
const clean = value => value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
const position = t => t.mega ?? Math.min(t.normal ?? Infinity, t.shadow ?? Infinity);
const league = t => t.mega ? 'Mega GL #' + t.mega : [
    t.normal && 'Open #' + t.normal, t.shadow && 'Shadow #' + t.shadow,
].filter(Boolean).join(' · ');
const percent = ratio => (ratio * 100).toFixed(1) + '%';
let init, bundled, current, settings, lastPlan, rosterLocale, renderId = 0, renderTimer;
let worker, fallback, nextRequest = 0;
const pending = new Map();

// Only calculate on this page. Use a worker to leave navigation, copy and
// roster search responsive, with an equivalent fallback for restricted browsers.
function calculate(snapshot, options) {
    if (fallback) return Promise.resolve().then(() => fallback(snapshot, options));
    const request = ++nextRequest;
    return new Promise((resolve, reject) => {
        pending.set(request, {resolve, reject, snapshot, options});
        try {
            if (!worker) {
                worker = new Worker(new URL('./worker.js?v=1533a07dbae5', import.meta.url), {type:'module'});
                worker.onmessage = ({data}) => {
                    const job = pending.get(data.request);
                    pending.delete(data.request);
                    if (data.error) job.reject(new Error('Unavailable'));
                    else job.resolve(data.result);
                };
                worker.onerror = event => {
                    event.preventDefault();
                    useFallback();
                };
            }
            worker.postMessage({request, snapshot, settings:options});
        } catch {
            useFallback();
        }
    });
}

function useFallback() {
    worker?.terminate();
    worker = null;
    fallback = createPlanner();
    for (const job of pending.values()) {
        Promise.resolve().then(() => fallback(job.snapshot, job.options)).then(job.resolve, job.reject);
    }
    pending.clear();
}

// PvPoke and the Pokédex use different suffixes for regional and Mega forms.
function targetRow(t, ...content) {
    const id = t.dexes.at(-1);
    const forms = GetPokemonForms(id);
    const key = t.id.replace(/_alolan$/, '_alola');
    const form = t.mega ? (key.endsWith('_y') ? 'MegaY' : 'Mega')
        : forms.find(f => key.endsWith('_' + f.toLowerCase())) || forms[0];
    const link = BuildPokedexLink({id, form}, {label:name(t)});
    const image = window.jQuery('<span class="pokemon-icon" aria-hidden="true"></span>');
    link.append(SetPokemonIcon(image, id, form));

    const row = document.createElement('div');
    row.className = 'gbl-row';
    const button = document.createElement('button');
    button.type = 'button';
    button.value = t.id;
    button.append(...content);
    button.onclick = () => choose(t);
    row.append(link[0], button);
    return row;
}

function text(tag, value) {
    const element = document.createElement(tag);
    element.textContent = value;
    return element;
}

function showSource() {
    const {targets, terms, checkedAt, revision, megaCount} = current;
    const date = new Date(checkedAt);
    $('time').dateTime = checkedAt;
    $('time').textContent = date.toLocaleDateString('en-US', {month:'short',day:'numeric'});
    $('time').title = 'Checked ' + date.toLocaleString();
    $('mega-count').textContent = '+ ' + megaCount + (megaCount === 1 ? ' Mega' : ' Megas');
    $('origin').textContent = 'PvPoke Overall · ' + terms.length + ' families from the Open top 100 and only the Mega Evolutions in the Mega Great League top 100. Checked ' + date.toLocaleString() + '.';
    $('revision').href = 'https://github.com/pvpoke/pvpoke/tree/' + (revision || 'master') + '/src/data';
    $('megas').replaceChildren();
    for (const t of targets.filter(t => t.mega)) {
        const shared = targets.some(o => !o.mega && o.dexes[0] === t.dexes[0]);
        $('megas').append(targetRow(t, text('b', '#' + t.mega + ' ' + name(t)),
            text('small', shared ? 'Family in Open' : 'Additional family')));
    }
    $('mega-only').hidden = !megaCount;
    if (!megaCount) $('mega-only').setAttribute('aria-pressed','false');
}

function filterList() {
    const query = clean($('query').value);
    const mega = $('mega-only').getAttribute('aria-pressed') === 'true';
    let visible = 0;
    for (const row of $('list').children) {
        row.hidden = (mega && !row.dataset.mega) || !row.dataset.search.includes(query);
        if (!row.hidden) visible++;
    }
    $('results').textContent = visible + (visible === 1 ? ' target' : ' targets');
    $('empty').hidden = visible !== 0;
    $('list').scrollTop = 0;
}

function buildList() {
    const items = current.targets.map(t => {
        const title = text('span', name(t));
        const detail = t.mega ? 'Mega Great League' : t.shadow ? league(t) : t.names.slice(0,-1).join(' → ');
        if (detail) title.append(text('small', detail));
        const row = targetRow(t, text('span', '#' + position(t)), title, text('span','…'));
        if (t.mega) row.dataset.mega = 'true';
        row.dataset.search = clean([...t.names, ...t.dexes, league(t)].join(' '));
        return row;
    });
    $('list').replaceChildren(...items);
    filterList();
}

// Keep the same buttons, scroll position and keyboard focus while computing.
function showRoster(plan) {
    $('best').textContent = 'Best IVs · L' + (settings.cap === 51 ? 51 : 50);
    for (const [i, button] of $('list').querySelectorAll('button').entries()) {
        const best = plan?.roster[i].best;
        button.setAttribute('aria-pressed', String(button.value === settings.target));
        button.lastChild.textContent = best ? spread(best) : '…';
    }
}

function showRanks(target, result, level) {
    const table = $('ranks');
    const rows = result.ranks[level];
    table.hidden = false;
    table.querySelector('summary span').textContent = 'IV ranks · ' + name(target);
    const rule = profile(target.id);
    $('rank-note').textContent = 'Cap ' + level + ' · IV floor ' + rule.floor + ' · Min level ' + rule.min;
    $('reference').href = url(target.id, settings.limit, level);
    const swap = $('swap');
    swap.hidden = settings.cap !== 'both';
    const other = level === 50 ? 51 : 50;
    swap.textContent = 'View cap ' + other;
    swap.onclick = () => showRanks(target, result, other);
    table.querySelector('tbody').replaceChildren(...rows.map((r, i) => {
        const tr = document.createElement('tr');
        for (const v of [i+1,r.a,r.d,r.h,r.level,r.cp]) tr.append(text('td',v));
        return tr;
    }));
    table.querySelector('.gbl-table').scrollTop = 0;
}

function showSearches(result) {
    const {view} = settings;
    $('scope').hidden = view === 'families';
    $('family-title').hidden = view !== 'families';
    $('safety').hidden = $('tips').hidden = view !== 'review' || !result?.reviews.length;
    $('shared').textContent = $('warning').textContent = '';
    $('ranks').hidden = true;
    if (view === 'families') {
        const {show, hide} = searches(current.terms);
        $('family-title').textContent = current.terms.length + ' ranked families';
        $('purpose').textContent = 'Show or hide whole evolution families in English Pokémon GO. No CP or IV limits.';
        displayCopies(settings, [show,hide]);
        return;
    }
    const t = current.targets.find(t => t.id === settings.target);
    $('scope-name').textContent = t ? name(t) : 'All ' + current.targets.length + ' ranked targets';
    $('target').textContent = t ? 'All targets' : 'Choose one';
    $('lineage').textContent = t ? [...t.names.slice(0,-1), league(t)].join(' · ') : '';
    const paste = t ? 'Paste in Pokémon GO (English). ' : 'Paste one at a time in Pokémon GO (English). ';
    $('purpose').textContent = paste + (view === 'review'
        ? 'No scan or tagging needed.' : 'Check matches for exact IVs and level.');
    if (!result) {
        clearCopies();
        $('searches').textContent = 'Building searches…';
        return;
    }
    if (t) showRanks(t, result, settings.cap === 51 ? 51 : 50);
    if (result.blocked.length) {
        if (view === 'review') $('purpose').textContent = '';
        $('warning').textContent = 'Reviews paused. IV settings are unverified for ' + result.blocked.join(', ') + '. Scans are provisional.';
    }
    if (view === 'review') {
        if (result.shared.length) $('shared').textContent = 'Also protects ' + result.shared.join(', ') + ' on shared stages.';
        displayCopies(settings, result.reviews);
    } else {
        $('shared').textContent = percent(result.matches / result.total) + ' of possible IV spreads match.';
        displayCopies(settings, result.scans);
    }
}

function render(debounce = false) {
    clearTimeout(renderTimer);
    $('boot').hidden = true;
    document.querySelector('#gbl .gbl-layout').hidden = false;
    const id = ++renderId;
    const {view, target, limit, cap, parts} = settings;
    for (const button of document.querySelectorAll('#gbl [data-view]')) {
        button.setAttribute('aria-pressed', String(view === button.dataset.view));
    }
    $('limit').value = limit;
    $('cap').value = cap;
    $('parts').value = parts;
    $('parts').parentElement.hidden = !!target;
    $('settings').querySelector('summary span').textContent =
        (limit === 1 ? 'Rank 1' : 'Top ' + limit) + ' IVs · ' + (cap === 'both' ? 'Caps 50 + 51' : 'Cap ' + cap) +
        (target || view !== 'scan' ? '' : ' · ' + parts + (parts === 1 ? ' scan' : ' scans'));
    $('ranks').open = false;
    const key = JSON.stringify([target, limit, cap, parts]);
    const plan = lastPlan?.key === key ? lastPlan.result : null;
    showRoster(plan);
    showSearches(plan);
    if (plan) return;
    const run = () => calculate(current, settings).then(result => {
        if (renderId !== id) return;
        lastPlan = {key, result};
        showRoster(result);
        if (view !== 'families') showSearches(result);
    }).catch(() => {
        if (renderId !== id || view === 'families') return;
        clearCopies();
        $('warning').textContent = 'Could not build complete searches. Try a different target or restore defaults.';
    });
    // Immediately clear old searches, but coalesce rapid setting changes.
    if (debounce) renderTimer = setTimeout(run, 120);
    else run();
}

function navigate(changes, push = false, debounce = false) {
    settings = {...settings, ...changes};
    const path = searchURL(settings, currentLocale);
    if (push && location.search !== path) history.pushState({}, '', path);
    else history.replaceState({}, '', path);
    render(debounce);
}

function choose(t) {
    $('source').hidden = true;
    $('source-toggle').setAttribute('aria-expanded','false');
    $('settings').open = false;
    navigate({target:t.id, view:settings.view === 'families' ? 'scan' : settings.view}, true);
    $('target').focus({preventScroll:true});
    document.querySelector('#gbl .gbl-work').scrollIntoView({block:'nearest', behavior:'instant'});
}

async function update() {
    const status = $('refresh-status');
    $('refresh').disabled = true;
    status.textContent = 'Checking PvPoke…';
    try {
        const next = await refresh(fetch, undefined, current);
        if (!validSnapshot(next, bundled)) throw new Error('Invalid ancestry');
        status.textContent = 'Checking IV settings…';
        try {
            next.unverified = await checkRoster(next.targets);
        } catch {
            next.unverified = next.targets.filter(t => !current.targets.some(old => old.id === t.id &&
                old.stats.join() === t.stats.join() && !!old.shadow === !!t.shadow &&
                !current.unverified?.includes(t.id))).map(t => t.id);
        }
        const changed = JSON.stringify([current.terms,current.targets,current.unverified ?? []]) !==
            JSON.stringify([next.terms,next.targets,next.unverified]);
        if (changed) await calculate(next, readSettings('?gbl', next));
        current = next;
        showSource();
        if (changed) {
            lastPlan = null;
            buildList();
            if (new URLSearchParams(location.search).has('gbl')) showSettings();
        }
        status.textContent = changed ? 'Rankings updated. Use the new set of searches.' : 'Rankings checked. No changes.';
        try { localStorage.setItem(cacheKey, JSON.stringify({...next, digest:await checksum(next)})); }
        catch { status.textContent += ' This update is only available in this tab.'; }
    } catch {
        status.textContent = 'Refresh failed. Still using the previous rankings and check time.';
    } finally {
        $('refresh').disabled = false;
    }
}

function bind() {
    $('refresh').onclick = update;
    $('refresh').disabled = false;
    $('source-toggle').onclick = () => {
        $('source').hidden = !$('source').hidden;
        $('source-toggle').setAttribute('aria-expanded',String(!$('source').hidden));
    };
    $('query').oninput = filterList;
    $('mega-only').onclick = () => {
        const button = $('mega-only');
        button.setAttribute('aria-pressed',String(button.getAttribute('aria-pressed') !== 'true'));
        filterList();
    };
    $('target').onclick = () => {
        if (settings.target) navigate({target:''});
        else {
            $('query').focus({preventScroll:true});
            $('query').select();
            $('query').scrollIntoView({block:'center', behavior:'instant'});
        }
    };
    for (const button of document.querySelectorAll('#gbl [data-view]')) {
        button.onclick = () => navigate({view:button.dataset.view,
            target:button.dataset.view === 'families' ? '' : settings.target});
    }
    $('settings').onchange = () => navigate({
        limit:+$('limit').value, cap:$('cap').value === 'both' ? 'both' : +$('cap').value, parts:+$('parts').value,
    }, false, true);
    $('defaults').onclick = () => navigate({limit:100, cap:'both', parts:2});
}

function showSettings() {
    try {
        settings = readSettings(location.search, current);
    } catch {
        // Never silently replace an unavailable single target with a bulk review.
        clearTimeout(renderTimer);
        renderId++;
        clearCopies();
        const params = new URLSearchParams(location.search);
        params.delete('mon');
        settings = readSettings(params, current);
        $('boot').hidden = false;
        $('boot').textContent = 'This target is no longer ranked. ';
        const link = text('a', 'Show all targets');
        link.href = searchURL(settings, currentLocale);
        link.onclick = event => {
            if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            navigate({target:''}, true);
        };
        $('boot').append(link);
        document.querySelector('#gbl .gbl-layout').hidden = true;
        return;
    }
    render();
}

async function initPage() {
    const response = await fetch('data/gbl.json?v=5d0eb6bfe9c8');
    if (!response.ok) throw new Error('Missing Great League data');
    bundled = await response.json();
    if (!validSnapshot(bundled)) throw new Error('Invalid Great League data');
    current = bundled;
    try {
        const {digest, ...cached} = JSON.parse(localStorage.getItem(cacheKey)) ?? {};
        if (cached.checkedAt > bundled.checkedAt && validSnapshot(cached, bundled) &&
            digest === await checksum(cached)) current = cached;
    } catch { /* A blocked or invalid local cache cannot replace the bundled roster. */ }
    bind();
}

export async function show() {
    init ??= initPage();
    // Form links need the current language, even when the raid download is still pending.
    await Promise.all([init, initialLocaleLoad]);
    if (rosterLocale !== currentLocale) {
        showSource();
        buildList();
        rosterLocale = currentLocale;
    }
    if (new URLSearchParams(location.search).has('gbl')) showSettings();
}
