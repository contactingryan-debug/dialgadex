import test from 'node:test';
import assert from 'node:assert/strict';
import {liveSource} from './game-live-source.mjs';

const debut = {kind:'form', key:'478/Mega', name:'Mega Froslass', since:'2027-01-09T00:00:00Z'};
const now = Date.parse('2027-01-10T12:00:00Z');
const mega = {dex:478, speciesName:'Froslass (Mega)', speciesId:'froslass_mega', released:true};
const base = {dex:478, speciesName:'Froslass', speciesId:'froslass', released:true};
const before = {...mega, released:false};

function fixture(...rosters) {
    const calls = [];
    const commits = rosters.map((_,i) => ({sha:'abcdef'[i].repeat(40),
        commit:{committer:{date:new Date(now - 86400000*i).toISOString()}}}));
    const get = async (url, headers) => {
        calls.push({url, headers});
        return JSON.stringify(calls.length === 1 ? commits : rosters[calls.length-2]);
    };
    const run = (candidates = [debut]) => liveSource({now, get, candidates, token:'mock'});
    return {calls, run};
}

test('a reviewed Mega added after debut has a pinned, independent form report', async () => {
    const {calls,run} = fixture([mega],[mega],[base]);
    assert.deepEqual(await run(),[{key:debut.key, since:'2027-01-09T12:00:00.000Z',
        source:'https://github.com/pvpoke/pvpoke/commit/'+'b'.repeat(40)}]);
    assert.equal(calls.length,4);
    assert.equal(new URL(calls[0].url).hostname,'api.github.com');
    assert.deepEqual(calls[0].headers,{Authorization:'Bearer mock'});
    assert.ok(calls.slice(1).every(c=>!c.headers && c.url.startsWith('https://raw.githubusercontent.com/pvpoke/pvpoke/')));
});

test('no queries for future, ambiguous, unreviewed or move candidates', async () => {
    const {calls,run} = fixture([mega],[before]);
    assert.deepEqual(await run([{...debut,since:'2028-01-01'}, {...debut,kind:'move'},
        {...debut,name:'Froslass'}, {...debut,key:'773/Normal',name:'Silvally'}]),[]);
    assert.equal(calls.length,0);
});

test('stale rankings, inconsistent identities, rollbacks and missing data stay unconfirmed', async () => {
    for (const rosters of [[[mega],[mega],[mega],[before]], [[mega,mega],[before]],
        [[{...mega,dex:477}],[before]], [[mega],[]], [[before],[mega],[before]],
        [[{...mega,released:'true'}],[before]], [[mega],[{...before,speciesId:'froslass'}]]])
        assert.deepEqual(await fixture(...rosters).run(),[]);
    assert.deepEqual(await liveSource({now,candidates:[debut],get:async()=>{throw Error('offline');}}),[]);
});

test('a typed form transition corroborates only the exact form', async () => {
    const fire = {dex:773,speciesName:'Silvally (Fire)',speciesId:'silvally_fire',released:true};
    const reports = await fixture([fire],[{...fire,released:false}]).run(
        ['Fire','Water'].map(type=>({...debut,name:'Silvally',key:'773/'+type})));
    assert.deepEqual(reports.map(r=>r.key),['773/Fire']);
});

test('a simple Normal species requires one exact record on both sides of a release transition', async () => {
    const candidate = {...debut,key:'771/Normal',name:'Pyukumuku'};
    const row = {dex:771,speciesName:'Pyukumuku',speciesId:'pyukumuku',released:true};
    const prior = {...row,released:false};
    const variant = {...row,speciesName:'Pyukumuku (Shadow)',speciesId:'pyukumuku_shadow'};
    assert.deepEqual((await fixture([row],[prior]).run([candidate])).map(r=>r.key),['771/Normal']);
    for (const rosters of [[[row],[]], [[row,variant],[prior]], [[row],[prior,variant]],
        [[{...row,dex:770}],[prior]], [[row],[{...prior,speciesId:'pyukumuku_solo'}]],
        [[{...row,speciesName:'Pyukumuku (Solo)'}],[prior]]])
        assert.deepEqual(await fixture(...rosters).run([candidate]),[]);
    const {calls,run} = fixture([row],[prior]);
    assert.deepEqual(await run([{...candidate,key:'771/Solo'}, {...candidate,key:'0771/Normal'},
        {...candidate,name:'Pyukumuku (Solo)'}, {...candidate,name:'PYUKUMUKU'},
        {...candidate,key:'746/Normal',name:'Wishiwashi'}]),[]);
    assert.equal(calls.length,0);
});
