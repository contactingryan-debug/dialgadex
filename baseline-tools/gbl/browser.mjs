import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import {createPlanner, readSettings} from '../../scripts/gbl/planner.js';
import {searches} from '../../scripts/gbl/filters.js';
import data from '../../data/gbl.json' with {type:'json'};
import fixture from './fixture.mjs';

const base = process.env.FORK_URL;
if (!base) throw new Error('Set FORK_URL to the site root, including its trailing slash.');
let browser;
before(async () => { browser = await (process.env.GBL_BROWSER === 'webkit' ? webkit : chromium).launch(); });
after(async () => { await browser?.close(); });

async function open(t, route = '?gbl', width = 390, setup) {
    const page = await browser.newPage({
        viewport: {width, height: width < 700 ? 844 : 900},
        isMobile: width < 700, hasTouch: width < 700, reducedMotion: 'reduce',
    });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    t.after(async () => {
        await page.close();
        assert.deepEqual(errors, []);
    });
    await page.addInitScript(() => {
        window.writes = [];
        Object.defineProperty(navigator, 'clipboard', {value: {
            async writeText(text) {
                if (window.deny) throw new DOMException('Denied', 'NotAllowedError');
                window.writes.push(text);
            }
        }});
    });
    if (setup) await setup(page);
    await page.goto(new URL(route, base).href);
    return page;
}

test('the GO Battle League tab opens a direct transfer workflow and participates in history', async t => {
    const p = await open(t, '?bosses');
    await p.locator('#boss-list').waitFor({state:'visible'});
    const tab = p.getByRole('link', {name:'GO Battle League'});
    assert.equal(await tab.count(), 1);
    await tab.click();
    await p.locator('#gbl .gbl-copy').first().waitFor();
    assert.ok(new URL(p.url()).searchParams.has('gbl'));
    assert.equal(await tab.getAttribute('aria-current'), 'page');
    assert.equal(await p.locator('#gbl .gbl-copy').count(), 3);
    await p.goBack();
    await p.locator('#boss-list').waitFor({state:'visible'});
    await p.goForward();
    await p.locator('#gbl .gbl-copy').first().waitFor();
    assert.equal(await p.locator('.page:visible').count(), 1);
});

const plan = createPlanner();
const defaults = readSettings('?gbl', data);
const expected = plan(data, defaults);
const family = searches(data.terms);
const writes = p => p.evaluate(() => window.writes);
const buttons = p => p.locator('#gbl .gbl-copy');
async function ready(p, count) {
    await buttons(p).nth(count - 1).waitFor();
    assert.equal(await buttons(p).count(), count);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}
async function copyAll(p, texts) {
    await ready(p, texts.length);
    for (let i = 0; i < texts.length; i++) {
        const button = buttons(p).nth(i);
        await button.click();
        assert.equal(await button.innerText(), 'Copied');
    }
    assert.deepEqual((await writes(p)).slice(-texts.length), texts);
}

for (const width of [320,390,1280]) {
    test('direct review, progress, reset, IV scans and both family searches at ' + width + 'px', async t => {
        const p = await open(t, '?gbl', width);
        await ready(p, 3);
        assert.equal(await p.locator('#gbl-list button').count(), data.targets.length);
        assert.match(await p.locator('#gbl-safety').innerText(), /&!favorite/);
        assert.match(await p.locator('#gbl-purpose').innerText(), /No scan/i);
        assert.ok(await buttons(p).evaluateAll(nodes => nodes.every(n => n.getBoundingClientRect().height >= 44)));
        await copyAll(p, expected.reviews);
        assert.equal(await p.innerText('#gbl-count'), '3 of 3 copied');
        await p.reload();
        await ready(p, 3);
        assert.equal(await p.innerText('#gbl-count'), '3 of 3 copied');
        await p.click('#gbl-reset');
        assert.equal(await p.innerText('#gbl-count'), '0 of 3 copied');
        await p.click('#gbl [data-view=scan]');
        await copyAll(p, expected.scans);
        await p.click('#gbl [data-view=families]');
        await copyAll(p, [family.show,family.hide]);
        await p.click('#gbl-source-toggle');
        assert.match(await p.innerText('#gbl-megas'), /Mega Sableye/);
        assert.match(await p.innerText('#gbl-megas'), /Mega Malamar/);
        assert.equal(await buttons(p).count(), 2);
    });
}

