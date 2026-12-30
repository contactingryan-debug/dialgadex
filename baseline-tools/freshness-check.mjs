import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {feeds, model, validate} from './freshness-model.mjs';
import {baseline, fileRevision, latest, loadInputs, readManifest, repository} from './freshness-inputs.mjs';
import {age, independent, warnings} from './freshness-evidence.mjs';
import {articleFacts, compareNews, newsCards, newsURL} from './freshness-news.mjs';
import {verifyMaster} from './freshness-master.mjs';
import {compare, impact, powerScenario, watch} from './freshness-diff.mjs';
import {markdown} from './freshness-report.mjs';

const [main, announced, fast, charged] = feeds;
const key = '80/Mega';
function fixture() {
    const base = {id: 80, name: 'Sample', form: 'Normal', stats: {baseAttack: 200,
        baseDefense: 200, baseStamina: 200}, types: ['Water'], fm: ['Tap'], cm: ['Wave'], released: true};
    const mega = {...structuredClone(base), name: 'Mega Sample', form: 'Mega', raid_tier: 4};
    const move = {type: 'Water', power: 50, duration: 2000, energy_delta: -50,
        damage_window_start: 1000, damage_window_end: 1500};
    const data = {
        [main]: [base, mega], [announced]: [],
        [fast]: [{...move, id: 1, name: 'Tap', energy_delta: 10}, {...move, id: 2, name: 'Hidden Power'}],
        [charged]: [{...move, id: 3, name: 'Wave'}, {...move, id: 4, name: 'Struggle'}]
    };
    const rule = {id: 80, form: 'Mega', move: 'Wave+', baseMove: 'Wave', type: 'Water', registryRow: 1,
        publishedPower: 160};
    const audit = {corrections: [], releaseReviews: []};
    const local = {'audit-overrides.json': audit, 'catch-xl-profiles.json': {},
        'plus-move-projections.json': {assignments: [rule], energy: 100}};
    function assign(power) {
        mega.temp_cm = ['Wave+'];
        data[charged].push({...move, id: 5, name: 'Wave+', power, mega_temp: true, energy_delta: -100});
    }
    return {data, local, mega, base, audit, assign, run: () => model(data, local)};
}

test('a new tier tag triggers review without changing regular Mega raid HP', async () => {
    const {mega,run} = fixture();
    const before = await run();
    mega.raid_tier = 8;
    const after = await run();
    const change = compare(before,after).forms[0];
    assert.equal(change.source.raid_tier.after,8);
    assert.equal(change.current.level.after,52);
    assert.equal(change.current.superMaxPool.after,true);
    assert.equal(after.forms.get(key).current.hp,9000);
    assert.equal(after.forms.get(key).preview.hp,9000);
    assert.match(change.review.join(' '),/Super Mega raid appearance/);
});

test('released, raid debut, level and XL eligibility change independently', async () => {
    const {mega, run, audit} = fixture();
    audit.superMegaRaids = [{id:80, form:'Mega', tier:8, status:'verified', sources:['https://example.org/event']}];
    mega.raid_released = false;
    const before = await run();
    assert.equal(before.forms.get(key).current.boss, false);
    assert.equal(before.forms.get(key).current.level, 50);
    mega.raid_tier = 8;
    mega.raid_released = true;
    const next = await run();
    const change = compare(before, next).forms[0];
    assert.equal(change.current.level.after, 52);
    assert.equal(change.current.hp.after, 25000);
    assert.equal(change.current.superMaxPool.after, true);
    assert.match(change.review.join(' '), /Verify release/);
    mega.raid_tier = 4;
    const lost = compare(next, await run()).forms[0];
    assert.match(lost.review.join(' '), /persist/);
    mega.super_max_released = true;
    const retained = compare(next, await run()).forms[0];
    assert.equal(retained.current.hp.after, 9000);
    assert.equal(retained.current.level, undefined);
    assert.equal(retained.current.superMaxPool, undefined);
});

