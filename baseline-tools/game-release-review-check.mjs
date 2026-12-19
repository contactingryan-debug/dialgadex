import test from 'node:test';
import assert from 'node:assert/strict';
import {feeds} from './freshness-model.mjs';
import {newsURL} from './freshness-news.mjs';
import {reviewAnnouncements} from './game-release-review.mjs';
import {mapGameMaster} from './game-master-map.mjs';
import {finalizeReviews} from './game-release-apply.mjs';

const [roster, preview, fast, charged] = feeds;
const start = Date.parse('2027-01-09T00:00:00Z');
const hour = 3600000;
const article = `<article><h2>Event</h2>
    <p>Saturday, January 9, 2027, from 2:00 p.m. to 5:00 p.m. local time</p>
    <h2>Pokémon Debut</h2><p>Example will make its Pokémon GO debut in raids!</p>
    <p>You can evolve Example into Other.</p>
    <h2>Raids</h2><p>Three-Star Raids<br/>Example*</p>
    <h2>Attack Availability Update</h2>
    <p>Starting with the event and continuing afterwards, Sample will be able to learn the Charged Attack Splash Wave.</p>
    <p>Splash Wave</p><li>Raid Battles: 80 power</li></article>`;
const confirmations = `<p>Example is now appearing in three-star raids.</p>
    <p>Other has made its Pokémon GO debut.</p>
    <p>Sample can now learn the Charged Attack Splash Wave.</p>`;
const card = (slug,time) => `<a href="/en/news/${slug}"><pg-date-format timestamp="${time}"></pg-date-format></a>`;

function inputs() {
    const stats = {baseAttack:120,baseDefense:130,baseStamina:150};
    const forms = ['Sample','Example','Other'].map((name,i) => ({
        id:i+1, name, form:'Normal', types:['Water'], stats, released:i===0, fm:['Hidden Power'], cm:['Wave']
    }));
    const move = {type:'Water',power:60,duration:1500,energy_delta:-33};
    const data = {
        [roster]:forms.slice(0,2), [preview]:forms.slice(2),
        [fast]:[{...move,id:1,name:'Hidden Power',energy_delta:5}],
        [charged]:[{...move,id:2,name:'Wave'}]
    };
    const records = forms.map(p => ({data:{templateId:'V000'+p.id+'_POKEMON_'+p.name.toUpperCase(),
        pokemonSettings:{pokemonId:p.name.toUpperCase(),stats,type:'POKEMON_TYPE_WATER',
            quickMoves:['HIDDEN_POWER_FAST'],cinematicMoves:['WAVE']}}}));
    for (const [i,code] of ['HIDDEN_POWER_FAST','WAVE','SPLASH_WAVE'].entries())
        records.push({data:{templateId:'V000'+(i+1)+'_MOVE_'+code,moveSettings:{
            movementId:code,power:i===2 ? 80 : 60,durationMs:1500,energyDelta:i===0 ? 5 : -33,
            pokemonType:'POKEMON_TYPE_WATER'}}});
    return {records,data};
}

async function refresh(previous, {now=start+2*hour, post, original=article, offline=false}={}) {
    const {records,data} = inputs();
    const releases = {};
    const get = async url => {
        if (offline) throw new Error('News unavailable');
        if (url === newsURL) return card('test-debut',start-48*hour) + (post ? card('live',start+hour) : '');
        if (url === newsURL+'/test-debut') return original;
        if (url === newsURL+'/live') return '<article>'+post+'</article>';
        throw new Error('Unexpected source');
    };
    const reviews = await reviewAnnouncements({get, now, previous, records, data, releases,
        species:async()=>[], resources:null});
    const rules = {'plus-move-projections.json':{assignments:[]},'audit-overrides.json':{}};
    const result = mapGameMaster(records,data,rules,previous?.data,0,{now,releases,reviews});
    const releaseReviews = finalizeReviews(reviews,result.data,[]).filter(r => r.slug === 'test-debut');
    assert.deepEqual(releaseReviews.map(r=>r.kind).sort(),['form','move','raid']);
    return {data:result.data,releaseReviews};
}

