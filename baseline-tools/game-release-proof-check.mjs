import test from 'node:test';
import assert from 'node:assert/strict';
import {corroborate} from './game-release-proof.mjs';
import {repository} from './freshness-inputs.mjs';
import {feeds} from './freshness-model.mjs';

const since = '2027-01-09T00:00:00Z', now = Date.parse('2027-01-10T00:00:00Z');
const committedAt = '2027-01-09T06:00:00Z', published = '2027-01-09T04:00:00Z';
const resources = {repository, revision:'a'.repeat(40), committedAt};
const form = {kind:'form', key:'478/Mega', name:'Mega Froslass', since, slug:'debut'};
const raid = {...form, kind:'raid', raidTier:8};
const mega = {...form, kind:'mega', move:'Weather Ball+'};
const move = {...form, kind:'move', key:'936/Normal', name:'Armarouge', move:'Armor Cannon'};
const all = [form, raid, mega, move];
const released = {id:478, form:'Mega', name:form.name, released:true, raid_tier:8, temp_cm:[mega.move]};
const other = {id:936, form:'Normal', name:move.name, released:true, elite_cm:[move.move]};
const page = line => ({slug:'live',published,html:'<article><p>' + line + '</p></article>'});

test('a separate official confirmation proves only the exact fact', async () => {
    for (const [i, line] of ['Mega Froslass is now available in Pokémon GO!',
        'Mega Froslass is now appearing in Super Mega Raids.',
        'Mega Froslass can now use the additional Charged Attack Weather Ball+!',
        'Armarouge can now learn the Charged Attack Armor Cannon.'].entries()) {
        const result = await corroborate({candidates:all, pages:[page(line)], now});
        assert.deepEqual(result,all.map((_,j) => i !== j ? null :
            {evidence:'Pokémon GO',observedAt:'2027-01-09T04:00:00.000Z',source:'https://www.pokemongo.com/en/news/live'}));
    }
});

test('future, delayed, unrelated, boosted, repeated and wrong-form claims are not proof', async () => {
    const live = 'Mega Froslass is now available in Pokémon GO!';
    for (const post of [page('Mega Froslass will be available in Pokémon GO!'),
        page('Froslass is now available in Pokémon GO!'), page('Event postponed.</p><p>' + live),
        page('Temporary boost.</p><p>' + live),page('<script>' + live + '</script>'),
        {...page(live),slug:'debut'}, {...page(live),slug:'../../redirect'}, {...page(live),published:since},
        {...page(live),published:'2027-01-11T00:00:00Z'}]) {
        assert.deepEqual(await corroborate({candidates:all, pages:[post],now}), [null,null,null,null]);
    }
    assert.deepEqual(await corroborate({candidates:[{...form,key:'773/Fire',name:'Silvally'}],
        pages:[page('Silvally is now available in Pokémon GO!')],now}),[null]);
});

function fixture(before, after = [released,other], latest = committedAt) {
    const requests = [];
    const get = async (url,headers) => {
        const endpoint = new URL(url);
        requests.push({endpoint,headers});
        if (endpoint.hostname !== 'api.github.com') return JSON.stringify(before);
        const old = endpoint.searchParams.has('until');
        return JSON.stringify([{sha:(old ? 'c' : 'b').repeat(40),
            commit:{committer:{date:old ? '2027-01-08T23:59:59Z' : latest}}}]);
    };
    const run = (overrides = {}) => corroborate({candidates:all,now,token:'mock',resources,
        data:{[feeds[0]]:after,[feeds[1]]:[released,other]},get,...overrides});
    return {requests,run};
}

test('main roster transitions are pinned, shared by date and authenticated only on the GitHub API', async () => {
    const {requests,run} = fixture([{...released,released:false},{...other,elite_cm:[]}]);
    assert.deepEqual(await run(),all.map(() => ({evidence:'DialgaDex',observedAt:'2027-01-09T06:00:00.000Z',
        source:'https://github.com/' + repository + '/blob/' + 'b'.repeat(40) + '/' + feeds[0]})));
    assert.equal(requests.length,3);
    for (const {endpoint,headers} of requests.slice(0,2)) {
        assert.equal(endpoint.origin + endpoint.pathname,'https://api.github.com/repos/' + repository + '/commits');
        assert.equal(endpoint.searchParams.get('path'),feeds[0]);
        assert.equal(endpoint.searchParams.get('sha'),resources.revision);
        assert.deepEqual(headers,{Authorization:'Bearer mock'});
    }
    assert.equal(requests[1].endpoint.searchParams.get('until'),'2027-01-08T23:59:59.000Z');
    assert.equal(requests[2].endpoint.href,'https://raw.githubusercontent.com/' + repository + '/' + 'c'.repeat(40) + '/' + feeds[0]);
    assert.equal(requests[2].headers,undefined);
});

test('an unrelated update or earlier assignment does not grant a release', async () => {
    for (const before of [[released,other],[released,released],[other],[],null]) {
        assert.deepEqual(await fixture(before).run(),[null,null,null,null]);
    }
    const result = await fixture([{...released,raid_tier:4},other]).run();
    assert.deepEqual(result.map(Boolean),[false,true,false,false]);
    const wrongKind = await fixture([other],[{...other,elite_cm:[],fm:[move.move]}]).run({
        candidates:[{...move,field:'elite_cm'}],pages:[page('Armarouge can now learn the Fast Attack Armor Cannon.')]
    });
    assert.deepEqual(wrongKind,[null]);
    const old = fixture([{...released,released:false}],undefined,'2027-01-08T23:00:00Z');
    assert.deepEqual(await old.run(),[null,null,null,null]);
    assert.equal(old.requests.length,1);
});

test('unavailable, invalid, premature, or preview-only sources fail closed', async () => {
    const {requests,run} = fixture([released,other]);
    for (const overrides of [{resources:null}, {resources:{...resources,repository:'other/repo'}},
        {resources:{...resources,revision:'main'}}, {now:Date.parse(since)-1},
        {get:async () => {throw Error('offline');}},
        {data:{[feeds[0]]:[{...released,released:false},{...other,elite_cm:[]}],[feeds[1]]:[released,other]}}]) {
        assert.deepEqual(await run(overrides),[null,null,null,null]);
    }
    assert.equal(requests.length,0);
});