test('base power, Mega level scaling and isolated replacement stay separate', async () => {
    const {data, local, mega, assign} = fixture();
    mega.raid_tier = 8;
    const prior = await model(data, local);
    assign(150);
    const source = await model(data, local);
    const delta = compare(prior, source);
    assert.equal(delta.moves[0].action, 'added');
    const plus = delta.forms[0].preview.plus;
    assert.equal(plus.before.status, 'applied');
    assert.equal(plus.before.level4, 208);
    assert.equal(plus.after.status, 'source');
    assert.equal(plus.after.power, 150);
    assert.equal(plus.after.level4, 195);
    const [conflict] = watch(source, '2026-12-20');
    assert.deepEqual(conflict.power, {published: 160, source: 150, level4: 195});
    const trial = await model(powerScenario(data, conflict), local);
    assert.equal(trial.forms.get(key).current.plus.level4, 208);
    assert.equal(watch(trial, '2026-12-20').length, 0);
    assert.equal(data[charged].at(-1).power, 150);
    assert.equal(source.forms.get(key).current.plus.level4, 195);
});

test('a temporary boost stays visible in the raw feed until the correction retires', async () => {
    const {data, audit, assign, run} = fixture();
    audit.chargedMoveCorrections = [{key: 'test', when: {id: 5, name: 'Wave+', power: 192}, power: 160}];
    assign(192);
    const corrected = await run();
    assert.equal(corrected.forms.get(key).current.plus.kind, 'corrected');
    assert.equal(corrected.forms.get(key).preview.plus.level4, 208);
    assert.deepEqual(corrected.powerCorrections[0], {key: 'test', name: 'Wave+', source: 192,
        target: 160, active: true, base: 160, level4: 208});
    assert.deepEqual(watch(corrected, '2026-12-19'), []);
    assert.equal(data[charged].at(-1).power, 192);
    data[charged].at(-1).power = 160;
    const fixed = await run();
    assert.equal(fixed.powerCorrections[0].active, false);
    assert.match(watch(fixed, '2026-12-19')[0].note, /removal/);
    assert.deepEqual(compare(corrected, fixed).moves[0].fields.power, {before: 192, after: 160});
    data[charged].at(-1).power = 175;
    const changed = await run();
    assert.equal(changed.forms.get(key).current.plus.power, 160);
    assert.equal(changed.powerCorrections[0].source, 175);
    assert.match(watch(changed, '2026-12-19')[0].note, /permanent change/);
    data[charged].at(-1).power = 150;
    const lower = await run();
    assert.equal(lower.forms.get(key).current.plus.power, 150);
    assert.match(watch(lower, '2026-12-19')[0].note, /no longer matches/);
});

test('a move definition without an assignment remains a forecast', async () => {
    const {mega, run, assign} = fixture();
    assign(140);
    delete mega.temp_cm;
    const row = (await run()).forms.get(key);
    assert.equal(row.current.plus, null);
    assert.equal(row.preview.plus.kind, 'source');
    assert.equal(row.preview.plus.status, 'applied');
});

test('catch changes follow the caught form and incomplete moves stay out until usable', async () => {
    const {base, run, data} = fixture();
    data[main].push({...structuredClone(base), id: 800, form: 'Ultra', cm: ['Struggle'], released: false});
    const prior = await run();
    base.types = ['Ice'];
    data[main].at(-1).cm = ['Wave'];
    const next = await run();
    const diff = compare(prior, next);
    assert.match(diff.forms.find(f => f.key === key).current.catch.after, /Normal Ice/);
    const ultra = diff.forms.find(f => f.key === '800/Ultra');
    assert.deepEqual(ultra.preview.quality, {before: 'placeholder-moves', after: 'usable'});
    assert.equal(ultra.preview.level.after, 52);
    assert.equal(next.forms.get(ultra.key).current.level, null);
});

test('preview release flags and elapsed dates never promote a release', async () => {
    const {audit, mega, data, run} = fixture();
    data[announced].push(structuredClone(mega));
    mega.released = false;
    audit.releaseReviews.push({id: 80, form: 'Mega', key: 'test', raidStatus: 'announced', effectiveDate: '2026-12-12'});
    const app = await run();
    assert.equal(app.forms.get(key).current.level, null);
    assert.equal(app.forms.get(key).preview.level, 52);
    assert.match(watch(app, '2026-12-11')[0].note, /Waiting/);
    assert.match(watch(app, '2026-12-12')[0].note, /date reached/);
    assert.equal(mega.released, false);
});

