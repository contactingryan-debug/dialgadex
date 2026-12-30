import {setTimeout as pause} from 'node:timers/promises';
import {digest, download, fileRevision, gmRepo} from './freshness-inputs.mjs';
import {feeds} from './freshness-model.mjs';
import {articleFacts, compareNews, newsCards, newsURL} from './freshness-news.mjs';
import {checkPlusText} from './freshness-plus.mjs';
import {verifyMaster} from './freshness-master.mjs';
import {publishedGameData} from './game-data.mjs';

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
    ages.push(age(dates.length === feeds.length ? 'DialgaDex feeds' : 'DialgaDex repository (fallback)', latest, checked));

    const assignments = app.local['plus-move-projections.json'].assignments;
    try {
        const text = await checkPlusText(assignments, {token, get, retry});
        if (text) {
            result.plusText = text;
            ages.push(age('Pokémon GO text mirror', text.committedAt, checked));
            if (text.missing.length) errors.push('Move text unavailable for ' + text.missing.join(', '));
        }
    } catch { errors.push('Reserved move text check unavailable. Check the text mirror revision and move IDs.'); }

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

export async function readPublished(get = download, {push = false, wait = pause} = {}) {
    // A push can resolve a conflict while this check is starting. Give the
    // importer time to replace a disputed snapshot, then check the latest valid one.
    let packet = null;
    for (const delay of push ? [0, 30000, 60000] : [0, 800]) {
        if (delay) await wait(delay);
        try {
            packet = await publishedGameData(url => get(push ? url + '?check=' + Date.now() : url));
            if (!push || !packet.conflicts.length) return packet;
        }
        catch { /* Report an incomplete check if every attempt fails. */ }
    }
    return packet;
}

export function checkPublished(evidence, packet, resources, checked) {
    if (!packet) {
        evidence.errors.push('Unable to verify the published Game Master snapshot. Compared the DialgaDex fallback.');
        return;
    }
    const {master, digest, coverage, conflicts} = packet;
    evidence.published = {master, resources:packet.resources, digest, coverage, conflicts, releases:packet.releases,
        seasonRaids:packet.seasonRaids, releaseReviews:packet.releaseReviews,
        differentMaster: !!evidence.master && master.revision !== evidence.master.revision,
        differentRoster: feeds.some(file => {
            const change = evidence.files[file];
            return change && Date.parse(change.committedAt) > Date.parse(packet.resources.committedAt);
        }) && packet.resources.revision !== resources.revision};
    evidence.ages.unshift(age('Published Game Master', master.committedAt, checked));
}

export function warnings(evidence) {
    const alerts = evidence.ages.filter(a => a.stale).map(a =>
        a.source + ' last updated ' + a.days + ' days ago (' + a.date.slice(0, 10) + '). Check for missing updates.');
    if (evidence.errors.length) alerts.push('Incomplete independent checks. See the report for unavailable sources.');
    if (evidence.published?.differentMaster) alerts.push('The published snapshot differs from the latest Game Master. Check the refresh run.');
    if (evidence.published?.differentRoster) alerts.push('A newer DialgaDex roster file is available. Check the refresh run.');
    if (evidence.published?.conflicts?.some(c => c.field === 'seasonRaid'))
        alerts.push('Seasonal Raid Day evidence needs review. See the published battle data.');
    const releases = Object.values(evidence.published?.releases || {});
    if (releases.some(r => r.status === 'held')) alerts.push('A changed or delayed event needs review before release.');
    if (releases.some(r => r.status === 'unavailable')) alerts.push('Official release evidence incomplete. Checked fallback availability.');
    if (evidence.published?.releaseReviews?.some(r => r.status === 'Needs review'))
        alerts.push('Release checks are waiting for evidence or review. See the announcement details.');
    const found = evidence.plusText?.rows.filter(row => row.hits.length);
    if (found?.length) alerts.push('Review new text for reserved move IDs ' + found.map(row => row.gameMoveId).join(', ') + '.');
    const pending = evidence.master?.pending?.filter(p => p.reservedMoveId);
    if (pending?.length) alerts.push('Review Game Master definitions for reserved move IDs ' +
        pending.map(p => p.reservedMoveId).join(', ') + '.');
    const n = evidence.master?.findings.length;
    if (n) alerts.push(n === 1 ? 'One Game Master discrepancy needs review.' : n + ' Game Master discrepancies need review.');
    if (evidence.news?.checks.some(item => !['Matched', 'Await release evidence'].includes(item.status)))
        alerts.push('Pokémon GO announcements include debuts or moves to review. See the release evidence for eligibility.');
    return alerts;
}
