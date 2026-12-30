import test from 'node:test';
import assert from 'node:assert/strict';
import {feeds, model, rules} from './freshness-model.mjs';
import {newsURL} from './freshness-news.mjs';
import {reviewAnnouncements} from './game-release-review.mjs';
import {mapGameMaster} from './game-master-map.mjs';
import {finalizeReviews, prepareDebuts} from './game-release-apply.mjs';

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

test('a post-start Mega assignment on a released form unlocks the exact attack, never a raid', async () => {
    const {records,data} = inputs();
    const name = 'Mega Glalie', key = '362/Mega', slug = 'winter-holiday-2026';
    const since = Date.parse('2026-12-21T20:00:00Z');
    const specialMove = 'TEMP_EVOLUTION_MEGA_V0362_POKEMON_GLALIE';
    const stats = {baseAttack:252,baseDefense:168,baseStamina:190};
    const special = {movementId:specialMove,power:170,durationMs:3500,energyDelta:-100,
        pokemonType:'POKEMON_TYPE_ICE',vfxName:'ice_beam'};
    data[roster].push({...data[roster][0],id:362,name,form:'Mega',raid_tier:4,types:['Ice'],stats});
    data[charged].push({...data[charged][0],id:39,name:'Ice Beam',type:'Ice'});
    records.push({data:{templateId:'V0362_POKEMON_GLALIE',pokemonSettings:{pokemonId:'GLALIE',
        tempEvoOverrides:[{tempEvoId:'TEMP_EVOLUTION_MEGA',stats,specialMove,typeOverride1:'POKEMON_TYPE_ICE'}]}}},
        {data:{templateId:'V0039_MOVE_ICE_BEAM',moveSettings:{...special,movementId:'ICE_BEAM',power:95,energyDelta:-50}}},
        {data:{templateId:'VM_MOVE_'+specialMove,moveSettings:special}});
    const report = {key,move:'Ice Beam+',since:new Date(since+hour).toISOString(),
        source:'https://github.com/pvpoke/pvpoke/commit/'+'a'.repeat(40)};
    const rule = {id:362,form:'Mega',move:report.move,type:'Ice',baseMove:'Ice Beam',publishedPower:170};
    const rules = {'plus-move-projections.json':{assignments:[rule]},'audit-overrides.json':{}};
    async function check({flags=[report],status='matched',now=since+2*hour,previous}={}) {
        const releases = {[slug]:{status}};
        const reviews = await reviewAnnouncements({get:async()=>'', now, previous, records,data,releases,
            proof:async()=>[],species:async()=>flags});
        const mapped = mapGameMaster(records,data,rules,previous?.data,0,{now,releases,reviews});
        const releaseReviews = finalizeReviews(reviews,mapped.data,[]).filter(r=>r.key===key);
        const p = mapped.data[roster].find(p=>p.id===362);
        assert.equal(p.raid_tier,4);
        return {data:mapped.data,releaseReviews,owner:p};
    }
    for (const opts of [{flags:[]},{flags:[{...report,move:undefined}]},{flags:[{...report,move:'Other+'}]},
        {status:'held'},{status:'unavailable'},{now:since-1},{flags:[{...report,since:new Date(since-1).toISOString()}]}])
        assert.ok(!(await check(opts)).owner.temp_cm?.length);
    special.power=204;
    assert.ok(!(await check()).owner.temp_cm?.length);
    special.power=170;
    const live = await check();
    assert.deepEqual(live.owner.temp_cm,['Ice Beam+']);
    assert.equal(live.owner.super_max_released,true);
    assert.equal(live.releaseReviews[0].evidence,'PvPoke');
    assert.equal(live.releaseReviews[0].status,'Live');
    assert.equal(live.data[charged].find(m=>m.name==='Ice Beam+').power,170);
    const again = await check({previous:live,status:'unavailable',flags:[]});
    assert.deepEqual(again.owner.temp_cm,['Ice Beam+']);
    assert.equal(JSON.stringify(again.releaseReviews),JSON.stringify(live.releaseReviews));
});