test('a redundant correction is flagged even when effective HP stays fixed', async () => {
    const {audit, mega, run} = fixture();
    audit.corrections.push({key: 'tier-fix', id: 80, form: 'Mega', when: {raid_tier: 4}, values: {raid_tier: 5}});
    const prior = await run();
    mega.raid_tier = 5;
    const next = await run();
    const delta = compare(prior, next).forms[0];
    assert.equal(delta.current.hp, undefined);
    assert.deepEqual(delta.current.corrections.before, ['tier-fix']);
    assert.match(watch(next, '2026-12-19')[0].note, /already matches/);
});

test('dated announcements without a local rule still prompt review, even without a release change', async () => {
    const {data, mega, run} = fixture();
    mega.released = false;
    data[announced].push({...mega, eff_date: '2026-12-01'});
    const app = await run();
    assert.equal(watch(app, '2026-11-30').length, 0);
    assert.match(watch(app, '2026-12-01')[0].note, /Announcement date/);
    assert.equal(app.forms.get(key).current.level, null);
});

test('worker ranking comparisons retain separate builds and count each boss win once', async () => {
    const {mega, run} = fixture();
    mega.raid_tier = 8;
    const a = await run(), b = await run();
    const rows = await a.rank(false);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].score, 100);
    assert.deepEqual(rows[0].wins, [key]);
    assert.deepEqual(impact(rows, await b.rank(false)), []);
    const swapped = impact(rows, [{...rows[0], key: key + '/Fire'}]);
    assert.deepEqual(swapped.map(r => [r.gained, r.lost]), [[[key], []], [[], [key]]]);
});

test('reject duplicate, malformed, empty and missing inputs', () => {
    for (const bad of [null, [], [{name: 'Bad'}]]) assert.throws(() => validate({...fixture().data, [fast]: bad}));
    const {data} = fixture();
    data[main].push({...data[main][0]});
    assert.throws(() => validate(data), /duplicate/);
    assert.throws(() => validate({...fixture().data, [charged]: undefined}), /array/);
});

test('only the fixed commit lookup uses the job token and never follows redirects', async t => {
    const dir = mkdtempSync(join(tmpdir(), 'freshness-'));
    t.after(() => rmSync(dir, {recursive: true, force: true}));
    const {data} = fixture();
    const ref = {repository, committedAt: '2026-12-01T00:00:00Z', revision: 'a'.repeat(40)};
    const calls = [];
    t.mock.method(globalThis, 'fetch', async (url, {headers, redirect}) => {
        assert.equal(redirect, 'error');
        calls.push([url, new Headers(headers).get('authorization')]);
        if (url === 'https://api.github.com/repos/mgrann03/pokemon-resources/commits/main')
            return Response.json({sha: ref.revision, commit: {committer: {date: ref.committedAt}}});
        return Response.json(data[url.split('/').at(-1)]);
    });
    assert.deepEqual(await latest(), ref);
    const online = await latest('test-only');
    assert.deepEqual(online, ref);
    await loadInputs(online, {dir});
    assert.deepEqual(calls.map(([, auth]) => auth), [null, 'Bearer test-only', null, null, null, null]);
    assert.ok(calls.slice(2).every(([url]) => url.startsWith('https://raw.githubusercontent.com/')));
});

test('offline replay verifies all four immutable files and detects a damaged cache', async t => {
    const dir = mkdtempSync(join(tmpdir(), 'freshness-'));
    t.after(() => rmSync(dir, {recursive: true, force: true}));
    const {data} = fixture();
    const ref = {repository, committedAt: '2026-12-01T00:00:00Z', revision: 'a'.repeat(40)};
    const get = async url => {
        assert(url.includes('/' + ref.revision + '/'));
        return Buffer.from(JSON.stringify(data[url.split('/').at(-1)]));
    };
    const {manifest} = await loadInputs(ref, {dir, get});
    const offline = {dir, offline: true, get: () => assert.fail('No network in offline mode')};
    assert.deepEqual((await loadInputs(manifest, offline)).data, data);
    writeFileSync(join(dir, ref.revision, fast), '[]');
    await assert.rejects(loadInputs(manifest, offline), /Fingerprint mismatch/);
    await assert.rejects(loadInputs({...ref, revision: 'main'}, {dir, get}), /Invalid resource revision/);
    await assert.rejects(loadInputs(ref, {dir, get: async () => Buffer.from('<html>')}), /Invalid JSON/);
});

