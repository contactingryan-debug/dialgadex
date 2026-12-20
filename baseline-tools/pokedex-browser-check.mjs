import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const base = process.env.FORK_URL;
if (!base) throw new Error('FORK_URL is required.');
const options = {headless:true};
const browser = await chromium.launch(options);
try {
    const page = await browser.newPage({viewport:{width:360,height:800}, locale:'en-US',
        ignoreHTTPSErrors:process.env.PLAYWRIGHT_IGNORE_HTTPS_ERRORS === '1'});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const panel = page.locator('#best-against');
    const links = panel.locator('a');
    await page.goto(new URL('?p=398&f=Mega#counters', base).href, {waitUntil:'domcontentloaded'});
    await links.first().waitFor({timeout:120000});
    assert.equal(await page.locator('#pokedex .img-container').count(), 1);
    assert.equal(await page.locator('#pokedex h1').innerText(), 'Mega Staraptor');
    assert.equal(await page.locator('#pokedex .container-selected').count(), 0);
    assert.equal(await page.locator('#additional-containers .container-selected + a').getAttribute('href'), '?p=398&f=Mega');
    assert.equal(await page.locator('#pokedex-details + #pokedex-navigation #main-container .pokemon-name')
        .getAttribute('href'), '?p=398&f=Normal');
    assert.deepEqual(await page.locator('#pokedex-details .card-title').allTextContents(), ['Raid Counters', 'Best Against']);
    assert.equal(await page.locator('#pokedex-page .footnotes, #pokemon-data-details').count(), 0);
    assert.equal(await page.evaluate(() => GetRaidLeaderboardIncludeMegas()), false);
    async function compare(mega) {
        const expected = await page.evaluate(mega => {
            const matrix = raidLeaderboardCache.get(JSON.stringify(GetRaidLeaderboardSnapshot(mega))).matrix;
            const {rows} = ScoreRaidMatrix(matrix, {scoring:mega ? 'mega-xl' : 'elite', superMaxOnly:true});
            return rows.filter(row => row.id === current_pkm_obj.id && row.form === current_pkm_obj.form)
                .flatMap(row => row.matchups.filter(m => m.points > 1e-10)
                    .sort((a,b) => b.weightedPoints-a.weightedPoints || b.ratio-a.ratio || a.bossIndex-b.bossIndex)
                    .map(m => {
                        const boss = matrix.bosses[m.bossIndex];
                        return [String(boss.id),boss.form,m.weightedPoints.toFixed(2) + ' points'];
                    }));
        }, mega);
        assert(expected.length);
        assert.deepEqual(await links.evaluateAll(items => items.map(item => {
            const params = new URL(item.href).searchParams;
            return [params.get('p'),params.get('f'),item.querySelector('strong').textContent];
        })), expected);
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    }
    await compare(true);
    const target = await links.first().getAttribute('href');
    await links.first().click();
    await page.waitForFunction(url => location.href === url && document.activeElement.id === 'counters'
        && String(current_pkm_obj.id) === new URL(url).searchParams.get('p'), new URL(target, base).href);
    await page.evaluate(() => LoadPokedexAndUpdateURL(GetPokeDexMon(150, 'Normal')));
    await panel.locator('.shadow-text').first().waitFor({timeout:120000});
    await compare(false);
    assert.equal(await page.locator('#main-container .container-selected').count(), 1);
    assert.equal(await page.locator('#pokedex h1').innerText(), 'Mewtwo');
    for (const selector of ['#counters-grid', '.matchup-grid', '#additional-containers']) {
        const grid = page.locator(selector).first();
        assert(await grid.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
        const first = grid.locator(':scope > *').first();
        assert(Math.abs((await first.boundingBox()).width / (await grid.boundingBox()).width - .25) < .01);
    }
    assert.equal(await page.locator('#containers-father .img-container:visible').count(), 3);
    await page.evaluate(() => LoadPokedexAndUpdateURL(GetPokeDexMon(10, 'Normal')));
    await page.waitForFunction(() => current_pkm_obj.id === 10 && document.querySelector('#best-against').hidden
        && document.querySelector('.counters-rat-row'));
    assert.equal(await links.count(), 0);
    assert.deepEqual(errors, []);
    console.log('Pokédex matchups, points, counter links, Shadow builds and empty results passed.');
} finally { await browser.close(); }