test('denied copy selects the full search and does not advance progress', async t => {
    const p = await open(t);
    await ready(p,3);
    await p.evaluate(() => {window.deny = true;});
    await buttons(p).nth(1).press('Enter');
    const field = p.locator('#gbl-searches textarea:visible');
    await field.waitFor();
    assert.equal(await field.evaluate(e => e.value.slice(e.selectionStart,e.selectionEnd)), expected.reviews[1]);
    assert.equal(await p.innerText('#gbl-count'), '0 of 3 copied');
    assert.deepEqual(await writes(p), []);
});

test('searching Inkay finds both targets and their separate IVs without losing shared protection', async t => {
    const p = await open(t);
    await ready(p, 3);
    await p.fill('#gbl-query','Inkay');
    assert.equal(await p.locator('#gbl-list button:visible').count(), 2);
    await p.locator('#gbl-list button').filter({hasText:'Mega Malamar'}).click();
    const mega = plan(data, {...defaults,target:'malamar_mega'});
    await copyAll(p, mega.reviews);
    assert.match(await p.innerText('#gbl-lineage'), /Inkay/);
    assert.match(await p.innerText('#gbl-shared'), /Malamar/);
    await p.click('#gbl-ranks summary');
    assert.equal(await p.locator('#gbl-ranks tbody tr').count(),100);
    assert.deepEqual((await p.locator('#gbl-ranks tbody tr').nth(45).locator('td').allTextContents()).slice(1,4),['6','14','13']);
    await p.click('#gbl-swap');
    assert.match(await p.innerText('#gbl-rank-note'), /51/);
    await p.click('#gbl [data-view=scan]');
    await copyAll(p, mega.scans);
    await p.click('#gbl-target');
    await ready(p, 2);
    assert.equal(await p.innerText('#gbl-count'),'0 of 2 copied');
});

test('rapid changes keep the latest rank table and preserve the scrolled roster', async t => {
    const p = await open(t);
    await ready(p, 3);
    const original = await p.innerText('#gbl-list');
    const before = await p.evaluate(() => {
        const list = document.getElementById('gbl-list');
        list.scrollTop = 700;
        const top = list.scrollTop;
        const cap = document.getElementById('gbl-cap');
        for (const value of ['51','both']) {
            cap.value = value;
            cap.dispatchEvent(new Event('change', {bubbles:true}));
        }
        return top;
    });
    await ready(p, 3);
    assert.equal(await p.innerText('#gbl-list'),original);
    assert.equal(await p.locator('#gbl-list').evaluate(e => e.scrollTop),before);
    await copyAll(p, expected.reviews);
});

test('changing limits, caps and scan count resets progress and copies the new set', async t => {
    const p = await open(t);
    await ready(p, 3);
    await buttons(p).first().click();
    await p.click('#gbl-settings summary');
    await p.selectOption('#gbl-limit','25');
    await p.selectOption('#gbl-cap','51');
    await p.selectOption('#gbl-parts','3');
    const next = plan(data,{...defaults,limit:25,cap:51,parts:3});
    await ready(p,next.reviews.length);
    assert.match(await p.innerText('#gbl-count'),/^0 of /);
    await copyAll(p,next.reviews);
    await p.click('#gbl [data-view=scan]');
    await copyAll(p,next.scans);
    await p.selectOption('#gbl-parts','1');
    await copyAll(p,plan(data,{...defaults,limit:25,cap:51,parts:1}).scans);
    await p.click('#gbl-defaults');
    await copyAll(p,expected.scans);
    await p.click('#gbl [data-view=review]');
    await ready(p,3);
    assert.equal(await p.innerText('#gbl-count'),'0 of 3 copied');
});

test('a late clipboard callback cannot mark the wrong set as copied', async t => {
    const p = await open(t);
    await ready(p,3);
    await p.evaluate(() => {
        navigator.clipboard.writeText = () => new Promise(done => { window.finish = done; });
    });
    await buttons(p).first().click();
    await p.click('#gbl [data-view=scan]');
    await p.evaluate(() => window.finish());
    await ready(p,2);
    assert.equal(await p.innerText('#gbl-count'),'0 of 2 copied');
    assert.equal(await p.innerText('#gbl-status'),'');
});

test('unknown single-target URLs cannot become all-target transfer reviews', async t => {
    const p = await open(t,'?gbl&mon=absent');
    await p.locator('#gbl-boot a').waitFor();
    assert.match(await p.innerText('#gbl-boot'),/no longer ranked/);
    assert.equal(await buttons(p).count(),0);
    await p.click('#gbl-source-toggle');
    await p.locator('#gbl-megas button').filter({hasText:'Mega Malamar'}).click();
    assert.equal(await p.locator('#gbl-boot').isVisible(),false);
    await copyAll(p,plan(data,{...defaults,target:'malamar_mega'}).reviews);
    await p.goBack();
    await p.locator('#gbl-boot a').waitFor();
    await p.click('#gbl-boot a');
    await ready(p,3);
});