test('unchanged inputs produce an empty comparison and clearly distinguish skipped rankings', async () => {
    const {run} = fixture();
    const a = await run(), b = await run();
    const changes = compare(a, b);
    assert.deepEqual(changes, {forms: [], moves: []});
    const ref = readManifest(baseline);
    const report = {from: ref, to: ref, checked: '2026-12-19', offline: true,
        changedRules: [], changedFeeds: [], ...changes, counts: {before: a.counts, after: b.counts},
        watch: [], rankings: {}, scenarios: []};
    const output = markdown(report);
    assert.match(output, /0 of 4 feeds changed/);
    assert.match(output, /Skipped/);
    const checked = markdown({...report, rankings: {Released: [], Preview: []}});
    assert.match(checked, /No ranking changes/);
    assert.match(checked, /No records need review/);
    assert.doesNotMatch(checked, /^None\.$/m);
});

test('a retained win can lose its bonus even if another boss takes its place', async () => {
    const app = await fixture().run();
    const ref = readManifest(baseline);
    const build = {key, name: 'Sample', rank: 2, tier: 'A', score: 55, wins: ['a', 'b']};
    const rows = impact([{...build, bonus: ['a']}], [{...build, bonus: ['b']}]);
    const output = markdown({from: ref, to: ref, checked: '2026-12-19', offline: true,
        changedRules: [], changedFeeds: [], forms: [], moves: [], counts: {before: app.counts, after: app.counts},
        watch: [], rankings: {Released: rows}, scenarios: [], bossNames: {a: 'First', b: 'Second'}});
    assert.match(output, /fell below 95% against First/);
    assert.match(output, /reached 95% against Second/);
    assert.doesNotMatch(output, /1 bonuses/);
});

test('a reviewed safeguard stays quiet until the upstream tier changes again', async () => {
    const {audit, mega, run} = fixture();
    audit.corrections.push({key:'five-star', id:80, form:'Mega', when:{raid_tier:7}, values:{raid_tier:5}, retainWhenMatched:true});
    mega.raid_tier = 5;
    assert.deepEqual(watch(await run(), '2026-12-19'), []);
    mega.raid_tier = 7;
    const regressed = await run();
    assert.equal(regressed.forms.get(key).current.hp, 15000);
    assert.match(watch(regressed, '2026-12-19')[0].note, /regressed/);
    mega.raid_tier = 4;
    assert.match(watch(await run(), '2026-12-19')[0].note, /profile changed/);
});

const checked = '2026-12-19T00:00:00Z';
const newsIndex = `<a href="/news/test-day"><pg-date-format timestamp="${Date.parse(checked)}"></pg-date-format></a>`;
const story = `<article><h2>Super Max Debut</h2>
    <p>Sample will now be able to use an additional Charged Attack, Water-type Wave+, when evolved.</p>
    <li><strong>Trainer Battles</strong>: 80 power</li><li><strong>Raid Battles</strong>: 160 power</li>
    <h2>Event Bonuses</h2><p>Sample will now be able to use an additional Charged Attack, Wave+, when evolved.</p>
    <li>Raid Battles: 192 power</li></article>`;

