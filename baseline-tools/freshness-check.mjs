import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {feeds, model, validate} from './freshness-model.mjs';
import {baseline, latest, loadInputs, readManifest, repository} from './freshness-inputs.mjs';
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

test('released, raid debut, level and XL eligibility change independently', async () => {
    const {mega, run} = fixture();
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
    assign(192);
    const source = await model(data, local);
    const delta = compare(prior, source);
    assert.equal(delta.moves[0].action, 'added');
    const plus = delta.forms[0].preview.plus;
    assert.equal(plus.before.status, 'applied');
    assert.equal(plus.before.level4, 208);
    assert.equal(plus.after.status, 'source');
    assert.equal(plus.after.power, 192);
    assert.equal(plus.after.level4, 249.6);
    const [conflict] = watch(source, '2026-12-20');
    assert.deepEqual(conflict.power, {published: 160, source: 192, level4: 249.6});
    const trial = await model(powerScenario(data, conflict), local);
    assert.equal(trial.forms.get(key).current.plus.level4, 208);
    assert.equal(watch(trial, '2026-12-20').length, 0);
    assert.equal(data[charged].at(-1).power, 192);
    assert.equal(source.forms.get(key).current.plus.level4, 249.6);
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
    assert.equal(changed.forms.get(key).current.plus.power, 175);
    assert.match(watch(changed, '2026-12-19')[0].note, /no longer matches/);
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
