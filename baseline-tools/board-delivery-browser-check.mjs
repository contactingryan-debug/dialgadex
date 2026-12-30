// Use an isolated browser and synthetic matrices. Do not depend on live GitHub files.
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {chromium, webkit} from 'playwright';

const base = process.env.FORK_URL;
if (!base) throw new Error('FORK_URL is required.');
const browser = await (process.env.BOARD_BROWSER === 'webkit' ? webkit : chromium).launch();
try {
    const page = await browser.newPage({serviceWorkers:'block'});
    const requests = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const headers = {'Access-Control-Allow-Origin':'*'};
    let primary = 503, alternate = 200, body, fullRefBody;
    await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin === new URL(base).origin) {
            if (url.search === '?test-boards') return route.fulfill({contentType:'text/html',
                body:'<script src="scripts/dataload.js"></script><script src="scripts/raid-points.js"></script>' +
                    '<script src="scripts/raid-leaderboard.js"></script>'});
            return route.continue();
        }
        const api = url.host === 'api.github.com';
        if (api) {
            assert.equal(url.searchParams.get('ref'), 'leaderboard-data');
            assert.equal(route.request().headers().accept, 'application/vnd.github.raw+json');
            assert.ok(url.pathname.startsWith('/repos/contactingryan-debug/dialgadex/contents/'));
        } else assert.equal(url.host, 'raw.githubusercontent.com');
        if (url.pathname.includes('/refs/heads/leaderboard-data/')) {
            requests.push('full/' + url.pathname.split('/').at(-1));
            return route.fulfill({headers, body:fullRefBody});
        }
        requests.push((api ? 'api/' : 'raw/') + url.pathname.split('/').at(-1));
        const status = api ? alternate : primary;
        if (status === 'abort') return route.abort();
        if (status === 'timeout') return;
        return route.fulfill({headers, status, body:status === 200 ? body : ''});
    });
    await page.goto(new URL('?test-boards', base).href);
    const defaults = {settings:{party:1, includeUnreleased:false, preview:false, includeMegas:true}, moves:[1,2]};
    const future = snapshot => ({settings:{...snapshot.settings, includeUnreleased:true, preview:true}, moves:[1,2,3]});
    const read = (snapshot = defaults) => page.evaluate(data => ReadRaidSnapshot(data), snapshot);
    const make = snapshot => page.evaluate(async data => {
        const matrix = {settings:data.settings, bosses:[1], attackers:[1]};
        return {updated:'2026-01-01T00:00:00Z', version:await RaidInputVersion(data),
            digest:await RaidFingerprint(matrix), matrix};
    }, snapshot);
    const pack = data => gzipSync(JSON.stringify(data));
    const valid = await make(defaults);
    body = pack(valid);
    assert.deepEqual((await read())?.matrix, valid.matrix, '503 should recover through GitHub Contents');
    assert.deepEqual(requests.splice(0), ['raw/mega.json.gz','api/mega.json.gz']);
    // A browser can lose Cache Storage on navigation even when a write appeared
    // to succeed. A verified file must survive in IndexedDB in this case.
    await page.evaluate(() => caches.delete('palkiadex-raid-boards-v1'));
    await page.reload();
    assert.equal((await read())?.updated, valid.updated);
    assert.deepEqual(requests, [], 'a reload can reuse only a matching verified board');
    primary = 200;
    // A matching current-only file remains useful. Upgrade it on first Unreleased access.
    const upcoming = future(defaults);
    const projected = await make(upcoming);
    body = pack({...valid, unreleased:projected});
    assert.deepEqual((await read(upcoming))?.matrix, projected.matrix);
    assert.deepEqual(requests.splice(0), ['raw/mega.json.gz']);
    await page.reload();
    assert.deepEqual((await read(upcoming))?.matrix, projected.matrix);
    assert.deepEqual((await read())?.matrix, valid.matrix);
    assert.deepEqual(requests, [], 'a direct Unreleased visit and the reverse switch reuse one file');
    assert.equal(await read({...upcoming,settings:{...upcoming.settings,preview:false}}), null);
    assert.deepEqual(requests, [], 'non-default Data Preview must use the calculator');
    for (const changed of [{...defaults, moves:[2]}, {...defaults, settings:{...defaults.settings,party:2}}]) {
        assert.equal(await read(changed), null);
        assert.deepEqual(requests.splice(0), ['raw/mega.json.gz']);
    }
    const attacker = {...defaults,settings:{...defaults.settings,includeMegas:false}};
    const other = await make(attacker);
    const futureAttacker = future(attacker);
    const forecast = await make(futureAttacker);
    for (const unreleased of [undefined, other, projected, {...forecast,digest:'bad'}, {...forecast,updated:'bad'},
            {...forecast,version:'stale'}, {...forecast,matrix:other.matrix,digest:other.digest}]) {
        body = pack({...other, unreleased});
        assert.equal(await read(futureAttacker), null, 'reject a missing, corrupt or mismatched Unreleased board');
        assert.deepEqual(requests.splice(0), ['raw/attacker.json.gz']);
    }
    for (const invalid of [pack(valid), pack({...other,digest:'bad'}), pack({...other,updated:'bad'}),
            pack({...other,matrix:valid.matrix,digest:valid.digest}), body.subarray(0,20)]) {
        body = invalid;
        assert.equal(await read(attacker), null);
        assert.deepEqual(requests.splice(0), ['raw/attacker.json.gz']);
    }
    body = pack(other);
    primary = 404;
    assert.equal(await read(attacker), null, 'a missing candidate must still allow a forced rebuild');
    assert.deepEqual(requests.splice(0), ['raw/attacker.json.gz']);
    primary = 'abort';
    alternate = 503;
    assert.equal(await read(attacker), null);
    assert.deepEqual(requests.splice(0), ['raw/attacker.json.gz','api/attacker.json.gz']);
    alternate = 200;
    primary = 'timeout';
    assert.deepEqual((await read(attacker))?.matrix, other.matrix);
    assert.deepEqual(requests.splice(0), ['raw/attacker.json.gz','api/attacker.json.gz']);
    assert.deepEqual((await read())?.matrix, valid.matrix);
    assert.deepEqual(requests, [], 'both modes fit independently');
    // Cached bytes get the same validation as downloads. A bad digest
    // must force another fetch even with identical settings and version.
    assert.equal(await page.evaluate(bytes => RaidBoardBytes('mega', new Uint8Array(bytes).buffer),
        [...pack({...valid,digest:'bad'})]), true);
    primary = 200;
    body = pack(valid);
    assert.deepEqual((await read())?.matrix, valid.matrix);
    assert.deepEqual(requests.splice(0), ['raw/mega.json.gz']);
    body = pack(other);
    // Retain Cache Storage for browsers denying IndexedDB. A corrupt legacy
    // file must also fail verification and be replaced by a fresh download.
    await page.evaluate(() => Object.defineProperty(window, 'indexedDB', {
        configurable:true, get(){ throw Error('denied'); }
    }));
    assert.deepEqual((await read(attacker))?.matrix, other.matrix);
    assert.deepEqual(requests.splice(0), ['raw/attacker.json.gz']);
    await page.evaluate(async bytes => {
        const cache = await caches.open('palkiadex-raid-boards-v1');
        const key = (await cache.keys()).find(r => r.url.endsWith('/attacker.json.gz'));
        await cache.put(key, new Response(new Uint8Array(bytes)));
    }, [...pack({...other,digest:'bad'})]);
    assert.deepEqual((await read(attacker))?.matrix, other.matrix);
    assert.deepEqual(requests.splice(0), ['raw/attacker.json.gz']);
    await page.evaluate(() => Object.defineProperty(window, 'caches', {
        configurable:true, get(){ throw Error('denied'); }
    }));
    body = pack({...other, unreleased:forecast});
    assert.deepEqual((await read(attacker))?.matrix, other.matrix);
    assert.deepEqual(requests.splice(0), ['raw/attacker.json.gz']);
    assert.deepEqual((await read(futureAttacker))?.matrix, forecast.matrix);
    assert.deepEqual(requests, [], 'the first switch needs no second download even without persistent storage');
    body = pack({...other, unreleased:{...forecast,digest:'bad'}});
    assert.deepEqual((await read(attacker))?.matrix, other.matrix, 'a corrupt sibling cannot invalidate the current board');
    assert.deepEqual(requests.splice(0), ['raw/attacker.json.gz']);
    assert.equal(await read(futureAttacker), null, 'a preloaded sibling must pass its own digest check');
    assert.deepEqual(requests.splice(0), ['raw/attacker.json.gz']);
    // A tab selection and a change of release state may arrive during the same download.
    body = pack({...other, unreleased:forecast});
    const concurrent = await page.evaluate(inputs => Promise.all(inputs.map(data =>
        LoadRaidMatrix(data, raidLeaderboardRequest))), [attacker, attacker, futureAttacker]);
    assert.deepEqual(concurrent, [other.matrix, other.matrix, forecast.matrix]);
    assert.deepEqual(requests.splice(0), ['raw/attacker.json.gz'], 'concurrent requests share the paired file');
    // A failed background load must neither calculate nor poison a later tab selection.
    primary = 404;
    const missing = page.waitForResponse('**/mega.json.gz', {timeout:5000});
    assert.deepEqual(await page.evaluate(data => {
        window.workerStarts = 0;
        window.Worker = class extends Worker {
            constructor(...args) { super(...args); window.workerStarts++; }
        };
        return LoadRaidMatrix(data, raidLeaderboardRequest, {preloadOther:true});
    }, attacker), other.matrix);
    await missing;
    await page.waitForFunction(() => !raidBoardReads.size);
    assert.equal(await page.evaluate(() => window.workerStarts), 0);
    assert.deepEqual(requests.splice(0), ['raw/mega.json.gz']);
    primary = 200;
    body = pack({...valid, unreleased:projected});
    const retried = await page.evaluate(async ([data, custom]) => {
        let done = false;
        const loading = LoadRaidMatrix(data, raidLeaderboardRequest).then(matrix => { done = true; return matrix; });
        const skipped = await GetSavedRaidBoard(custom, JSON.stringify(custom));
        return {skipped, waited:done, matrix:await loading};
    }, [defaults, {...upcoming, settings:{...upcoming.settings,preview:false}}]);
    assert.deepEqual(retried, {skipped:null, waited:false, matrix:valid.matrix},
        'turning off Data Preview must not wait for the default board');
    assert.deepEqual(requests.splice(0), ['raw/mega.json.gz']);
    body = pack(other);
    await page.evaluate(() => Object.defineProperty(window, 'indexedDB', {value:{open:() => ({})}}));
    assert.deepEqual((await read(attacker))?.matrix, other.matrix, 'a stalled database cannot block rendering');
    assert.deepEqual(requests.splice(0), ['raw/attacker.json.gz']);
    for (const stall of ['open','match','put']) {
        await page.evaluate(stall => {
            Object.defineProperty(window, 'indexedDB', {value:null});
            const blocked = () => new Promise(() => {});
            Object.defineProperty(window, 'caches', {value:{
                open:stall === 'open' ? blocked : async () => ({
                    match:stall === 'match' ? blocked : async () => null,
                    put:stall === 'put' ? blocked : async () => {},
                }),
            }});
        },stall);
        let timer;
        try {
            const result = await Promise.race([read(attacker),
                new Promise((_,reject) => {timer = setTimeout(() => reject(Error('Stalled ' + stall)), 3000);})]);
            assert.deepEqual(result?.matrix, other.matrix);
            assert.deepEqual(requests.splice(0), ['raw/attacker.json.gz']);
        } finally { clearTimeout(timer); }
    }
    // The short branch URL can still serve the last build just after a refresh.
    await page.evaluate(() => {
        jb_data_origin = {kind:'master'};
        Object.defineProperty(window, 'caches', {value:null});
    });
    const stale = {...other, version:'0'.repeat(64)};
    body = pack(stale);
    fullRefBody = pack({...other, unreleased:forecast});
    assert.deepEqual((await read(attacker))?.matrix, other.matrix);
    assert.deepEqual(requests.splice(0), ['raw/attacker.json.gz', 'full/attacker.json.gz']);
    assert.deepEqual((await read(futureAttacker))?.matrix, forecast.matrix);
    assert.deepEqual(requests, [], 'The verified replacement must also supply the paired rankings');
    for (const invalid of [stale, {...other, digest:'bad'}]) {
        fullRefBody = pack(invalid);
        assert.equal(await read(attacker), null);
        assert.deepEqual(requests.splice(0), ['raw/attacker.json.gz', 'full/attacker.json.gz']);
    }
    assert.equal(await read({...attacker, settings:{...attacker.settings, party:2}}), null);
    assert.deepEqual(requests.splice(0), ['raw/attacker.json.gz'], 'Custom settings cannot use the replacement');
    assert.deepEqual(errors, []);
    console.log('Verified both release states, tab preloading, shared requests, reload, storage failures, invalid data and retries.');
} finally {
    await browser.close();
}