test('only official news paths up to the check time are read and only permanent raid power is extracted', () => {
    const bad = newsIndex.replace('/news/test-day', 'https://other.example/news/no');
    const later = newsIndex.replace('test-day','later').replace(String(Date.parse(checked)),String(Date.parse(checked)+1));
    assert.deepEqual(newsCards(newsIndex + bad + later + newsIndex, checked).map(c=>c.slug), ['test-day']);
    assert.throws(()=>newsCards(bad, checked), /No dated/);
    assert.throws(()=>articleFacts('<article></article>'), /Unrecognized/);
    assert.deepEqual(articleFacts(story), [{kind:'mega', name:'Mega Sample', move:'Wave+', power:160}]);
    assert.deepEqual(articleFacts(story.replace('Super Max Debut','Global Challenge')), []);
    assert.deepEqual(articleFacts('<title>GO Battle League: Season</title>' + story), []);
    const featured = '<article><h2>Featured Attack</h2><p>Charged Attack Splash.</p><h3>Splash</h3>' +
        '<p>Trainer Battles: 40 power</p><p>Gyms and raids: 75 power</p></article>';
    assert.equal(articleFacts(featured)[0].power,75);
});

test('an announcement, even with Game Master agreement, cannot release a form', async () => {
    const {mega,run} = fixture();
    mega.released = false;
    const app = await run();
    const articles = [{slug:'sample',published:checked,facts:[{kind:'debut',name:'Mega Sample',raids:true},...articleFacts(story)]}];
    const results = compareNews(articles,app,new Map([[key,160]]));
    assert.deepEqual(results.map(c=>c.status),['Review debut','Await release evidence']);
    assert.equal(results[1].site,160);
    assert.equal(results[1].master,160);
    assert.equal(app.forms.get(key).current.boss,false);
    assert.equal(compareNews(articles,app,new Map([[key,192]]))[1].status,'Check conflicting powers');
});

function masterFixture(data) {
    const templates = [...data[fast], ...data[charged]].map(m => ({data:{
        templateId: m.mega_temp ? 'VM_MOVE_TEMP_EVOLUTION_MEGA_V0080_POKEMON_SAMPLE' : 'V000' + m.id + '_MOVE_TEST',
        moveSettings:{movementId:m.name, pokemonType:'POKEMON_TYPE_WATER', durationMs:m.duration,
            power:m.mega_temp ? 160 : m.power, energyDelta:m.energy_delta, damageWindowStartMs:1000, damageWindowEndMs:1500}
    }}));
    const stats = data[main][0].stats;
    templates.push({data:{templateId:'V0080_POKEMON_SAMPLE', pokemonSettings:{pokemonId:'SAMPLE',
        stats, type:'POKEMON_TYPE_WATER', tempEvoOverrides:[{tempEvoId:'TEMP_EVOLUTION_MEGA', stats, typeOverride1:'POKEMON_TYPE_WATER'}]}}});
    return templates;
}

test('PvE checks compare the effective permanent power and keep ambiguous stats advisory', async () => {
    const {data,assign,run} = fixture();
    assign(192);
    const app=await run(), templates=masterFixture(data);
    templates.push({data:{templateId:'COMBAT_V0001_MOVE_TAP', moveSettings:{power:500}}});
    const result=verifyMaster(templates,app);
    assert.equal(result.matched,4);
    assert.equal(result.confirmed[0].power,160);
    assert.deepEqual(result.findings,[]);
    templates[0].data.moveSettings.power=51;
    templates.push({data:{templateId:'V0080_POKEMON_SAMPLE_NORMAL', pokemonSettings:{pokemonId:'SAMPLE',
        stats:{...data[main][0].stats,baseDefense:201},type:'POKEMON_TYPE_WATER'}}});
    assert.deepEqual(verifyMaster(templates,app).findings.map(f=>f.field),['power','Conflicting Game Master stats']);
    assert.equal(data[charged].at(-1).power,192);
    assert.throws(()=>verifyMaster([],app),/Missing/);
    assert.throws(()=>verifyMaster([...templates,templates[0]],app),/duplicate/);
});

