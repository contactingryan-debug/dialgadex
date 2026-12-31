import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {checkMatchupTitles} from './matchup-titles.mjs';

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
    assert.equal(await page.locator('#additional-containers a[aria-current=page]:has(.container-selected)').getAttribute('href'), '?p=398&f=Mega');
    assert.equal(await page.locator('#pokedex-details + #pokedex-navigation #main-container a:has(.pokemon-name)')
        .getAttribute('href'), '?p=398&f=Normal');
    assert.deepEqual(await page.locator('#pokedex-details .card-title').allTextContents(), ['Best Against']);
    assert.equal(await page.locator('#counters-filters').isVisible(), true,
        'A direct #counters link also opens movesets and filters.');
    assert.equal(await page.locator('#pokedex-page .footnotes, #pokemon-data-details').count(), 0);
    assert.equal(await page.evaluate(() => GetRaidLeaderboardIncludeMegas()), false);
    async function compare(mega) {
        const expected = await page.evaluate(mega => {
            const matrix = raidLeaderboardCache.get(JSON.stringify(GetRaidLeaderboardSnapshot(mega))).matrix;
            const {rows} = ScoreRaidMatrix(matrix, {scoring:mega ? 'mega-xl' : 'elite', superMaxOnly:true});
            const builds = rows.filter(row => row.id === current_pkm_obj.id && row.form === current_pkm_obj.form);
            const points = m => {
                const value = m.weightedPoints.toLocaleString('en-US', {maximumFractionDigits:2});
                return value + (value === '1' ? ' point' : ' points');
            };
            return builds.flatMap(row => {
                const ranked = row.matchups.filter(m => m.points > 1e-10)
                    .sort((a,b) => b.weightedPoints-a.weightedPoints || b.ratio-a.ratio || a.bossIndex-b.bossIndex);
                const groups = Object.values(Object.groupBy(ranked, m => JSON.stringify([m.fm,m.cm])));
                const entries = groups.map(matches => ({
                    moves:['fm','cm'].map(k => GetMoveLink(matches[0][k], matches[0][k+'Type'], matches[0][k+'Elite']).text()),
                    grids:Object.values(Object.groupBy(matches, points)).map(grid => grid.map(m => {
                        const boss = matrix.bosses[m.bossIndex];
                        return [boss.id+'/'+boss.form, String(boss.id), boss.form, '#counters', '('+points(m)+')'];
                    })),
                }));
                if (builds.length > 1 || row.shadow || GetRaidLeaderboardHiddenPowerType(row))
                    entries.unshift({build:RaidLeaderboardName(row).text()});
                return entries;
            });
        }, mega);
        assert(expected.length);
        assert.equal(await panel.locator('.card-header').innerText(), 'Best Against');
        assert.equal(await panel.locator('.raid-point-guide').count(), 0);
        await checkMatchupTitles(panel);
        const descriptions = panel.locator('.raid-point-description:visible');
        assert.equal(await descriptions.count(), await panel.locator('.raid-point-group').count());
        assert.match(await descriptions.first().innerText(), mega ? /XL booster/ : /Best non-Mega eDPS|5% below best/);
        assert.equal(await panel.locator('.raid-moveset-count, .raid-preview-header').count(), 0);
        assert.doesNotMatch(await panel.innerText(), /\bL\d+\b/);
        const entries = panel.locator('.matchup-build, .raid-moveset-group');
        assert.deepEqual(await entries.evaluateAll(items => items.map(item => {
            if (item.matches('.matchup-build')) return {build:item.textContent.trim()};
            const heading = item.querySelector('.raid-matchup-moves');
            const moves = Array.from(heading.querySelectorAll('button .type-text'), el => el.textContent);
            if (heading.textContent.replace(/\s/g,'') !== moves.join('').replace(/\s/g,''))
                throw new Error('Expected only the two moves in the heading: ' + heading.textContent);
            const grids = Array.from(item.querySelectorAll('.raid-matchups'), grid =>
                Array.from(grid.querySelectorAll('a.raid-matchup[data-boss]'), link => {
                    const {searchParams,hash} = new URL(link.href);
                    return [link.dataset.boss, searchParams.get('p'), searchParams.get('f'), hash,
                        grid.closest('.raid-point-group').querySelector('.raid-points').textContent];
                }));
            return {moves, grids};
        })), expected, 'Keep each build, moveset and displayed point value separate.');
        assert.equal(await panel.locator('a:visible').count(), expected.flatMap(entry => entry.grids?.flat() || []).length);
        assert(await panel.locator('.raid-matchups').evaluateAll(grids => grids.every(grid =>
            grid.scrollWidth <= grid.clientWidth + 1 && grid.scrollHeight <= grid.clientHeight + 1
            && getComputedStyle(grid).gridTemplateColumns.split(' ').length === Math.min(4,grid.children.length))),
            'Mobile matchup grids must fit four columns including gaps.');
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
    const forms = page.locator('#additional-containers');
    assert(await forms.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    assert(Math.abs((await forms.locator(':scope > *').first().boundingBox()).width /
        (await forms.boundingBox()).width - .25) < .01);
    const filters = page.locator('#dex-filters');
    await filters.press('Enter');
    await page.locator('#counters-filters').waitFor();
    await filters.press('Escape');
    assert.equal(await page.locator('#counters-filters').isVisible(), false);
    const grid = page.locator('#dex-party');
    for (const width of [320,360,390,768,1120]) {
        await page.setViewportSize({width,height:800});
        assert(await grid.evaluate(el => el.scrollWidth <= el.clientWidth + 1
            && getComputedStyle(el).gridTemplateColumns.split(' ').length === 3));
        for (const index of [0,2,5]) {
            const cell = grid.locator('a').nth(index);
            await cell.hover();
            await cell.locator('.counter-metric').waitFor();
            assert(await cell.evaluate(el => {
                const box = el.getBoundingClientRect();
                const metric = el.querySelector('.counter-metric').getBoundingClientRect();
                const percent = el.querySelector('.strength-mark').getBoundingClientRect();
                const art = el.querySelector('.counter-art').getBoundingClientRect();
                return box.left >= 0 && box.right <= innerWidth
                    && metric.left >= art.left && metric.right <= art.right && metric.bottom <= art.bottom
                    && metric.top >= percent.bottom && el.querySelector('.party-name').offsetHeight > 0
                    && el.scrollWidth <= el.clientWidth + 1 && el.querySelectorAll('.party-move').length === 2;
            }), 'Keep the two moves and the raw metric in bounds without covering the percentage.');
        }
    }
    await page.setViewportSize({width:360,height:800});
    assert.equal(await page.locator('#containers-father .img-container:visible').count(), 3);
    await page.evaluate(() => LoadPokedexAndUpdateURL(GetPokeDexMon(800, 'Dawn_wings')));
    await page.waitForFunction(() => current_pkm_obj.id === 800 && document.querySelector('#best-against a'));
    await compare(false);
    const split = panel.locator('.raid-point-group').filter({hasText:'(0.5 points)'});
    assert.deepEqual(await split.locator('.raid-point-description').allTextContents(),
        ['2 ÷ 4 Deoxys forms', '2 ÷ 4 Deoxys forms']);
    const move = panel.locator('.raid-matchup-moves button').first();
    await move.press('Enter');
    await page.locator('#move-edit[open]').waitFor();
    await page.locator('#move-edit .dialog-close').click();
    await page.locator('#move-edit[open]').waitFor({state:'hidden'});
    await page.evaluate(() => LoadPokedexAndUpdateURL(GetPokeDexMon(10, 'Normal')));
    await page.waitForFunction(() => current_pkm_obj.id === 10 && document.querySelector('#best-against').hidden
        && document.querySelector('#dex-party a'));
    assert.equal(await links.count(), 0);
    // A late result for the same form must never replace a newer party or its weakness order.
    const sync = await page.evaluate(async () => {
        const search = GetStrongestVersus, pending = [];
        const row = document.getElementById('dex-weaknesses');
        const party = document.getElementById('dex-party');
        const state = () => [party.ariaBusy, getComputedStyle(row).visibility, row.offsetHeight,
            party.querySelectorAll('a').length, [...row.children].map(el => el.dataset.type)];
        try {
            GetStrongestVersus = () => new Promise(resolve => pending.push(resolve));
            const older = LoadPokedexCounters(), newer = LoadPokedexCounters();
            const loading = state();
            pending[1]([{id:150, name:'Mewtwo', form:'Normal', rat:10, cm_type:'Rock'}]);
            await newer;
            const ready = state();
            pending[0]([]);
            await older;
            return {loading, ready, late:state()};
        } finally {
            GetStrongestVersus = search;
        }
    });
    assert(sync.loading[2] > 0);
    assert.deepEqual(sync.loading.slice(0,4), ['true','hidden',sync.ready[2],0]);
    assert.deepEqual(sync.ready.slice(0,4), ['false','visible',sync.ready[2],1]);
    assert.equal(sync.ready[4][0], 'Rock');
    assert.deepEqual(sync.late, sync.ready);
    assert.deepEqual(errors, []);
    console.log('Pokédex movesets, point groups, counter links, Shadow builds and empty results passed.');
} finally { await browser.close(); }
