// Run the discovery and confirmation regressions in the scheduled publication gate.
import './game-season-news-check.mjs';
import './super-mega-news-check.mjs';
import './game-super-mega-confirm-check.mjs';
import './game-raid-news-check.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync, gunzipSync} from 'node:zlib';
import {buildGameData, readOfficialPage, pack, unpack, verifyUpdate} from './game-data.mjs';
import {checkPublished, readPublished, warnings} from './freshness-evidence.mjs';
import {releaseEvidence} from './game-releases.mjs';
import {newsURL} from './freshness-news.mjs';
import {digest, gmRepo, repository} from './freshness-inputs.mjs';
import {feeds} from './freshness-model.mjs';

const checked = '2026-12-19T12:00:00Z';
const date = '2026-12-18T00:00:00Z';
const now = Date.parse(checked);
function sample() {
    const rows = (length, fn) => Array.from({length}, (_, i) => fn(i+1));
    const move = id => ({id, name:'Move ' + id, type:'Normal', power:10, duration:1000, energy_delta:5});
    const data = {
        [feeds[0]]:rows(1450, id => ({id, name:'Form ' + id, form:'Normal', released:true})),
        [feeds[1]]:[],
        [feeds[2]]:rows(100, id => id === 1 ? {...move(id), name:'Hidden Power'} : move(id)),
        [feeds[3]]:rows(260, id => ({...move(id+100), energy_delta:-50}))
    };
    return {schema:1, master:{repository:gmRepo, revision:'a'.repeat(40), committedAt:date},
        resources:{repository, revision:'b'.repeat(40), committedAt:date}, data,
        coverage:{normal:950, transformed:65, other:410, moves:330, plus:21, learnsets:0}, conflicts:[]};
}

test('identical inputs produce identical gzip bytes regardless of feed completion order', () => {
    const payload = sample();
    const packet = pack(payload);
    const {digest, ...unpacked} = unpack(packet);
    assert.match(digest, /^[a-f0-9]{64}$/);
    assert.deepEqual(unpacked, payload);
    payload.data = Object.fromEntries(Object.entries(payload.data).reverse());
    assert.deepEqual(pack(payload),packet);
});

test('corrupt, incomplete, misattributed and duplicate packets fail before publication', () => {
    const packet = pack(sample());
    const changed = JSON.parse(gunzipSync(packet));
    changed.data[feeds[2]][1].power++;
    assert.throws(() => unpack(gzipSync(JSON.stringify(changed))), /Invalid battle snapshot/);
    assert.throws(() => unpack(packet.subarray(0,80)));
    for (const change of [
        p => p.master.repository = 'other/repo',
        p => p.resources.revision = 'main',
        p => p.schema++,
        p => p.conflicts = null,
        p => p.seasonRaids = [{id:780,form:'Mega',key:'780/Mega',name:'Mega Drampa',
            slug:'example',priorAttacker:false,status:'announced',sources:['https://example.org/en/seasons/example']}],
        p => delete p.data[feeds[1]],
        p => p.coverage.other = 1,
        p => p.data[feeds[0]][0].released = 'yes',
        p => p.data[feeds[2]][1].duration = 0,
        p => p.data[feeds[3]].push(p.data[feeds[3]][1])
    ]) {
        const p = sample();
        change(p);
        assert.throws(() => pack(p), /Invalid battle snapshot|duplicate/);
    }
});

test('the update guard rejects clock errors, rollbacks, roster loss and shrinking coverage', () => {
    const prior = sample();
    verifyUpdate(sample(),prior,now);
    for (const key of ['master','resources']) for (const bad of ['2026-12-17', '2026-12-21', 'bad']) {
        const next = sample();
        next[key].committedAt = bad;
        assert.throws(() => verifyUpdate(next,prior,now), /source revision/);
    }
    const next = sample();
    next.data[feeds[0]].length -= 40;
    assert.throws(() => verifyUpdate(next,prior,now), /loss of data/);
    for (const key of ['normal','other','transformed','moves','plus']) {
        const incomplete = sample();
        incomplete.coverage[key] *= .95;
        assert.throws(() => verifyUpdate(incomplete,prior,now), /coverage/);
    }
});

test('only a pinned Game Master can be downloaded and a failed first build cannot publish', async () => {
    const prior = sample();
    const options = {
        revision:async () => prior.master,
        get:async url => {
            assert.equal(url, 'https://raw.githubusercontent.com/' + gmRepo + '/' + prior.master.revision + '/GAME_MASTER.json');
            return Buffer.from('[]');
        },
        roster:async () => { throw new Error('Roster unavailable'); }, now
    };
    await assert.rejects(buildGameData(null,options), /Roster unavailable/);
    await assert.rejects(buildGameData(prior,{...options, revision:async () => ({...prior.master,revision:'master'})}),
        /Unexpected Game Master origin/);
    await assert.rejects(buildGameData(prior,{...options,roster:async () => ({data:prior.data,manifest:prior.resources})}),
        /Incomplete Game Master coverage/);
    assert.deepEqual(prior,sample());
});

test('freshness checks use the verified published packet and flag a missing or behind primary', async () => {
    const packet = await readPublished(async (url, headers) => {
        assert.equal(headers,undefined);
        assert.equal(url,'https://raw.githubusercontent.com/contactingryan-debug/dialgadex/leaderboard-data/game-data.json.gz');
        return pack(sample());
    });
    const evidence = {ages:[], errors:[], master:{...packet.master,findings:[]},files:{}};
    checkPublished(evidence, packet, packet.resources, checked);
    assert.equal(evidence.published.digest,packet.digest);
    assert.equal(evidence.published.data,undefined);
    assert.deepEqual(warnings(evidence),[]);
    evidence.master.revision = 'c'.repeat(40);
    evidence.files[feeds[2]] = {committedAt:checked};
    checkPublished(evidence, packet, {...packet.resources,revision:'d'.repeat(40)}, checked);
    assert.match(warnings(evidence).join(' '),/latest Game Master.*newer DialgaDex/);
    checkPublished(evidence, null, packet.resources, checked);
    assert.match(evidence.errors[0],/DialgaDex fallback/);
});

