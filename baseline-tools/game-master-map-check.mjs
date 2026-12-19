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
    return {records, data, rule, audit, special, normal, add, run:(previous,date,official)=>mapGameMaster(records,data,rules,previous,date,official)};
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
    assert.deepEqual(out[charged].map(m=>m.id),[3,4,5,7,6]);
    assert.equal(out[charged].at(-1)._unreleased,true);
    assert.deepEqual(out[charged][0],{id:3,name:'Wave',type:'Water',power:80,duration:1500,
        energy_delta:-33,damage_window_start:600,damage_window_end:850});
    assert.equal(out[charged].find(m=>m.mega_temp).power,160);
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
    assert.equal(guarded.data[charged].find(m=>m.mega_temp).power,160);
    assert.match(guarded.conflicts[0].reason,/permanent review/);
    delete rule.publishedPower;
    assert.equal(run(guarded.data).data[charged].find(m=>m.mega_temp).power,160);
    assert.equal(data[charged].find(m=>m.mega_temp).power,192);
    special.power = 145;
    assert.equal(run(guarded.data).data[charged].find(m=>m.mega_temp).power,145);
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

test('discovered fast and charged moves wait for matching permanent assignments on released forms', () => {
    const {data, run, add, normal} = fixture();
    add('V0008_MOVE_LIGHT_TAP_FAST', {moveSettings:{movementId:'LIGHT_TAP_FAST',
        durationMs:500, power:7, energyDelta:5, pokemonType:'POKEMON_TYPE_NORMAL'}});
    const before = run().data;
    assert.equal(before[fast].at(-1).name, 'Light Tap');
    assert.equal(before[fast].at(-1)._unreleased, true);
    data[charged].push({...data[charged][0], id:6, name:'Unreleased'});
    data[roster][0].cm.push('Unreleased');
    const pending = run(before).data;
    assert.equal(pending[charged].at(-1)._unreleased, true);
    assert.deepEqual(pending[roster][0].cm, ['Wave']);
    normal.cinematicMoves.push('UNRELEASED');
    const unconfirmed = run(pending,0,{now:Date.now(),releases:{},reviews:[]}).data;
    assert.equal(unconfirmed[charged].at(-1)._unreleased,true);
    assert.deepEqual(unconfirmed[roster][0].cm,['Wave']);
    const after = run(pending).data;
    assert.equal(after[charged].at(-1)._verified, true);
    assert.deepEqual(after[roster][0].cm, ['Wave','Unreleased']);
});

test('Armor Cannon needs a post-debut release record, the correct owner and a matching PvE definition', () => {
    const {data, run, add, records} = fixture();
    const launch = Date.parse('2027-01-16T00:00:00Z');
    const owner = {...data[roster][0], id:936, name:'Armarouge', elite_cm:['Armor Cannon']};
    data[roster].push(owner);
    data[preview][0].cm = ['Armor Cannon'];
    data[roster][0].cm = ['Armor Cannon'];
    add('V0936_POKEMON_ARMAROUGE',{pokemonSettings:{pokemonId:'ARMAROUGE',stats:stats(234),type:'POKEMON_TYPE_FIRE'}});
    add('V0617_MOVE_ARMOR_CANNON',{moveSettings:{movementId:617,durationMs:1500,power:200,
        energyDelta:-100,pokemonType:'POKEMON_TYPE_FIRE'}});
    const dateOnly = run(null,launch).data[charged].at(-1);
    assert.equal(dateOnly._unreleased,true);
    assert.equal(dateOnly.previewFor,'936/Normal');
    assert.equal(dateOnly.previewField,'elite_cm');
    assert.equal(dateOnly.power,160);
    data[charged].push({...data[charged][0],id:617,name:'Armor Cannon'});
    const early = run(null,launch-1).data;
    assert.deepEqual(early[roster].at(-1).elite_cm,[]);
    assert.deepEqual(early[preview][0].cm,[]);
    assert.equal(early[charged].find(m=>m.id===617)._unreleased,true);
    const live = run(early,launch).data;
    assert.deepEqual(live[roster].at(-1).elite_cm,['Armor Cannon']);
    assert.deepEqual(live[roster][0].cm,[]);
    assert.equal(live[charged].find(m=>m.id===617)._verified,true);
    assert.equal(live[charged].find(m=>m.id===617).power,160);
    records.pop();
    assert.throws(()=>run(early,launch), /No Game Master match/);
});

test('a Mega debut needs the reviewed special assignment and fresh main roster evidence', () => {
    const {data,run,rule,add} = fixture();
    const launch = Date.parse('2027-01-09T00:00:00Z');
    const mega = {...data[roster][1], id:478, name:'Mega Froslass', temp_cm:['Weather Ball+']};
    data[roster].push(mega);
    data[preview].push({...mega});
    data[charged].push({...data[charged].at(-1),id:9,name:'Weather Ball+'});
    // Replace the sample assignment, retaining the fixture's base move for the VFX identity check.
    data[roster][1].temp_cm = [];
    Object.assign(rule,{id:478,move:'Weather Ball+',publishedPower:125});
    const specialMove = 'TEMP_EVOLUTION_MEGA_V0478_POKEMON_FROSLASS';
    add('V0478_POKEMON_FROSLASS',{pokemonSettings:{pokemonId:'FROSLASS',tempEvoOverrides:[{
        tempEvoId:'TEMP_EVOLUTION_MEGA',specialMove,stats:stats(289),typeOverride1:'POKEMON_TYPE_WATER'}]}});
    assert.equal(run(null,launch).data[roster].at(-1).released,false);
    add('VM_MOVE_'+specialMove,{moveSettings:{movementId:specialMove,power:150,energyDelta:-100,
        durationMs:1500,pokemonType:'POKEMON_TYPE_WATER',vfxName:'wave'}});
    const early = run(null,launch-1).data;
    assert.equal(early[roster].at(-1).released,false);
    assert.deepEqual(early[preview].at(-1).temp_cm,[]);
    assert.equal(early[charged].some(m=>m.id===9),false);
    const released = run(early,launch).data;
    assert.equal(released[roster].at(-1).released,true);
    assert.equal(released[roster].at(-1).super_max_released,true);
    assert.equal(released[charged].find(m=>m.id===9).power,125);
    assert.equal(released[preview].some(p=>p.id===478),false);
});