test('a preloaded Mega needs a post-start Plus change and still needs separate raid proof', async () => {
    const {records,data} = inputs();
    const key = '478/Mega', slug = 'froslass-super-mega-raid-day-2027';
    const specialMove = 'TEMP_EVOLUTION_MEGA_V0478_POKEMON_FROSLASS';
    const stats = {baseAttack:289,baseDefense:190,baseStamina:172};
    const special = {movementId:specialMove,power:125,durationMs:1500,energyDelta:-100,
        pokemonType:'POKEMON_TYPE_ICE',vfxName:'weather_ball_ice'};
    data[preview].push({...data[roster][0],id:478,name:'Mega Froslass',form:'Mega',released:false,types:['Ice'],stats});
    data[charged].push({...data[charged][0],id:349,name:'Weather Ball Ice',type:'Ice'});
    records.push({data:{templateId:'V0478_POKEMON_FROSLASS',pokemonSettings:{pokemonId:'FROSLASS',
        tempEvoOverrides:[{tempEvoId:'TEMP_EVOLUTION_MEGA',stats,specialMove,typeOverride1:'POKEMON_TYPE_ICE'}]}}},
        {data:{templateId:'V0349_MOVE_WEATHER_BALL_ICE',moveSettings:{...special,movementId:'WEATHER_BALL_ICE',power:55,energyDelta:-33}}},
        {data:{templateId:'VM_MOVE_'+specialMove,moveSettings:special}});
    const flag = {key,move:'Weather Ball+',since:new Date(start+hour).toISOString(),
        source:'https://github.com/pvpoke/pvpoke/commit/'+'a'.repeat(40)};
    const check = async (now,flags) => {
        const reviews = await reviewAnnouncements({get:async()=>'',now,records,data,
            releases:{[slug]:{status:'matched'}},proof:async()=>[],species:async()=>flags});
        return reviews.filter(r => r.key===key && r.status==='Live').map(r=>r.kind).sort();
    };
    assert.deepEqual(await check(start-1,[flag]),[]);
    assert.deepEqual(await check(start+2*hour,[]),[]);
    assert.deepEqual(await check(start+2*hour,[{...flag,move:undefined}]),['form']);
    assert.deepEqual(await check(start+2*hour,[flag]),['form','mega']);
});