test('the first push can finish publishing while the independent check starts', async () => {
    const delays = [];
    const options = {push:true, wait:ms => delays.push(ms)};
    const packet = await readPublished(async url => {
        assert.ok(url.includes('game-data.json.gz?check='));
        if (!delays.length) throw new Error('First build in progress');
        return pack(sample());
    }, options);
    assert.equal(packet.master.revision, sample().master.revision);
    assert.deepEqual(delays,[30000]);
    assert.equal(await readPublished(async () => Buffer.from('broken'), options), null);
    assert.deepEqual(delays,[30000,30000,60000]);
});

test('a concurrent import can resolve an old conflict without masking persistent conflicts', async () => {
    const old = sample();
    old.conflicts.push({key:'51/NORMAL',field:'stats',reason:'Conflicting Game Master stats or types'});
    const options = {push:true,wait:async () => {}};
    let calls = 0;
    const next = await readPublished(async () => pack(++calls === 1 ? old : sample()),options);
    assert.equal(calls,2);
    assert.deepEqual(next.conflicts,[]);
    assert.deepEqual((await readPublished(async () => pack(old),options)).conflicts,old.conflicts);
});

test('reviewed article changes and separate delay notices override fallback and survive index rotation', async () => {
    const card = slug => '<a href="/news/'+slug+'"><pg-date-format timestamp="'+now+'"></pg-date-format></a>';
    const reviews = [['test-day',/sample day/i,digest('Sample Day opens tomorrow')]];
    const read = async (body,notice,prior) => releaseEvidence(async url => {
        if (url === newsURL) return card('test-day') + card('notice');
        return '<article><p>'+(url.endsWith('/notice') ? notice : body)+'</p></article>';
    },now,prior,reviews);
    const original = 'Sample Day opens tomorrow';
    const matched = await read(original,'An unrelated event is postponed');
    assert.equal(matched['test-day'].status,'matched');
    const held = await read(original,'Sample Day has been postponed',matched);
    assert.equal(held['test-day'].status,'held');
    assert.deepEqual(await read(original,'Other news',held),held);
    assert.equal((await read('Sample Day opens next month',''))['test-day'].status,'held');
    const offline = async () => { throw Error('offline'); };
    assert.equal((await releaseEvidence(offline,now,matched,reviews))['test-day'].status,'unavailable');
    matched['test-day'].status = 'confirmed';
    assert.deepEqual(await releaseEvidence(offline,now,matched,reviews),matched);
});


test('official page checks retry one transient outage or incomplete article and still fail closed', async () => {
    const article = '<article>Event details</article>';
    const url = newsURL + '/example';
    const wait = async () => {};
    for (const first of [null,'<html>Unavailable</html>',article]) {
        let calls = 0;
        const get = async () => {
            if (++calls > 1) return article;
            if (!first) throw new Error('temporary outage');
            return first;
        };
        assert.equal(await readOfficialPage(get,url,wait),article);
        assert.equal(calls,first === article ? 1 : 2);
    }
    let calls = 0;
    await assert.rejects(readOfficialPage(async () => {calls++;throw new Error('offline')},url,wait),/offline/);
    assert.equal(calls,2);
});

test('release reviews reject the original post as proof, unsafe links and scope mismatches', () => {
    const live = {kind:'form', slug:'debut', since:date, key:'1/Normal', name:'Form 1',
        status:'Live', evidence:'Pokémon GO', observedAt:checked, source:newsURL+'/live'};
    const packet = row => pack({...sample(),releaseReviews:[row]});
    assert.deepEqual(unpack(packet(live)).releaseReviews,[live]);
    for (const change of [{observedAt:date},{source:newsURL+'/debut'},{source:'https://example.com'},
        {evidence:'DialgaDex'},{kind:'raid',raidTier:99},{status:'Expected'},{slug:'../bad'},
        {kind:'move',move:'Attack',power:80,evidence:'PvPoke',
            source:'https://github.com/pvpoke/pvpoke/commit/'+'a'.repeat(40)}])
        assert.throws(()=>packet({...live,...change}),/Invalid battle snapshot/);
});

test('PvPoke evidence is scoped to the Mega and its announced Plus attack', () => {
    const live = {kind:'mega', slug:'debut', since:date, key:'362/Mega', name:'Mega Glalie',
        move:'Ice Beam+', baseMove:'Ice Beam', type:'Ice', power:170,
        status:'Live', evidence:'PvPoke', observedAt:checked,
        source:'https://github.com/pvpoke/pvpoke/commit/'+'a'.repeat(40)};
    const packet = change => pack({...sample(),releaseReviews:[{...live,...change}]});
    assert.deepEqual(unpack(packet({})).releaseReviews,[live]);
    const powerInputs = {attack:252,durationMs:3500};
    assert.deepEqual(unpack(packet({powerInputs})).releaseReviews[0].powerInputs,powerInputs);
    for (const change of [{powerInputs:{}},{powerInputs:{...powerInputs,attack:0}},
        {powerInputs:{...powerInputs,durationMs:-1}},{powerInputs,hold:'Cancelled'},
        {kind:'raid',raidTier:8},{key:'362/Normal'},{move:'Ice Beam'},
        {baseMove:'Other'},{type:''},{source:live.source.slice(0,-1)}])
        assert.throws(()=>packet(change),/Invalid battle snapshot/);
});
