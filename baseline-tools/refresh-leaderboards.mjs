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
    await page.route('**/leaderboard-data/*.json.gz', route => {
        if (route.request().url().endsWith('/game-data.json.gz'))
            return route.fulfill({status:200, body:gameData, headers:{'Access-Control-Allow-Origin':'*'}});
        const file = new URL(route.request().url()).pathname.split('/').pop();
        const bytes = files.size === 2 && files.get(file);
        served.push(file);
        return route.fulfill({status:bytes ? 200 : 404, body:bytes || '', headers:{'Access-Control-Allow-Origin':'*'}});
    });
    await page.goto(new URL('?faq',base).href,{waitUntil:'domcontentloaded'});
    await page.locator('#faq').waitFor();
    assert.equal(await page.evaluate(() => jb_data_origin?.kind === 'master' && jb_data_origin.digest),
        candidate.digest, 'Leaderboard did not use the verified Game Master candidate');
    await page.evaluate(() => {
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
    // Exercise both directions with the real paired files and no generated matrices in memory.
    const starts = await page.evaluate(() => {
        raidLeaderboardCache.clear();
        return window.starts;
    });
    served.length = 0;
    const released = views.filter(view => !view.options.unreleased);
    const upcoming = views.filter(view => view.options.unreleased);
    for (const {mode, options, board, scores} of [...released, ...upcoming.reverse()]) {
        const replay = await page.evaluate(options => window.runBoard(options), options);
        assert.ok(replay.saved);
        assert.equal(replay.starts, starts);
        assert.equal(replay.digest, board.digest);
        if (scores) assert.equal(replay.scores, scores);
        await page.waitForFunction(({mega, unreleased}) => [...raidLeaderboardCache.values()].some(({matrix, updated}) =>
            updated && matrix.settings.includeMegas !== mega && matrix.settings.includeUnreleased === unreleased),
            options, {timeout:10000});
        assert.deepEqual(served, ['attacker.json.gz', 'mega.json.gz'], 'Both tabs and release states share two downloads');
        console.log(mode, options.unreleased ? 'unreleased' : 'released', scores ? 'rebuilt' : 'unchanged',
            board.matrix.bosses.length, 'bosses', files.get(mode + '.json.gz').length, 'bytes per file');
    }
    for (const mega of [false,true]) {
        assert.equal(await page.evaluate(async mega => {
            const changed = GetRaidLeaderboardSnapshot(mega);
            changed.settings.party++;
            return await ReadRaidSnapshot(changed);
        },mega),null);
    }
    assert.deepEqual(errors,[]);
    for (const [path,content] of pending) await writeFile(path,content);
} finally {
    await browser.close();
}