test('verified raid power before debut refits forecasts without letting event boosts into training', async () => {
    const {records,data} = inputs();
    const key = '780/Mega', slug = 'example-raid-day';
    const specialMove = 'TEMP_EVOLUTION_MEGA_V0780_POKEMON_DRAMPA';
    // Synthetic announcement. The preview has a stale Attack stat and the
    // special has different timing from its parent, to catch input leakage.
    const stats = {baseAttack:278,baseDefense:210,baseStamina:186};
    const special = {movementId:specialMove,power:130,durationMs:3500,energyDelta:-100,
        pokemonType:'POKEMON_TYPE_DRAGON',vfxName:'twister'};
    data[preview].push({...data[roster][0],id:780,name:'Mega Drampa',form:'Mega',released:false,types:['Dragon']});
    data[charged].push({...data[charged][0],id:49,name:'Twister',type:'Dragon',duration:3000});
    records.push({data:{templateId:'V0780_POKEMON_DRAMPA',pokemonSettings:{pokemonId:'DRAMPA',
        tempEvoOverrides:[{tempEvoId:'TEMP_EVOLUTION_MEGA',stats,specialMove,typeOverride1:'POKEMON_TYPE_DRAGON'}]}}},
        {data:{templateId:'V0049_MOVE_TWISTER',moveSettings:{...special,movementId:'TWISTER',durationMs:3000,power:45,energyDelta:-33}}},
        {data:{templateId:'VM_MOVE_'+specialMove,moveSettings:special}});
    const announcement = `<article><h2>Event</h2>
        <p>Saturday, January 9, 2027, from 2:00 p.m. to 5:00 p.m. local time</p>
        <h2>New Mega Level: Super Max</h2><p>Increase Mega Drampa’s Mega Level to Super Max!</p>
        <p>Drampa will now be able to use an additional Charged Attack, Twister+, when it's Mega Evolved.</p>
        <li>Trainer Battles: 55 power</li><li>Raid Battles: 130 power</li>
        <h2>Global Challenge</h2><li>Raid Battles: 260 power</li></article>`;
    async function scan(previous, page = announcement, now = start-hour) {
        const get = async url => url === newsURL ? card(slug,start-48*hour) : page;
        const reviews = await reviewAnnouncements({get,now,records,data,previous,releases:{},
            proof:async()=>[],species:async()=>[]});
        const row = reviews.find(r=>r.key===key);
        return {data,releaseReviews:[row],row};
    }
    // A separate estimate must respond through the site's real loader.
    data[preview].push({...data[roster][0],id:448,name:'Mega Lucario Z',form:'MegaZ',
        stats:{...stats,baseAttack:359},released:false,types:['Fighting']});
    data[charged].push({...data[charged][0],id:247,name:'Focus Blast',type:'Fighting',duration:3500});
    async function powers(snapshot) {
        const {forms} = await model(data,rules,snapshot);
        const owner = forms.get(key);
        assert.ok(!owner.current?.plus);
        return [owner.preview.plus.power,forms.get('448/MegaZ').preview.plus.power];
    }
    const temporary = announcement.replace("when it's Mega Evolved","with this power only during this event");
    assert.ok(!(await scan(undefined,temporary)).row?.powerInputs);
    const before = await scan();
    assert.equal(before.row.status,'Scheduled');
    assert.deepEqual(before.row.powerInputs,{attack:278,durationMs:3000});
    assert.deepEqual(await powers(before),[130,155]);
    const drampa = data[preview].find(p=>p.id===780);
    // The feed may already have assigned the attack before an article
    // is read. That evidence may train but can never undo a release.
    const known = {...drampa,released:true,temp_cm:['Twister+'],super_max_released:true};
    const previous = {[roster]:[known],[preview]:[],[charged]:[]};
    const repeat = await scan({data:previous});
    assert.ok(repeat.row?.powerOnly);
    assert.deepEqual(await powers(repeat),[130,155]);
    const current = structuredClone(previous);
    prepareDebuts(current,previous,repeat.releaseReviews);
    assert.deepEqual(current,previous);
    assert.deepEqual(await powers(await scan(repeat)),[130,155]);
    drampa.fm = [];
    const pending = await scan();
    assert.equal(pending.row.status,'Needs review');
    assert.deepEqual(await powers(pending),[130,155]);
    drampa.fm = ['Hidden Power'];
    stats.baseAttack = 278.5;
    assert.deepEqual(await powers(await scan()),[130,160]);
    stats.baseAttack = 278;
    const wait = await scan(before,announcement,start+hour);
    assert.equal(wait.row.awaitingProof,true);
    assert.deepEqual(wait.row.powerInputs,before.row.powerInputs);
    assert.deepEqual(await powers(await scan(wait,null,start+2*hour)),[130,155]);
    special.power = 260;
    assert.equal((await scan()).row.powerInputs,undefined);
    const bonus = await scan(wait,announcement,start+2*hour);
    assert.equal(bonus.row.status,'Needs review');
    assert.equal(bonus.row.power,130);
    assert.deepEqual(bonus.row.powerInputs,before.row.powerInputs);
    assert.deepEqual(await powers(bonus),[130,155]);
    const outage = await scan(bonus,null,start+3*hour);
    assert.deepEqual(await powers(outage),[130,155]);
    special.power = 130;
    assert.deepEqual(await powers(await scan(before,announcement.replace('Event','Postponed'))),
        await powers({releaseReviews:[]}));
    for (const page of [announcement.replace('130 power','190 power'),announcement.replace('Event','Postponed')])
        assert.equal((await scan(before,page)).row.powerInputs,undefined);
});
