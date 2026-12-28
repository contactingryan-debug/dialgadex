// Online verification, independent of the site's local roster.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {refresh} from '../../scripts/gbl/filters.js';
import {checkRoster} from '../../scripts/gbl/iv.js';
import data from '../../data/gbl.json' with {type:'json'};

test('the pinned PvPoke files reproduce every English term, rank, path and stat', async () => {
    const result = await refresh(fetch, data.revision);
    assert.deepEqual({...result, checkedAt:data.checkedAt}, data);
    assert.deepEqual(await checkRoster(result.targets), []);
});

test('current Open and Mega rankings resolve and match the PvP IVs catalogue', async t => {
    const result = await refresh(fetch, undefined, data);
    assert.deepEqual(await checkRoster(result.targets), []);
    t.diagnostic([result.revision, result.terms.length, result.targets.length, result.megaCount].join(' / '));
});
