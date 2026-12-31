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
    const category = (key, target = page) => target.locator('#boss-category-' + key);
    async function selectedCategory(key, target = page) {
        const tier = panel('five-star', target);
        const categories = tier.locator('.boss-categories');
        const active = category(key, target);
        await active.waitFor();
        assert.equal(await categories.getByRole('tab', {selected:true}).count(), 1);
        assert.equal(await active.getAttribute('aria-selected'), 'true');
        assert.equal(await active.getAttribute('tabindex'), '0');
        const labels = categories.locator('.boss-category-label:visible');
        assert.equal(await labels.count(), 1, 'Only the selected category should display its name.');
        assert.equal(await labels.textContent(), await active.getAttribute('aria-label'));
        assert.equal(await labels.textContent(), await target.locator('#boss-jump-bar span').textContent());
        assert(await categories.getByRole('tab').evaluateAll(tabs => tabs.every(tab =>
            tab.textContent === tab.getAttribute('aria-label') && tab.offsetWidth >= 44 && tab.offsetHeight >= 44)));
        assert(await active.evaluate(el => {
            const fill = getComputedStyle(el.closest('.boss-tier-group')).backgroundColor;
            const row = getComputedStyle(el.parentElement);
            const tab = getComputedStyle(el);
            return row.backgroundColor === fill && row.borderBottomWidth === '0px'
                && tab.backgroundColor === 'rgba(0, 0, 0, 0)' && tab.boxShadow === 'none';
        }), 'The Special category row should flow into the roster without a separator or underline.');
        assert(await active.evaluate(el => {
            const pill = getComputedStyle(el.querySelector('.boss-category-pill'));
            const icon = getComputedStyle(el.querySelector('.boss-category-icon'));
            const label = el.querySelector('.boss-category-label').getBoundingClientRect();
            const contentWidth = parseFloat(icon.width) + parseFloat(getComputedStyle(el).columnGap) + label.width;
            return pill.display !== 'none' && pill.backgroundColor !== 'rgba(0, 0, 0, 0)'
                && pill.backgroundColor !== getComputedStyle(el.parentElement).backgroundColor
                && parseFloat(pill.width) > contentWidth && parseFloat(pill.height) > label.height
                && parseFloat(pill.borderRadius) >= parseFloat(pill.height) / 2
                && parseFloat(pill.height) < el.clientHeight;
        }), 'The selected icon and name should have a rounded highlight inside the full tap target.');
        assert.equal(await categories.locator('[role="tab"][tabindex="0"]').count(), 1);
        const visible = tier.locator('.boss-tier-rosters[role="tabpanel"]:visible');
        assert.equal(await visible.count(), 1);
        assert.equal(await visible.getAttribute('id'), await active.getAttribute('aria-controls'));
        assert.equal(await visible.getAttribute('aria-labelledby'), await active.getAttribute('id'));
        assert.equal(await visible.getAttribute('data-category'), key);
    }
    async function checkTabSlide(strip, marker, destination, redirect, restore, checkRedirect) {
        // Seek the real motion synchronously so this check is independent of frame rate.
        await page.emulateMedia({reducedMotion:'no-preference'});
        const slide = await strip.evaluate((row, {destination, redirect, marker}) => {
            const groups = document.getElementById('boss-list-groups');
            const roster = () => groups.querySelector('.boss-tier-group:not([hidden]) .boss-tier-rosters:not([hidden])');
            const card = row.closest('.boss-list-card');
            const height = () => groups.getBoundingClientRect().height;
            const opacity = el => el ? Number(getComputedStyle(el).opacity) * Number(getComputedStyle(el.parentElement).opacity) : 0;
            for (const animation of card.getAnimations({subtree:true})) animation.finish();
            const center = el => {
                const box = el.getBoundingClientRect();
                return box.left + box.width / 2;
            };
            const selected = () => row.querySelector('[aria-selected="true"]');
            const from = center(selected());
            const before = height();
            const previous = roster();
            row.querySelector(destination).click();
            const highlight = selected().querySelector(marker);
            if (!highlight?.getAnimations().length) return null;
            const animations = card.getAnimations({subtree:true});
            const duration = Math.max(...animations.map(a => a.effect.getComputedTiming().endTime));
            const seek = fraction => {
                for (const animation of animations) animation.currentTime = duration * fraction;
                return center(highlight);
            };
            const start = seek(0);
            const incoming = roster();
            const outgoing = groups.querySelector('[inert]');
            const initial = opacity(incoming);
            const resized = Math.abs(before - height());
            const middle = seek(.35);
            const fading = previous !== incoming && initial < opacity(incoming) && opacity(incoming) < 1
                && outgoing?.querySelector('.boss-sprite') && opacity(outgoing) > 0 && opacity(outgoing) < 1
                && !outgoing.querySelector('a, button, [id]') && getComputedStyle(outgoing).pointerEvents === 'none';
            const first = incoming.querySelector('.boss-entry');
            const box = first.getBoundingClientRect();
            const tappable = first.contains(document.elementFromPoint(center(first), box.top + box.height / 2));
            const to = center(selected());
            const scroll = scrollY;
            const brightness = opacity(incoming) + opacity(outgoing);
            row.querySelector(redirect).click();
            const next = selected().querySelector(marker);
            const resumed = center(next);
            const steady = scrollY === scroll && Math.abs(opacity(roster()) + opacity(groups.querySelector('[inert]')) - brightness) < .2;
            for (const animation of card.getAnimations({subtree:true})) animation.finish();
            return {from, start, middle, to, resumed, end:center(next), target:center(selected()),
                fading, resized, tappable, steady, settled:opacity(roster())};
        }, {destination, redirect, marker});
        assert(slide, 'The highlight should slide to ' + destination);
        assert(slide.fading, 'The previous bosses should fade out as the new roster fades in.');
        assert(slide.resized < 1, 'Switching rosters must not snap the card to a different height.');
        assert(slide.steady, 'A second choice should continue the fade without jumping or flashing.');
        assert(slide.tappable && slide.settled === 1, 'Only the incoming bosses should receive taps and stay visible.');
        assert(Math.abs(slide.start - slide.from) < 1 && slide.start < slide.middle && slide.middle < slide.to);
        assert(Math.abs(slide.resumed - slide.middle) < 1 && Math.abs(slide.end - slide.target) < 1,
            'Another selection should continue from the current position and settle on the new tab.');
        await checkRedirect();
        await page.locator('#boss-list-groups [inert]').waitFor({state:'detached'});
        await page.emulateMedia({reducedMotion:'reduce'});
        await strip.locator(restore).evaluate(tab => tab.click());
        assert.equal(await strip.evaluate(row => row.closest('.boss-list-card').getAnimations({subtree:true}).length), 0);
        await page.emulateMedia({reducedMotion:'no-preference'});
    }
    const roster = (target = page) => target.locator('.boss-tier-rosters:visible');
    async function selected(key, target = page) {
        await panel(key, target).waitFor({timeout:120000});
        assert.equal(await target.locator('.boss-tier-group:visible').count(),1);
        assert.equal(await target.locator('.boss-tier-rosters:visible').count(),1);
        assert.equal(await tab(key, target).getAttribute('aria-selected'),'true');
        assert.equal(await tab(key, target).getAttribute('tabindex'),'0');
        assert.equal(await target.locator('.boss-egg-tab[tabindex="-1"]').count(),3);
        const labels = target.locator('#boss-tier-tabs .boss-egg-label:visible');
        assert.equal(await labels.count(), 1, 'Only the selected egg should display its tier name.');
        assert.equal(await labels.textContent(), await target.locator('#boss-jump-bar strong').textContent());
        assert(await tab(key, target).evaluate(tab => {
            const tier = document.getElementById(tab.getAttribute('aria-controls'));
            const strip = getComputedStyle(tier);
            const highlight = tab.querySelector('.boss-egg-highlight');
            const selected = getComputedStyle(highlight);
            const fill = strip.borderTopColor;
            return Math.abs(highlight.getBoundingClientRect().bottom - tier.getBoundingClientRect().top) < 1
                && selected.backgroundColor === fill && strip.backgroundColor === fill && strip.borderTopWidth !== '0px'
                && (selected.borderBottomWidth === '0px' || selected.borderBottomColor === 'rgba(0, 0, 0, 0)')
                && [...tab.parentElement.querySelectorAll('.boss-egg-highlight')].filter(el => el.offsetWidth).length === 1;
        }), 'The selected egg should join a roster filled with the same color.');
    }
    const start = new URL(base); start.search = '?bosses';
    await page.goto(start.toString(), {waitUntil:'domcontentloaded'});
    await page.locator('.boss-entry').first().waitFor({timeout:120000});
    assert.doesNotMatch(await page.locator('#boss-list').innerText(), /\bHP\b|\btotal\b|\bReleased \d|PokeMiners|Serebii/);
    assert.equal((await page.locator('#footer').innerText()).trim(),
        'PalkiaDex is not affiliated with The Pokémon Company, Niantic, Scopely, Pokémon Go, or any other such entities.');
    await selected('super-mega');
    await page.evaluate(() => SetTheme('lightmode'));
    await selected('super-mega');
    await page.evaluate(() => SetTheme('darkmode'));
    assert.equal(await page.locator('#boss-list .boss-status').count(), 0);
    assert.equal(await page.locator('.boss-release-tabs, .boss-release-panel, .boss-release-only').count(), 0);
    assert.equal(await page.title(), 'Raid Bosses - PalkiaDex');
    assert.equal(await page.locator('#boss-list .raid-page-links, #boss-list .card-header').count(),0);
    assert.equal(await page.locator('#boss-list').getByRole('heading',{level:1,name:'Raid Bosses'}).count(),1);
    assert.deepEqual(await page.locator('#boss-tier-tabs').getByRole('tab').evaluateAll(tabs => tabs.map(tab => [
        tab.getAttribute('aria-label'), tab.textContent.trim(),
        Number(document.getElementById(tab.getAttribute('aria-controls')).dataset.hp),
        tab.querySelector('.boss-egg').getAttribute('src'),
    ])), [
        ['Super Mega','Super Mega',25000,'imgs/raids/super-mega-egg.png'],
        ['Legendary Mega','Legendary Mega',22500,'imgs/raids/legendary-mega-egg.png'],
        ['Special (5 stars)','Special',15000,'imgs/raids/legendary-egg.png'],
        ['Mega','Mega',9000,'imgs/raids/mega-egg.png'],
    ]);
    await page.locator('.boss-egg').evaluateAll(images => Promise.all(images.map(image => image.decode())));
    const report = await page.evaluate(() => {
        const readRoster = () => [...document.querySelectorAll('.boss-entry')].map(link => ({
            key:link.dataset.key, hp:Number(link.closest('.boss-tier-group').dataset.hp),
            availability:link.dataset.availability,
        }));
        const rendered = readRoster();
        const released = GetRaidBosses(null,null,false);
        const current = new Set(released.map(PokemonDataKey));
        const forms = new Map(GetCalculationPokemon(false).map(p => [PokemonDataKey(p),p]));
        const pool = new Map(GetRaidBosses(null,null,true).concat(released).map(p => [PokemonDataKey(p),p]));
        if (pool.size !== rendered.length || new Set(rendered.map(row=>row.key)).size !== pool.size)
            throw new Error('Bosses missing or duplicated.');
        for (const group of document.querySelectorAll('.boss-tier-rosters')) {
            const entries = group.querySelectorAll('.boss-entry');
            if (group.querySelectorAll('.boss-roster').length !== (entries.length ? 1 : 0))
                throw new Error('Expected one grid per populated category.');
            let prev;
            for (const link of entries) {
                const key = link.dataset.key;
                const pokemon = pool.get(key);
                if (!pokemon || GetBossListCategory(pokemon) !== group.dataset.category
                        || GetRaidStats(pokemon).hp !== Number(group.closest('.boss-tier-group').dataset.hp))
                    throw new Error('Wrong roster for ' + key);
                if (prev && (pokemon.id < prev.id || (pokemon.id === prev.id &&
                        GetPokemonForms(pokemon.id).indexOf(pokemon.form) < GetPokemonForms(prev.id).indexOf(prev.form))))
                    throw new Error('Out of Pokédex or form order at ' + key);
                prev = pokemon;
                const status = current.has(key) ? 'released' : 'unreleased';
                if (link.dataset.availability !== status
                        || link.getAttribute('aria-label').includes('Unreleased') !== !current.has(key))
                    throw new Error('Incorrect raid status for ' + key);
                const sprite = link.querySelector('.boss-sprite');
                if (getComputedStyle(sprite).opacity !== (current.has(key) ? '1' : '0.6'))
                    throw new Error('Incorrect sprite opacity for ' + key);
                if (link.getAttribute('aria-label').includes('Shadow available') ||
                        getComputedStyle(link.querySelector('.boss-art'), '::after').maskImage.includes('flame.svg'))
                    throw new Error('Unexpected Shadow marker on the grid for ' + key);
                const form = forms.get(key);
                const shadow = !!(form?.released && form.shadow && !IsMegaPrimalUltraForm(form));
                if (HasReleasedBossShadow(pokemon) !== shadow)
                    throw new Error('Incorrect Shadow availability for ' + key);
            }
        }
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
        assert.equal(await page.locator(`.boss-tier-group[data-hp="15000"] .boss-entry[data-availability="released"][data-key="${key}"]`).count(), 1);
    for (const id of [791,792])
        assert.equal(await page.locator(`.boss-tier-rosters[data-category="legendary"] .boss-entry[data-availability="released"][data-id="${id}"]`).count(), 1);
    for (const key of ['15/Mega','26/Mega','26/MegaY','71/Mega','80/Mega','121/Mega','149/Mega','227/Mega','229/Mega','302/Mega','310/Mega','687/Mega','870/Mega'])
        assert.equal(await page.locator(`.boss-tier-group[data-category="mega"] .boss-entry[data-availability="released"][data-key="${key}"]`).count(),report.promoted.includes(key) ? 0 : 1);
    for (const key of report.promoted)
        assert.equal(await page.locator(`.boss-tier-group[data-category="super-mega"] .boss-entry[data-availability="released"][data-key="${key}"]`).count(),1);
    for (const id of [652,655,658]) {
        const debuted = report.promoted.includes(id+'/Mega');
        assert.equal(await page.locator(`.boss-entry[data-availability="released"][data-key="${id}/Mega"]`).count(),debuted ? 1 : 0);
        assert.equal(await page.locator(`.boss-entry[data-availability="unreleased"][data-key="${id}/Mega"]`).count(),debuted ? 0 : 1);
    }
    assert.equal(await page.locator('.boss-entry[data-key="800/Ultra"],.boss-entry[data-key="890/Eternamax"]').count(), 0);
    assert(!await page.locator('.boss-name .raid-species').evaluateAll(names=>names.some(name=>name.textContent.startsWith('Shadow '))),
        'Shadow attacker availability must not rename an ordinary raid boss.');
    await page.evaluate(() => Promise.all([ICONS_URL, 'imgs/raid-shadow-wisps.svg'].map(src => {
        const image = new Image();
        image.src = src;
        return image.decode();
    })));
    const popup=page.locator('#boss-preview');
    const title=popup.locator('#boss-preview-name');
    async function checkBossHeading(card, species, form) {
        assert.equal(await card.locator('#boss-preview-name').textContent(), species);
        assert.equal(await card.locator('#boss-preview-form').textContent(), form);
        assert(await card.evaluate(el => {
            const name = el.querySelector('#boss-preview-name');
            const label = el.querySelector('#boss-preview-form');
            const types = el.querySelector('#boss-preview-types').getBoundingClientRect();
            const range = document.createRange();
            range.selectNodeContents(name.firstChild);
            const last = name.querySelector('.shadow-icon') || range;
            const text = [...last.getClientRects()].at(-1);
            const gap = types.left - text.right;
            return gap >= 0 && gap <= 8 && types.top < text.bottom && types.bottom > text.top
                && (!label.textContent || label.getBoundingClientRect().bottom <= name.getBoundingClientRect().top + 1);
        }), 'Keep the form above the name and the types immediately after the name or flame.');
    }
    async function checkBossShadow(card, label) {
        const flame = card.locator('#boss-preview-name .shadow-icon');
        assert.equal(await flame.count(), label ? 1 : 0);
        if (!label) return;
        assert.equal(await flame.getAttribute('alt'), label);
        assert(await flame.evaluate(async icon => {
            await icon.decode();
            const name = document.createRange();
            name.selectNodeContents(icon.previousSibling);
            const text = name.getBoundingClientRect();
            const mark = icon.getBoundingClientRect();
            const types = document.getElementById('boss-preview-types').getBoundingClientRect();
            return icon.src.endsWith('/imgs/flame.svg') && icon.classList.contains('filter-shadow')
                && mark.width === 20 && mark.left >= text.right && mark.right <= types.left
                && mark.top < text.bottom && mark.bottom > text.top;
        }), 'Keep the released Pokédex flame between the name and battle types.');
    }
    async function checkBossTypes(card, labels) {
        const types = card.locator('#boss-preview-types');
        assert.deepEqual(await types.getByRole('img').evaluateAll(icons =>
            icons.map(icon => icon.getAttribute('aria-label'))), labels);
        assert.equal((await types.innerText()).trim(), '', 'Only the icons should follow the name.');
        assert.equal(await types.locator('img').count(), labels.length);
        assert(await types.evaluate(group => {
            const heading = [...document.getElementById('boss-preview-name').getClientRects()].at(-1);
            const icons = group.getBoundingClientRect();
            return icons.left >= heading.right && icons.top < heading.bottom && icons.bottom > heading.top
                && icons.right <= document.getElementById('boss-preview-close').getBoundingClientRect().left
                && group.scrollWidth <= group.clientWidth;
        }), 'Keep the icons beside the name and clear of the close button.');
    }
    async function checkWeaknesses(card, prefix, labels) {
        await card.locator('#boss-party[aria-busy="false"]').waitFor();
        const row = card.locator('#boss-weaknesses');
        assert(await row.isVisible());
        assert.equal((await row.innerText()).trim(), prefix);
        assert.deepEqual(await row.getByRole('img').evaluateAll(icons =>
            icons.map(icon => [icon.getAttribute('aria-label'), icon.title]).sort()), labels.map(name => [name, name]).sort());
        assert(await row.evaluate(group => {
            const size = document.querySelector('#boss-preview-types i').getBoundingClientRect().width;
            return group.scrollWidth <= group.clientWidth && [...group.querySelectorAll('.pokemon-type')].every(tag => {
                const {width, height} = tag.querySelector('i').getBoundingClientRect();
                return width === height && width >= 12 && width <= size - 3;
            });
        }), 'Keep weakness icons smaller than the boss types and inside the preview.');
    }
    async function partySnapshot(card) {
        await card.locator('.raid-party[aria-busy="false"] a').first().waitFor();
        return card.locator('.party-panel').evaluate(panel => {
            const row = panel.querySelector('.party-weaknesses');
            const box = row.getBoundingClientRect();
            const party = panel.querySelector('.raid-party');
            const tiles = party.getBoundingClientRect();
            if (tiles.top < box.bottom || (party.id === 'boss-party' && tiles.top - box.bottom > 12)
                || Math.abs(box.left - tiles.left) > 1 || Math.abs(box.right - tiles.right) > 1)
                throw new Error('Center weaknesses across the full party, directly above the tiles.');
            return {
                weaknesses:[...row.children].map(tag => tag.dataset.type),
                counters:[...panel.querySelectorAll('.raid-party a')].map(link => {
                    const art = link.querySelector('.party-art') || link.parentElement;
                    return [link.getAttribute('aria-label'), art.classList.contains('party-strong'),
                        art.classList.contains('party-mega'), !!art.querySelector('.party-shadow'),
                        !!art.querySelector('.party-xl'), link.href];
                }),
            };
        });
    }
    async function selectedMoves(card) {
        const selected = card.locator('.raid-party a.party-selected');
        const status = card.locator('.party-status');
        const text = await status.innerText();
        const [name, ...moves] = text.trim().split(/\n+/);
        assert.equal(name, await selected.locator('.party-name').textContent());
        assert.doesNotMatch(text, /%|\bXL\b/, 'Keep damage and XL on the tile only.');
        assert.equal(moves.length, 2, 'Show the fast and charged moves for the selected counter.');
        assert(await selected.locator('.strength-mark').isVisible());
        assert(await status.evaluate(el => el.scrollWidth <= el.clientWidth));
        return moves;
    }
    async function checkPartyGrid(card, expectXL = true) {
        const links = card.locator('.raid-party[aria-busy="false"] a');
        await links.first().waitFor();
        await links.locator('.party-xl img').evaluateAll(images => Promise.all(images.map(img => img.decode())));
        const cells = await links.evaluateAll(items => items.map(link => {
            const {x,y,width,height} = (link.querySelector('.counter-art') || link).getBoundingClientRect();
            const badge = link.querySelector('.party-xl');
            const candy = badge?.querySelector('img')?.getBoundingClientRect();
            const clock = badge?.querySelector('.xl-clock')?.getBoundingClientRect();
            const mark = link.querySelector('.strength-mark');
            const slot = link.querySelector('.counter-art') || link.parentElement;
            const accent = getComputedStyle(slot, '::after');
            return {x,y,width,height, xl:!!badge?.offsetWidth, mega:!!link.querySelector('.mega-mark')?.offsetWidth,
                candy:!!candy && candy.width >= 14 && candy.height >= 14 && candy.right <= x + width
                    && candy.bottom <= y + height && candy.left > x + width / 2 && candy.top >= y + height / 2,
                badge:badge?.textContent, projected:link.ariaLabel.endsWith('XL (' + AuditText('projected') + ')'),
                clock:!!clock, clockFits:clock && candy && clock.width >= 11 && clock.height === clock.width
                    && clock.top < candy.top && clock.bottom > candy.top && clock.left < candy.right
                    && clock.left >= candy.left && clock.right <= x + width && clock.top >= y + 16,
                percent:mark?.offsetWidth && mark.textContent, label:link.getAttribute('aria-label'),
                strong:slot.classList.contains('party-strong'),
                chevrons:accent.content !== 'none',
                aura:getComputedStyle(slot).backgroundImage !== 'none',
                regular:mark && getComputedStyle(mark).color === getComputedStyle(link).color};
        }));
        assert.equal(cells.length,6);
        assert(cells.every(cell => cell.width >= 44 && cell.height >= 44));
        const [a,b,c,d] = cells;
        assert(a.x < b.x && b.x < c.x && d.y > a.y, 'Show three counters in each of two rows.');
        assert.deepEqual(cells.map(cell=>cell.x),[a.x,b.x,c.x,a.x,b.x,c.x]);
        assert.deepEqual(cells.map(cell=>cell.y),[a.y,a.y,a.y,d.y,d.y,d.y]);
        assert.equal(cells.filter(cell=>cell.xl).length,expectXL ? 1 : 0);
        assert(cells.every(cell => cell.mega === cell.xl && cell.xl === cell.label.includes('· XL')),
            'The Mega symbol and XL badge must follow the booster.');
        assert(cells.every(cell => cell.candy === cell.xl && !cell.badge),
            'Use a candy in the lower right corner of the XL booster without letter badges.');
        assert(cells.every(cell => cell.clock === cell.projected && (!cell.clock || cell.clockFits)),
            'Only projected boosts get a clock overlapping the candy.');
        assert(cells.some(cell => cell.percent === '100%' && !cell.xl), 'Show the best non-Mega as 100%.');
        assert(cells.every(cell => /^\d+%$/.test(cell.percent) && cell.label.includes(cell.percent)),
            'Show each of the six percentages before and after selecting the counter.');
        assert(cells.every(cell => (cell.percent === '95%' || cell.strong === (parseInt(cell.percent, 10) > 95))
            && !cell.chevrons && cell.regular === !cell.strong && cell.aura === cell.strong),
            'Only counters at or above 95% get the aura and mint percentage. Leave the upper right clear.');
    }
    // Both Megas display 95%. Only the one at the unrounded cutoff earns the rings.
    const highlights = await page.evaluate(() => {
        const boss = $('.boss-entry[data-key="150/Mega"]').data('boss');
        const roster = GetCalculationPokemon(false);
        function render(rat, cm_type, shadow = false) {
            PrepareRaidParty('boss', boss)([
                {id:150, name:'Mega Mewtwo Y', form:'MegaY', rat, fm_type:'Psychic', cm_type},
                {id:150, name:'Mewtwo', form:'Normal', rat:100, fm_type:'Psychic', cm_type, shadow},
            ], roster, false);
            const [lead, mega] = document.querySelectorAll('#boss-party li');
            const art = slot => [getComputedStyle(slot).backgroundImage, getComputedStyle(slot, '::before').backgroundImage];
            return {lead:art(lead), mega:art(mega), percent:mega.querySelector('.strength-mark').textContent,
                label:mega.firstElementChild.getAttribute('aria-label'),
                glow:getComputedStyle(mega.querySelector('.pokemon-icon')).filter !== 'none',
                orbits:[mega.firstElementChild, mega.querySelector('.mega-mark')].map(el =>
                    getComputedStyle(el, '::before').content !== 'none'),
                symbol:getComputedStyle(mega.querySelector('.mega-mark'), '::after').backgroundImage !== 'none',
                candy:!!mega.querySelector('.party-xl img')};
        }
        return {below:render(94.75, 'Ghost'), at:render(95, 'Ghost'), shadow:render(95, 'Ghost', true),
            ice:render(95, 'Ice'), shadowIce:render(95, 'Ice', true)};
    });
    const {below, at, shadow, ice, shadowIce} = highlights;
    assert([below, at].every(tile => tile.percent === '95%' && tile.symbol && tile.candy));
    assert.notEqual(below.label, at.label, 'Distinguish a rounded-up 95% for screen readers.');
    assert.equal(below.mega[0], 'none');
    assert.equal(below.glow, false);
    assert.deepEqual(below.orbits, [false,false]);
    assert.notEqual(at.mega[0], 'none');
    assert.deepEqual(at.orbits, [true,true]);
    assert.notDeepEqual(at.lead, shadow.lead, 'Give a strong Shadow its own aura.');
    assert.notDeepEqual(at.lead, ice.lead, 'Use the charged move type even with a different fast move.');
    assert.notDeepEqual(at.mega, ice.mega);
    assert.notDeepEqual(shadow.lead, shadowIce.lead);
    const image=popup.locator('.boss-popup-image');
    assert.equal(await image.count(),0,'Previews should load when a boss is selected.');
    assert.equal(await page.locator('.boss-roster img').count(),0,'Only the popup should load individual previews.');
    // Hold two requests for the same form. Only the current preview may reveal its weaknesses.
    const sync = await page.evaluate(async () => {
        const original = GetStrongestVersus, pending = [];
        const boss = document.querySelector('.boss-entry[data-key="150/Mega"]');
        const row = document.getElementById('boss-weaknesses');
        const party = document.getElementById('boss-party');
        const show = async () => {
            let started;
            const ready = new Promise(resolve => { started = resolve; });
            GetStrongestVersus = () => new Promise(resolve => { pending.push(resolve); started(); });
            ShowBossPreview(boss);
            await ready;
        };
        const state = () => [party.ariaBusy, getComputedStyle(row).visibility, row.offsetHeight];
        try {
            await show();
            await show();
            const loading = state();
            pending[0]([]);
            await Promise.resolve();
            const stale = state();
            pending[1]([{id:150,name:'Mewtwo',form:'Normal',cm_type:'Ghost'}]);
            await Promise.resolve();
            return {loading, stale, done:state(), calls:pending.length,
                icons:[...row.children].map(icon=>icon.dataset.type), count:party.querySelectorAll('a').length};
        } finally {
            HideBossListPopup();
            GetStrongestVersus = original;
        }
    });
    assert.equal(sync.calls,2);
    assert(sync.loading[2] > 0);
    assert.deepEqual(sync.loading,['true','hidden',sync.done[2]]);
    assert.deepEqual(sync.stale,sync.loading);
    assert.deepEqual(sync.done.slice(0,2),['false','visible']);
    assert.equal(sync.count,1);
    assert.deepEqual(sync.icons,['Ghost','Flying','Fairy']);
    const mewtwoX=panel('super-mega').locator('.boss-entry[data-key="150/Mega"]');
    await mewtwoX.locator('.boss-sprite').waitFor({state:'visible'});
    await tab('super-mega').focus();
    const pageState = () => page.evaluate(() => [document.activeElement.id, location.href,
        history.length, history.state, scrollY, document.body.scrollHeight]);
    const beforePreview = await pageState();
    await page.mouse.down();
    await mewtwoX.hover();
    await mewtwoX.dispatchEvent('pointermove', {pointerType:'touch'});
    await page.waitForTimeout(200); // Stay over the boss past the hover delay while dragging.
    assert.equal(await popup.isVisible(), false);
    await page.mouse.move(0,0);
    await page.mouse.up();
    await tab('super-mega').focus();
    await mewtwoX.hover();
    await popup.waitFor({timeout:3000});
    assert.equal(await title.textContent(),'Mega Mewtwo X');
    await checkBossShadow(popup, null);
    await checkBossTypes(popup, ['Psychic','Fighting']);
    await checkWeaknesses(popup, 'Weak to', ['Flying','Ghost','Fairy']);
    assert.equal(await popup.locator('#boss-view-dex').getAttribute('href'),'?p=150&f=Mega');
    assert.equal(await popup.locator('#boss-view-counters').getAttribute('href'),'?p=150&f=Mega#counters');
    await image.waitFor({state:'visible',timeout:25000});
    assert.match(await image.getAttribute('src'),/\/black-white\/animated\/10043\.gif$/);
    assert(await mewtwoX.locator('.boss-sprite').isVisible(),'The preview must leave the static sprite in place.');
    const hoverParty = popup.locator('#boss-party[aria-busy="false"] a');
    await checkPartyGrid(popup);
    assert(await popup.locator('#boss-current').isChecked());
    assert.deepEqual(await pageState(), beforePreview, 'Hover must not move focus, scroll or history.');
    const cell = await mewtwoX.boundingBox(), card = await popup.boundingBox();
    assert(card.y >= cell.y + cell.height || card.y + card.height <= cell.y,
        'The hover preview must leave its boss visible.');
    const lastSlot = await hoverParty.last().boundingBox();
    await page.mouse.move(lastSlot.x + lastSlot.width/2, lastSlot.y + lastSlot.height/2, {steps:20});
    assert(await hoverParty.last().evaluate(link => link.matches(':hover')));
    await selectedMoves(popup);
    const released = await hoverParty.evaluateAll(links=>links.map(link=>link.getAttribute('aria-label')));
    await popup.getByRole('radio',{name:/Unreleased/}).click();
    await checkPartyGrid(popup);
    assert(await page.evaluate(()=>GetIncludeUnreleased()));
    assert(new URL(page.url()).searchParams.has('unreleased'));
    assert.equal(await page.evaluate(()=>history.length),beforePreview[2]);
    assert.equal(await popup.locator('#boss-party .party-selected').count(),0);
    await popup.locator('#boss-unreleased').focus();
    await page.keyboard.press('ArrowLeft');
    await checkPartyGrid(popup);
    assert(!await page.evaluate(()=>GetIncludeUnreleased()));
    assert(!new URL(page.url()).searchParams.has('unreleased'));
    assert.deepEqual(await hoverParty.evaluateAll(links=>links.map(link=>link.getAttribute('aria-label'))),released);
    assert.equal(await title.textContent(),'Mega Mewtwo X');
    await popup.locator('#boss-preview-close').click();
    await popup.waitFor({state:'hidden'});
    const centerX = Math.round(cell.x + cell.width / 2), centerY = Math.round(cell.y + cell.height / 2);
    await page.mouse.move(centerX,centerY);
    await popup.waitFor();
    await page.evaluate(() => scrollBy({top:150,behavior:'instant'}));
    await popup.waitFor({state:'hidden'});
    await page.mouse.move(centerX,centerY); // WebKit repeats the same pointer coordinates after a scroll.
    await page.waitForTimeout(250);
    assert(!await popup.isVisible(), 'Scrolling a new boss under a stationary mouse must not open a card.');
    await page.mouse.move(0,0);
    await page.evaluate(() => scrollTo({top:0,behavior:'instant'}));
    await mewtwoX.hover();
    await popup.waitFor();
    const mewtwoY = panel('super-mega').locator('.boss-entry[data-key="150/MegaY"]');
    await page.mouse.move(cell.x+cell.width+2,cell.y+cell.height/2);
    await page.waitForTimeout(115); // Pause between cells while the old card is still closing.
    await mewtwoY.hover();
    await page.waitForFunction(() => document.getElementById('boss-preview-name').textContent === 'Mega Mewtwo Y',
        null,{timeout:3000});
    assert.equal(await page.locator('.boss-selected').count(),1);
    await page.keyboard.press('Escape');
    await popup.waitFor({state:'hidden'});
    await page.mouse.move(0,0);
    await mewtwoX.focus();
    await page.keyboard.press('Space');
    await popup.waitFor();
    await mewtwoY.hover();
    await page.waitForTimeout(200);
    assert.equal(await title.textContent(),'Mega Mewtwo X','Mouse movement must not replace a keyboard selection.');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'boss-preview-close');
    await popup.locator('#boss-view-dex').click();
    await page.locator('#pokedex-page').waitFor();
    await page.goBack();
    await popup.waitFor();
    assert.equal(await title.textContent(),'Mega Mewtwo X');
    await page.keyboard.press('Escape');
    assert(await mewtwoX.evaluate(el=>document.activeElement===el));
    await page.mouse.move(0,0);
    await mewtwoY.hover();
    await popup.waitFor();
    assert.equal(await title.textContent(),'Mega Mewtwo Y');
    await checkBossTypes(popup, ['Psychic']);
    const egg = key => tab(key).locator('.boss-egg');
    const box = await egg('mega').boundingBox();
    const still = {pointerType:'mouse', clientX:Math.floor(box.x + box.width/2), clientY:Math.floor(box.y + box.height/3)};
    await popup.locator('#boss-view-counters').click();
    await page.waitForFunction(()=>document.activeElement.id==='counters',null,{timeout:60000});
    assert.equal(new URL(page.url()).hash,'#counters');
    assert.equal(new URL(page.url()).searchParams.get('f'),'MegaY');
    await page.mouse.move(still.clientX, still.clientY);
    await page.goBack();
    await selected('super-mega');
    // WebKit can repeat the last pointer position when Back reveals a different tab underneath it.
    await egg('mega').dispatchEvent('pointermove', still);
    assert.equal(await tab('super-mega').getAttribute('aria-selected'), 'true', 'Back should preserve the chosen tier.');
    assert(!await page.evaluate(()=>history.state?.bossView), 'Back must not restore a dismissed keyboard preview.');
    assert(!await popup.isVisible(), 'Back should not pin an old mouse hover to the screen.');
    // Sweep across the actual egg images, then continue into a category and its grid.
    await tab('super-mega').focus();
    const eggHistory = await page.evaluate(() => history.length);
    await egg('mega').dispatchEvent('pointermove', {pointerType:'touch'});
    await egg('mega').dispatchEvent('pointermove', {pointerType:'mouse', buttons:1});
    await selected('super-mega');
    for (const key of ['legendary-mega','five-star','mega','five-star','legendary-mega','super-mega','five-star']) {
        await egg(key).hover();
        assert.equal(new URL(page.url()).searchParams.get('tier') || 'super-mega', key);
        await selected(key);
        assert(await tab('super-mega').evaluate(el => el === document.activeElement));
        assert.equal(await page.evaluate(() => history.length), eggHistory);
    }
    // A diagonal path to either edge of the category row crosses another egg.
    for (const key of ['ultra-beasts','legendary']) {
        await egg('five-star').hover();
        const box = await category(key).boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, {steps:20});
        assert.equal(new URL(page.url()).searchParams.get('tier'), 'five-star');
        await selectedCategory(key);
    }
    await category('mythical').hover();
    await selectedCategory('mythical');
    await roster().locator('.boss-entry:visible').first().hover();
    await popup.waitFor({state:'visible'});
    await selectedCategory('mythical');
    assert.equal(await page.evaluate(() => history.length), eggHistory);
    await egg('mega').hover();
    await selected('mega');
    await tab('mega').click();
    await page.goBack();
    await selected('super-mega');
    await page.goForward();
    await selected('mega');
    // Scroll the first egg underneath a still pointer before moving onto the image.
    const firstEgg = await egg('super-mega').boundingBox();
    await page.mouse.move(firstEgg.x + 10, firstEgg.y + firstEgg.height / 2 - 50);
    await page.evaluate(() => window.scrollTo({top:50,behavior:'instant'}));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await selected('mega');
    await egg('super-mega').hover();
    await selected('super-mega');
    assert.equal(await page.evaluate(() => scrollY), 50, 'Hovering a shorter tier must keep the strip still.');
    await page.mouse.move(0,0);
    await checkTabSlide(page.locator('#boss-tier-tabs'), '.boss-egg-highlight',
        '#boss-tab-mega', '#boss-tab-legendary-mega', '#boss-tab-super-mega', () => selected('legendary-mega'));
    await selected('super-mega');
    // Old release-filter bookmarks must now open the full tier.
    const legacy = new URL('?bosses&tier=super-mega&release=unreleased', base);
    await page.goto(legacy.href, {waitUntil:'domcontentloaded'});
    await selected('super-mega');
    for (const state of ['released','unreleased'])
        assert(await roster().locator('.boss-entry[data-availability="' + state + '"]').first().isVisible());
    const future = roster().locator('.boss-entry[data-availability="unreleased"]').first();
    await future.hover();
    await popup.waitFor({state:'visible'});
    assert.equal(await popup.locator('#boss-view-dex').getAttribute('href'), await future.getAttribute('href'));
    assert((await title.textContent()).includes(await future.locator('.raid-species').textContent()));
    assert.equal(await future.locator('.boss-sprite').evaluate(el => getComputedStyle(el).opacity), '0.6');
    await tab('legendary-mega').click();
    await selected('legendary-mega');
    assert.equal(new URL(page.url()).searchParams.get('tier'),'legendary-mega');
    await tab('legendary-mega').focus();
    await page.keyboard.press('ArrowRight');
    await selected('five-star');
    assert(await tab('five-star').evaluate(tab=>tab===document.activeElement));
    const categories = ['Legendary','Sub-Legendary','Mythical','Ultra Beasts'];
    const hasParadox = await panel('five-star').locator('#boss-roster-paradox .boss-entry').count() > 0;
    if (hasParadox) categories.push('Paradox');
    if (await panel('five-star').locator('.boss-tier-rosters[data-category="other"] .boss-entry').count())
        categories.push('Other');
    assert.deepEqual(await panel('five-star').locator('.boss-categories').getByRole('tab').allTextContents(), categories);
    const icons = {legendary:'ic_Legendary_small.png', 'sub-legendary':'pm144.icon.png', mythical:'ic_mythical.png'};
    if (hasParadox) icons.paradox = '1009.png';
    for (const [key,file] of Object.entries(icons)) {
        const ready = page.locator('#boss-category-' + key + '.boss-icon .boss-category-icon');
        await ready.waitFor({timeout:15000});
        assert((await ready.evaluate(tab => getComputedStyle(tab,'::before').maskImage)).includes('/' + file));
    }
    assert(await category('ultra-beasts').locator('.boss-category-icon').evaluate(tab =>
        getComputedStyle(tab,'::before').backgroundImage.includes('ultra-wormhole.png')));
    assert.equal(await page.locator('#boss-jump option[value="paradox"]').count(), Number(hasParadox));
    await selectedCategory('legendary');
    await page.emulateMedia({forcedColors:'active'});
    for (const active of [tab('five-star'),category('legendary')]) {
        assert(await active.evaluate(el => {
            const style = getComputedStyle(el);
            return style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2;
        }), 'The selected tab needs a visible indicator in forced colors.');
    }
    assert(await category('legendary').evaluate(tab => {
        const icon = tab.querySelector('.boss-category-icon');
        return getComputedStyle(icon,'::before').backgroundColor !== getComputedStyle(tab.parentElement).backgroundColor;
    }), 'Silhouettes must stay visible in forced colors.');
    assert(await popup.evaluate(card => getComputedStyle(card).backgroundColor.startsWith('rgb(')),
        'Keep the preview opaque behind the name and Shadow flame when gradients are suppressed.');
    await page.emulateMedia({forcedColors:'none'});
    await page.keyboard.press('Tab');
    assert(await category('legendary').evaluate(tab => tab === document.activeElement));
    await page.keyboard.press('ArrowLeft');
    if (categories.includes('Other')) {
        await selectedCategory('other');
        await page.keyboard.press('ArrowLeft');
    }
    if (hasParadox) {
        await selectedCategory('paradox');
        await page.keyboard.press('ArrowLeft');
    }
    await selectedCategory('ultra-beasts');
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowRight');
    await selectedCategory('sub-legendary');
    assert(await category('sub-legendary').evaluate(tab => tab.matches(':focus-visible')
        && getComputedStyle(tab).outlineStyle !== 'none'), 'Arrow keys should show keyboard focus.');
    await category('mythical').click();
    await selectedCategory('mythical');
    assert(await category('mythical').evaluate(tab => getComputedStyle(tab).outlineStyle === 'none'),
        'A pointer click should not leave a thin outline around the selected category.');
    assert.equal(new URL(page.url()).searchParams.get('category'),'mythical');
    await page.goBack();
    await selectedCategory('sub-legendary');
    await page.goForward();
    await selectedCategory('mythical');
    await page.reload({waitUntil:'domcontentloaded'});
    await selectedCategory('mythical');
    await category('ultra-beasts').click();
    await selectedCategory('ultra-beasts');
    assert(await panel('five-star').locator('[data-id="793"]').isVisible());
    assert(!await panel('five-star').locator('[data-id="150"]').first().isVisible());
    const invalid = new URL(start);
    invalid.search = '?bosses&tier=five-star&category=unknown';
    await page.goto(invalid.toString(), {waitUntil:'domcontentloaded'});
    await selected('five-star');
    await selectedCategory('legendary');
    await checkTabSlide(panel('five-star').locator('.boss-categories'), '.boss-category-pill',
        '#boss-category-ultra-beasts', '#boss-category-sub-legendary', '#boss-category-legendary',
        () => selectedCategory('sub-legendary'));
    await selectedCategory('legendary');
    invalid.search = '?bosses&tier=five-star&category=paradox';
    await page.goto(invalid.toString(), {waitUntil:'domcontentloaded'});
    await selectedCategory(hasParadox ? 'paradox' : 'legendary');
    // Real mouse movement switches the grid without focusing tabs or adding history.
    const hoverStart = new URL(start);
    hoverStart.search = '?bosses=&tier=five-star&category=ultra-beasts';
    await page.goto(hoverStart.toString(), {waitUntil:'domcontentloaded'});
    await selectedCategory('ultra-beasts');
    await tab('five-star').focus();
    const beforeHover = await page.evaluate(() => history.length);
    await category('legendary').dispatchEvent('pointermove', {pointerType:'touch'});
    await category('legendary').dispatchEvent('pointermove', {pointerType:'mouse', buttons:1});
    await selectedCategory('ultra-beasts');
    for (const key of ['legendary','sub-legendary','mythical','ultra-beasts','legendary']) {
        await category(key).hover();
        await selectedCategory(key);
        assert.equal(new URL(page.url()).searchParams.get('category'), key);
        assert(await tab('five-star').evaluate(el => el === document.activeElement));
        assert.equal(await page.evaluate(() => history.length), beforeHover);
    }
    const firstBoss = panel('five-star').locator('.boss-entry:visible').first();
    await firstBoss.hover();
    await selectedCategory('legendary');
    await popup.waitFor({state:'visible'});
    await page.mouse.move(0,0);
    await page.evaluate(() => window.scrollTo({top:65,behavior:'instant'}));
    const topBefore = await page.evaluate(() => scrollY);
    assert(topBefore > 0);
    await category('ultra-beasts').hover();
    await selectedCategory('ultra-beasts');
    assert.equal(await page.evaluate(() => scrollY), topBefore, 'Short rosters must not move the tabs.');
    await category('mythical').hover();
    await selectedCategory('mythical');
    await category('mythical').click();
    await page.goBack();
    await selectedCategory('ultra-beasts');
    await page.goForward();
    await selectedCategory('mythical');
    await egg('legendary-mega').hover();
    await selected('legendary-mega');
    await egg('five-star').hover();
    await selectedCategory('mythical');
    await category('legendary').hover();
    await selectedCategory('legendary');
    await tab('mega').click();
    await selected('mega');
    await page.goBack();
    await selectedCategory('mythical');
    await category('ultra-beasts').hover();
    await selectedCategory('ultra-beasts');
    await firstBoss.click();
    await page.locator('#pokedex-page').waitFor();
    await page.goBack();
    await selectedCategory('ultra-beasts');
    await page.mouse.move(0,0);
    await page.reload({waitUntil:'domcontentloaded'});
    await selectedCategory('ultra-beasts');
    await tab('five-star').focus();
    await page.keyboard.press('End');
    await selected('mega');
    assert(!new URL(page.url()).searchParams.has('category'));
    await page.keyboard.press('Home');
    await selected('super-mega');
    await page.goBack();
    await selected('mega');
    await page.goForward();
    await selected('super-mega');
    await tab('five-star').click();
    await selected('five-star');
    await page.setViewportSize({width:1024,height:600});
    await page.locator('.boss-entry[data-key="150/Normal"]').hover();
    await image.waitFor({state:'visible',timeout:20000});
    assert.match(await image.getAttribute('src'),/\/black-white\/animated\/150\.gif$/);
    await checkBossShadow(popup, 'Shadow available');
    await checkBossTypes(popup, ['Psychic']);
    const mewtwoImage=await image.boundingBox();
    const mewtwoName=await title.boundingBox();
    assert(mewtwoImage.x+mewtwoImage.width <= mewtwoName.x,'The preview should show the form beside its name.');
    const counter = popup.locator('#boss-party[aria-busy="false"] li').filter({hasText:'Dawn Wings'});
    await counter.hover();
    assert.deepEqual(await popup.locator('.party-move').allTextContents(), ['Shadow Claw','Moongeist Beam*']);
    assert(await popup.evaluate(el => {
        const card = el.getBoundingClientRect();
        const moves = el.querySelector('.party-status').getBoundingClientRect();
        const boss = document.querySelector('.boss-entry.boss-selected').getBoundingClientRect();
        return card.top >= 0 && card.bottom <= innerHeight && card.left >= 0 && card.right <= innerWidth
            && (card.right <= boss.left || card.left >= boss.right || card.top >= boss.bottom || card.bottom <= boss.top)
            && moves.top >= card.top && moves.bottom <= card.bottom && el.scrollTop === 0;
    }), 'Show both moves on hover without covering Mewtwo or scrolling the preview in short windows.');
    await counter.click();
    await page.locator('#pokedex-page').waitFor();
    const profile = new URL(page.url()).searchParams;
    assert.deepEqual([profile.get('p'),profile.get('f')], ['800','Dawn_wings']);
    await page.mouse.move(0,0);
    await page.goBack();
    await selected('five-star');
    await popup.waitFor({state:'hidden'});

    // Beside a middle column in a split window, the switch needs its own row.
    await page.setViewportSize({width:660,height:550});
    await page.locator('.boss-entry[data-key="249/Normal"]').hover();
    const narrowTile = popup.locator('#boss-party[aria-busy="false"] li').first();
    await narrowTile.waitFor();
    const beforeMoves = await narrowTile.boundingBox();
    await narrowTile.hover();
    await selectedMoves(popup);
    assert.deepEqual(await narrowTile.boundingBox(), beforeMoves, 'A wrapping name must not move the hovered tile.');
    assert(await popup.evaluate(el => el.scrollHeight <= el.clientHeight));
    await page.mouse.move(0,0);
    await popup.waitFor({state:'hidden'});
    await page.setViewportSize({width:1100,height:900});

    await tab('mega').click();
    await selected('mega');
    await page.locator('.boss-entry[data-key="6/Mega"]').hover();
    await image.waitFor({state:'visible',timeout:20000});
    assert.match(await image.getAttribute('src'),/\/black-white\/animated\/10034\.gif$/);
    await checkBossShadow(popup, null);
    const imageBox=await image.boundingBox();
    const nameBox=await title.boundingBox();
    assert(imageBox.x+imageBox.width<=nameBox.x,'The animation should sit beside the name.');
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
        const row = await panel('super-mega').locator('.boss-entry:visible').evaluateAll(entries => {
            const top = entries[0].getBoundingClientRect().top;
            return entries.filter(entry => entry.getBoundingClientRect().top === top).map(entry => {
                const {left} = entry.getBoundingClientRect();
                const spriteWidth = entry.querySelector('.boss-sprite').getBoundingClientRect().width;
                return {left, spriteWidth};
            });
        });
        assert.equal(row.length,columns);
        assert(row.every((cell, i) => cell.spriteWidth > 40 && (!i || cell.left > row[i-1].left)));
        return row;
    }

    await tab('super-mega').click();
    for (const [width, spriteWidth] of [
        [1100,132], [900,132], [834,131], [800,126], [601,88],
        [600,110], [390,88], [375,84], [320,66],
    ]) {
        await page.setViewportSize({width,height:900});
        const layout = await page.evaluate(() => ({overflow:document.documentElement.scrollWidth > innerWidth + 1,
            tabsFit:[...document.querySelectorAll('.boss-egg-tab')].map(tab=>tab.getBoundingClientRect())
                .every((rect,i,rects)=>rect.bottom===rects[0].bottom&&rect.left>=0&&rect.right<=innerWidth
                    &&(!i || Math.abs(rect.left - rects[i-1].right) <= 1)
                    &&rect.width>=44&&rect.height>=44),
            namesHidden:[...document.querySelectorAll('.boss-roster .boss-entry > .boss-name')]
                .every(name=>getComputedStyle(name).display==='none'),
            accessible:[...document.querySelectorAll('.boss-entry')].every(link=>link.getAttribute('aria-label')),
        }));
        assert.equal(layout.overflow, false, `Page overflow at ${width}px.`);
        assert(layout.tabsFit, `The egg tabs must meet edge to edge at ${width}px.`);
        assert(layout.namesHidden&&layout.accessible,`Names should be hidden visually and remain accessible at ${width}px.`);
        const columns = width <= 600 ? 4 : 6;
        const reference = await superMegaRow(columns);
        assert.equal(Math.round(reference[0].spriteWidth), spriteWidth, `Sprite at ${width}px.`);
        for (const key of ['legendary-mega','five-star','mega','super-mega']) {
            await tab(key).click();
            await selected(key, page);
            const compact = await tab(key).evaluate(tab => {
                for (const animation of tab.parentElement.getAnimations({subtree:true})) animation.finish();
                const label = tab.querySelector('.boss-egg-label');
                const text = label.getBoundingClientRect();
                const bounds = tab.getBoundingClientRect();
                const egg = tab.querySelector('.boss-egg').getBoundingClientRect();
                return bounds.height === 46 && egg.width === (innerWidth <= 600 ? 26 : 28)
                    && egg.left >= bounds.left && text.left > egg.right && text.right <= bounds.right
                    && label.scrollWidth <= label.clientWidth && text.height <= bounds.height;
            });
            assert(compact, `The ${key} label should fit beside its egg in a compact row at ${width}px.`);
            if (key === 'five-star' && categories.length === 4) {
                assert(await panel(key).locator('.boss-category-tab').evaluateAll(tabs => tabs.every(tab =>
                    tab.offsetTop === tabs[0].offsetTop && tab.offsetHeight >= 44 && tab.offsetHeight <= 48
                    && tab.scrollWidth <= tab.clientWidth)), `The four categories should fit in one row at ${width}px.`);
            }
            assert.doesNotMatch(await panel(key).innerText(), /\bHP\b|\btotal\b|\bReleased \d/);
            const aligned = await panel(key).evaluate((tier, reference) => {
                return [...tier.querySelectorAll('.boss-tier-rosters:not([hidden]) .boss-roster')].every(roster => {
                    const bounds = roster.getBoundingClientRect();
                    const entries = [...roster.querySelectorAll('.boss-entry')];
                    return entries.every((entry, i) => {
                        const cell = entry.getBoundingClientRect();
                        const icon = entry.querySelector('.boss-sprite').getBoundingClientRect();
                        const style = getComputedStyle(entry.querySelector('.boss-sprite'));
                        const col = i % reference.length;
                        const expected = reference[col];
                        const previous = entries[i-1]?.getBoundingClientRect();
                        const priorIcon = col && entries[i-1].querySelector('.boss-sprite').getBoundingClientRect();
                        return (!previous || (col ? cell.top === previous.top : cell.top >= previous.bottom))
                            && cell.left === expected.left && style.filter === 'none'
                            && !entry.innerText.trim()
                            && cell.left >= bounds.left - 1 && cell.right <= bounds.right + 1
                            && !entry.querySelector('img') && Math.abs(icon.width - expected.spriteWidth) < .1
                            && Math.abs(icon.left + icon.width / 2 - cell.left - cell.width / 2) < .1
                            && (!priorIcon || icon.left > priorIcon.right)
                            && icon.left >= bounds.left - 2.5 && icon.right <= bounds.right + 2.5
                            && icon.top >= cell.top - .5 && icon.bottom <= cell.bottom + .5;
                    });
                });
            },reference);
            assert(aligned,`${key} should match the ${columns}-column static sprite grid at ${width}px.`);
        }
        if (width === 320) {
            assert(await page.locator('#boss-tier-tabs').evaluate(row => {
                const [first, second] = row.children;
                second.click();
                for (const animation of row.getAnimations({subtree:true})) animation.finish();
                first.click();
                const box = first.getBoundingClientRect();
                const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
                return hit?.closest('[role="tab"]') === first;
            }), 'An egg moving past another tab must not intercept its tap.');
        }
        const floette=page.locator('.boss-entry[data-key="670/Mega"]');
        await floette.hover();
        await popup.waitFor({state:'visible'});
        await checkBossHeading(popup, 'Mega Floette', 'Eternal Flower');
        if (width === 390) {
            assert.equal(await page.evaluate(()=>GetIncludeUnreleased()), false);
            await checkPartyGrid(popup);
            assert.equal(await popup.locator('.party-xl .xl-clock').count(), 0,
                'A projected Floette encounter must not put a clock on a current booster.');
        }
        const box=await popup.boundingBox();
        assert(box.x>=0&&box.x+box.width<=width&&box.y>=0&&box.y+box.height<=900,'Hover preview must stay inside the viewport.');
        assert(await popup.evaluate(el=>el.scrollWidth<=el.clientWidth), 'The party must fit at '+width+'px.');
        await page.mouse.move(0,0);
        await popup.waitFor({state:'hidden'});
        if (width === 390) {
            await page.locator('.boss-entry[data-key="740/Mega"]').hover();
            await popup.waitFor();
            await checkBossHeading(popup, 'Mega Crabominable', '');
            await checkBossTypes(popup, ['Fighting','Ice']);
            await page.mouse.move(0,0);
            await popup.waitFor({state:'hidden'});
        }
        if (process.env.BOSS_LIST_SCREENSHOT && [1100,390].includes(width))
            await page.screenshot({path:process.env.BOSS_LIST_SCREENSHOT.replace(/\.png$/,`-${width}.png`)});
    }
    await page.setViewportSize({width:1100,height:900});
    await tab('five-star').click();
    await category('sub-legendary').click();
    for (const form of ['Incarnate','Therian']) {
        await page.locator(`.boss-entry[data-key="905/${form}"]`).hover();
        await popup.waitFor();
        await checkBossHeading(popup, 'Enamorus', form);
        await checkBossTypes(popup, ['Fairy','Flying']);
        await page.mouse.move(0,0);
        await popup.waitFor({state:'hidden'});
    }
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
    assert(await page.locator('#footer-links').isVisible());
    assert.match(await page.locator('#footer').innerText(), /trademark of Nintendo/);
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
    await selectedCategory('sub-legendary');
    assert(!await page.locator('#footer-links').isVisible());
    assert.equal(new URL(page.url()).searchParams.get('tier'),'five-star');
    assert.equal(await page.locator('.boss-entry').count(), report.released + report.unreleased);
    const sections = page.locator('.raid-page-links');
    assert.deepEqual(await sections.locator(':scope > *').allInnerTexts(),
        ['Leaderboard','Raid Bosses','Max Battles','GO Battle League']);
    assert.deepEqual(await sections.locator('[aria-disabled="true"]:not(a)').allInnerTexts(), ['Max Battles']);
    assert.equal(await sections.getByRole('link', {name:'GO Battle League'}).getAttribute('href'), '?gbl');
    assert.equal(await sections.locator('[aria-current="page"]').innerText(), 'Raid Bosses');
    await page.locator('#section-leaderboard').click();
    await page.waitForFunction(() => document.querySelector('#raid-leaderboard')?.checkVisibility());
    assert.equal(await sections.locator('[aria-current="page"]').innerText(), 'Leaderboard');
    assert(await page.locator('#footer-links').isVisible());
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
    await selectedCategory('legendary',touch);
    assert.deepEqual(await touch.locator('#boss-category-sub-legendary, #boss-category-mythical')
        .evaluateAll(tabs => tabs.map(tab => tab.querySelector('.boss-category-icon').dataset.short)), ['Su','Si']);
    await touch.reload({waitUntil:'domcontentloaded'});
    await selected('five-star',touch);
    await touch.goBack();
    await selected('mega',touch);
    await touch.goForward();
    await selected('five-star',touch);
    await category('sub-legendary',touch).tap();
    await touch.setViewportSize({width:320,height:844});
    await touch.evaluate(() => SetTheme('lightmode'));
    await selectedCategory('sub-legendary',touch);
    await touch.evaluate(() => SetTheme('darkmode'));
    await touch.setViewportSize({width:390,height:844});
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
    await checkBossHeading(preview, 'Enamorus', 'Forma Avatar');
    await checkBossTypes(preview, ['Hada','Volador']);
    await checkWeaknesses(preview, 'Débil ante', ['Eléctrico','Hielo','Veneno','Roca','Acero']);
    assert(new URL(touch.url()).searchParams.has('bosses'),'The first tap previews the boss.');
    await jump.waitFor();
    assert.match(await touch.locator('#boss-jump-bar span').innerText(),/Sublegendarios/);
    await jump.selectOption('ultra-beasts');
    await selectedCategory('ultra-beasts',touch);
    assert(await category('ultra-beasts',touch).evaluate(tab => {
        const pill = tab.querySelector('.boss-category-pill');
        const motion = pill.getAnimations()[0];
        if (motion) motion.currentTime = 0;
        const box = tab.getBoundingClientRect();
        const start = pill.getBoundingClientRect();
        return start.top >= box.top && start.bottom <= box.bottom;
    }), 'Jumping from a scrolled roster must keep the slide within the category row.');
    assert(!await preview.isVisible());
    await category('mythical',touch).tap();
    await selectedCategory('mythical',touch);
    const fireReleased = await touch.evaluate(() =>
        GetRaidBosses().some(p => p.id === 493 && p.form === 'Fire'));
    assert.match(await entry('493/Fire').getAttribute('aria-label'),/Fuego/);
    assert.equal((await entry('493/Fire').getAttribute('aria-label')).includes('Sin debut'), !fireReleased);
    assert.equal(await entry('493/Fire').locator('.boss-sprite').evaluate(el => getComputedStyle(el).opacity),
        fireReleased ? '1' : '0.6');
    await entry('493/Fire').tap();
    await previewFits(entry('493/Fire'));
    await checkBossHeading(preview, 'Arceus', 'Fuego');
    await checkBossTypes(preview, ['Fuego']);
    await entry('493/Normal').tap();
    await checkBossHeading(preview, 'Arceus', '');
    await checkBossTypes(preview, ['Normal']);
    await entry('649/Shock').tap();
    await checkBossHeading(preview, 'Genesect', 'FulgoROM');
    await entry('649/Normal').tap();
    await checkBossHeading(preview, 'Genesect', '');
    await checkBossTypes(preview, ['Bicho','Acero']);
    await preview.locator('#boss-preview-close').tap();
    await touch.setViewportSize({width:320,height:520});
    await preview.waitFor({state:'hidden'});
    await touch.evaluate(()=>window.scrollTo({top:document.body.scrollHeight,behavior:'instant'}));
    await jump.waitFor();
    assert.match(await touch.locator('#boss-jump-bar span').innerText(),/Singulares/);
    assert.equal(await jump.locator('option[value^="boss-release-"]').count(), 0);
    await jump.selectOption('five-star');
    await selectedCategory('mythical',touch);
    assert.equal(await jump.inputValue(), 'mythical', 'Returning to the top must keep the picker in sync.');
    await touch.evaluate(()=>window.scrollTo({top:document.body.scrollHeight,behavior:'instant'}));
    await jump.selectOption('super-mega');
    await selected('super-mega',touch);
    await touch.setViewportSize({width:390,height:844});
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
    await preview.locator('#boss-unreleased').tap();
    await checkPartyGrid(preview);
    await previewFits(x);
    await y.tap();
    await previewFits(y);
    assert(await preview.locator('#boss-unreleased').isChecked());
    assert.match(await preview.locator('h2').innerText(),/Mewtwo Y/);
    assert.equal(await preview.locator('#boss-preview-art img').count(),1);
    await checkBossTypes(preview, ['Psíquico']);
    const raidParty = await partySnapshot(preview);
    await preview.locator('#boss-party a').first().tap();
    const raidMoves = await selectedMoves(preview);
    await preview.locator('#boss-view-counters').tap();
    await touch.waitForFunction(()=>document.activeElement.id==='counters',null,{timeout:60000});
    const counterURL=new URL(touch.url());
    assert.equal(counterURL.hash,'#counters');
    assert(await touch.evaluate(()=>GetIncludeUnreleased()), 'Movesets and filters must keep the preview’s Unreleased setting.');
    assert.equal(counterURL.searchParams.get('lang'),'es');
    assert.equal(counterURL.searchParams.get('f'),'MegaY');
    assert.equal(counterURL.searchParams.get('p'),'150');
    assert.deepEqual(await partySnapshot(touch.locator('#counters')), raidParty,
        'Keep the same ordered weaknesses, six picks, damage and XL markers in the Pokédex.');
    await checkPartyGrid(touch.locator('#counters'));
    assert(await touch.locator('#dex-unreleased').isChecked());
    assert(await touch.locator('#counters-filters').isVisible());
    const countersTop=(await touch.locator('#counters').boundingBox()).y;
    const selectedForm=await touch.locator('#pokedex .img-container').boundingBox();
    assert(selectedForm.y>=64 && selectedForm.y+selectedForm.height<=countersTop && countersTop<300,
        'Show the selected form above the focused counters when arriving from Raid Bosses.');
    await touch.locator('#dex-party a').first().tap();
    const dexSelection = touch.locator('#dex-party .party-selected');
    assert.deepEqual(await dexSelection.locator('.party-move').allTextContents(), raidMoves,
        'Keep both localized moves and their limited-move markers in the expanded grid.');
    assert(await dexSelection.locator('.counter-metric').isVisible());
    assert(await dexSelection.evaluate(el => el.getBoundingClientRect().left >= 0
        && el.getBoundingClientRect().right <= innerWidth && el.scrollWidth <= el.clientWidth + 1));
    await touch.goBack();
    await selected('super-mega',touch);
    await preview.waitFor();
    await previewFits(y);
    assert(await preview.locator('#boss-unreleased').isChecked());
    await preview.locator('#boss-view-dex').tap();
    await touch.locator('#dex-party a').first().waitFor();
    assert.equal(await touch.locator('#counters-filters').isVisible(), false,
        'The Pokédex action should open the compact view even for the same form.');
    await touch.locator('#dex-filters').tap();
    await touch.locator('#dex-unreleased').uncheck();
    await touch.locator('#dex-party[aria-busy="false"] a').first().waitFor();
    assert(!await touch.evaluate(()=>GetIncludeUnreleased()));
    await touch.locator('#dex-unreleased').tap();
    assert.deepEqual(await partySnapshot(touch.locator('#counters')), raidParty);
    await touch.goBack();
    await preview.waitFor();
    await preview.locator('#boss-current').tap();
    await checkPartyGrid(preview);
    await touch.keyboard.press('Escape');
    await preview.waitFor({state:'hidden'});
    assert(await y.evaluate(el=>document.activeElement===el),'Closing the card returns focus to the selected sprite.');
    await touch.keyboard.press('Enter');
    await preview.waitFor();
    const party = preview.locator('#boss-party[aria-busy="false"]');
    await checkPartyGrid(preview);
    for (let i=0; i<6; i++) {
        await touch.keyboard.press('Tab');
        assert(await party.locator('a').nth(i).evaluate(el=>document.activeElement===el));
    }
    await selectedMoves(preview);
    await touch.keyboard.press('Tab');
    assert.equal(await touch.evaluate(()=>document.activeElement.id),'boss-current');
    await touch.keyboard.press('Tab');
    assert.equal(await touch.evaluate(()=>document.activeElement.id),'boss-view-dex');
    await touch.keyboard.press('Tab');
    assert.equal(await touch.evaluate(()=>document.activeElement.id),'boss-view-counters');
    await touch.keyboard.press('Escape');
    await touch.setViewportSize({width:320,height:568});
    await touch.emulateMedia({reducedMotion:'reduce'});
    await tab('five-star',touch).tap();
    assert(await touch.locator('.raid-page-links > *').evaluateAll(links => links.every(link => {
        const icon = link.querySelector('svg').getBoundingClientRect();
        const label = link.querySelector('span').getBoundingClientRect();
        return icon.right <= label.left && link.offsetHeight >= 44;
    })), 'At narrow widths the navigation labels should wrap beside their icons.');
    const armored=entry('150/A');
    assert.match(await armored.getAttribute('aria-label'),/Acorazado/);
    await armored.tap();
    await checkPartyGrid(preview);
    await previewFits(armored);
    assert(await preview.evaluate(el=>el.scrollHeight<=el.clientHeight));
    await checkBossHeading(preview, 'Mewtwo', 'Acorazado');
    await visibleArt.waitFor({timeout:25000});
    assert.match(await visibleArt.getAttribute('src'),/mewtwo-a\.png$/);
    assert.equal(await visibleArt.evaluate(image=>getComputedStyle(image).imageRendering),'auto');
    await entry('150/Normal').tap();
    await visibleArt.waitFor({timeout:25000});
    assert.match(await visibleArt.getAttribute('src'),/\/black-white\/150\.png$/);
    await checkBossShadow(preview, 'Oscuro disponible');
    await checkBossHeading(preview, 'Mewtwo', '');
    const raidURL = touch.url();
    const dawn = preview.getByRole('link', {name:/Necrozma.*Alas del Alba/});
    const tile = await dawn.boundingBox();
    const tapDawn = () => touch.touchscreen.tap(tile.x + tile.width / 2, tile.y + tile.height * .8);
    await tapDawn();
    const dawnMoves = await selectedMoves(preview);
    assert(await preview.evaluate(el => el.scrollHeight <= el.clientHeight),
        'Keep Mewtwo’s counter moves and both actions visible at 320px.');
    await preview.locator('#boss-party .party-mega a').tap();
    await selectedMoves(preview);
    await dawn.tap();
    assert.deepEqual(await selectedMoves(preview), dawnMoves);
    assert.equal(touch.url(), raidURL, 'Switching counters only changes the moves.');
    // A wrapping name must not move the next row under the user's finger.
    await tapDawn();
    const destination = new URL(touch.url());
    assert.deepEqual(['p','f','lang'].map(key => destination.searchParams.get(key)), ['800','Dawn_wings','es']);
    await touch.locator('#pokedex-page').waitFor();
    assert.equal(await touch.locator('#counters-filters').isVisible(), false);
    await touch.goBack();
    await preview.waitFor();
    assert.equal(touch.url(), raidURL);
    await previewFits(entry('150/Normal'));
    await armored.tap();
    await checkBossShadow(preview, null);
    await entry('487/Altered').tap();
    await checkBossShadow(preview, 'Oscuro disponible');
    assert.equal(await preview.locator('h2').textContent(), 'Giratina');
    assert.match(await preview.locator('#boss-preview-form').textContent(), /Modificada/);
    await checkBossTypes(preview, ['Fantasma','Dragón']);
    await entry('487/Origin').tap();
    await checkBossShadow(preview, null);
    await checkBossHeading(preview, 'Giratina', 'Forma Origen');
    await tab('super-mega',touch).tap();
    await preview.waitFor({state:'hidden'});
    await selected('super-mega',touch);
    await tab('five-star',touch).tap();
    await selected('five-star',touch);
    await category('sub-legendary',touch).tap();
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
    await selectedCategory('sub-legendary',touch);
    assert(Math.abs(await touch.evaluate(()=>window.scrollY)-selectedTop)<2,'Back should return to the same row.');
    await touchBoss.tap();
    await touch.waitForFunction(()=>document.querySelector('#pokedex-page')?.checkVisibility());
    assert.equal(new URL(touch.url()).searchParams.get('p'),'905');
    assert.equal(new URL(touch.url()).searchParams.get('f'),'Incarnate');
    await touch.close();
    assert.deepEqual(errors, []);
    console.log('Raid Bosses tabs, static grids, preview cards, counters and navigation:', report);
} finally { await browser.close(); }
