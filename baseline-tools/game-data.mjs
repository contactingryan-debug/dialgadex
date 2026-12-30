// Build one deterministic, replayable battle dataset from two immutable revisions.
// No raw Game Master, news HTML or credentials are included in the public bundle.
import {readFileSync} from 'node:fs';
import {readFile, writeFile, mkdir, rename} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {gzipSync, gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import {digest, download, fileRevision, gmRepo, latest, loadInputs, repository} from './freshness-inputs.mjs';
import {feeds, model, rules, validate} from './freshness-model.mjs';
import {setTimeout as pause} from 'node:timers/promises';
import {newsURL} from './freshness-news.mjs';
import {reviewAnnouncements} from './game-release-review.mjs';
import {finalizeReviews} from './game-release-apply.mjs';
import {releaseEvidence} from './game-releases.mjs';
import {seasonCandidates} from './game-season-raids.mjs';
import {discoverRaids} from './game-raid-news.mjs';
import {confirmSuperMegaRaids} from './game-super-mega-confirm.mjs';
import {mapGameMaster} from './game-master-map.mjs';

const {validSnapshot, url} = vm.runInNewContext(
    readFileSync(new URL('../scripts/dataload.js', import.meta.url),'utf8') +
    '\n({validSnapshot:ValidGameSnapshot, url:GAME_DATA_URL});');
const checksum = payload => digest(JSON.stringify(payload));
const source = ({repository, revision, committedAt}) => ({repository, revision, committedAt});

export function unpack(bytes) {
    const {digest: hash, ...payload} = JSON.parse(gunzipSync(bytes, {maxOutputLength: 8 * 1024 * 1024}));
    if (!validSnapshot(payload) || checksum(payload) !== hash) throw new Error('Invalid battle snapshot');
    validate(payload.data);
    return {...payload, digest:hash};
}

export async function publishedGameData(get = download) {
    return unpack(await get(url));
}

export function pack(payload) {
    // Feed downloads finish in arbitrary order. Keep identical inputs byte-identical.
    const data = Object.fromEntries(feeds.map(file => [file, payload.data[file]]));
    const ordered = {...payload, data};
    const bytes = gzipSync(JSON.stringify({...ordered, digest:checksum(ordered)}), {level:9});
    unpack(bytes);
    return bytes;
}

export function verifyUpdate(candidate, prior, now = Date.now()) {
    for (const key of ['master','resources']) {
        const date = Date.parse(candidate[key].committedAt);
        if (!Number.isFinite(date) || date > now + 300000 || (prior && date < Date.parse(prior[key].committedAt)))
            throw new Error('Invalid or older source revision for ' + key);
    }
    if (!prior) return;
    for (const file of [feeds[0], feeds[2], feeds[3]]) {
        if (candidate.data[file].length < prior.data[file].length * .98)
            throw new Error('Unexpected loss of data in ' + file);
    }
    for (const field of ['moves','normal','transformed','other','plus']) {
        if (candidate.coverage[field] < prior.coverage[field] * .98)
            throw new Error('Reduced Game Master coverage for ' + field);
    }
}

// A transient failure on a single older article should not immediately
// block today's release checks. Both readers share the final response.
export async function readOfficialPage(get, url, wait = pause) {
    try {
        const page = await get(url);
        if (!url.startsWith(newsURL + '/') || /<article\b[^>]*>[\s\S]*?<\/article>/i.test(page.toString()))
            return page;
    } catch {
        // A second failure reaches the existing review and outage handling.
    }
    await wait(800);
    return get(url);
}

export async function buildGameData(previous, {token, get = download, revision = fileRevision, seasonLookup,
        roster = async () => loadInputs(await latest(token)), now = Date.now()} = {}) {
    const master = await revision('GAME_MASTER.json', null, token);
    if (master.repository !== gmRepo || !/^[a-f0-9]{40}$/.test(master.revision))
        throw new Error('Unexpected Game Master origin');
    const bytes = await get('https://raw.githubusercontent.com/' + gmRepo + '/' + master.revision + '/GAME_MASTER.json');
    let base;
    try {
        base = await roster();
    } catch (error) {
        if (!previous) throw error;
        // The Game Master can advance during a DialgaDex outage. Keep the last
        // verified roster and availability flags until upstream recovers.
        console.warn('::warning::DialgaDex unavailable. Reusing the last verified roster.');
        base = {manifest: previous.resources, data: previous.data};
    }
    if (base.manifest.repository !== repository) throw new Error('Unexpected roster origin');
    // Both checks must see the same edition of each article, including outages.
    const pages = new Map();
    const readNews = (url, headers) => {
        if (!pages.has(url)) pages.set(url, url.startsWith('https://www.pokemongo.com/')
            ? readOfficialPage(get,url) : get(url,headers));
        return pages.get(url);
    };
    const releases = await releaseEvidence(readNews, now, previous?.releases);
    const records = JSON.parse(bytes);
    const conflicts = [];
    const seasonal = await seasonCandidates(readNews, previous, base.data, conflicts,
        rules['audit-overrides.json'].superMegaRaids, seasonLookup);
    const {superMegaRaids, complete} = await discoverRaids(readNews, now, previous,
        base.data[feeds[0]], base.data[feeds[1]], conflicts, rules['audit-overrides.json'].superMegaRaids);
    // Never use a replayed, locally amended roster to corroborate itself.
    const resources = base.data === previous?.data ? null : base.manifest;
    const reviews = await reviewAnnouncements({get:readNews, now, previous, records, data:base.data,
        releases, superMegaRaids, resources, token});
    let mapped = mapGameMaster(records, base.data, rules, previous?.data,
        Math.min(now, Date.parse(base.manifest.committedAt)), {now, releases, reviews});
    mapped.conflicts.push(...conflicts);
    confirmSuperMegaRaids(mapped, records,
        {superMegaRaids, complete, reviews, roster:resources ? base.data[feeds[0]] : [], now, masterAt:Date.parse(master.committedAt)}, Date.parse(base.manifest.committedAt));
    // The extra Super Mega checks may reject an otherwise corroborated
    // raid. Rebuild from the untouched feed so it cannot leak into a later
    // refresh as historical raid evidence.
    const rejected = reviews.filter(r => r.superRaid && r.status === 'Live' &&
        !superMegaRaids.some(e => e.slug === r.slug && e.key === r.key && e.status === 'confirmed'));
    if (rejected.length) {
        for (const r of rejected) {
            r.status = 'Needs review';
            r.reason = 'Awaiting Super Mega raid checks';
        }
        const warnings = mapped.conflicts.filter(c => ['superMegaRaid','seasonRaid'].includes(c.field));
        mapped = mapGameMaster(records, base.data, rules, previous?.data,
            Math.min(now, Date.parse(base.manifest.committedAt)), {now, releases, reviews});
        mapped.conflicts.push(...warnings);
    }
    const releaseReviews = finalizeReviews(reviews, mapped.data, superMegaRaids);
    const seasonRaids = seasonal.filter(e => !superMegaRaids.some(r => r.key === e.key && r.status === 'confirmed'));
    const candidate = {schema:1, master:source(master), resources:source(base.manifest), releases,
        seasonRaids, superMegaRaids, releaseReviews, ...mapped};
    verifyUpdate(candidate, previous, now);
    const packet = pack(candidate);
    const app = await model(candidate.data, rules, candidate);
    if (app.counts.current.bosses < 100 || app.counts.current.transformations < 50 ||
        app.counts.preview.bosses < app.counts.current.bosses) throw new Error('Incomplete calculation pools');
    for (const [key, entry] of app.forms) {
        const plus = entry.current?.plus;
        if (!plus) continue;
        const rule = rules['plus-move-projections.json'].assignments.find(r => r.id + '/' + r.form === key);
        if (rule?.publishedPower && plus.power > rule.publishedPower)
            throw new Error('Unreviewed Mega move increase in ' + key);
    }
    return packet;
}

async function main(directory) {
    if (!directory) throw new Error('Supply an output directory');
    await mkdir(directory,{recursive:true});
    const file = join(directory,'game-data.json.gz');
    let previous;
    try { previous = unpack(await readFile(file)); }
    catch (err) { if (err.code !== 'ENOENT') throw err; }
    const bytes = await buildGameData(previous, {token:process.env.FRESHNESS_GITHUB_TOKEN});
    const next = unpack(bytes);
    console.log('Game Master', next.master.revision, 'roster', next.resources.revision,
        'coverage', next.coverage, 'held for review', next.conflicts.length);
    console.log('Release checks', next.releaseReviews.reduce((counts, r) => {
        counts[r.status] = (counts[r.status] || 0) + 1;
        return counts;
    }, {}));
    for (const c of next.conflicts) if (c.field === 'superMegaRaid' || c.field === 'seasonRaid')
        console.warn('::warning::' + (c.key + ' ' + c.reason).replace(/[\r\n%]/g,' '));
    for (const r of next.releaseReviews) if (r.kind === 'mega' && r.status === 'Needs review')
        console.warn('::warning::' + [r.key,r.move,r.reason || r.hold].join(' ').replace(/[\r\n%]/g,' '));
    if (previous?.digest === next.digest) return;
    await writeFile(file + '.tmp',bytes);
    await rename(file + '.tmp',file);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    main(process.argv[2]).catch(error => {
        console.error('Game data build failed. Existing published bundle is unchanged.',error.message);
        process.exitCode = 1;
    });
}
