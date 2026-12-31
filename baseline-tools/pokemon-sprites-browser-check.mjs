import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const base = process.env.FORK_URL;
if (!base) throw new Error('FORK_URL is required.');
const options = {headless:true};
if (process.env.PLAYWRIGHT_PROXY) {
    const proxy = new URL(process.env.PLAYWRIGHT_PROXY);
    options.proxy = {server:proxy.origin, bypass:'<-loopback>,127.0.0.1,localhost'};
}
const browser = await chromium.launch(options);
try {
    const page = await browser.newPage({viewport:{width:1100,height:900}, locale:'en-US',
        reducedMotion:'no-preference', ignoreHTTPSErrors:process.env.PLAYWRIGHT_IGNORE_HTTPS_ERRORS === '1'});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const selected = page.locator('#pokedex .img-container');
    const art = async (end, parent = selected) => {
        await parent.locator('img.pokemon-img:not([hidden])[src$="' + end + '"]').waitFor({state:'visible'});
        assert.equal(await parent.locator('.loading').count(), 0);
    };
    const go = async search => {
        const start = new URL(base);
        start.search = search;
        await page.goto(start.href, {waitUntil:'domcontentloaded'});
        await selected.waitFor({timeout:120000});
    };
    await go('?p=6&f=Mega');
    await art('/black-white/animated/10034.gif');
    const badges = page.locator('#pokedex .profile-details .pokemon-type');
    assert.deepEqual(await badges.allTextContents(), ['Fire', 'Dragon']);
    assert.deepEqual(await badges.locator('img').evaluateAll(images =>
        images.map(img => [img.alt, img.src.split('/').pop()])), [
        ['', 'POKEMON_TYPE_FIRE.png'], ['', 'POKEMON_TYPE_DRAGON.png'],
    ]);
    assert(await badges.evaluateAll(tags => new Set(tags.map(tag =>
        getComputedStyle(tag).backgroundColor)).size === 2), 'Tint each badge by battle type.');
    assert.equal(await page.locator('#pokedex-navigation .pokemon-type').count(), 0);
    assert.match(await selected.getAttribute('aria-label'), /Mega Charizard X/);
    await selected.press('Space');
    await art('/black-white/animated/shiny/10034.gif');
    assert.equal(await selected.getAttribute('aria-pressed'), 'true');
    await page.emulateMedia({reducedMotion:'reduce'});
    await art('/black-white/shiny/10034.png');
    assert.equal(await selected.locator('.shiny-marker').count(), 1);
    assert.equal(await page.locator('.pokemon-sprite[src$=".gif"]').count(), 0);
    await page.emulateMedia({reducedMotion:'no-preference'});
    await art('/black-white/animated/shiny/10034.gif');
    assert.equal(await selected.locator('.shiny-marker').count(), 1);
    await selected.press('Enter');
    await art('/black-white/animated/10034.gif');
    const dexParty = page.locator('#dex-party');
    assert.equal(await dexParty.count(), 1, 'Put a compact party below the Pokédex profile.');
    await dexParty.locator('a').first().waitFor();
    assert.equal(await dexParty.locator('a').count(), 6);
    assert.equal(await page.locator('#counters-filters').isVisible(), false);
    await dexParty.locator('.counter-art .pokemon-sprite').first().waitFor({timeout:120000});
    await dexParty.locator('.counter-art .loading').first().waitFor({state:'detached'});
    assert(await dexParty.locator('a').evaluateAll(cells => cells.length === 6 && cells.every(cell => {
        const image = cell.querySelector('.pokemon-sprite')?.getBoundingClientRect();
        const art = cell.querySelector('.counter-art').getBoundingClientRect();
        const move = cell.querySelector('.party-move').getBoundingClientRect();
        return image && image.bottom <= art.bottom + 1 && art.bottom <= move.top && image.width <= cell.clientWidth + 1;
    })), 'Keep the animated counter art inside its aura above the moves.');
    await page.locator('#dex-all').press('Enter');
    assert.equal(await dexParty.locator('.counter-art').count(), 12, 'Load the next six sprites only on expansion.');

    // Simulate failures on both mirrors. Never show normal colors with the shiny marker.
    const fail = route => route.fulfill({status:404});
    await page.route('**/black-white/animated/shiny/10034.gif', fail);
    await selected.click();
    await art('/black-white/shiny/10034.png');
    await selected.click();
    await art('/black-white/animated/10034.gif');
    // Use different forms so a decoded image in memory cannot bypass the failure routes.
    const normal = page.locator('#main-container .img-container');
    await page.route('**/black-white/animated/shiny/6.gif', fail);
    await page.route('**/black-white/shiny/6.png', fail);
    await normal.click();
    await art('/black-white/animated/6.gif');
    await selected.click();
    await art('/pogo-shiny-256/charizard.png');
    const y = page.locator('#additional-containers').getByRole('link', {name:/Mega Charizard Y/});
    await page.route('**/black-white/animated/shiny/10035.gif', fail);
    await page.route('**/black-white/shiny/10035.png', fail);
    await page.route('**/pogo-shiny-256/charizard-megay.png', fail);
    await y.click();
    await art('/black-white/animated/10035.gif');
    await selected.click();
    await art('/black-white/animated/10035.gif');
    assert.equal(await selected.getAttribute('aria-pressed'), 'false');
    assert.equal(await selected.locator('.shiny-marker').count(), 0);
    await page.locator('#additional-containers').getByRole('link', {name:/Mega Charizard X/}).click();
    await art('/black-white/animated/10034.gif');
    await selected.evaluate(button => { button.click(); button.click(); });
    await art('/black-white/animated/10034.gif');
    assert.equal(await selected.locator('.pokemon-img').count(), 1);

    // An empty ranking retains three columns and respects the motion preference.
    await page.locator('#dex-party .counter-art').first().waitFor();
    await page.setViewportSize({width:375,height:812});
    await page.emulateMedia({reducedMotion:'reduce'});
    assert(await page.evaluate(() => {
        const grid = document.getElementById('dex-party');
        const count = () => getComputedStyle(grid).gridTemplateColumns.split(' ').length;
        const before = count();
        ResetPokedexCounters();
        return before === 3 && count() === before;
    }));
    await page.locator('#counters-loading span').waitFor();
    assert(!await page.locator('#counters-loading img').isVisible());
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.locator('#counters-loading img').waitFor();
    await page.setViewportSize({width:1100,height:900});

    // Even a total outage must terminate with an identifiable form.
    await page.route('**/black-white/animated/10044.gif', fail);
    await page.route('**/black-white/10044.png', fail);
    await page.route('**/pogo-256/mewtwo-megay.png', fail);
    await go('?p=150&f=MegaY');
    await page.locator('#pokedex .img-container:disabled').waitFor();
    assert.equal(await selected.textContent(), 'Mega Mewtwo Y');
    assert.equal(await selected.locator('img').count(), 0);

    await go('?p=150&f=A');
    await art('/pogo-256/mewtwo-a.png');
    await selected.click();
    await art('/pogo-shiny-256/mewtwo-a.png');
    await page.locator('#poke-search-box').fill('Mewtwo');
    await page.waitForFunction(() => [...document.querySelectorAll('.pokemon-icon')].some(icon =>
        getComputedStyle(icon).backgroundImage.includes('Mewtwo-GO-Armor.png')));
    await page.route('https://raw.githubusercontent.com/koenigderluegner/**', fail);
    await page.locator('#poke-search-box').fill('Pikachu');
    await page.waitForFunction(() => {
        const icons = [...document.querySelectorAll('.suggestions .pokemon-icon')]
            .map(icon => getComputedStyle(icon).backgroundImage);
        return ['Flying','Captain'].every(form => icons.some(url =>
            url.includes('cdn.jsdelivr.net') && url.includes('Pikachu-GO-' + form + '.png')));
    });

    await page.setViewportSize({width:375,height:812});
    await page.emulateMedia({reducedMotion:'reduce'});
    await go('?p=25&f=Horizons');
    await art('/pogo-256/pikachu-horizons.png');
    await art('/pogo-256/pikachu-flying01.png', page.locator('#additional-containers').getByRole('link', {name:/Flying Pikachu/}));
    assert.equal(await page.locator('.pokemon-sprite[src$=".gif"]').count(), 0);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));

    // Both GO mirrors unavailable. Keep the correct outfit and shiny palette.
    await page.route('**/pogo-256/pikachu-horizons.png', fail);
    await page.route('**/pogo-shiny-256/pikachu-horizons.png', fail);
    await go('?p=25&f=Horizons');
    await art('/Pikachu-GO-Captain.png');
    await selected.click();
    await art('/Pikachu-GO-Captain-%E2%98%85.png');
    assert.equal(await selected.locator('.shiny-marker').count(), 1);

    await page.route('**/graphics/pokemonicons-sheet.png', fail);
    await page.route('**/rare-candy-xl.svg', fail);
    await page.goto(new URL('?bosses', base).href, {waitUntil:'domcontentloaded'});
    await page.locator('.icon-sheet-unavailable .boss-entry[data-key="150/Mega"] > .boss-name').waitFor();
    await page.locator('.boss-entry[data-key="150/Mega"]').press('Space');
    const party = page.locator('#boss-party[aria-busy="false"]');
    await party.locator('a').first().waitFor();
    await party.getByText('XL', {exact:true}).waitFor({timeout:5000});
    assert.equal(await party.locator('.xl-clock').count(), 0);
    assert.equal(await party.locator('.party-name:visible').count(), 6);
    assert(await party.locator('.party-name').evaluateAll(names => names.every(name =>
        name.textContent && name.closest('a').getAttribute('aria-label').startsWith(name.textContent))));
    // A missing candy image must leave the clock and the accessible projection label intact.
    await page.evaluate(() => {
        const boss = {...$('.boss-entry[data-key="150/Mega"]').data('boss'), _catchXLProjected:true};
        const roster = GetCalculationPokemon(true);
        const mega = roster.find(p => p.id === 150 && p.form === 'MegaY');
        mega.super_max_released = false;
        const necrozma = {id:800, name:'Necrozma', form:'Dawn_wings', rat:100,
            fm:'Shadow Claw', fm_id:213, fm_type:'Ghost',
            cm:'Moongeist Beam', cm_id:405, cm_type:'Ghost', cm_is_elite:true};
        const booster = {...mega, rat:91, fm:'Psycho Cut', fm_id:226, fm_type:'Psychic',
            cm:'Shadow Ball', cm_id:70, cm_type:'Ghost', cm_is_elite:true};
        PrepareRaidParty('boss', boss)([booster, necrozma], roster, true);
    });
    await party.getByText('XL', {exact:true}).waitFor({timeout:5000});
    assert(await party.locator('.party-xl .xl-clock').isVisible());
    const status = page.locator('#boss-party-status');
    const lines = async () => (await status.innerText()).trim().split(/\n+/);
    await party.getByRole('link', {name:/Necrozma.*100%/}).hover();
    assert.deepEqual(await lines(), ['Dawn Wings Necrozma', 'Shadow Claw', 'Moongeist Beam*']);
    await party.getByRole('link', {name:/XL \(Projected\)$/}).hover();
    assert.deepEqual(await lines(), ['Mega Mewtwo Y', 'Psycho Cut', 'Shadow Ball*']);
    assert.deepEqual(await status.getByRole('img').evaluateAll(icons => icons.map(icon => icon.ariaLabel)),
        ['Psychic', 'Ghost']);
    await party.getByRole('link', {name:/XL \(Projected\)$/}).press('Enter');
    const counter = new URL(page.url());
    assert.equal(counter.searchParams.get('p'), '150');
    assert.equal(counter.searchParams.get('f'), 'MegaY');
    await page.locator('#pokedex-page').waitFor();
    assert.deepEqual(errors, []);
    console.log('Pokédex, counters, costumes, motion changes, shiny toggles and unavailable artwork passed.');
} finally {
    await browser.close();
}
