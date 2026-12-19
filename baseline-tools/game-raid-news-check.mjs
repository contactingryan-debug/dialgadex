import test from 'node:test';
import assert from 'node:assert/strict';
import {discoverRaids} from './game-raid-news.mjs';
import {newsURL} from './freshness-news.mjs';
import {feeds,model,rules} from './freshness-model.mjs';
import {confirmSuperMegaRaids} from './game-super-mega-confirm.mjs';

const slug = 'slowbro-super-mega-raid-day-2027';
const story = `<article><h2>Slowbro Super Mega Raid Day</h2>
<p>Saturday, January 9, 2027, from 2:00 p.m. to 5:00 p.m. local time</p>
<h2>Mega-Evolved Pokémon Debut</h2>
<p>The following Pokémon will make its Pokémon GO debut in Super Mega Raids!</p>
<p>Mega Slowbro</p></article>`;
const now = Date.parse('2027-01-12T00:00:00Z');
const source = {committedAt:new Date(now).toISOString()};
const stats = {baseAttack:210, baseDefense:140, baseStamina:150};
const boss = {id:80,form:'Mega',name:'Mega Slowbro',raid_tier:8,released:true,stats,
    types:['Water'],fm:['Tap'],cm:['Wave']};
const move = {type:'Water',power:50,duration:2000,damage_window_start:1000,damage_window_end:1500};
const data = {[feeds[0]]:[boss],[feeds[1]]:[],[feeds[2]]:[
    {...move,id:1,name:'Hidden Power',energy_delta:5},{...move,id:2,name:'Tap',energy_delta:5}],
    [feeds[3]]:[{...move,id:3,name:'Wave',energy_delta:-50}]};
async function scan(previous, html = story, notice = 'Other news', listed = true) {
    const cards = ['update', ...(listed ? [slug] : [])].map(s =>
        `<a href="/en/news/${s}"><pg-date-format timestamp="${now-1}"></pg-date-format></a>`).join('');
    const get = async url => {
        if (url === newsURL) return cards;
        if (url === newsURL + '/update') return '<article>' + notice + '</article>';
        assert.equal(url,newsURL + '/' + slug);
        if (!html) throw new Error('offline');
        return html;
    };
    const conflicts = [];
    return {...await discoverRaids(get,now,previous,[boss],[boss],conflicts),conflicts};
}

test('pending evidence survives index rollover and temporary outages, conflicts stay held',async () => {
    const first = await scan();
    assert.equal(first.superMegaRaids[0].status,'matched');
    assert.deepEqual(await scan(first,story,'Other news',false),first);
    const offline = await scan(first,null);
    assert.equal(offline.complete,false);
    assert.equal(offline.superMegaRaids[0].status,'matched');
    assert.deepEqual(await scan(offline),first);
    for (const changed of [await scan(first,story.replace('2:00','3:00')),
            await scan(first,story,'Slowbro Raid Day postponed'),await scan(first,'<article>Cancelled</article>')]) {
        assert.equal(changed.superMegaRaids[0].status,'held');
        assert(changed.conflicts.length);
        assert.equal((await scan(changed)).superMegaRaids[0].status,'held');
    }
});

test('a simulated future debut flows from the news index through game checks into the calculator',async () => {
    const seasonal = {key:'80/Mega',id:80,form:'Mega',name:'Mega Slowbro',slug:'test-season',
        sources:['https://www.pokemongo.com/en/seasons/test-season'],status:'announced',priorAttacker:false};
    const handoff = await scan({data,seasonRaids:[seasonal]});
    assert.equal(handoff.superMegaRaids[0].priorRaid,false);
    const discovery = await scan({data});
    const scope = async (origin) => (await model(data,rules,origin)).forms.get('80/Mega');
    const snapshot = {master:source,resources:source,...discovery};
    assert.equal((await scope(snapshot)).current.hp,9000);
    // Simulate a new form with no prior regular raid history or overrides.
    const fresh = structuredClone(rules);
    fresh['audit-overrides.json'].corrections = [];
    const debut = (await model(data,fresh,{...snapshot,...await scan()})).forms.get('80/Mega');
    assert.equal(debut.current.boss,false);
    assert.equal(debut.preview.hp,25000);
    const ordinary = structuredClone(data);
    ordinary[feeds[0]][0].raid_tier = 4;
    const early = await model(ordinary,fresh,{...snapshot,...await scan()});
    assert.equal(early.forms.get('80/Mega').current.boss,false);
    const specialMove = 'TEMP_EVOLUTION_MEGA_V0080_POKEMON_SLOWBRO';
    const gm = [
        {data:{templateId:'V0080_POKEMON_SLOWBRO',pokemonSettings:{pokemonId:'SLOWBRO',tempEvoOverrides:[
            {tempEvoId:'TEMP_EVOLUTION_MEGA',stats,typeOverride1:'POKEMON_TYPE_WATER',specialMove}]}}},
        {data:{templateId:'VM_MOVE_'+specialMove,moveSettings:{movementId:specialMove,power:125,durationMs:1000,energyDelta:-100}}}
    ];
    confirmSuperMegaRaids({data,conflicts:discovery.conflicts},gm,{...discovery,now,masterAt:now},now);
    assert.equal(discovery.superMegaRaids[0].status,'confirmed');
    assert.deepEqual(discovery.conflicts,[]);
    const live = await scope({...snapshot,seasonRaids:[seasonal]});
    assert.equal(live.current.hp,25000);
    assert.equal(live.preview.hp,25000);
    assert.equal(live.current.level,52);
    const extra = {...snapshot.superMegaRaids[0],slug:'conflicting',status:'held',priorRaid:false,
        sources:[newsURL + '/conflicting']};
    const duplicate = await scope({...snapshot,superMegaRaids:[...snapshot.superMegaRaids,extra]});
    assert.equal(duplicate.current.hp,25000);
    assert.equal((await scope(false)).current.hp,9000);
    assert.equal((await scope({...snapshot,master:{committedAt:'2026-12-01'}})).current.hp,9000);
    assert.equal((await scan(snapshot,null)).superMegaRaids[0].status,'confirmed');
});