test('review is available with workers and storage blocked, independent of the raid download', async t => {
    let requested = false;
    const p = await open(t,'?gbl',390,async page => {
        await page.route('**/game-data.json.gz*', () => {requested = true;});
        await page.addInitScript(() => {
            window.Worker = undefined;
            const get = Storage.prototype.getItem;
            const set = Storage.prototype.setItem;
            Storage.prototype.getItem = function(key) {
                if (key.startsWith('palkiadex.gbl')) throw new Error('Blocked');
                return get.call(this,key);
            };
            Storage.prototype.setItem = function(key,value) {
                if (key.startsWith('palkiadex.gbl')) throw new Error('Blocked');
                return set.call(this,key,value);
            };
        });
    });
    await copyAll(p,expected.reviews);
    assert.ok(requested);
});

test('single and family copies never imply that a previous string is still on the clipboard', async t => {
    const p = await open(t,'?gbl&view=families');
    await ready(p,2);
    await buttons(p).first().click();
    await buttons(p).last().click();
    assert.equal(await buttons(p).first().innerText(),'Copy');
    await p.evaluate(() => { window.deny = true; });
    await buttons(p).last().click();
    assert.equal(await buttons(p).last().innerText(),'Copy');
    await p.evaluate(() => { window.deny = false; });
    await p.fill('#gbl-query','Mega Sableye');
    await p.locator('#gbl-list button:visible').click();
    await copyAll(p,plan(data,{...defaults,target:'sableye_mega'}).scans);
    await p.click('#gbl [data-view=review]');
    await copyAll(p,plan(data,{...defaults,target:'sableye_mega'}).reviews);
    await p.click('#gbl [data-view=scan]');
    assert.equal(await buttons(p).first().innerText(),'Copy');
});

const rosterKey = 'palkiadex.gbl.roster.v1';
test('a failed refresh retains strings and time, changed unverified IVs pause reviews through reload', async t => {
    const p = await open(t);
    await ready(p,3);
    const initialTime = await p.getAttribute('#gbl-time','datetime');
    const {rows, master} = fixture();
    master.pokemon.push({...master.pokemon.at(-1),speciesId:'solo_mega',dex:1200,tags:['mega']});
    let invalid = true;
    await p.route('https://api.github.com/repos/pvpoke/pvpoke/**', route =>
        route.fulfill({json:{object:{sha:'b'.repeat(40)}}}));
    await p.route('https://raw.githubusercontent.com/pvpoke/pvpoke/**', route => {
        const path = route.request().url();
        const json = path.endsWith('gamemaster.min.json') ? master :
            path.includes('/mega/') && !invalid ? [...rows,{speciesId:'solo_mega',score:1}] : rows;
        return route.fulfill({json});
    });
    await p.route('https://pvpivs.com/**', route => route.abort());
    async function refresh() {
        await p.click('#gbl-refresh');
        await p.locator('#gbl-refresh:enabled').waitFor();
    }
    await refresh();
    assert.match(await p.innerText('#gbl-refresh-status'),/failed/);
    assert.equal(await p.getAttribute('#gbl-time','datetime'),initialTime);
    await copyAll(p,expected.reviews);
    invalid = false;
    await refresh();
    assert.match(await p.innerText('#gbl-refresh-status'),/updated/);
    await p.locator('#gbl-warning').waitFor();
    assert.equal(await buttons(p).count(),0);
    await p.reload();
    await p.locator('#gbl-warning').waitFor();
    assert.match(await p.innerText('#gbl-warning'),/paused/);
    assert.equal(await buttons(p).count(),0);
    await p.click('#gbl [data-view=families]');
    await copyAll(p,['+florges,+solo,+wooper,+seed,+pumpkaboo','!+florges&!+solo&!+wooper&!+seed&!+pumpkaboo']);
    // The roster still looks plausible if the unverified list alone is lost.
    await p.evaluate(key => {
        const saved = JSON.parse(localStorage.getItem(key));
        saved.unverified = [];
        localStorage.setItem(key,JSON.stringify(saved));
    },rosterKey);
    await p.reload();
    await ready(p,2);
    assert.equal(await p.getAttribute('#gbl-time','datetime'),initialTime);
    await p.click('#gbl [data-view=review]');
    await copyAll(p,expected.reviews);
});
