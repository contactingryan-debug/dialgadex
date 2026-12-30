import assert from 'node:assert/strict';
import {after, test} from 'node:test';
import {chromium, webkit} from 'playwright';

const base = process.env.FORK_URL;
if (!base) throw new Error('FORK_URL is required.');
const browser = await (process.env.POKEDEX_BROWSER === 'webkit' ? webkit : chromium).launch();
after(() => browser.close());

async function visit(t, query, mobile = false, setup) {
    const page = await browser.newPage({
        viewport:mobile ? {width:375, height:812} : {width:1120, height:920},
        hasTouch:mobile, isMobile:mobile, locale:'en-US', reducedMotion:'reduce',
    });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    t.after(async () => {
        await page.close();
        assert.deepEqual(errors, []);
    });
    if (setup) await setup(page);
    await page.goto(new URL(query, base).href, {waitUntil:'domcontentloaded'});
    return page;
}

async function checkLink(sprite, id, form, lang = null) {
    await sprite.waitFor();
    const href = await sprite.evaluate(el => el.closest('a')?.href);
    assert.ok(href, 'Expected a Pokédex link for ' + id + '/' + form);
    const url = new URL(href);
    assert.equal(url.pathname, new URL(base).pathname);
    assert.deepEqual(['p','f','lang'].map(k => url.searchParams.get(k)), [String(id), form, lang]);
}

async function checkProfile(page, id, form) {
    await page.waitForFunction(([id, form]) => document.querySelector('#pokedex h1')?.offsetWidth
        && current_pkm_obj?.id === id && current_pkm_obj.form === form, [id, form]);
    const params = new URL(page.url()).searchParams;
    assert.deepEqual([params.get('p'), params.get('f')], [String(id), form]);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
}

const mewtwo = '.boss-entry[data-key="150/Normal"]';
const dawn = '.raid-party[aria-busy="false"] li:has(.party-name:text("Necrozma"))';
test('Mewtwo hover preview opens Dawn Wings from the tile edge without opening Mewtwo', async t => {
    const page = await visit(t, '?bosses&tier=five-star');
    await page.locator(mewtwo).hover();
    const tile = page.locator('#boss-preview ' + dawn);
    await checkLink(tile.locator('.pokemon-icon'), 800, 'Dawn_wings');
    await page.locator('#boss-party .party-mega').hover();
    assert.equal(await page.locator('#boss-party .party-mega .party-selected').count(), 1);
    await tile.hover();
    assert.deepEqual(await page.locator('#boss-party-status .party-move').allTextContents(),
        ['Shadow Claw', 'Moongeist Beam*']);
    await tile.click({position:{x:6,y:10}});
    await checkProfile(page, 800, 'Dawn_wings');
    assert.equal(await page.locator('#boss-preview').isVisible(), false);
    await page.goBack();
    await page.locator(mewtwo).waitFor();
    assert.equal(await page.locator('#boss-tab-five-star').getAttribute('aria-selected'), 'true');
    await page.goForward();
    await checkProfile(page, 800, 'Dawn_wings');
});

test('touch previews moves, opens the same counter on the next tap and restores the boss on Back', async t => {
    const page = await visit(t, '?bosses&tier=five-star&lang=es', true);
    await page.locator(mewtwo).tap();
    const preview = page.locator('#boss-preview');
    const tile = preview.locator(dawn);
    await checkLink(tile.locator('.pokemon-icon'), 800, 'Dawn_wings', 'es');
    const raidURL = page.url();
    await tile.locator('.pokemon-icon').tap();
    assert.equal(page.url(), raidURL);
    assert.match(await preview.locator('#boss-party-status').innerText(), /Necrozma/);
    assert.equal(await preview.locator('#boss-party-status .party-move').count(), 2);
    await preview.locator('.party-mega .party-xl').tap();
    assert.equal(await preview.locator('.party-mega .party-selected').count(), 1);
    await tile.tap();
    assert.equal(page.url(), raidURL);
    await tile.locator('.pokemon-icon').tap();
    await checkProfile(page, 800, 'Dawn_wings');
    assert.equal(new URL(page.url()).searchParams.get('lang'), 'es');
    await page.goBack();
    await preview.waitFor();
    assert(await page.locator(mewtwo).evaluate(el => el.classList.contains('boss-selected')));
    assert(await preview.locator('#boss-current').isChecked());
    await checkLink(preview.locator('#boss-preview-art'), 150, 'Normal', 'es');
    await preview.locator('#boss-preview-name').tap();
    await checkProfile(page, 150, 'Normal');
});

test('Pokédex party links support Enter and Back', async t => {
    const page = await visit(t, '?p=150&f=Normal');
    const tile = page.locator('#dex-party-panel ' + dawn);
    await checkLink(tile.locator('.strength-mark'), 800, 'Dawn_wings');
    // WebKit on macOS uses Option-Tab to include links in keyboard navigation.
    const optionTab = process.platform === 'darwin' && browser.browserType() === webkit;
    await page.locator('#pokedex .img-container').press(optionTab ? 'Alt+Tab' : 'Tab');
    assert(await tile.locator('a').evaluate(el => el === document.activeElement));
    assert.deepEqual(await page.locator('#dex-party-status .party-move').allTextContents(),
        ['Shadow Claw', 'Moongeist Beam*']);
    await page.keyboard.press('Enter');
    await checkProfile(page, 800, 'Dawn_wings');
    await page.goBack();
    await checkProfile(page, 150, 'Normal');
});

test('the alternate form artwork navigates without switching shiny colors', async t => {
    const page = await visit(t, '?p=800&f=Dawn_wings');
    const dusk = page.locator('#additional-containers > *').filter({hasText:'Dusk Mane'});
    await checkLink(dusk.locator('.img-container'), 800, 'Dusk_mane');
    await dusk.locator('.img-container').click();
    await checkProfile(page, 800, 'Dusk_mane');
    await page.goBack();
    await checkProfile(page, 800, 'Dawn_wings');
});

