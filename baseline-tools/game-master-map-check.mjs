import test from 'node:test';
import assert from 'node:assert/strict';
import {feeds} from './freshness-model.mjs';
import {mapGameMaster} from './game-master-map.mjs';
import {verifyMaster} from './freshness-master.mjs';

const [roster, preview, fast, charged] = feeds;
const stats = baseAttack => ({baseAttack, baseDefense:120, baseStamina:175});

function fixture() {
    const base = {id:80, name:'Sample', form:'Normal', released:true, types:['Water'], stats:stats(105),
        fm:['Tap'], cm:['Wave'], elite_cm:['Legacy'], shadow:true, raid_tier:3};
    const move = {type:'Water', power:60, energy_delta:-50, duration:2000, damage_window_start:900, damage_window_end:1200};
    const data = {
        [roster]:[base, {...base, name:'Mega Sample', form:'Mega', raid_tier:8, temp_cm:['Wave+']},
            {...base, form:'Alola', raid_released:false}, {...base, form:'Future', released:false}],
        [preview]:[{...base, id:81, name:'Preview', released:false}],
        [fast]:['Tap','Hidden Power','Hidden Power Ice'].map((name,i) =>
            ({...move, name, id:i ? 2 : 1, energy_delta:6, type:i === 2 ? 'Ice' : 'Normal'})),
        [charged]:[{...move, name:'Wave', id:3}, {...move, name:'Legacy', id:4}, {...move, name:'New', id:5},
            {...move, name:'Wave+', id:7, mega_temp:true, power:192, energy_delta:-100}]
    };
    const rule = {id:80, form:'Mega', move:'Wave+', baseMove:'Wave', type:'Water', publishedPower:160};
    const audit = {};
    const rules = {'plus-move-projections.json':{assignments:[rule]}, 'audit-overrides.json':audit};
    const specialMove = 'TEMP_EVOLUTION_MEGA_V0080_POKEMON_SAMPLE';
    const normal = {pokemonId:'SAMPLE', stats:stats(125), type:'POKEMON_TYPE_WATER', type2:'POKEMON_TYPE_ICE',
        quickMoves:['TAP_FAST'], cinematicMoves:['WAVE','NEW'], tempEvoOverrides:[{
            tempEvoId:'TEMP_EVOLUTION_MEGA', specialMove, stats:stats(240),
            typeOverride1:'POKEMON_TYPE_WATER', typeOverride2:'POKEMON_TYPE_PSYCHIC'}]};
    const records = [];
    function add(templateId, fields) { records.push({data:{templateId, ...fields}}); }
    add('V0080_POKEMON_SAMPLE', {pokemonSettings:normal});
    add('V0080_POKEMON_SAMPLE_ALOLA', {pokemonSettings:{pokemonId:'SAMPLE', form:'SAMPLE_ALOLA',
        stats:stats(145), type:'POKEMON_TYPE_DRAGON'}});
    add('V0080_POKEMON_SAMPLE_FUTURE', {pokemonSettings:{pokemonId:'SAMPLE', form:'SAMPLE_FUTURE',
        stats:stats(999), type:'POKEMON_TYPE_DRAGON'}});
    const regular = {power:80, durationMs:1500, damageWindowStartMs:600, damageWindowEndMs:850, energyDelta:-33,
        pokemonType:'POKEMON_TYPE_WATER'};
    for (const [i,code] of ['TAP_FAST','HIDDEN_POWER_FAST','WAVE','LEGACY','NEW','UNRELEASED'].entries()) {
        add('V000'+(i+1)+'_MOVE_'+code, {moveSettings:{...regular, movementId:code, vfxName:code.toLowerCase(),
            energyDelta:i<2 ? 8 : -33, pokemonType:i<2 ? 'POKEMON_TYPE_NORMAL' : regular.pokemonType}});
    }
    const special = {...regular, movementId:specialMove, vfxName:'wave', power:160, energyDelta:-100};
    add('VM_MOVE_'+specialMove, {moveSettings:special});
    add('COMBAT_V0003_MOVE_WAVE', {moveSettings:{power:999}});
    add('MEGA_EVOLUTION_LEVEL_4_V0080_POKEMON_SAMPLE', {moveSettings:{power:999}});
    return {records, data, rule, audit, special, normal, add, run:previous=>mapGameMaster(records,data,rules,previous)};
}

test('the PvE projection is detached and preserves release decisions, IDs, previews and Hidden Power variants', () => {
    const {data,records,run} = fixture();
    const before = structuredClone({data,records});
    const {data:out,coverage,conflicts} = run();
    assert.deepEqual({data,records}, before);
    assert.deepEqual(coverage,{normal:1, transformed:1, other:1, moves:5, plus:1, learnsets:0});
    assert.deepEqual(conflicts,[]);
    assert.deepEqual(out[roster].map(p=>p.stats.baseAttack),[125,240,145,105]);
    assert.deepEqual(out[roster].map(p=>p.types),[['Water','Ice'],['Water','Psychic'],['Dragon'],['Water']]);
    assert.deepEqual(out[roster].map(p=>p.raid_tier),[3,8,3,3]);
    assert.equal(out[roster][2].raid_released,false);
    assert.deepEqual(out[roster][3],data[roster][3]);
    assert.deepEqual(out[preview],data[preview]);
    assert.deepEqual(out[fast].map(m=>m.type),['Normal','Normal','Ice']);
    assert.deepEqual(out[fast].map(m=>m.energy_delta),[8,8,8]);
    assert.deepEqual(out[charged].map(m=>m.id),[3,4,5,7]);
    assert.deepEqual(out[charged][0],{id:3,name:'Wave',type:'Water',power:80,duration:1500,
        energy_delta:-33,damage_window_start:600,damage_window_end:850});
    assert.equal(out[charged].at(-1).power,160);
    assert.deepEqual(out[roster][1].temp_cm,['Wave+']);
});