test('age alarms start at 14 full days and survive unrelated repository activity', async () => {
    const old='2026-12-05T00:00:00Z';
    assert.equal(age('Feed',old,'2026-12-18T23:59:59Z').stale,false);
    assert.equal(age('Feed',old,checked).stale,true);
    assert.throws(()=>age('Feed','invalid',checked),/Invalid source date/);
    const {data,assign,run} = fixture();
    assign(160);
    const app=await run(), ref={committedAt:checked, revision:'b'.repeat(40)};
    const revision=async file=>({...ref,committedAt:file==='GAME_MASTER.json' ? checked : old});
    const get=async (url,headers)=>{
        assert.equal(headers,undefined);
        if (url===newsURL) return Buffer.from(newsIndex);
        if (url===newsURL+'/test-day') return Buffer.from(story);
        assert.equal(url,'https://raw.githubusercontent.com/alexelgt/game_masters/'+ref.revision+'/GAME_MASTER.json');
        return Buffer.from(JSON.stringify(masterFixture(data)));
    };
    const evidence=await independent(app,ref,checked,{token:'test-only',revision,get});
    assert.deepEqual(evidence.errors,[]);
    assert.equal(evidence.news.checks[0].master,160);
    assert.match(warnings(evidence)[0],/14 days/);
    const partial=await independent(app,ref,checked,{revision,get:async url=>url===newsURL ? Buffer.from('invalid') : get(url)});
    assert.equal(partial.master.matched,4);
    assert.equal(partial.news,undefined);
    assert.match(warnings(partial).join(' '),/Incomplete/);
});

test('only known GitHub history endpoints receive authorization, with no redirects',async t=>{
    t.mock.method(globalThis,'fetch',async (url,{headers,redirect})=>{
        assert.equal(redirect,'error');
        assert.equal(headers.Authorization,'Bearer test-only');
        assert.match(url,/^https:\/\/api\.github\.com\/repos\/(mgrann03\/pokemon-resources|alexelgt\/game_masters)\/commits\?/);
        return Response.json([{sha:'a'.repeat(40),commit:{committer:{date:checked}}}]);
    });
    assert.equal((await fileRevision(fast,'a'.repeat(40),'test-only')).repository,repository);
    assert.equal((await fileRevision('GAME_MASTER.json',null,'test-only')).repository,'alexelgt/game_masters');
    await assert.rejects(fileRevision('unknown','a'.repeat(40),'test-only'),/Unknown source/);
});

test('a staged move can match the announcement and Game Master without being released', async () => {
    const {data, local, assign} = fixture();
    assign(160);
    data[charged].push({...data[charged][0], id:6, name:'Splash', _unreleased:true,
        previewFor:'80/Normal', previewField:'elite_cm'});
    const app = await model(data, local, true);
    const result = verifyMaster(masterFixture(data), app);
    assert.deepEqual(result.staged, [{name:'Splash', power:50, previewFor:'80/Normal'}]);
    const facts = [{kind:'definition', name:'Splash', move:'Splash', power:50}];
    assert.equal(compareNews([{facts}], app, result.powers)[0].status, 'Await release evidence');
});

test('freshness reports distinguish scheduled, confirmed and held Super Mega raids', async () => {
    const {counts} = await fixture().run();
    const ref = readManifest(baseline);
    const published = {master:ref, resources:ref, coverage:{normal:1,transformed:1,other:0,moves:4,plus:1},
        conflicts:[{key:'80/Mega',field:'superMegaRaid',reason:'Conflicting dates'}],
        superMegaRaids:['matched','confirmed','held'].map((status,i) => ({
            id:78+i, name:'Mega Sample', form:'Mega', tier:8, status, since:'2027-01-01T12:00:00Z', slug:'event-'+i
        }))};
    const output = markdown({from:ref,to:ref,checked:'2027-01-02',forms:[],moves:[],changedRules:[],
        changedFeeds:[],counts:{before:counts,after:counts},watch:[],rankings:{},scenarios:[],
        evidence:{published,ages:[],errors:[],threshold:7}});
    assert.match(output,/78\/Mega\) .*Awaiting game data.*event-0/);
    assert.match(output,/79\/Mega\) .*Confirmed.*event-1/);
    assert.match(output,/80\/Mega\) .*Needs review.*event-2/);
    assert.match(output,/80\/Mega .*Conflicting dates/);
});

