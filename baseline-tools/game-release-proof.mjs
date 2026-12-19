// A scheduled debut is never itself proof. Accept a separate live statement or
// a change in the exact released learnset/form on the pinned main roster.
import {download, repository} from './freshness-inputs.mjs';
import {feeds} from './freshness-model.mjs';
import {newsURL} from './freshness-news.mjs';

const validSlug = id => typeof id === 'string' && /^[a-z0-9_-]{1,128}$/.test(id);
const sha = /^[a-f0-9]{40}$/;
const path = feeds[0];
const iso = ms => new Date(ms).toISOString();
function timestamp(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)) return NaN;
    const ms = Date.parse(value);
    const normalized = value.includes('.') ? value : value.slice(0,-1) + '.000Z';
    return Number.isFinite(ms) && iso(ms) === normalized ? ms : NaN;
}

function statements({html, published, slug: id}) {
    if (!validSlug(id) || typeof html !== 'string' || /^go-battle-league/.test(id)) return [];
    const body = html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
        .match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1];
    if (!body) return [];
    const plain = line => line.replace(/<[^>]*>/g, '').replace(/&(?:nbsp|#160);/gi, ' ')
        .replace(/&#39;|&apos;|’/g, "'").replace(/\s+/g,' ').trim();
    if (/postpon|cancel|reschedul|delay|pushed back|suspend|no longer|not yet|new (?:event )?date/i.test(plain(body))) return [];
    const lines = new Set();
    for (const section of body.split(/(?=<h[1-4]\b)/i)) {
        if (/bonus|boost|temporar|event.only|limited.time|global challenge|Trainer Battle|costum|shiny|Dynamax|Gigantamax/i.test(plain(section))) continue;
        for (const line of section.split(/<\/(?:p|li|h[1-4]|div)>|<br\s*\/?>/i))
            lines.add(plain(line).replace(/[.!]$/, ''));
    }
    return [{lines, slug:id, at:timestamp(published)}];
}

function confirms({name, move, kind, raidTier, key, field}, lines) {
    // Bare names cannot prove availability of a specific regional or typed form.
    const form = key.split('/')[1];
    if (form !== 'Normal' && !(/^Mega[YZ]?$/.test(form) && name.startsWith('Mega '))) return false;
    const has = phrase => lines.has(name + ' ' + phrase);
    if (kind === 'form') return has('is now available in Pokémon GO') || has('has made its Pokémon GO debut');
    if (kind === 'raid') {
        const type = {1:'one-star raids',3:'three-star raids',5:'five-star raids',
            4:'Mega Raids',6:'Mega Raids',8:'Super Mega Raids',9:'Super Mega Raids'}[raidTier];
        return !!type && (has('is now appearing in ' + type) || has('is now available in ' + type));
    }
    if (kind === 'mega') return has('can now use the additional Charged Attack ' + move)
        || has('can now use the Charged Attack ' + move);
    const types = field ? [field.endsWith('fm') ? 'Fast' : 'Charged'] : ['Fast','Charged'];
    return types.some(type => has('can now learn the ' + type + ' Attack ' + move)
        || has('is now able to learn the ' + type + ' Attack ' + move));
}

function roster(rows) {
    if (!Array.isArray(rows) || !rows.length) return null;
    const map = new Map();
    for (const p of rows) {
        const key = p?.id + '/' + p?.form;
        if (!Number.isSafeInteger(p?.id) || p.id < 1 || !p.form || !p.name || map.has(key)
                || typeof p.released !== 'boolean'
                || ['raid_released','super_max_released'].some(k => k in p && typeof p[k] !== 'boolean')
                || ['cm','fm','elite_cm','elite_fm','temp_cm'].some(k => k in p &&
                    (!Array.isArray(p[k]) || p[k].some(m => typeof m !== 'string')))) return null;
        map.set(key,p);
    }
    return map;
}

function released(p, c) {
    if (!p?.released || p.name !== c.name) return false;
    if (c.kind === 'form') return true;
    if (c.kind === 'raid') return p.raid_tier === c.raidTier && p.raid_released !== false
        && (![8,9].includes(c.raidTier) || p.super_max_released !== false);
    if (c.kind === 'mega') return p.super_max_released !== false && p.temp_cm?.includes(c.move);
    const fields = c.field ? [c.field.slice(-2),'elite_' + c.field.slice(-2)] : ['cm','fm','elite_cm','elite_fm'];
    return fields.some(field => p[field]?.includes(c.move));
}

export async function corroborate({candidates, pages = [], data, resources, now, token, get = download}) {
    const results = candidates.map(() => null);
    if (!Number.isFinite(now)) return results;
    const posts = pages.flatMap(statements).sort((a,b) => a.at - b.at);
    const current = roster(data?.[path]);
    const pending = new Map();
    const headAt = timestamp(resources?.committedAt);
    for (const [index, c] of candidates.entries()) {
        const start = timestamp(c.since);
        if (!(start <= now) || !validSlug(c.slug) || !c.name || typeof c.key !== 'string' || !c.key
                || !['move','mega','form','raid'].includes(c.kind)
                || (c.kind === 'raid' && ![1,3,4,5,6,8,9].includes(c.raidTier))
                || (['move','mega'].includes(c.kind) && (typeof c.move !== 'string' || !c.move || c.move.endsWith('+') !== (c.kind === 'mega')))) continue;
        const original = posts.find(post => post.slug === c.slug);
        const page = posts.find(post => post.slug !== c.slug && post.at > start && post.at <= now
            && (!original || post.at > original.at) && confirms(c,post.lines));
        if (page) {
            results[index] = {evidence:'Pokémon GO', observedAt:iso(page.at), source:newsURL + '/' + page.slug};
            continue;
        }
        if (resources?.repository !== repository || !sha.test(resources.revision)
                || !(start <= headAt && headAt <= now) || !released(current?.get(c.key),c)) continue;
        if (!pending.has(start) && pending.size < 8) pending.set(start,[]);
        pending.get(start)?.push(index);
    }
    if (!pending.size) return results;

    // Never pass credentials to feed hosts or use a URL from an article/API response.
    const headers = token ? {Authorization:'Bearer ' + token} : undefined;
    async function commit(until) {
        const query = new URLSearchParams({path, sha:resources.revision, per_page:1});
        if (until !== undefined) query.set('until',iso(until));
        const [row] = JSON.parse(await get('https://api.github.com/repos/' + repository + '/commits?' + query, headers));
        const at = timestamp(row?.commit?.committer?.date);
        if (!sha.test(row?.sha) || !(at <= (until ?? headAt))) throw new Error('Invalid roster history');
        return {revision:row.sha, at};
    }
    let latest;
    try { latest = await commit(); }
    catch { return results; }
    const snapshots = new Map();
    for (const [start, indexes] of pending) {
        if (latest.at < start) continue;
        try {
            const old = await commit(start - 1000);
            if (old.revision === latest.revision || old.revision === resources.revision) continue;
            if (!snapshots.has(old.revision)) {
                const url = 'https://raw.githubusercontent.com/' + repository + '/' + old.revision + '/' + path;
                snapshots.set(old.revision,roster(JSON.parse(await get(url))));
            }
            const before = snapshots.get(old.revision);
            if (!before || before.size < current.size * .98) continue;
            for (const index of indexes) {
                const c = candidates[index], prior = before.get(c.key);
                if ((prior && prior.name !== c.name) || released(prior,c)) continue;
                results[index] = {evidence:'DialgaDex', observedAt:iso(latest.at),
                    source:'https://github.com/' + repository + '/blob/' + latest.revision + '/' + path};
            }
        } catch { /* Incomplete history is not release evidence. */ }
    }
    return results;
}