test('official assignment supersedes a stale roster only after launch, and excludes boosted power', () => {
    const {run, add, data} = fixture();
    const event = 'communityday-january-2027-charcadet';
    const start = Date.parse('2027-01-16T00:00:00Z');
    const live = {slug:event, reviewed:true, key:'936/Normal', kind:'move', move:'Armor Cannon', status:'Live'};
    const check = (now,status,rosterDate=0,reviews=[live]) => run(null,rosterDate,{now,reviews,releases:{[event]:{status}}}).data;
    add('V0617_MOVE_ARMOR_CANNON',{moveSettings:{movementId:617, durationMs:1500, power:192,
        energyDelta:-100, pokemonType:'POKEMON_TYPE_FIRE'}});
    assert.equal(check(start,'matched')[charged].find(m=>m.id===617)._unreleased,true);
    data[roster].push({...data[roster][0], id:936, name:'Armarouge', elite_cm:[]});
    assert.throws(() => check(start,'matched'), /Incomplete Game Master coverage/);
    add('V0936_POKEMON_ARMAROUGE',{pokemonSettings:{pokemonId:'ARMAROUGE',stats:stats(234),type:'POKEMON_TYPE_FIRE'}});
    assert.deepEqual(check(start,'matched',start,[])[roster].at(-1).elite_cm,[]);
    assert.deepEqual(check(start,'unavailable',start,[])[roster].at(-1).elite_cm,[]);
    for (const [now,status] of [[start-1,'matched'], [start,'held']])
        assert.deepEqual(check(now,status)[roster].at(-1).elite_cm,[]);
    const after = check(start,'matched');
    assert.deepEqual(after[roster].at(-1).elite_cm,['Armor Cannon']);
    assert.equal(after[charged].find(m=>m.id===617).power,160);
    assert.equal(after[charged].find(m=>m.id===617)._verified,true);
    data[roster].at(-1).elite_cm.push('Armor Cannon');
    data[charged].push({...data[charged][0], id:617, name:'Armor Cannon'});
    assert.deepEqual(check(start,'held',start)[roster].at(-1).elite_cm,[]);
    assert.deepEqual(check(start,'unavailable',start)[roster].at(-1).elite_cm,['Armor Cannon']);
});

test('official Mega debut works from a preview with exact Game Master special and no roster update', () => {
    const {data,run,rule,add} = fixture();
    const event = 'froslass-super-mega-raid-day-2027';
    const now = Date.parse('2027-01-09T00:00:00Z');
    const official = {now,releases:{[event]:{status:'matched'}}};
    const mega = {...data[roster][1], id:478, name:'Mega Froslass', released:false, temp_cm:[]};
    data[preview].push(mega);
    data[roster][1].temp_cm = [];
    Object.assign(rule,{id:478,move:'Weather Ball+',publishedPower:125});
    const specialMove = 'TEMP_EVOLUTION_MEGA_V0478_POKEMON_FROSLASS';
    add('V0478_POKEMON_FROSLASS',{pokemonSettings:{pokemonId:'FROSLASS',tempEvoOverrides:[{
        tempEvoId:'TEMP_EVOLUTION_MEGA',specialMove,stats:stats(289),typeOverride1:'POKEMON_TYPE_WATER'}]}});
    const moveSettings = {movementId:specialMove,power:175,energyDelta:-100,
        durationMs:1500,pokemonType:'POKEMON_TYPE_WATER',vfxName:'other'};
    add('VM_MOVE_'+specialMove,{moveSettings});
    assert.equal(run(null,0,official).data[roster].some(p=>p.id===478),false);
    moveSettings.vfxName = 'wave';
    assert.equal(run(null,now,official).data[roster].some(p=>p.id===478),false);
    official.reviews = ['form','raid','mega'].map(kind =>
        ({kind, key:'478/Mega',slug:event,status:'Live',reviewed:true}));
    const formOnly = run(null,0,{...official,reviews:official.reviews.slice(0,1)}).data[roster].at(-1);
    assert.equal(formOnly.id,478);
    assert.equal(formOnly.raid_released,false);
    assert.equal(formOnly.super_max_released,false);
    const out = run(null,0,official).data;
    assert.equal(out[roster].at(-1)._officialRelease,event);
    assert.equal(out[roster].at(-1).raid_tier,8);
    assert.equal(out[charged].find(m=>m.name==='Weather Ball+').power,125);
    assert.equal(official.releases[event].status,'confirmed');
    assert.equal(out[preview].some(p=>p.id===478),false);
});
