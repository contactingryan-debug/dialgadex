// Run against this checkout served on loopback. Replay all four views with the exact candidate.
import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {gzipSync, gunzipSync} from 'node:zlib';
import {join} from 'node:path';
import {chromium} from 'playwright';

const [base, directory, flag] = process.argv.slice(2);
assert.equal(new URL(base).hostname, '127.0.0.1');
await mkdir(directory, {recursive:true});
const gameData = await readFile(join(directory, 'game-data.json.gz'));
const candidate = JSON.parse(gunzipSync(gameData));
const browser = await chromium.launch({channel:process.env.CHROME_CHANNEL || undefined, chromiumSandbox:true});
try {
    const page = await browser.newPage({locale:'en-US'});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const files = new Map();
    const served = [];
    let replaying = false, holdBattleData;
    let templates = 0;
    page.on('request', request => {
        if (replaying && new URL(request.url()).pathname.endsWith('/templates/raid-leaderboard.html')) templates++;
    });
    await page.route('**/leaderboard-data/*.json.gz', async route => {
        if (route.request().url().endsWith('/game-data.json.gz')) {
            await holdBattleData;
            return route.fulfill({status:200, body:gameData, headers:{'Access-Control-Allow-Origin':'*'}});
        }
        const file = new URL(route.request().url()).pathname.split('/').pop();
        const bytes = replaying && files.get(file);
        if (replaying) served.push(file);
        return route.fulfill({status:bytes ? 200 : 404, body:bytes || '', headers:{'Access-Control-Allow-Origin':'*'}});
    });
    await page.addInitScript(() => {
        window.starts = 0;
        window.Worker = class extends Worker {
            constructor(...args) { super(...args); window.starts++; }
        };
        window.runBoard = async ({mega, unreleased}) => {
            history.replaceState({}, '', '?leaderboard' + (mega ? '&megas' : '') + (unreleased ? '&unreleased' : ''));
            await LoadRaidLeaderboard();
            if (!raidLeaderboardResult?.rows.length || !document.querySelector('.raid-entry') ||
                raidLeaderboardResult.rows.some(row => !Number.isFinite(row.score))) throw Error('Invalid leaderboard');
            const snapshot = GetRaidLeaderboardSnapshot();
            return {
                version:await RaidInputVersion(snapshot),
                digest:await RaidFingerprint(raidLeaderboardMatrix),
                scores:await RaidFingerprint(raidLeaderboardResult.rows),
                starts:window.starts, saved:!!raidLeaderboardCache.get(JSON.stringify(snapshot))?.updated,
            };
        };
    });
    async function openFAQ() {
        await page.goto(new URL('?faq',base).href,{waitUntil:'domcontentloaded'});
        await page.locator('#faq').waitFor();
        assert.equal(await page.evaluate(() => jb_data_origin?.kind === 'master' && jb_data_origin.digest),
            candidate.digest, 'Leaderboard did not use the verified Game Master candidate');
    }
    await openFAQ();
    const pending = [];
    const views = [];
    const bosses = new Map();
    for (const mode of ['attacker','mega']) {
        const mega = mode === 'mega';
        const path = join(directory, mode + '.json.gz');
        let previous, previousBytes;
        try {
            previousBytes = await readFile(path);
            previous = JSON.parse(gunzipSync(previousBytes));
        } catch (error) {
            if (error.code !== 'ENOENT') console.warn(mode, 'replacing invalid snapshot');
        }
        // Withhold the files until every required worker calculation has completed.
        let starts = await page.evaluate(() => window.starts);
        const variants = [
            {options:{mega, unreleased:false}, board:previous},
            {options:{mega, unreleased:true}, board:previous?.unreleased},
        ];
        for (const variant of variants) {
            const version = await page.evaluate(({mega, unreleased}) => {
                SetIncludeUnreleased(unreleased);
                return RaidInputVersion(GetRaidLeaderboardSnapshot(mega));
            }, variant.options);
            if (flag !== '--force' && version === variant.board?.version) continue;
            const live = await page.evaluate(options => window.runBoard(options), variant.options);
            assert.equal(live.starts, ++starts);
            assert.equal(live.version, version);
            const matrix = await page.evaluate(() => JSON.stringify(raidLeaderboardMatrix));
            variant.board = {version, digest:live.digest, updated:new Date().toISOString(), matrix:JSON.parse(matrix)};
            variant.scores = live.scores;
        }
        let bytes = previousBytes;
        if (variants.some(variant => variant.scores)) {
            bytes = gzipSync(JSON.stringify({...variants[0].board, unreleased:variants[1].board}));
            pending.push([path,bytes]);
        }
        files.set(mode + '.json.gz', bytes);
        for (const {options, board, scores} of variants) {
            const {matrix} = board;
            assert.equal(matrix.settings.includeMegas, mega);
            assert.equal(matrix.settings.includeUnreleased, options.unreleased);
            assert.equal(matrix.settings.preview, options.unreleased);
            assert.ok(matrix.bosses.length && matrix.bosses.every(b=>b.bestEdps>0));
            if (bosses.has(options.unreleased)) assert.deepEqual(matrix.bosses, bosses.get(options.unreleased));
            bosses.set(options.unreleased, matrix.bosses);
            views.push({mode, options, board, scores});
        }
    }
    // Start on a different page with both files available and no generated matrices in memory.
    await page.goto('about:blank');
    replaying = true;
    await openFAQ();
    await page.waitForFunction(() => [false,true].every(mega =>
        raidLeaderboardCache.get(JSON.stringify(GetRaidLeaderboardSnapshot(mega)))?.updated),
        null, {timeout:10000, polling:100});
    assert.ok(await page.locator('#faq').isVisible());
    assert.equal(await page.locator('.raid-entry').count(), 0);
    assert.equal(templates, 1, 'The first leaderboard visit should already have its template');
    assert.equal(await page.evaluate(() => window.starts), 0);
    assert.deepEqual(served.slice().sort(), ['attacker.json.gz', 'mega.json.gz']);
    const released = views.filter(view => !view.options.unreleased);
    const upcoming = views.filter(view => view.options.unreleased);
    const rankings = () => page.locator('.raid-entry').evaluateAll(entries => entries.map(entry => ({
        key:entry.dataset.key, tier:entry.closest('.raid-tier-group').dataset.tier, label:entry.firstElementChild.textContent,
    })));
    for (const view of [...released, ...upcoming.reverse()]) {
        const {mode, options, board, scores} = view;
        const replay = await page.evaluate(options => window.runBoard(options), options);
        assert.ok(replay.saved);
        assert.equal(replay.starts, 0);
        assert.equal(replay.digest, board.digest);
        if (scores) assert.equal(replay.scores, scores);
        view.expected = await rankings();
        view.forecast = await page.evaluate(() => raidLeaderboardResult.rows.find(row =>
            row.matchups.some(m => m.points > 0 && m.cm.includes(' [forecast:')))?.key);
        await page.waitForFunction(({mega, unreleased}) => [...raidLeaderboardCache.values()].some(({matrix, updated}) =>
            updated && matrix.settings.includeMegas !== mega && matrix.settings.includeUnreleased === unreleased),
            options, {timeout:10000});
        assert.equal(templates, 1);
        assert.equal(served.length, 2, 'Both tabs and release states share the startup downloads');
        console.log(mode, options.unreleased ? 'unreleased' : 'released', scores ? 'rebuilt' : 'unchanged',
            board.matrix.bosses.length, 'bosses', files.get(mode + '.json.gz').length, 'bytes per file');
    }
    // A returning visitor can read all four lists while the game data is still in flight.
    // Revalidation must leave unchanged rows (including an open disclosure) in place.
    for (const {options:{mega, unreleased}, expected, forecast, board} of views) {
        let resume;
        holdBattleData = new Promise(resolve => { resume = resolve; });
        const query = '?leaderboard' + (mega ? '&megas' : '') + (unreleased ? '&unreleased' : '');
        try {
            await page.goto(new URL(query,base).href, {waitUntil:'domcontentloaded'});
            const entries = page.locator('.raid-entry');
            await entries.first().locator('summary').waitFor({timeout:2500});
            assert.deepEqual(await rankings(), expected, query);
            assert.equal(await page.locator('#raid-loading').isVisible(), false);
            assert.equal(await page.evaluate(() => jb_data_origin), null);
            const index = forecast ? expected.findIndex(row => row.key === forecast) : 0;
            assert.ok(index >= 0);
            const entry = entries.nth(index);
            if (!await entry.isVisible()) await page.locator('#raid-tier-toggle').click();
            await entry.locator('summary').click();
            await entry.locator('.raid-matchup').first().waitFor({timeout:1000});
            if (forecast) assert.ok(await entry.locator('.plus-projected').count());
            await entry.evaluate(el => { window.savedEntry = el; });
        } finally { resume(); }
        await page.waitForFunction(() => raidLeaderboardMatrix && raidLeaderboardResult);
        assert.equal(await page.evaluate(() => window.savedEntry.isConnected && window.savedEntry.open), true);
        assert.ok(await page.locator('.raid-entry[open] .raid-matchup-moves button').count());
        assert.equal(await page.evaluate(() => RaidFingerprint(raidLeaderboardMatrix)), board.digest);
        assert.equal(await page.evaluate(() => window.starts), 0);
        assert.equal(served.length, 2, 'Unchanged rankings need no new file');
    }
    for (const mega of [false,true]) {
        assert.equal(await page.evaluate(async mega => {
            const changed = GetRaidLeaderboardSnapshot(mega);
            changed.settings.party++;
            if (await ReadRaidPreview(changed.settings)) throw Error('Custom settings showed a saved ranking');
            return await ReadRaidSnapshot(changed);
        },mega),null);
    }
    assert.deepEqual(errors,[]);
    for (const [path,content] of pending) await writeFile(path,content);
} finally {
    await browser.close();
}
