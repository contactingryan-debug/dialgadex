// Run against this checkout served on loopback. Replay both boards with the exact candidate.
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
    let bytes;
    let served = 0;
    await page.route('**/leaderboard-data/*.json.gz', route => {
        if (route.request().url().endsWith('/game-data.json.gz'))
            return route.fulfill({status:200, body:gameData, headers:{'Access-Control-Allow-Origin':'*'}});
        served++;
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
        window.runBoard = async mega => {
            raidLeaderboardCache.clear();
            history.replaceState({}, '', mega ? '?leaderboard&megas' : '?leaderboard');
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
    let bosses;
    for (const mode of ['attacker','mega']) {
        const mega = mode === 'mega';
        const path = join(directory, mode + '.json.gz');
        const version = await page.evaluate(mega => {
            SetRaidLeaderboardIncludeMegas(mega);
            return RaidInputVersion(GetRaidLeaderboardSnapshot());
        },mega);
        let previous;
        try {
            bytes = await readFile(path);
            previous = JSON.parse(gunzipSync(bytes));
        } catch (error) {
            if (error.code !== 'ENOENT') console.warn(mode, 'replacing invalid snapshot');
        }
        const starts = await page.evaluate(() => window.starts);
        let live;
        if (flag === '--force' || version !== previous?.version) {
            bytes = null;
            live = await page.evaluate(mega => window.runBoard(mega),mega);
            assert.equal(live.starts, starts+1);
            assert.equal(live.version,version);
            const matrix = await page.evaluate(() => JSON.stringify(raidLeaderboardMatrix));
            bytes = gzipSync(JSON.stringify({version, digest:live.digest, updated:new Date().toISOString(),
                matrix:JSON.parse(matrix)}));
            pending.push([path,bytes]);
        }
        const {matrix, digest} = JSON.parse(gunzipSync(bytes));
        assert.equal(matrix.settings.includeMegas,mega);
        assert.equal(matrix.settings.includeUnreleased,false);
        assert.ok(matrix.bosses.length && matrix.bosses.every(b=>b.bestEdps>0));
        if (bosses) assert.deepEqual(matrix.bosses,bosses);
        bosses = matrix.bosses;
        const count = served;
        const replay = await page.evaluate(mega => window.runBoard(mega),mega);
        assert.equal(served,count+1);
        assert.ok(replay.saved);
        assert.equal(replay.starts,live?.starts ?? starts);
        assert.equal(replay.digest,digest);
        if (live) assert.equal(replay.scores,live.scores);
        assert.equal(await page.evaluate(async () => {
            const changed = GetRaidLeaderboardSnapshot();
            changed.settings.party++;
            return await ReadRaidSnapshot(changed);
        }),null);
        console.log(mode,live ? 'rebuilt' : 'unchanged',bosses.length,'bosses',bytes.length,'bytes');
    }
    assert.deepEqual(errors,[]);
    for (const [path,content] of pending) await writeFile(path,content);
} finally {
    await browser.close();
}