test('freshness watches only reserved IDs and keeps every translation advisory',async () => {
    const {data,run,assign} = fixture();
    assign(160);
    const app=await run(), ref={committedAt:checked,revision:'b'.repeat(40)};
    const assignments=app.local['plus-move-projections.json'].assignments;
    assignments.push({id:115,form:'Mega',pokemon:'Mega Kangaskhan',gameMoveId:511,move:null},
        {id:800,form:'Ultra',pokemon:'Ultra Necrozma',gameMoveId:596,move:null},
        {id:382,form:'Mega',pokemon:'Primal Kyogre',gameMoveId:588,move:null});
    const original=structuredClone(assignments);
    const bytes=data=>Buffer.from(JSON.stringify({data}));
    const base=['move_name_0064','Rock Slide','move_name_0619','<<move_name_0064>>+',
        'move_name_0586','<<move_name_0082>>+','move_name_0082','Dragon Pulse'];
    let broken=false;
    const get=async (url,headers)=>{
        if (url.includes('api.github.com/repos/sora10pls/holoholo-text/')) {
            assert.equal(headers.Authorization,'Bearer test-only');
            return Buffer.from(JSON.stringify({sha:ref.revision,commit:{committer:{date:checked}}}));
        }
        assert.equal(headers,undefined);
        if (url===newsURL) return Buffer.from(newsIndex);
        if (url===newsURL+'/test-day') return Buffer.from(story);
        if (url.endsWith('/GAME_MASTER.json')) return Buffer.from(JSON.stringify(masterFixture(data)));
        assert.ok(url.startsWith('https://raw.githubusercontent.com/sora10pls/holoholo-text/'+ref.revision+'/'));
        if (url.includes('/Release/')) return bytes(broken && url.includes('/English/') ? ['bad'] :
            [...base,'move_name_0511','<<move_name_0064>> +']);
        return bytes(url.includes('/Japanese/') ? ['move_name_0596','Sample+'] : ['move_name_0115','Unrelated']);
    };
    const scan=()=>independent(app,ref,checked,{token:'test-only',revision:async()=>ref,get});
    const evidence=await scan();
    assert.deepEqual(evidence.errors,[]);
    assert.equal(evidence.plusText.files.length,30);
    assert.deepEqual(evidence.plusText.rows.map(r=>[r.gameMoveId,r.hits.length]),[[511,15],[596,1],[588,0]]);
    assert.equal(evidence.plusText.rows[0].hits[0].name,'Rock Slide+');
    assert.equal(evidence.plusText.rows[1].hits[0].locale,'ja-jp');
    assert.match(warnings(evidence).join(' '),/511.*596/);
    assert.doesNotMatch(warnings(evidence).join(' '),/Sample\+/);
    const counts=app.counts;
    const output=markdown({from:ref,to:ref,checked,forms:[],moves:[],changedRules:[],changedFeeds:[],
        counts:{before:counts,after:counts},watch:[],rankings:{},scenarios:[],evidence});
    assert.match(output,/Mega Kangaskhan.*511.*Rock Slide\+/);
    assert.match(output,/Ultra Necrozma.*596.*Sample\+/);
    assert.match(output,/Primal Kyogre.*588.*Unnamed/);
    broken=true;
    const partial=await scan();
    assert.match(partial.errors.join(' '),/en-us/);
    assert.equal(partial.plusText.rows[0].hits.length,14);
    assert.equal(partial.master.matched,4);
    assert.deepEqual(assignments,original);
});

test('reserved Primal and Ultra PvE records also trigger review without a name in game text',async () => {
    const {data,run,assign}=fixture();
    assign(160);
    const app=await run(), records=masterFixture(data);
    for (const [mode,species,id] of [['PRIMAL','GROUDON','0383'],['ULTRA','NECROZMA','0800']]) {
        const movementId='TEMP_EVOLUTION_'+mode+'_V'+id+'_POKEMON_'+species;
        records.push({data:{templateId:'VM_MOVE_'+movementId,moveSettings:{movementId,power:150,
            durationMs:2100,pokemonType:'POKEMON_TYPE_NORMAL',vfxName:'example'}}});
    }
    app.local['plus-move-projections.json'].assignments.push(
        {id:383,form:'Mega',gameMoveId:589,move:null},{id:800,form:'Ultra',gameMoveId:596,move:null});
    const master=verifyMaster(records,app);
    assert.deepEqual(master.pending.map(p=>p.key),['383/Mega','800/Ultra']);
    assert.match(warnings({ages:[],errors:[],master}).join(' '),/Game Master.*589.*596/);
});
