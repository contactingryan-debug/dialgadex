import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const base = process.env.FORK_URL;
if (!base) throw new Error('FORK_URL is required.');
const options = {headless:true};
if (process.env.PLAYWRIGHT_PROXY) {
    const proxy = new URL(process.env.PLAYWRIGHT_PROXY);
    options.proxy = {server:proxy.protocol + '//' + proxy.host, bypass:'<-loopback>,127.0.0.1,localhost'};
}
const browser = await chromium.launch(options);
try {
    const page = await browser.newPage({viewport:{width:1100,height:900}, locale:'en-US',
        ignoreHTTPSErrors:process.env.PLAYWRIGHT_IGNORE_HTTPS_ERRORS === '1'});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const tab = (key, target = page) => target.locator('#boss-tab-' + key);
    const panel = (key, target = page) => target.locator('#boss-tier-' + key);
    async function selected(key, target = page) {
        await panel(key, target).waitFor({timeout:120000});
        assert.equal(await target.getByRole('tabpanel').count(),1);
        assert.equal(await tab(key, target).getAttribute('aria-selected'),'true');
        assert.equal(await tab(key, target).getAttribute('tabindex'),'0');
        assert.equal(await target.locator('.boss-egg-tab[tabindex="-1"]').count(),3);
        assert(await tab(key, target).evaluate(tab => {
            const heading = document.getElementById(tab.getAttribute('aria-controls')).querySelector('.boss-tier-heading');
            const strip = getComputedStyle(heading);
            const selected = getComputedStyle(tab);
            const fill = strip.backgroundColor;
            return Math.abs(tab.getBoundingClientRect().bottom - heading.getBoundingClientRect().top) < 1
                && selected.backgroundColor === fill && strip.borderTopWidth === '0px'
                && (selected.borderBottomWidth === '0px' || selected.borderBottomColor === 'rgba(0, 0, 0, 0)')
                && [...tab.parentElement.children].every(other => other === tab || getComputedStyle(other).backgroundColor !== fill);
        }), 'Only the selected egg tab should join the matching tier strip.');
    }
    const start = new URL(base); start.search = '?bosses';
    await page.goto(start.toString(), {waitUntil:'domcontentloaded'});
    await selected('super-mega');
    assert.equal(await page.title(), 'Raid Bosses - PalkiaDex');
    assert.equal(await page.locator('#boss-list .raid-page-links, #boss-list .card-header').count(),0);
    assert.equal(await page.locator('#boss-list').getByRole('heading',{level:1,name:'Raid Bosses'}).count(),1);
    assert.deepEqual(await page.getByRole('tab').evaluateAll(tabs => tabs.map(tab => [
        tab.getAttribute('aria-label'), tab.textContent.trim(),
        Number(document.getElementById(tab.getAttribute('aria-controls')).dataset.hp),
        tab.querySelector('.boss-egg').getAttribute('src'),
    ])), [
        ['Super Mega','',25000,'imgs/raids/super-mega-egg.png'],
        ['Legendary Mega','',22500,'imgs/raids/legendary-mega-egg.png'],
        ['Five-Star Raids','',15000,'imgs/raids/legendary-egg.png'],
        ['Mega','',9000,'imgs/raids/mega-egg.png'],
    ]);
    await page.locator('.boss-egg').evaluateAll(images => Promise.all(images.map(image => image.decode())));
    const report = await page.evaluate(() => {
        const readRoster = () => [...document.querySelectorAll('.boss-tier-group')].flatMap(tier =>
            [...tier.querySelectorAll('.boss-release-roster')].flatMap(roster =>
                [...roster.querySelectorAll('.boss-entry')].map(link => ({key:link.dataset.key,
                    hp:Number(tier.dataset.hp), availability:roster.dataset.availability}))));
        const rendered = readRoster();
        const groups = GetBossListGroups();
        const expected = groups.flatMap(group => ['released','unreleased'].flatMap(availability =>
            group[availability].map(pokemon => ({key:PokemonDataKey(pokemon),hp:group.hp,availability}))));
        if (JSON.stringify(rendered) !== JSON.stringify(expected)) throw new Error('Rendered roster differs from the calculation pools.');
        const pool = new Set(GetRaidBosses(null,null,false).concat(GetRaidBosses(null,null,true)).map(PokemonDataKey));
        if (pool.size !== rendered.length || rendered.some(row => !pool.has(row.key))) throw new Error('Bosses missing or duplicated.');
        for (const tier of document.querySelectorAll('.boss-tier-group')) {
            const count = tier.querySelectorAll('.boss-entry').length;
            if (tier.querySelector('.boss-tier-heading .boss-total-count').textContent !== count + ' total')
                throw new Error('Tier totals must include all subsection rosters.');
        }
        for (const group of groups) for (const availability of ['released','unreleased']) {
            const roster = document.querySelector(`[data-category="${group.key}"].boss-tier-rosters > [data-availability="${availability}"]`);
            if (!!roster !== !!group[availability].length)
                throw new Error('Only populated availability groups should appear.');
            if (roster) {
                const label = document.getElementById(roster.getAttribute('aria-labelledby'));
                if (!label?.textContent.endsWith(BossListText(availability)))
                    throw new Error('Each roster needs a readable availability label.');
            }
        }
        const released = GetRaidBosses(null,null,false);
        for (const id of [791,792,894,895,905]) {
            const boss = released.find(p => p.id === id && (id !== 905 || p.form === 'Incarnate'));
            if (!boss || boss.raid_tier !== 5 || GetRaidStats(boss).hp !== 15000) throw new Error('Missing current five-star profile: ' + id);
        }
        const confirmed = (jb_data_origin?.superMegaRaids || []).filter(r => r.status === 'confirmed'
            && jb_source_pkm.some(p => p.id === r.id && p.form === r.form && p.raid_tier === r.tier
                && p.released && p.raid_released !== false));
        const promoted = confirmed.map(PokemonDataKey);
        const preview = settings_speculative;
        for (const usePreview of [false,true]) {
            settings_speculative = usePreview; PatchSpeculative(usePreview);
            const bosses = GetRaidBosses(null,null,false);
            for (const review of confirmed) {
                const key = PokemonDataKey(review);
                const boss = bosses.find(p => PokemonDataKey(p) === key);
                if (!boss || boss.raid_tier !== review.tier || GetRaidStats(boss).hp !== 25000)
                    throw new Error('Confirmed Super Mega raid missing from the released pool: ' + key);
            }
            const chandelure = bosses.find(p => p.id === 609 && p.form === 'Mega');
            if (!chandelure?.released || chandelure.raid_tier !== 8 || GetRaidStats(chandelure).hp !== 25000)
                throw new Error('Mega Chandelure is missing its released Super Mega profile.');
            if (!HasSuperMaxUnlocked(chandelure) || GetAttackerLevel(chandelure,50,false) !== 52)
                throw new Error('Released Mega Chandelure must qualify for Super Max and its native level boost.');
            const plus = GetPlusMoveProjectionInfo(chandelure,false);
            if (plus?.status !== 'source' || plus.move.power !== 145 || plus.move.name !== 'Ominous Wind+')
                throw new Error('Mega Chandelure must use its published Ominous Wind+ without forecasts.');
            const audit = GetPokemonAuditInfo(609,'Mega',BuildPokemonAuditContext());
            if (!audit.currentReleased || !audit.attackerIncluded || !audit.bossIncluded || audit.evidence !== 'verified')
                throw new Error('Mega Chandelure audit disagrees with released calculation eligibility.');
            for (const [id,form] of [[15,'Mega'],[26,'Mega'],[26,'MegaY'],[71,'Mega'],[80,'Mega'],[121,'Mega'],
                    [149,'Mega'],[227,'Mega'],[229,'Mega'],[302,'Mega'],[310,'Mega'],[687,'Mega'],[870,'Mega']]) {
                const pokemon = bosses.find(p=>p.id===id&&p.form===form);
                if (!promoted.includes(id+'/'+form) && (!pokemon || pokemon.raid_tier !== 4 || GetRaidStats(pokemon).hp !== 9000))
                    throw new Error('Missing regular Mega raid profile: '+id+'/'+form);
                if (!HasSuperMaxUnlocked(pokemon) || GetAttackerLevel(pokemon,50,false) !== 52)
                    throw new Error('Moving a boss to regular Mega raids removed Super Max: '+id+'/'+form);
                if (GetPlusMoveProjectionInfo(pokemon,false)?.status !== 'source')
                    throw new Error('A regular Mega lost its published plus move: '+id+'/'+form);
            }
            for (const id of [652,655,658]) {
                const pokemon = GetCalculationPokemon(false).find(p=>p.id===id&&p.form==='Mega');
                if (!pokemon?.released || !HasSuperMaxUnlocked(pokemon) || GetAttackerLevel(pokemon,50,false) !== 52)
                    throw new Error('A research Mega must remain a released Super Max attacker: '+id);
                const debuted = promoted.includes(id+'/Mega');
                if (bosses.some(p=>p.id===id&&p.form==='Mega') !== debuted
                        || !GetRaidBosses(null,null,true).some(p=>p.id===id&&p.form==='Mega'))
                    throw new Error('Research Mega raid availability disagrees with confirmed debuts: '+id);
                const info = GetPokemonAuditInfo(id,'Mega',BuildPokemonAuditContext());
                if (!info.attackerIncluded || info.bossIncluded !== debuted || info.currentRaidReleased !== debuted)
                    throw new Error('Research Mega audit disagrees with separate attacker and boss release status: '+id);
            }
        }
        if (settings_speculative !== preview) { settings_speculative = preview; PatchSpeculative(preview); }
        SetIncludeUnreleased(true); RenderBossList();
        if (JSON.stringify(readRoster()) !== JSON.stringify(rendered))
            throw new Error('The global Unreleased setting changed the roster.');
        SetIncludeUnreleased(false);
        return {promoted, released:rendered.filter(row=>row.availability==='released').length,
            unreleased:rendered.filter(row=>row.availability==='unreleased').length};
    });
    for (const key of ['894/Normal','895/Normal','905/Incarnate'])
        assert.equal(await page.locator(`.boss-tier-group[data-hp="15000"] .boss-release-roster[data-availability="released"] .boss-entry[data-key="${key}"]`).count(), 1);
    for (const id of [791,792])
        assert.equal(await page.locator(`.boss-tier-rosters[data-category="legendary"] .boss-release-roster[data-availability="released"] .boss-entry[data-id="${id}"]`).count(), 1);
    for (const key of ['15/Mega','26/Mega','26/MegaY','71/Mega','80/Mega','121/Mega','149/Mega','227/Mega','229/Mega','302/Mega','310/Mega','687/Mega','870/Mega'])
        assert.equal(await page.locator(`.boss-tier-group[data-category="mega"] .boss-release-roster[data-availability="released"] .boss-entry[data-key="${key}"]`).count(),report.promoted.includes(key) ? 0 : 1);
    for (const key of report.promoted)
        assert.equal(await page.locator(`.boss-tier-group[data-category="super-mega"] .boss-release-roster[data-availability="released"] .boss-entry[data-key="${key}"]`).count(),1);
    for (const id of [652,655,658]) {
        const debuted = report.promoted.includes(id+'/Mega');
        assert.equal(await page.locator(`.boss-release-roster[data-availability="released"] .boss-entry[data-key="${id}/Mega"]`).count(),debuted ? 1 : 0);
        assert.equal(await page.locator(`.boss-release-roster[data-availability="unreleased"] .boss-entry[data-key="${id}/Mega"]`).count(),debuted ? 0 : 1);
    }
    assert.equal(await page.locator('.boss-entry[data-key="800/Ultra"],.boss-entry[data-key="890/Eternamax"]').count(), 0);
    assert(!await page.locator('.boss-name .raid-species').evaluateAll(names=>names.some(name=>name.textContent.startsWith('Shadow '))),
        'Shadow attacker availability must not rename an ordinary raid boss.');
    await page.evaluate(async()=>{const image=new Image();image.src=ICONS_URL;await image.decode();});
    const popup=page.locator('#boss-name-popup');
    const image=popup.locator('.boss-popup-image');
    assert.equal(await image.count(),0,'Previews should load when a boss is selected.');
    assert.equal(await page.locator('.boss-roster img').count(),0,'Only the popup should load individual previews.');
    const mewtwoX=panel('super-mega').locator('.boss-entry[data-key="150/Mega"]');
    await mewtwoX.locator('.boss-sprite').waitFor({state:'visible'});
    await mewtwoX.hover();
    await image.waitFor({state:'visible',timeout:25000});
    assert.equal(await popup.textContent(),'Mewtwo (X)');
    assert.match(await image.getAttribute('src'),/\/black-white\/animated\/10043\.gif$/);
    assert(await mewtwoX.locator('.boss-sprite').isVisible(),'The preview must leave the static sprite in place.');
    await page.mouse.move(0,0);
    await popup.waitFor({state:'hidden'});
    await tab('legendary-mega').click();
    await selected('legendary-mega');
    assert.equal(await panel('legendary-mega').locator('.boss-hp').textContent(),'22,500 HP');
    assert.equal(new URL(page.url()).searchParams.get('tier'),'legendary-mega');
    await tab('legendary-mega').focus();
    await page.keyboard.press('ArrowRight');
    await selected('five-star');
    assert(await tab('five-star').evaluate(tab=>tab===document.activeElement));
    assert.deepEqual(await panel('five-star').locator('.boss-subsection-heading h3').allTextContents(),
        ['Legendary','Sub-Legendary','Mythical','Ultra Beasts','Paradox Pokémon']);
    assert.equal(await panel('five-star').locator('[data-category="ultra-beasts"] [data-id="793"]').count(), 1);
    const paradox = panel('five-star').locator('.boss-subsection-heading').filter({hasText:'Paradox Pokémon'});
    if (await paradox.locator('.boss-total-count').textContent() === '0 total')
        assert.equal(await paradox.locator('+ .boss-list-note').textContent(), 'No eligible raid bosses in this category yet.');
    await page.keyboard.press('End');
    await selected('mega');
    await page.keyboard.press('Home');
    await selected('super-mega');
    await page.goBack();
    await selected('mega');
    await page.goForward();
    await selected('super-mega');
    await tab('five-star').click();
    await selected('five-star');
    await page.locator('.boss-entry[data-key="150/Normal"]').hover();
    await image.waitFor({state:'visible',timeout:20000});
    assert.match(await image.getAttribute('src'),/\/black-white\/animated\/150\.gif$/);
    const mewtwoImage=await image.boundingBox();
    const mewtwoName=await popup.locator('.boss-name').boundingBox();
    const frameCenter=mewtwoImage.x + mewtwoImage.width / 2;
    const nameCenter=mewtwoName.x + mewtwoName.width / 2;
    assert(Math.abs(frameCenter-nameCenter)<1,'Mewtwo’s sprite should line up with its name.');
    await page.mouse.move(0,0);
    await popup.waitFor({state:'hidden'});

    await tab('mega').click();
    await selected('mega');
    await page.locator('.boss-entry[data-key="6/Mega"]').hover();
    await image.waitFor({state:'visible',timeout:20000});
    assert.match(await image.getAttribute('src'),/\/black-white\/animated\/10034\.gif$/);
    const imageBox=await image.boundingBox();
    const nameBox=await popup.locator('.boss-name').boundingBox();
    assert(imageBox.y+imageBox.height<=nameBox.y,'The animation should sit above the name.');
    await page.mouse.move(0,0);
    await popup.waitFor({state:'hidden'});
    assert.equal(await image.count(),0);

    const missingAnimation='**/black-white/animated/10035.gif';
    await page.route(missingAnimation,route=>route.fulfill({status:404}));
    await page.locator('.boss-entry[data-key="6/MegaY"]').hover();
    await image.waitFor({state:'visible',timeout:20000});
    assert.match(await image.getAttribute('src'),/\/black-white\/10035\.png$/);
    await page.mouse.move(0,0);
    await popup.waitFor({state:'hidden'});
    await page.unroute(missingAnimation);

    async function superMegaRow(columns) {
        const row = await panel('super-mega').locator('.boss-roster').evaluateAll(rosters => {
            const largest = rosters.sort((a, b) => b.childElementCount - a.childElementCount)[0];
            const entries = [...largest.querySelectorAll('.boss-entry')];
            const top = entries[0].getBoundingClientRect().top;
            return entries.filter(entry => entry.getBoundingClientRect().top === top).map(entry => {
                const {left, height} = entry.getBoundingClientRect();
                const spriteWidth = entry.querySelector('.boss-sprite').getBoundingClientRect().width;
                return {left, height, spriteWidth};
            });
        });
        assert.equal(row.length,columns);
        assert(row.every((cell, i) => cell.spriteWidth > 40 && (!i || cell.left > row[i-1].left)));
        return row;
    }

    await tab('super-mega').click();
    for (const width of [1100,900,800,601,600,390,375,320]) {
        await page.setViewportSize({width,height:900});
        const layout = await page.evaluate(() => ({overflow:document.documentElement.scrollWidth > innerWidth + 1,
            tabsFit:[...document.querySelectorAll('.boss-egg-tab')].map(tab=>tab.getBoundingClientRect())
                .every((rect,i,rects)=>rect.bottom===rects[0].bottom&&rect.left>=0&&rect.right<=innerWidth
                    &&(!i || Math.abs(rect.left - rects[i-1].right) <= 1)
                    &&rect.width>=44&&rect.height>=44),
            fullWidth:[...document.querySelectorAll('.boss-tier-group:not([hidden]) .boss-tier-rosters')].every(group => {
                const bounds = group.getBoundingClientRect();
                const [first, second] = [...group.children].map(roster => roster.getBoundingClientRect());
                return [...group.children].every(roster => {
                    const rect = roster.getBoundingClientRect();
                    return Math.abs(rect.width - bounds.width) < 1 && Math.abs(rect.left - bounds.left) < 1;
                }) && (!second || first.bottom <= second.top + 1);
            }),
            namesHidden:[...document.querySelectorAll('.boss-entry > .boss-name')]
                .every(name=>getComputedStyle(name).display==='none'),
            accessible:[...document.querySelectorAll('.boss-entry')].every(link=>link.getAttribute('aria-label')),
        }));
        assert.equal(layout.overflow, false, `Page overflow at ${width}px.`);
        assert(layout.tabsFit, `The egg tabs must meet edge to edge at ${width}px.`);
        assert(layout.fullWidth, `Availability groups must stack and use the full width at ${width}px.`);
        assert(layout.namesHidden&&layout.accessible,`Names should be hidden visually and remain accessible at ${width}px.`);
        const columns = width <= 600 ? 4 : 6;
        const reference = await superMegaRow(columns);
        for (const key of ['legendary-mega','five-star','mega','super-mega']) {
            await tab(key).click();
            assert(await panel(key).locator('.boss-entry').evaluateAll(links =>
                links.every(link => !link.innerText.trim() && link.getAttribute('aria-label'))),
                `${key} should show sprites alone and keep accessible names at ${width}px.`);
            const aligned = await panel(key).evaluate((tier, reference) => {
                return [...tier.querySelectorAll('.boss-roster')].every(roster => {
                    const bounds = roster.getBoundingClientRect();
                    const entries = [...roster.querySelectorAll('.boss-entry')];
                    return entries.every((entry, i) => {
                        const cell = entry.getBoundingClientRect();
                        const icon = entry.querySelector('.boss-sprite').getBoundingClientRect();
                        const col = i % reference.length;
                        const expected = reference[col];
                        const previous = entries[i-1]?.getBoundingClientRect();
                        return (!previous || (col ? cell.top === previous.top : cell.top >= previous.bottom))
                            && cell.left === expected.left && cell.height === expected.height
                            && cell.left >= bounds.left - 1 && cell.right <= bounds.right + 1
                            && !entry.querySelector('img') && icon.width === expected.spriteWidth
                            && icon.width <= cell.width + 1 && icon.height <= cell.height + 1;
                    });
                });
            },reference);
            assert(aligned,`${key} should match the ${columns}-column static sprite grid at ${width}px.`);
        }
        const floette=page.locator('.boss-entry[data-key="670/Mega"]');
        await floette.hover();
        await popup.waitFor({state:'visible'});
        assert.equal(await popup.textContent(),'Floette (Eternal Flower)');
        const box=await popup.boundingBox();
        assert(box.x>=0&&box.x+box.width<=width&&box.y>=0&&box.y+box.height<=900,'Name popup must stay inside the viewport.');
        await page.mouse.move(0,0);
        await popup.waitFor({state:'hidden'});
        if (process.env.BOSS_LIST_SCREENSHOT && [1100,390].includes(width))
            await page.screenshot({path:process.env.BOSS_LIST_SCREENSHOT.replace(/\.png$/,`-${width}.png`)});
    }
    await page.setViewportSize({width:1100,height:900});
    await tab('five-star').click();
    await page.locator('.boss-entry[data-key="905/Incarnate"]').focus();
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => {
        const bounds = document.activeElement.getBoundingClientRect();
        return bounds.top >= 0 && bounds.bottom <= innerHeight;
    });
    await page.locator('#boss-name-popup').waitFor({state:'visible'});
    assert.equal(await page.locator('#boss-name-popup').textContent(),
        await page.evaluate(()=>document.activeElement.getAttribute('aria-label')));
    await page.keyboard.press('Escape');
    await page.locator('#boss-name-popup').waitFor({state:'hidden'});
    await page.locator('.boss-entry[data-key="905/Incarnate"]').click();
    await page.waitForFunction(() => document.querySelector('#pokedex-page')?.checkVisibility());
    assert.equal(new URL(page.url()).searchParams.get('p'), '905');
    assert.equal(new URL(page.url()).searchParams.get('f'), 'Incarnate');
    await page.goBack();
    await selected('five-star');
    await page.locator('.boss-entry[data-key="905/Incarnate"]').focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('#pokedex-page')?.checkVisibility());
    assert.equal(new URL(page.url()).searchParams.get('f'),'Incarnate');
    await page.goBack();
    await selected('five-star');
    await page.reload({waitUntil:'domcontentloaded'});
    await selected('five-star');
    assert.equal(new URL(page.url()).searchParams.get('tier'),'five-star');
    assert.equal(await page.locator('.boss-entry').count(), report.released + report.unreleased);
    const sections = page.locator('.raid-page-links');
    assert.deepEqual(await sections.locator(':scope > *').allInnerTexts(),
        ['Leaderboard','Raid Bosses','Max Battles','GO Battle League']);
    assert.equal(await sections.locator('[aria-disabled="true"]:not(a)').count(), 2);
    assert.equal(await sections.locator('[aria-current="page"]').innerText(), 'Raid Bosses');
    await page.locator('#section-leaderboard').click();
    await page.waitForFunction(() => document.querySelector('#raid-leaderboard')?.checkVisibility());
    assert.equal(await sections.locator('[aria-current="page"]').innerText(), 'Leaderboard');
    await page.locator('#raid-boss-list').click();
    await selected('super-mega');
    assert(new URL(page.url()).searchParams.has('bosses'));
    assert.equal(await page.evaluate(() => raidLeaderboardWorker), null, 'Opening the boss list must cancel pending ranking work.');
    await page.locator('#header-left').click();
    await page.waitForFunction(() => document.querySelector('#raid-leaderboard')?.checkVisibility());
    await page.locator('#raid-boss-list').click();
    await page.waitForFunction(() => document.querySelector('#boss-list')?.checkVisibility());
    assert.equal(await page.title(), 'Raid Bosses - PalkiaDex');
    const touch=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,
        locale:'es-ES',ignoreHTTPSErrors:process.env.PLAYWRIGHT_IGNORE_HTTPS_ERRORS==='1'});
    touch.on('pageerror',error=>errors.push(error.message));
    const deepLink = new URL(start);
    deepLink.search = '?bosses&tier=mega&lang=es';
    await touch.goto(deepLink.toString(),{waitUntil:'domcontentloaded'});
    await selected('mega',touch);
    assert.equal(await touch.locator('.boss-roster img').count(),0);
    await tab('five-star',touch).tap();
    await selected('five-star',touch);
    assert.equal(await panel('five-star',touch).locator('.boss-hp').textContent(),'15.000 PS');
    await touch.reload({waitUntil:'domcontentloaded'});
    await selected('five-star',touch);
    await touch.goBack();
    await selected('mega',touch);
    await touch.goForward();
    await selected('five-star',touch);
    const touchBoss=touch.locator('.boss-entry[data-key="905/Incarnate"]');
    const preview=touch.locator('#boss-preview');
    const entry=key=>touch.locator('.boss-entry[data-key="'+key+'"]');
    const jump=touch.locator('#boss-jump');
    const visibleArt=preview.locator('#boss-preview-art img:visible');
    async function previewFits(target) {
        assert.equal(await touch.locator('.boss-selected').count(),1);
        assert(await target.evaluate(el=>el.classList.contains('boss-selected')));
        const cell=await target.boundingBox(), card=await preview.boundingBox();
        assert(cell.y+cell.height<=card.y && card.x>=0 && card.x+card.width<=touch.viewportSize().width,
            'The selected boss must fit above the preview. ' + JSON.stringify({cell, card}));
        assert(await preview.evaluate(card=>card.scrollWidth<=card.clientWidth));
        assert(!await touch.locator('#boss-name-popup').isVisible());
    }
    await touchBoss.waitFor({timeout:120000});
    await touchBoss.tap();
    await preview.waitFor();
    await previewFits(touchBoss);
    assert.match(await preview.locator('h2').innerText(),/Enamorus.*Avatar/);
    assert.match(await preview.locator('#boss-weaknesses').innerText(),/Eléctrico.*Hielo/);
    assert(new URL(touch.url()).searchParams.has('bosses'),'The first tap previews the boss.');
    await jump.waitFor();
    await jump.selectOption('boss-ultra-beasts-released-roster');
    assert.match(await touch.locator('#boss-jump-bar span').innerText(),/Ultraentes/);
    await jump.selectOption('boss-mythical-unreleased-roster');
    assert.match(await touch.locator('#boss-jump-bar span').innerText(),/Singulares · No disponibles/);
    assert.match(await entry('493/Fire').getAttribute('aria-label'),/Fuego/);
    const mythical=touch.locator('#boss-mythical-unreleased-roster');
    await mythical.locator('summary').tap();
    assert(!await entry('493/Fire').isVisible());
    await mythical.locator('summary').tap();
    assert(await entry('493/Fire').isVisible());
    await entry('493/Fire').tap();
    await previewFits(entry('493/Fire'));
    assert.match(await preview.locator('h2').innerText(),/Arceus.*Fuego/);
    await preview.locator('#boss-preview-close').tap();
    await preview.waitFor({state:'hidden'});
    await jump.selectOption('super-mega');
    await selected('super-mega',touch);
    const x=entry('150/Mega'), y=entry('150/MegaY');
    assert.match(await x.getAttribute('aria-label'),/Mewtwo.*X/);
    assert.match(await y.getAttribute('aria-label'),/Mewtwo.*Y/);
    await x.tap();
    assert.match(await preview.locator('h2').innerText(),/Mewtwo X/);
    await visibleArt.waitFor({timeout:25000});
    assert.match(await visibleArt.getAttribute('src'),/\/black-white\/animated\/10043\.gif$/);
    await touch.emulateMedia({reducedMotion:'reduce'});
    await preview.locator('img[src$="/black-white/10043.png"]').waitFor();
    await touch.emulateMedia({reducedMotion:'no-preference'});
    await preview.locator('img[src$="/black-white/animated/10043.gif"]').waitFor();
    await previewFits(x);
    assert.equal(await visibleArt.count(),1);
    assert.equal(await preview.locator('.boss-sprite:visible').count(),0);
    const art=await visibleArt.boundingBox(), action=await touch.locator('#boss-view-dex').boundingBox();
    assert(art.y+art.height<=action.y,'The preview image must fit above the buttons.');
    await y.tap();
    await previewFits(y);
    assert.match(await preview.locator('h2').innerText(),/Mewtwo Y/);
    assert.equal(await preview.locator('img').count(),1);
    await preview.locator('#boss-view-counters').tap();
    await touch.waitForFunction(()=>document.activeElement.id==='counters',null,{timeout:60000});
    const counterURL=new URL(touch.url());
    assert.equal(counterURL.hash,'#counters');
    assert.equal(counterURL.searchParams.get('lang'),'es');
    assert.equal(counterURL.searchParams.get('f'),'MegaY');
    assert.equal(counterURL.searchParams.get('p'),'150');
    const countersTop=(await touch.locator('#counters').boundingBox()).y;
    const selectedForm=await touch.locator('#pokedex .img-container').boundingBox();
    assert(selectedForm.y>=64 && selectedForm.y+selectedForm.height<=countersTop && countersTop<300,
        'Show the selected form above the focused counters when arriving from Raid Bosses.');
    await touch.goBack();
    await selected('super-mega',touch);
    await preview.waitFor();
    await previewFits(y);
    await touch.keyboard.press('Escape');
    await preview.waitFor({state:'hidden'});
    assert(await y.evaluate(el=>document.activeElement===el),'Closing the card returns focus to the selected sprite.');
    await touch.keyboard.press('Enter');
    await preview.waitFor();
    const party = preview.locator('#boss-party[aria-busy="false"]');
    await party.waitFor();
    assert.equal(await party.locator('li').count(),6);
    assert.equal(await party.locator('button').count(),6);
    assert.match(await party.locator('button').last().getAttribute('aria-label'),/XL/);
    for (let i=0; i<6; i++) {
        await touch.keyboard.press('Tab');
        assert(await party.locator('button').nth(i).evaluate(el=>document.activeElement===el));
    }
    await touch.keyboard.press('Enter');
    assert.equal(await preview.locator('#boss-party-status').innerText(),
        await party.locator('button').last().getAttribute('aria-label'));
    await touch.keyboard.press('Tab');
    assert.equal(await touch.evaluate(()=>document.activeElement.id),'boss-view-dex');
    await touch.keyboard.press('Tab');
    assert.equal(await touch.evaluate(()=>document.activeElement.id),'boss-view-counters');
    await touch.keyboard.press('Escape');
    await touch.setViewportSize({width:320,height:568});
    await touch.emulateMedia({reducedMotion:'reduce'});
    await tab('five-star',touch).tap();
    const armored=entry('150/A');
    assert.match(await armored.getAttribute('aria-label'),/Acorazado/);
    await armored.tap();
    await party.waitFor();
    await previewFits(armored);
    assert(await preview.evaluate(el=>el.scrollHeight<=el.clientHeight));
    assert.match(await preview.locator('h2').innerText(),/Acorazado/);
    await visibleArt.waitFor({timeout:25000});
    assert.match(await visibleArt.getAttribute('src'),/mewtwo-a\.png$/);
    assert.equal(await visibleArt.evaluate(image=>getComputedStyle(image).imageRendering),'auto');
    await entry('150/Normal').tap();
    await visibleArt.waitFor({timeout:25000});
    assert.match(await visibleArt.getAttribute('src'),/\/black-white\/150\.png$/);
    await tab('super-mega',touch).tap();
    await preview.waitFor({state:'hidden'});
    await selected('super-mega',touch);
    await tab('five-star',touch).tap();
    await selected('five-star',touch);
    await touchBoss.tap();
    await preview.waitFor();
    const selectedTop=await touch.evaluate(()=>window.scrollY);
    await touch.locator('#boss-view-dex').tap();
    await touch.locator('#pokedex-page').waitFor();
    // Exercise engines that apply their saved scroll position late in the history traversal.
    await touch.evaluate(()=>window.addEventListener('popstate',()=>{
        window.scrollTo({top:0,behavior:'instant'});
    },{once:true}));
    await touch.goBack();
    await preview.waitFor();
    await previewFits(touchBoss);
    assert(Math.abs(await touch.evaluate(()=>window.scrollY)-selectedTop)<2,'Back should return to the same row.');
    await touchBoss.tap();
    await touch.waitForFunction(()=>document.querySelector('#pokedex-page')?.checkVisibility());
    assert.equal(new URL(touch.url()).searchParams.get('p'),'905');
    assert.equal(new URL(touch.url()).searchParams.get('f'),'Incarnate');
    await touch.close();
    assert.deepEqual(errors, []);
    console.log('Raid Bosses tabs, static grids, preview cards, counters and navigation:', report);
} finally { await browser.close(); }
