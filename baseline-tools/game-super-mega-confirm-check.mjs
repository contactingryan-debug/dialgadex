import assert from 'node:assert/strict';
import test from 'node:test';
import {feeds} from './freshness-model.mjs';
import {confirmSuperMegaRaids} from './game-super-mega-confirm.mjs';

function fixture() {
    const slug = 'sample-super-mega-raid-day-2027';
    const since = '2027-01-10T02:00:00.000Z';
    const start = Date.parse(since);
    const event = {id:80, form:'Mega', key:'80/Mega', name:'Mega Sample', tier:8, since, slug,
        sources:['https://www.pokemongo.com/en/news/' + slug], status:'matched'};
    const official = {now:start+2000, masterAt:start+1000, superMegaRaids:[event]};
    const stats = {baseAttack:210, baseDefense:140, baseStamina:150};
    const p = {id:80, name:event.name, form:'Mega', released:true, stats, types:['Water'], raid_tier:8};
    const mapped = {data:{[feeds[0]]:[p], [feeds[1]]:[{...p}]}, conflicts:[]};
    const specialMove = 'TEMP_EVOLUTION_MEGA_V0080_POKEMON_SAMPLE';
    const evo = {tempEvoId:'TEMP_EVOLUTION_MEGA', stats, typeOverride1:'POKEMON_TYPE_WATER', specialMove};
    const records = [
        {data:{templateId:'V0080_POKEMON_SAMPLE', pokemonSettings:{pokemonId:'SAMPLE', tempEvoOverrides:[evo]}}},
        {data:{templateId:'VM_MOVE_' + specialMove, moveSettings:{movementId:specialMove,
            power:125, durationMs:1000, energyDelta:-100}}}
    ];
    const run = (date=start+1000) => confirmSuperMegaRaids(mapped, records, official, date);
    return {event, official, mapped, records, p, evo, start, run};
}

test('post-event raid confirmation needs no manually assigned +move and survives a news outage', () => {
    const {event, mapped, records, p, run} = fixture();
    p._verifiedSuperMegaRaid = mapped.data[feeds[1]][0]._verifiedSuperMegaRaid = true;
    run();
    assert.equal(event.status, 'confirmed');
    for (const row of Object.values(mapped.data).flat()) assert(!('_verifiedSuperMegaRaid' in row));
    records.length = 0;
    run();
    assert.equal(event.status, 'confirmed');
    assert.deepEqual(mapped.conflicts, []);
});

test('future, held, and unknown announcements never grant release', () => {
    const paused = fixture();
    paused.official.complete = false;
    paused.run();
    assert.equal(paused.event.status, 'matched');
    for (const status of ['held', 'matched', 'unknown']) {
        const {event, official, start, mapped, run} = fixture();
        event.status = status;
        if (status === 'matched') official.now = start-1;
        run();
        assert.equal(event.status, status);
        assert.deepEqual(mapped.conflicts, []);
    }
});

test('ambiguous, stale and preview-only Super Mega matches fail closed and flag review', () => {
    for (const change of [
        ({official,start}) => official.masterAt = start-1,
        ({event}) => event.sources = [],
        ({event}) => event.key = '80/MegaY',
        ({event}) => event.name = 'Mega Other',
        ({p}) => p.raid_released = false,
        ({p}) => p.super_max_released = false,
        ({p}) => p.released = false,
        ({p}) => p.raid_tier = 4,
        ({mapped}) => mapped.data[feeds[0]].pop(),
        ({mapped,p}) => mapped.data[feeds[0]].push({...p}),
        ({records}) => records.pop(),
        ({evo}) => evo.specialMove = 'OTHER',
        ({evo}) => evo.tempEvoId = 'TEMP_EVOLUTION_MEGA_X',
        ({evo}) => evo.typeOverride1 = 'POKEMON_TYPE_FIRE',
        ({evo,records}) => records.push({data:{templateId:'V0080_POKEMON_SAMPLE_NORMAL',
            pokemonSettings:{pokemonId:'SAMPLE',form:'SAMPLE_NORMAL',tempEvoOverrides:[{...evo,specialMove:'OTHER'}]}}}),
        ({official,event}) => official.superMegaRaids.push({...event,tier:9}),
        null
    ]) {
        const f = fixture();
        if (change) change(f);
        f.run(change ? undefined : f.start-1);
        assert.equal(f.event.status, 'matched', String(change));
        assert.equal(f.mapped.conflicts[0]?.field, 'superMegaRaid', String(change));
    }
});

test('a corroborated Super Mega debut still needs the raw released roster at the correct tier', () => {
    for (const source of ['present','missing','regular','unconfirmed']) {
        const {event,official,p,run} = fixture();
        official.reviews = [{slug:event.slug,key:event.key,kind:'raid',raidTier:event.tier,
            status:source === 'unconfirmed' ? 'Scheduled' : 'Live'}];
        official.roster = source === 'missing' ? [] : [{...p,raid_tier:source === 'regular' ? 4 : 8}];
        run();
        assert.equal(event.status,source === 'present' ? 'confirmed' : 'matched');
    }
});