function held({data,releaseReviews}) {
    assert.ok(releaseReviews.every(r=>r.status!=='Live'));
    assert.deepEqual(data[roster].filter(p=>p.released).map(p=>p.name),['Sample']);
    assert.deepEqual(data[roster][0].cm,['Wave']);
    assert.equal(data[charged].find(m=>m.id===3)._unreleased,true);
}

test('a dated follow-up unlocks only confirmed raid, evolution and move facts and survives news outage', async () => {
    const scheduled = await refresh(null,{now:start-hour});
    held(scheduled);
    assert.ok(scheduled.releaseReviews.every(r=>r.status==='Scheduled'));
    const pending = await refresh(scheduled);
    held(pending);
    assert.equal(pending.releaseReviews.find(r => r.kind === 'move').awaitingProof,true);
    const live = await refresh(pending,{post:confirmations});
    assert.ok(live.releaseReviews.every(r=>r.status==='Live' && r.source===newsURL+'/live'));
    const [owner,boss,evolution] = live.data[roster];
    assert.equal(boss.released,true);
    assert.equal(boss.raid_tier,3);
    assert.equal(boss.raid_released,true);
    assert.equal(evolution.released,true);
    assert.equal(evolution.raid_released,false);
    assert.deepEqual(owner.cm,['Wave','Splash Wave']);
    assert.equal(live.data[charged].find(m=>m.id===3).power,80);
    assert.deepEqual(await refresh(live,{offline:true}),live);
});

test('temporary bonus sections, postponements and changed dates cannot serve as release evidence', async () => {
    const scheduled = await refresh(null,{now:start-hour});
    held(await refresh(scheduled,{post:'<h2>Temporary Boost</h2>'+confirmations}));
    held(await refresh(scheduled,{post:'<p>The event is postponed.</p>'+confirmations}));
    held(await refresh(scheduled,{post:confirmations,original:article.replace('2:00 p.m.','3:00 p.m.')}));
});

test('a raid report alone cannot promote the evolution or charged move', async () => {
    const scheduled = await refresh(null,{now:start-hour});
    const {data,releaseReviews} = await refresh(scheduled,{post:'<p>Example is now appearing in three-star raids.</p>'});
    assert.deepEqual(releaseReviews.filter(r=>r.status==='Live').map(r=>r.kind),['raid']);
    assert.equal(data[roster].find(p=>p.id===2).raid_released,true);
    assert.equal(data[roster].some(p=>p.id===3 && p.released),false);
    assert.equal(data[charged].find(m=>m.id===3)._unreleased,true);
    assert.deepEqual(data[roster][0].cm,['Wave']);
});

test('a scheduled attack with the wrong category or a power increase stays out of current moves', async () => {
    for (const original of [article.replace('Charged Attack','Fast Attack'),article.replace('80 power','96 power')]) {
        const result = await refresh(null,{original,post:'<p>Sample can now learn the Charged Attack Splash Wave.</p>'});
        held(result);
        assert.match(result.releaseReviews.find(r=>r.kind==='move').reason,/Conflicting/);
    }
});

test('a stale placeholder tier is not evidence that a new evolution is a raid boss', async () => {
    const scheduled = await refresh(null,{now:start-hour});
    scheduled.data[roster].push({...scheduled.data[preview][0],raid_tier:5,released:false});
    const live = await refresh(scheduled,{post:'<p>Other has made its Pokémon GO debut.</p>'});
    const evolution = live.data[roster].find(p => p.name === 'Other');
    assert.equal(evolution.released,true);
    assert.equal(evolution.raid_released,false);
});

test('a repeat attack on every matching form can be ignored without choosing an owner', async () => {
    const {data,records} = inputs();
    const base = data[roster][0];
    data[roster].push({...base,form:'Female'});
    const previous = {data:structuredClone(data)};
    const get = async url => url === newsURL ? card('repeat',start-48*hour) : article.replaceAll('Splash Wave','Wave');
    const check = async () => (await reviewAnnouncements({get, now:start-hour, previous, data, records, releases:{}}))
        .filter(r=>r.slug==='repeat' && r.kind==='move');
    assert.deepEqual(await check(),[]);
    previous.data[roster].at(-1).cm = [];
    const [held] = await check();
    assert.equal(held.status,'Needs review');
    assert.equal(held.key,undefined);
});
