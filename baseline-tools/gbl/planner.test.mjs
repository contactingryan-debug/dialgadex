import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPlanner, readSettings, searchURL} from '../../scripts/gbl/planner.js';
import data from '../../data/gbl.json' with {type:'json'};

test('unsafe or unknown settings cannot silently switch to a different scope', () => {
    const settings = readSettings('?gbl', data);
    assert.deepEqual(settings, {view:'review', target:'', limit:100, cap:'both', parts:2});
    assert.deepEqual(readSettings('?gbl&view=other&top=0&cap=49&parts=4', data), settings);
    assert.throws(() => readSettings('?gbl&mon=missing', data), /target/i);
    for (const view of ['review','scan','families']) {
        const value = {...settings, view, target:view === 'families' ? '' : 'malamar_mega', limit:50, cap:51, parts:3};
        const url = searchURL(value, 'es');
        assert.ok(url.includes('lang=es'));
        assert.deepEqual(readSettings(url, data), value);
    }
});

test('the planner blocks uncertain reviews across shared stages and invalidates cached batches', () => {
    const plan = createPlanner();
    const settings = readSettings('?gbl', data);
    const normal = plan(data, settings);
    assert.deepEqual(normal.reviews.map(s => s.length), [1944,1938,1934]);
    assert.equal(normal.scans.length, 2);
    assert.equal(normal.roster.length, 76);
    assert.equal(normal.matches, 104863);
    assert.equal(normal.total, 565248);
    const changed = {...data, unverified:['malamar_mega']};
    assert.deepEqual(plan(changed, settings).reviews, []);
    const single = plan(changed, {...settings, target:'malamar'});
    assert.deepEqual(single.blocked, ['Mega Malamar']);
    assert.equal(single.scans.length, 1);
    assert.deepEqual(single.reviews, []);
    assert.equal(plan(changed, {...settings, target:'sableye'}).reviews.length, 1);
    assert.deepEqual(plan(data, settings).reviews, normal.reviews);
    const mega = plan(data, {...settings, target:'malamar_mega'});
    assert.match(mega.scans[0], /^686,687&/);
    assert.ok(mega.shared.includes('Malamar'));
    assert.ok(mega.ranks[50].some(r => r.a === 6 && r.d === 14 && r.h === 13));
});
