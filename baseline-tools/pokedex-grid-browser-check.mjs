import assert from 'node:assert/strict';
import {chromium, webkit} from 'playwright';

const base = process.env.FORK_URL;
if (!base) throw new Error('FORK_URL is required.');
const browser = await (process.env.POKEDEX_BROWSER === 'webkit' ? webkit : chromium).launch();
try {
    const page = await browser.newPage({viewport:{width:390,height:844}, hasTouch:true, isMobile:true, locale:'en-US'});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const grid = page.locator('#dex-party[aria-busy="false"]');
    const visit = async query => {
        await page.goto(new URL(query,base).href, {waitUntil:'domcontentloaded'});
        await grid.locator('a').first().waitFor({timeout:90000});
    };
    await visit('?p=800&f=Dawn_wings');
    assert.equal(await grid.locator('a').count(), 6);
    assert.equal(await grid.locator('.pokemon-sprite').count(), 6, 'Use the individual sprites in Top 6.');
    assert.equal(await grid.locator('.party-mega').count(), 1);
    assert.equal(await grid.locator('.party-xl').count(), 1);
    assert.deepEqual(await grid.locator('.party-name').allTextContents().then(x=>x.slice(0,2)),
        ['Shadow Darkrai','Dawn Wings Necrozma']);
    assert.deepEqual(await grid.locator('.strength-mark').allTextContents().then(x=>x.slice(0,2)), ['100%','100%']);
    assert.equal(await grid.locator('.party-move').count(), 12);
    await page.locator('#dex-all').tap();
    assert.equal(await grid.locator('a').count(), 12);
    assert.equal(await grid.locator('a[href*="p=491&"]').count(), 1);
    assert(await grid.locator('.party-mega:not(:has(.party-xl))').count() > 1);
    assert(await grid.locator('.party-mega.party-strong:not(:has(.party-xl))').count() > 0);
    await page.locator('#dex-more').tap();
    assert.equal(await grid.locator('a').count(), 24);
    assert.equal(await grid.locator('.strength-mark').count(), 24);
    // Check Back from a later row and when navigating to the same form.
    for (const target of [grid.locator('a').nth(14), grid.locator('a[href*="p=800&f=Dawn_wings"]')]) {
        const href = await target.getAttribute('href');
        await target.tap();
        const top = (await target.boundingBox()).y;
        await target.tap();
        await page.waitForURL(new URL(href, base).href);
        await grid.locator('a').first().waitFor();
        assert.equal(await grid.locator('a').count(), 6, 'A fresh visit starts at Top 6.');
        await page.goBack();
        await grid.locator('a').nth(23).waitFor();
        assert.equal(await target.getAttribute('href'), href);
        assert(Math.abs((await target.boundingBox()).y - top) < 3, 'Back restores the counter in its original position.');
    }
    await page.locator('#dex-top').tap();
    assert.equal(await grid.locator('a').count(), 6);
    await page.locator('#dex-filters').tap();
    await page.locator('#dex-all').tap();
    assert.equal(await grid.locator('a').count(), 12);
    assert.equal(await page.locator('#counters-filters input[value=offtype]').count(), 0);
    await page.locator('#dex-shadow').uncheck();
    await grid.locator('a').first().waitFor();
    assert.equal(await grid.locator('a').count(), 12);
    assert.equal(await grid.locator('.party-shadow').count(), 0);
    await page.locator('#dex-legendary').uncheck();
    await grid.locator('a').first().waitFor();
    assert(await page.evaluate(() => pokedexCounterData.party.every(c => !c.shadow && !c.class)));

    for (const [query,id,form,name] of [
        ['?p=36&f=Mega',646,'White','White Kyurem'],
        ['?p=889&f=Hero',150,'Mega','Mega Mewtwo X'],
        ['?p=898&f=Normal',655,'Mega','Mega Delphox'],
    ]) {
        await visit(query);
        const tile = grid.locator('a[href*="p=' + id + '&f=' + form + '&"]');
        await tile.tap();
        assert.equal(await tile.locator('.party-name').textContent(), name);
        assert.equal(await tile.locator('.party-move').count(), 2);
        assert(await tile.locator('.counter-metric').isVisible());
        if (id === 655) {
            assert.equal(await tile.locator('.party-xl').count(), 1);
            assert.equal(await tile.locator('.xl-clock').count(), 0);
            assert.match(await page.locator('#counters-catch-note').innerText(), /Calyrex.*Projected/);
        }
        await tile.tap();
        await page.waitForFunction(([id,form]) => current_pkm_obj?.id === id && current_pkm_obj.form === form, [id,form]);
        await grid.locator('a').first().waitFor();
        await page.waitForLoadState('networkidle');
        assert.equal(await page.locator('#pokedex h1').innerText(), id === 646 ? 'Kyurem' : name);
        if (id === 646) assert.equal(await page.locator('.profile-form').innerText(), 'White');
    }
    // Existing preview bookmarks and ordinary Pokédex links now show the same compact grid.
    const scores = () => grid.locator('a').evaluateAll(items => items.map(a =>
        [a.ariaLabel, a.getAttribute('aria-description'), a.querySelector('.strength-mark').textContent]));
    await visit('?p=36&f=Mega&compact');
    const preview = await scores();
    assert.equal(await grid.locator('a[href*="compact"]').count(), 0, 'New links should use ordinary Pokédex URLs.');
    await visit('?p=36&f=Mega');
    assert.deepEqual(await scores(), preview);
    assert.equal(await grid.locator('.party-name:visible').count(), 0, 'Keep names off the lineup until inspection.');
    assert((await grid.boundingBox()).height < 300, 'Keep both rows compact on a 390px phone.');
    for (const width of [320,390,1200]) {
        await page.setViewportSize({width,height:844});
        const layout = await grid.locator('a').evaluateAll(items => items.map(a => {
            const box = el => el.getBoundingClientRect();
            const moves = [...a.querySelectorAll('.party-move')];
            const icons = moves.map(m => box(m.querySelector('.pokemon-type')));
            const art = a.querySelector('.party-art'), mark = box(a.querySelector('.strength-mark'));
            return {
                top:box(art).top, framed:getComputedStyle(art).boxShadow !== 'none',
                scoreInCorner:mark.left - box(art).left < 10 && mark.top - box(art).top < 10,
                aligned:Math.abs(icons[0].x - icons[1].x) < 1,
                fits:moves.every(m => m.scrollWidth <= m.clientWidth + 1 && box(m).width <= box(a).width + 1),
                colored:moves.every(m => getComputedStyle(m).backgroundColor !== 'rgba(0, 0, 0, 0)'),
                fitted:box(moves[0]).width < box(a).width - 4,
            };
        }));
        assert.equal(new Set(layout.map(x => x.top)).size, 2);
        assert(layout.every(x => !x.framed && x.scoreInCorner && x.aligned && x.fits && x.colored));
        assert(layout.some(x => x.fitted), 'Short moves should hug their contents.');
    }
    await page.setViewportSize({width:390,height:844});
    const white = grid.locator('a[href*="p=646&f=White"]');
    await white.tap();
    assert(await white.locator('.party-name').isVisible());
    assert(await white.locator('.counter-metric').isVisible());
    await white.tap();
    await page.waitForURL(url => url.searchParams.get('p') === '646' && !url.searchParams.has('compact'));
    await grid.locator('a').first().waitFor();
    assert.equal(await grid.locator('.party-name:visible').count(), 0, 'Use the compact layout after navigating.');
    await page.goBack();
    await white.waitFor();
    await white.tap();
    await page.locator('#dex-all').tap();
    assert.equal(await grid.locator('.party-move').count(), 24);
    assert.equal(await grid.locator('.counter-metric:visible').count(), 0, 'A changed list should start with the artwork unobstructed.');

    await visit('?p=898&f=Normal');
    const checkWeaknesses = async () => {
        await grid.locator('a').first().waitFor();
        const {actual, expected} = await page.evaluate(() => {
            const weaknesses = [...GetTypesEffectivenessAgainstTypes(current_pkm_obj.types)]
                .filter(([, multiplier]) => multiplier > 1.01)
                .sort((a, b) => b[1] - a[1]).map(([type]) => type);
            const attacks = [...document.querySelectorAll('#dex-party a')].map(link =>
                link.querySelector('.party-move:last-child .pokemon-type')?.dataset.type);
            const expected = [...new Set([...attacks.filter(type => weaknesses.includes(type)), ...weaknesses])];
            return {actual:[...document.querySelectorAll('#dex-weaknesses .pokemon-type')].map(el => el.dataset.type), expected};
        });
        assert.deepEqual(actual, expected, 'Weakness icons must follow the charged moves currently shown.');
    };
    await checkWeaknesses();
    for (const button of ['#dex-all', '#dex-more', '#dex-filters', '#dex-mega',
        '#counters-xl-only', '#dex-top', '#dex-shadow', '#dex-unreleased']) {
        await page.locator(button).tap();
        await checkWeaknesses();
    }
    assert.deepEqual(errors, []);
    console.log('Pokédex Top 6, expanded ranking, counter labels, filters and booster projections passed.');
} finally { await browser.close(); }
