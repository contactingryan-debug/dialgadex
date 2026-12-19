import test from 'node:test';
import assert from 'node:assert/strict';
import {refreshDue} from './game-release-window.mjs';

const since = '2027-03-10T14:00:00+14:00';
const start = Date.parse(since);
const none = {forms:[], moves:[]};
const offline = async () => { throw new Error('unavailable'); };
const check = packet => refreshDue(start, async () => packet, none);

test('local move and form windows work offline, including both boundaries', async () => {
    for (const key of ['moves','forms']) {
        const plan = {...none, [key]:[{since}]};
        const first = start - 2 * 3600000, last = start + 36 * 3600000;
        for (const now of [first, start, last])
            assert.equal(await refreshDue(now, offline, plan), true);
        for (const now of [first - 1, last + 1])
            assert.equal(await refreshDue(now, async () => ({}), plan), false);
    }
});

test('dated outstanding reviews and matched Super Mega news request extra checks', async () => {
    for (const status of ['Scheduled','Announced','Discovered','Needs review'])
        assert.equal(await check({releaseReviews:[{since, status}]}), true);
    assert.equal(await check({superMegaRaids:[{since, status:'matched'}]}), true);
    assert.equal(await check({releaseReviews:[{since, status:'Live'}],
        superMegaRaids:[{since, status:'confirmed'}, {since, status:'held'}]}), false);
});

test('undated, stale and absent events stay on regular cadence. Verification errors propagate', async () => {
    assert.equal(await check({}), false);
    for (const date of [null, '', 'invalid', '2027-03-12T00:00:00Z', '2027-03-08T00:00:00Z'])
        assert.equal(await check({releaseReviews:[{since:date, status:'Scheduled'}]}), false);
    await assert.rejects(refreshDue(start, offline, none), /unavailable/);
});