test('the full list links the artwork, ratings and space beside them', async t => {
    const page = await visit(t, '?p=150&f=Normal#counters');
    const sprite = page.locator('#counters-grid .counter-art').first();
    await checkLink(sprite, 800, 'Dawn_wings');
    const cell = page.locator('#counters-grid > *').first();
    await checkLink(cell.locator('.counters-rat-row').first(), 800, 'Dawn_wings');
    await cell.click({position:{x:3,y:5}});
    await checkProfile(page, 800, 'Dawn_wings');
});

test('touch distinguishes a moves preview from following a party or rating link', async t => {
    const page = await visit(t, '?p=150&f=Normal#counters', true);
    const first = page.locator('#counters-grid .counters-rat-row').first();
    await first.tap();
    await page.locator('#counters-popup').waitFor();
    await first.tap();
    await checkProfile(page, 800, 'Dawn_wings');
    await page.goBack();
    await checkProfile(page, 150, 'Normal');
    const tile = page.locator('#dex-party-panel ' + dawn);
    await tile.tap();
    await page.locator('#dex-party-status .party-move').first().waitFor();
    await tile.tap();
    await checkProfile(page, 800, 'Dawn_wings');
});

test('leaderboard sprites go straight to the profile and row labels still expand Best Against', async t => {
    const page = await visit(t, '?leaderboard', true);
    const row = page.locator('.raid-entry').filter({hasText:'Dawn Wings'}).first();
    await row.locator('summary').waitFor({timeout:180000});
    const sprite = page.locator('#raid-list .raid-sprite:visible').first();
    const first = await page.locator('.raid-entry').first().evaluate(el => JSON.parse(el.dataset.key));
    await checkLink(sprite, first[0], first[1]);
    await sprite.tap();
    await checkProfile(page, first[0], first[1]);
    await page.goBack();
    await row.locator('summary .raid-name').tap();
    const boss = row.locator('[data-boss="150/Normal"]');
    await checkLink(boss.locator('.counter-art'), 150, 'Normal');
    await boss.tap();
    await checkProfile(page, 150, 'Normal');
});

test('Great League links use the ranked form and leave the IV selector separate', async t => {
    const page = await visit(t, '?gbl', true);
    for (const [query, id, form] of [['Mimikyu',778,'Disguised'], ['Morpeko',877,'Full_belly'],
        ['Deoxys',386,'Defense'], ['Stunfisk',618,'Galarian'], ['Malamar',687,'Mega']]) {
        await page.locator('#gbl-query').fill(query);
        const sprite = page.locator('#gbl-list .pokemon-icon:visible').last();
        await checkLink(sprite, id, form);
    }
    await page.locator('#gbl-list .pokemon-icon:visible').last().tap();
    await checkProfile(page, 687, 'Mega');
    await page.goBack();
    await page.locator('#gbl-list button').filter({hasText:'Mega Malamar'}).tap();
    assert.equal(new URL(page.url()).searchParams.get('mon'), 'malamar_mega');
    await page.evaluate(() => SetLocale('fr'));
    await page.locator('#gbl:visible').waitFor();
    await page.locator('#gbl-source-toggle').tap();
    await checkLink(page.locator('#gbl-megas .pokemon-icon').last(), 687, 'Mega', 'fr');
});

test('type rankings and search warnings link to profiles without trapping the page behind a modal', async t => {
    const page = await visit(t, '?strongest&t=Dragon&lang=fr', true);
    const first = page.locator('.a-poke-name').first();
    await first.waitFor();
    assert.equal(new URL(await first.getAttribute('href'), base).searchParams.get('lang'), 'fr');
    await page.locator('#search-string-icon').click();
    await page.locator('#search-string-issues summary').click();
    const warning = page.locator('.pkm-list a').filter({hasText:'Dialga'}).first();
    await checkLink(warning.locator('.pokemon-icon'), 483, 'Normal', 'fr');
    assert(await warning.evaluate(el => el.offsetWidth >= el.parentElement.clientWidth - 20
        && el.querySelector('.strongest-name').getClientRects().length === 1),
        'The link should use the available row width and keep Dialga on one line.');
    await warning.tap();
    await checkProfile(page, 483, 'Normal');
    assert.equal(await page.locator('#search-string-popup').isVisible(), false);
});

test('move users and species suggestions open the form shown', async t => {
    const page = await visit(t, '?moves=charged&t=Ghost');
    const user = page.locator('#move-data-table .pokemon-icon[aria-label*="Dawn Wings"]').first();
    await checkLink(user, 800, 'Dawn_wings');
    await user.click();
    await checkProfile(page, 800, 'Dawn_wings');
    await page.locator('#poke-search-box').fill('Necrozma');
    await page.locator('#poke-suggestions tr').filter({hasText:'Dusk Mane'}).locator('.pokemon-icon').click();
    await checkProfile(page, 800, 'Dusk_mane');
});

test('moves keep a named link when the compact artwork fails', async t => {
    const page = await visit(t, '?moves=charged&t=Ghost', false, page =>
        page.route('**/graphics/pokemonicons-sheet.png', route => route.fulfill({status:404})));
    const user = page.locator('.icon-sheet-unavailable #move-data-table a[aria-label*="Dawn Wings"]').first();
    await checkLink(user, 800, 'Dawn_wings');
    assert.match(await user.evaluate(el => getComputedStyle(el,'::after').content), /Dawn Wings/);
    await user.click();
    await checkProfile(page, 800, 'Dawn_wings');
});
