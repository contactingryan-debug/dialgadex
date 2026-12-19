// The only remote inputs are public English Pokémon GO news pages. Persist
// pending slugs so a long lead time cannot drop an event from the next refresh.
import {feeds} from './freshness-model.mjs';
import {newsCards, newsURL} from './freshness-news.mjs';
import {superMegaNews} from './super-mega-news.mjs';

const keyOf = p => p.id + '/' + p.form;
const delay = /postpon|cancel(?:l?ed|lation)|reschedul|delay(?:ed|s)?\b|suspend|new (?:event )?date/i;
const slugPattern = /^[a-z0-9_-]{1,128}$/;

export async function discoverRaids(get, now, previous, roster, announced, conflicts, reviewed = []) {
    // Existing reviewed releases (including Froslass) have their own gates.
    const managed = new Set(reviewed.map(keyOf));
    const prior = (previous?.superMegaRaids || []).filter(e => !managed.has(e.key));
    const pending = prior.filter(e => e.status === 'matched');
    const retained = prior.filter(e => e.status !== 'matched');
    const warn = (key, reason) => conflicts.push({key, field:'superMegaRaid', reason});
    const slugs = new Set(pending.map(e => e.slug));
    // Retry unresolved forms even if the article has scrolled off the index.
    for (const c of previous?.conflicts || [])
        if (c.field === 'superMegaRaid' && slugPattern.test(c.key) && c.key.includes('super-mega-raid'))
            slugs.add(c.key);
    let complete = true;
    try {
        const cards = newsCards((await get(newsURL)).toString(), new Date(now).toISOString());
        for (const {slug} of cards) if (slugPattern.test(slug)) slugs.add(slug);
    } catch {
        complete = false;
        warn('news', 'Official news unavailable. New Super Mega confirmations paused.');
    }
    const forms = new Map([...announced,...roster].map(p => [keyOf(p),p]));
    const pages = [...slugs].filter(slug => slugPattern.test(slug)).sort();
    const candidates = new Map(), delays = [], unreadable = new Set();
    for (let i=0; i<pages.length; i+=5) {
        const batch = await Promise.all(pages.slice(i,i+5).map(async slug => {
            try { return [slug, (await get(newsURL + '/' + slug)).toString()]; }
            catch { return [slug, '']; }
        }));
        for (const [slug,html] of batch) {
            const body = html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1];
            if (!body) {
                complete = false;
                unreadable.add(slug);
                warn(slug, 'Unreadable official article. New Super Mega confirmations paused.');
                continue;
            }
            const text = body.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ');
            if (delay.test(text)) delays.push(text.toLowerCase());
            const {events,warnings} = superMegaNews(html,slug,[...forms.values()]);
            for (const warning of warnings) warn(slug,warning.replace(slug + ': ',''));
            for (const event of events) {
                if (managed.has(event.key)) continue;
                const p = forms.get(event.key);
                const tier = [6,9].includes(p.raid_tier) || p.class === 'POKEMON_CLASS_LEGENDARY' ? 9 : 8;
                const earlier = previous?.data?.[feeds[0]]?.find(row => keyOf(row) === event.key);
                // A prematurely flipped source flag does not establish a previous raid.
                const priorRaid = previous?.seasonRaids?.some(e => e.key === event.key) ? false :
                    pending.find(e => e.slug === slug)?.priorRaid ??
                    !!(earlier?.released && earlier.raid_tier > 0 && earlier.raid_released !== false);
                candidates.set(slug,{...event,id:p.id,form:p.form,tier,priorRaid,status:'matched',
                    sources:[newsURL + '/' + slug]});
            }
        }
    }
    for (const old of pending) {
        const next = candidates.get(old.slug);
        if (!next || next.key !== old.key || next.since !== old.since || next.tier !== old.tier) {
            candidates.set(old.slug, unreadable.has(old.slug) ? {...old} : {...old,status:'held'});
        }
    }
    const superMegaRaids = [...retained];
    for (const event of candidates.values()) {
        if (retained.some(e => e.slug === event.slug)) continue;
        const duplicate = [...candidates.values(),...retained].some(e => e.slug !== event.slug && e.key === event.key);
        const subject = event.name.replace(/^Mega /,'').toLowerCase();
        if (duplicate || delays.some(t => t.includes(subject))) event.status = 'held';
        superMegaRaids.push(event);
    }
    superMegaRaids.sort((a,b) => a.slug.localeCompare(b.slug));
    for (const e of superMegaRaids) if (e.status === 'held')
        warn(e.key, 'Changed, delayed or conflicting Super Mega announcement held for review: ' + e.slug);
    return {superMegaRaids, complete};
}
