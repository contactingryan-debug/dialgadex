import {setTimeout as pause} from 'node:timers/promises';
import {digest, download, fileRevision, gmRepo} from './freshness-inputs.mjs';
import {feeds} from './freshness-model.mjs';
import {articleFacts, compareNews, newsCards, newsURL} from './freshness-news.mjs';
import {verifyMaster} from './freshness-master.mjs';

const day = 86400000;
export const staleDays = 14;
export function age(source, date, checked) {
    const elapsed = Date.parse(checked) - Date.parse(date);
    if (!Number.isFinite(elapsed) || elapsed < 0) throw new Error('Invalid source date for ' + source);
    const days = Math.floor(elapsed / day);
    return {source, date, days, stale: days >= staleDays};
}

async function retry(read) {
    try { return await read(); }
    catch { await pause(800); return read(); }
}

// A source outage should leave an explicit gap in the report, while the
// remaining independent comparisons and the ordinary resource diff still run.
export async function independent(app, ref, checked, {token, get = download, revision = fileRevision} = {}) {
    const result = {ages: [], errors: [], files: {}, threshold: staleDays};
    const {ages, errors} = result;
    let latest = ref.committedAt;
    const dates = [];
    for (const file of feeds) {
        try {
            const meta = await retry(() => revision(file, ref.revision, token));
            age(file, meta.committedAt, checked);
            result.files[file] = meta;
            dates.push(meta.committedAt);
        } catch { errors.push('File history unavailable for ' + file); }
    }
    if (dates.length === feeds.length) latest = dates.sort().at(-1);
    ages.push(age(dates.length === feeds.length ? 'Game data' : 'Repository (fallback)', latest, checked));

    let powers;
    try {
        const meta = await retry(() => revision('GAME_MASTER.json', null, token));
        const url = `https://raw.githubusercontent.com/${gmRepo}/${meta.revision}/GAME_MASTER.json`;
        const bytes = await retry(() => get(url));
        const {powers: gamePowers, ...comparison} = verifyMaster(JSON.parse(bytes), app);
        ages.push(age('Game Master', meta.committedAt, checked));
        result.master = {...meta, sha256: digest(bytes), ...comparison};
        powers = gamePowers;
    } catch (error) {
        errors.push('Game Master comparison unavailable. ' + error.message.slice(0, 180));
    }

    try {
        const index = await retry(() => get(newsURL));
        const cards = newsCards(index.toString(), checked);
        ages.push(age('Pokémon GO news', cards[0].published, checked));
        const articles = [];
        for (let i = 0; i < cards.length; i += 3) {
            const batch = await Promise.all(cards.slice(i, i + 3).map(async card => {
                try {
                    const bytes = await retry(() => get(newsURL + '/' + card.slug));
                    return {...card, sha256: digest(bytes), facts: articleFacts(bytes.toString())};
                } catch { errors.push('Could not verify news article ' + card.slug); }
            }));
            articles.push(...batch.filter(Boolean));
        }
        result.news = {listed: cards.length, articles: articles.map(({facts, ...card}) => card),
            checks: compareNews(articles, app, powers)};
    } catch (error) {
        errors.push('Pokémon GO news unavailable. ' + error.message.slice(0, 180));
    }
    return result;
}

export function warnings(evidence) {
    const alerts = evidence.ages.filter(a => a.stale).map(a =>
        a.source + ' last updated ' + a.days + ' days ago (' + a.date.slice(0, 10) + '). Check for missing updates.');
    if (evidence.errors.length) alerts.push('Incomplete independent checks. See the report for unavailable sources.');
    const n = evidence.master?.findings.length;
    if (n) alerts.push(n === 1 ? 'One Game Master discrepancy needs review.' : n + ' Game Master discrepancies need review.');
    if (evidence.news?.checks.some(item => !['Matched', 'Await release evidence'].includes(item.status)))
        alerts.push('Pokémon GO announcements include debuts or moves to review. No releases were enabled.');
    return alerts;
}
