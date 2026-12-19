// Only reviewed English announcements can grant a release. The hash covers the
// article text, including dates, acquisition method and any later corrections.
import {digest} from './freshness-inputs.mjs';
import {newsCards, newsURL} from './freshness-news.mjs';

export const events = [
    ['winter-holiday-2026', /winter holiday|glalie|ice beam\+/i,
        'b76f20f42ccfccfd7e8e0e81655e6befeacedf3f6cfa3ae6882868529122a508'],
    ['froslass-super-mega-raid-day-2027', /froslass/i,
        'da7809cf1365079a043afdbb18a17278668647366f827717d7eeac6d9761d07b'],
    ['gone-fishing-2027', /gone fishing|wishiwashi/i,
        '985760d37a5fe761fcd0b310c1b6012c117fa1c8a77c06be6704746bf8795c0b'],
    ['communityday-january-2027-charcadet', /charcadet|armarouge|ceruledge|armor cannon|bitter blade/i,
        '1ff9a33d60611df7bd75477993480ec2aeb004db37f1f797cd8a50d72dcb68d0'],
    ['type-null-and-silvally', /tour.{0,12}alola|kaohsiung|type: null|silvally/i,
        '3e0631d4341f107c36e2a4554512c78e0d1c042081b10c4407a6d95b040f0b46']
];

function article(html) {
    return html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1]
        .replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();
}

const delay = /postpon|cancel(?:l?ed|lation)|reschedul|delay(?:ed|s)?\b|pushed back|no longer available|suspend|new (?:event )?date/i;

// A conflict overrides even a fresh fallback. Keep a detected postponement
// on hold after it scrolls out of the latest news until the review is updated.
export async function releaseEvidence(get, now, previous = {}, reviews = events) {
    const result = {};
    const pending = [];
    for (const review of reviews) {
        const [slug,,hash] = review;
        const prior = previous[slug];
        if (prior?.hash === hash && ['held','confirmed'].includes(prior.status)) {
            result[slug] = prior;
        } else pending.push(review);
    }
    if (!pending.length) return result;
    const read = async slug => {
        try { return article((await get(newsURL + '/' + slug)).toString()); }
        catch { return null; }
    };
    let cards;
    try { cards = newsCards((await get(newsURL)).toString(), new Date(now).toISOString()); }
    catch { cards = []; }
    const notices = [];
    for (let i=0; i<cards.length; i+=4) {
        notices.push(...await Promise.all(cards.slice(i,i+4).map(card => read(card.slug))));
    }
    for (const [slug, subject, hash] of pending) {
        const index = cards.findIndex(c => c.slug === slug);
        const text = index < 0 ? await read(slug) : notices[index];
        const changed = text && digest(text) !== hash;
        const delayed = notices.some(t => t && subject.test(t) && delay.test(t));
        const complete = text && cards.length && notices.every(Boolean);
        const status = changed || delayed ? 'held' : complete ? 'matched' : 'unavailable';
        result[slug] = {hash, status};
        if (status === 'held') console.warn('::warning::Changed or delayed Pokémon GO event held for review: ' + slug);
        if (status === 'unavailable') console.warn('::warning::Official evidence incomplete. Using fallback checks for ' + slug);
    }
    return result;
}