test('only permanently reviewed regular additions enter an existing form’s learnset', () => {
    const {audit,run} = fixture();
    assert.deepEqual(run().data[roster][0].cm,['Wave']);
    audit.permanentLearnsets = [{id:80,form:'Normal',cm:['New','Legacy','Unreleased']}];
    const out = run();
    assert.equal(out.coverage.learnsets,1);
    assert.deepEqual(out.data[roster][0].cm,['Wave','New']);
    assert.deepEqual(out.data[roster][0].elite_cm,['Legacy']);
    assert.deepEqual(out.data[roster][1].cm,['Wave']);
});

test('temporary bonuses, battle multipliers and event-only assignments stay out of the base data', () => {
    const {run, normal, add, special} = fixture();
    const original = run();
    add('EVENT_BONUS_V0003_MOVE_WAVE', {moveSettings:{power:250}});
    add('EVENT_TEMP_EVOLUTION_MEGA_V0080_POKEMON_SAMPLE', {moveSettings:{...special, power:192}});
    add('POKEMON_UPGRADE_SETTINGS', {pokemonUpgrades:{cpMultiplier:1.2}});
    normal.cinematicMoves.push('UNRELEASED');
    normal.tempEvoOverrides[0].attackMultiplier = 1.5;
    assert.deepEqual(run(),original);
});

test('neither Game Master nor fallback data can boost a reviewed or previously served +move', () => {
    const {data,special,rule,run} = fixture();
    special.power = 192;
    const guarded = run();
    assert.equal(guarded.data[charged].at(-1).power,160);
    assert.match(guarded.conflicts[0].reason,/permanent review/);
    delete rule.publishedPower;
    assert.equal(run(guarded.data).data[charged].at(-1).power,160);
    assert.equal(data[charged].at(-1).power,192);
    special.power = 145;
    assert.equal(run(guarded.data).data[charged].at(-1).power,145);
});

test('only the reviewed Dugtrio split resolves silently, independent of template order', () => {
    const {data, records, add, run} = fixture();
    const stats = baseDefense => ({baseAttack:167,baseDefense,baseStamina:111});
    const base = {pokemonId:'DUGTRIO',type:'POKEMON_TYPE_GROUND',stats:stats(134)};
    const normal = {...base,form:'DUGTRIO_NORMAL',stats:stats(136)};
    data[roster].unshift({id:51,name:'Dugtrio',form:'Normal',released:true,stats:base.stats,types:['Ground']});
    add('V0051_POKEMON_DUGTRIO',{pokemonSettings:base});
    add('V0051_POKEMON_DUGTRIO_NORMAL',{pokemonSettings:normal});
    const check = source => verifyMaster(records, {
        moves:new Map(), forms:new Map([['51/Normal',{source}]]),
        counts:{current:{transformations:1}}, local:{'plus-move-projections.json':{assignments:[]}}
    }).findings;
    for (const order of [0,1]) {
        if (order) records.reverse();
        const result = run(data);
        const dugtrio = result.data[roster][0];
        assert.deepEqual(dugtrio.stats,stats(136));
        assert.deepEqual(result.conflicts,[]);
        assert.deepEqual(check(dugtrio),[]);
        assert.equal(check(data[roster][0])[0].field,'Attack/Defense/HP');
        normal.stats.baseDefense = 137;
        assert.equal(run(result.data).conflicts[0].key,'51/NORMAL');
        assert.equal(check(dugtrio)[0].field,'Conflicting Game Master stats');
        normal.stats.baseDefense = 136;
    }
});

test('conflicting form records preserve the earlier verified stats, or the fallback if none exists', () => {
    const {normal,add,run} = fixture();
    const previous = run().data;
    add('V0080_POKEMON_SAMPLE_NORMAL', {pokemonSettings:{...normal, form:'SAMPLE_NORMAL', stats:stats(134)}});
    const out=run(previous);
    assert.equal(out.data[roster][0].stats.baseAttack,125);
    assert.equal(run().data[roster][0].stats.baseAttack,105);
    assert.match(out.conflicts[0].reason,/Conflicting/);
    assert.equal(out.data[roster][1].stats.baseAttack,240);
});

test('partial, contradictory, duplicate or malformed inputs cannot produce a usable new snapshot', () => {
    for (const change of [
        f=>f.records.splice(0,1),
        f=>f.records.splice(3,1),
        f=>f.records.push(f.records[0]),
        f=>f.special.vfxName='not_wave',
        f=>f.special.durationMs=0,
        f=>f.normal.stats.baseAttack=NaN,
        f=>f.normal.type='POKEMON_TYPE_UNRECOGNIZED',
        f=>f.records[3].data.moveSettings.movementId='SOMETHING_ELSE'
    ]) {
        const f=fixture();
        change(f);
        assert.throws(()=>f.run(),/Game Master|Invalid|Unknown|Duplicate/);
    }
});
