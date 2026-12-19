import test from 'node:test';
import assert from 'node:assert/strict';
import {currentSeasonURL,seasonRaidDays} from './game-season-news.mjs';

const nav = '<a href="/en/seasons" data-testid="navbar-item.link-seasons">Seasons</a>';
const slug = '/en/seasons/example-season';
const roster = [{id:478,form:'Mega',name:'Mega Froslass'},{id:780,form:'Mega',name:'Mega Drampa'}];
const text = '<div>New adventures! Mega Froslass and <b>Mega Drampa</b> will be featured in Raid Day events during Example Season.</div>';

test('resolve only a unique English season path on the official host', async () => {
    const lookup = location => async (url,options) => {
        assert.equal(url,'https://www.pokemongo.com/en/seasons');
        assert.equal(options.redirect,'manual');
        return new Response(null,{status:302, headers:{location}});
    };
    const expected = 'https://www.pokemongo.com' + slug;
    for (const location of [slug,expected]) assert.equal(await currentSeasonURL(nav,lookup(location)),expected);
    assert.equal(await currentSeasonURL('<a href="' + slug + '">Season</a>'),expected);
    for (const location of ['https://example.org' + slug,'//' + slug,slug + '?q=bad','/en/seasons/../../news'])
        await assert.rejects(currentSeasonURL(nav,lookup(location)));
    await assert.rejects(currentSeasonURL('<script>' + nav + '</script>'));
    await assert.rejects(currentSeasonURL('<a href="/en/seasons/a"></a><a href="/en/seasons/b"></a>'));
});

test('season announcements identify exact Mega forms without inferring dates, tiers or release', () => {
    for (const html of [text+text,text.replace('Raid Day','Super Mega Raid Day')]) {
        assert.deepEqual(seasonRaidDays(html,roster),{events:roster.map(p=>({...p,key:p.id+'/'+p.form})),warnings:[]});
    }
});

test('season discovery rejects ordinary raids, hidden markup, ambiguous identities and changed events', () => {
    const ordinary = '<div>Mega Drampa in Mega Raids</div><p>Drampa*</p>';
    for (const hidden of ['<!--'+text+'-->','<script>'+text+'</script>','<template>'+text+'</template>'])
        assert.deepEqual(seasonRaidDays(hidden+ordinary,roster),{events:[],warnings:[]});
    for (const html of [text.replace('will be','may be'),text.replace('will be','will no longer be'),'<p>Two Super Mega Raid Days!</p>']) {
        const result = seasonRaidDays(html,roster);
        assert.equal(result.events.length,0);
        assert(result.warnings.length);
    }
    const result = seasonRaidDays(text,[...roster,{...roster[1],form:'MegaY'}]);
    assert.deepEqual(result.events.map(e=>e.key),['478/Mega']);
    assert(result.warnings.length);
});

test('an official season cannot promote an early roster update or override a prior raid',async () => {
    const {seasonCandidates} = await import('./game-season-raids.mjs');
    const {feeds,model,rules} = await import('./freshness-model.mjs');
    const [main,preview,fast,charged] = feeds;
    const drampa = {...roster[1],raid_tier:8,released:true,types:['Dragon'],fm:['Tap'],cm:['Wave'],
        stats:{baseAttack:240,baseDefense:200,baseStamina:170}};
    const normal = {...drampa,form:'Normal',name:'Drampa',raid_tier:3};
    const move = {type:'Dragon',duration:1500,power:30,damage_window_start:1000,damage_window_end:1200};
    const data = {[main]:[normal,drampa],[preview]:[roster[0],{...drampa}],
        [fast]:[{...move,id:1,name:'Hidden Power',energy_delta:5},{...move,id:2,name:'Tap',energy_delta:8}],
        [charged]:[{...move,id:3,name:'Wave',energy_delta:-50}]};
    const get = async url => url.endsWith('/news') ? '<a href="' + slug + '">Season</a>' : text;
    const scan = (previous,read=get,conflicts=[]) =>
        seasonCandidates(read,previous,data,conflicts,rules['audit-overrides.json'].superMegaRaids);
    const seasonRaids = await scan({data:{[main]:[normal]}});
    assert.deepEqual(seasonRaids.map(e=>e.key),['780/Mega']);
    assert.deepEqual(await scan({data}),[]);
    assert.deepEqual(await scan(undefined),[]);
    const fallback = await model(data);
    assert.equal(fallback.forms.get('780/Mega').current.boss,false);
    assert.equal(fallback.forms.get('780/Mega').preview.boss,true);
    const prior = {data,seasonRaids};
    const conflicts = [];
    assert.deepEqual(await scan(prior,async()=>{throw new Error('offline')},conflicts),seasonRaids);
    assert.equal(conflicts[0].field,'seasonRaid');
    assert.deepEqual(await scan(prior),seasonRaids);
    for (const tier of [4,8]) {
        drampa.raid_tier = tier;
        const app = await model(data,rules,prior);
        const pending = app.forms.get('780/Mega');
        assert.equal(pending.current.boss,false);
        assert.equal(pending.current.level,null);
        assert.equal(pending.preview.boss,true);
        assert.equal(pending.source.released,true);
        assert.equal(app.forms.get('780/Normal').current.level,50);
    }
});

test('fallback carries forward pending new forms and clears the hold after verified handoff',async () => {
    const {readFileSync} = await import('node:fs');
    const vm = await import('node:vm');
    let saved = null;
    const context = vm.createContext({localStorage:{getItem:()=>saved,setItem:(_,v)=>saved=v}});
    vm.runInContext(readFileSync(new URL('../scripts/dataload.js',import.meta.url),'utf8'),context);
    const fallback = () => {
        const rows = [{id:780,form:'Mega',released:true},{id:123,form:'Mega',released:true}];
        context.StageFallbackReleases(rows,[],[]);
        return rows.map(p=>p.released);
    };
    assert.deepEqual(fallback(),[false,true]);
    for (const seasonRaids of [[{key:'123/Mega',priorAttacker:false}],[]]) {
        context.ReadGameSnapshot = async () => ({origin:{seasonRaids}});
        await context.LoadBattleData();
        assert.deepEqual(fallback(),[true,!seasonRaids.length]);
    }
});
