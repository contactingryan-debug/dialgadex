// Replay a candidate in isolated browser contexts. No fixture is served to real users.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {gzipSync, gunzipSync} from 'node:zlib';
import {chromium} from 'playwright';

const {FORK_URL, GAME_DATA_FILE, CHROME_CHANNEL} = process.env;
if (!FORK_URL || !GAME_DATA_FILE) throw new Error('FORK_URL and GAME_DATA_FILE are required.');
const start = new URL('?audit&q=36', FORK_URL);
const primary = 'https://raw.githubusercontent.com/contactingryan-debug/dialgadex/leaderboard-data/game-data.json.gz';
const feeds = ['pogo_pkm.min.json', 'pogo_pkm_manual_announced.json', 'pogo_fm.json', 'pogo_cm.json'];
const revision = 'b9614b928c2e4f0942fc1932c840595ace151109';
const backup = 'https://raw.githubusercontent.com/mgrann03/pokemon-resources/' + revision + '/';
const cdn = 'https://cdn.jsdelivr.net/gh/mgrann03/pokemon-resources@' + revision + '/';
const headers = {'Access-Control-Allow-Origin':'*'};
const candidate = readFileSync(GAME_DATA_FILE);
const {digest, ...payload} = JSON.parse(gunzipSync(candidate));
const checksum = content => createHash('sha256').update(JSON.stringify(content)).digest('hex');
assert.equal(digest, checksum(payload), 'Invalid candidate checksum');
const pack = body => gzipSync(JSON.stringify({...body, digest:checksum(body)}));
const ordinary = data => data['pogo_cm.json'].find(m => m.name === 'Moonblast');

// Different ordinary powers prove which data reached the calculator. Both paths
// must strip temporary power and keep an announced form out of released raids.
function fixture(power) {
    const data = structuredClone(payload.data);
    ordinary(data).power = power;
    data['pogo_cm.json'].find(m => m.name === 'Moonblast+').power = 192;
    const form = p => p.id === 248 && p.form === 'Mega';
    const boss = data['pogo_pkm.min.json'].find(form);
    boss.released = false;
    boss.raid_tier = 0; // Only the announced patch can make this a preview boss.
    const announced = data['pogo_pkm_manual_announced.json'].filter(p => !form(p));
    announced.push({...boss, released:true, raid_released:true, raid_tier:4});
    data['pogo_pkm_manual_announced.json'] = announced;
    return data;
}
const changed = {...payload, data:fixture(119)};
// A simulated later raid supersedes Slowbro's regular profile only in this
// verified snapshot. The underlying roster and the fallback stay unchanged.
const raid = {id:80,form:'Mega',name:'Mega Slowbro',key:'80/Mega',tier:8,status:'confirmed',
    since:'2026-01-01T00:00:00Z',priorRaid:true,slug:'test-raid',
    sources:['https://www.pokemongo.com/en/news/test-raid']};
const promoted = {...changed, data:fixture(119),superMegaRaids:[raid]};
promoted.data[feeds[0]].find(p=>p.id===80&&p.form==='Mega').raid_tier = 8;
// This assignment uses an existing move on a new owner. Only Unreleased may show it.
const waiting = {...changed,releaseReviews:[...(changed.releaseReviews || []), {
    slug:'test-attack', key:'25/Normal', name:'Pikachu', kind:'move', status:'Needs review',
    move:'Moonblast', power:119, field:'elite_cm', since:raid.since, awaitingProof:true
}]};
const fallback = fixture(121);
// Replay an older backup that has never seen any of the staged definitions.
for (const file of feeds.slice(2)) fallback[file] = fallback[file].filter(move => !move._unreleased);
fallback[feeds[0]].find(p => p.id === 51 && p.form === 'Normal').stats.baseDefense = 134;
// The pinned roster predates Glalie's Super Max unlock.
const backupGlalie = fallback[feeds[0]].find(p => p.id === 362 && p.form === 'Mega');
delete backupGlalie.super_max_released;
delete backupGlalie.temp_cm;
fallback[feeds[3]] = fallback[feeds[3]].filter(m => m.name !== 'Ice Beam+');
const cases = [
    ['verified candidate', candidate, 'master', ordinary(payload.data).power],
    ['temporary outage', candidate, 'master', ordinary(payload.data).power],
    ['confirmed raid', pack(promoted), 'master', 119],
    ['invalid raid source', pack({...promoted,superMegaRaids:[{...raid,sources:['https://example.com/']}]}), 'fallback', 121],
    ['unsubstantiated release', pack({...changed,releaseReviews:[{key:'80/Mega',name:'Mega Slowbro',kind:'form',
        status:'Live',since:raid.since,slug:raid.slug}]}), 'fallback', 121],
    ['changed primary', pack(changed), 'master', 119],
    ['pending move on one form', pack(waiting), 'master', 119],
    ['missing primary', null, 'fallback', 121],
    ['GitHub offline', null, 'fallback', 121],
    ['truncated gzip', candidate.subarray(0, 128), 'fallback', 121],
    ['bad digest', gzipSync(JSON.stringify({...changed, digest})), 'fallback', 121],
    ['unexpected repository', pack({...changed, master:{...payload.master, repository:'other/repository'}}), 'fallback', 121],
    ['invalid provenance', pack({...changed, conflicts:null}), 'fallback', 121],
    ['partial coverage', pack({...changed, coverage:{...changed.coverage, normal:1}}), 'fallback', 121],
    ['incomplete data', pack({...changed, data:{...changed.data, 'pogo_fm.json':[]}}), 'fallback', 121],
    ['timeout', null, 'fallback', 121]
];

const browser = await chromium.launch({channel:CHROME_CHANNEL || undefined, chromiumSandbox:true});
try {
    for (const [name, body, kind, power] of cases) {
        const page = await browser.newPage({locale:'en-US', viewport:{width:360,height:780}, serviceWorkers:'block'});
        const errors = [], requests = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.route('**/*', route => {
            const url = new URL(route.request().url());
            if (url.origin + url.pathname === primary) {
                requests.push('master');
                if (name === 'temporary outage') return route.fulfill({headers,status:503,body:''});
                if (name === 'timeout') return; // Hold until the loader gives up.
                if (name === 'GitHub offline') return route.abort();
                return route.fulfill({headers, status:body ? 200 : 404, body:body || ''});
            }
            if (url.host === 'api.github.com' && url.pathname.endsWith('/game-data.json.gz')) {
                if (name !== 'temporary outage') return route.abort();
                requests.push('mirror');
                return route.fulfill({headers, body:candidate});
            }
            const file = url.pathname.split('/').at(-1);
            if (feeds.includes(file)) {
                requests.push(url.origin + url.pathname);
                if (name === 'GitHub offline' && url.origin + url.pathname === backup + file) return route.abort();
                return route.fulfill({headers, json:fallback[file]});
            }
            if (url.origin === start.origin) return route.continue();
            return route.abort(); // No external assets or API calls are needed.
        });
        await page.goto(start.href, {waitUntil:'domcontentloaded'});
        const status = page.locator('#audit-source');
        await status.waitFor({state:'visible', timeout:15000});
        const label = await status.innerText();
        if (kind === 'master') {
            assert.match(label, /Game Master/i, name);
            assert.ok(label.includes(payload.master.revision.slice(0, 7)), name);
            assert.ok(label.includes(payload.master.committedAt.slice(0, 10)), name);
        } else assert.match(label, /DialgaDex fallback/i, name);
        assert.equal(requests[0], 'master', name);
        const expected = kind === 'master' ? [] : feeds.map(file => backup + file);
        if (name === 'temporary outage') expected.push('mirror');
        if (name === 'GitHub offline') expected.push(...feeds.map(file => cdn + file));
        assert.deepEqual(requests.slice(1).sort(), expected.sort(), name);
        if (name === 'verified candidate') {
            const pending = await page.evaluate(() => {
                const context = BuildPokemonAuditContext();
                return (jb_data_origin.seasonRaids || []).map(event => {
                    const info = GetPokemonAuditInfo(event.id,event.form,context);
                    return [event.key,info?.evidence,info?.currentRaidReleased];
                });
            });
            assert.deepEqual(pending,(payload.seasonRaids || []).map(e => [e.key,'announced',false]));
        }
        if (name === 'verified candidate' || name === 'missing primary') {
            const glalie = await page.evaluate(() => {
                const owner = p => p.id === 362 && p.form === 'Mega';
                const p = GetCalculationPokemon(false).find(owner);
                const special = FindChargedMove('Ice Beam+');
                const profile = GetCatchXLBoostProfile(p);
                const tier = GetRaidBosses().find(owner).raid_tier;
                const levels = [1,2,3,4].map(level => {
                    settings_supermega_level = level;
                    return [GetAttackerLevel(p,50,false),GetAttackerLevel(p,50,true),Math.round(ProcessPower(special))];
                });
                return {tier, xl:profile.types, unlocked:HasSuperMaxUnlocked(p), levels,
                    move:[special.power,special.duration,special.energy_delta],
                    worker:GetRaidLeaderboardSnapshot(true).pokemon.find(owner).temp_cm,
                    status:[false,true].map(f => GetPlusMoveProjectionInfo(GetCalculationPokemon(f).find(owner),f).status)};
            });
            const raid = kind === 'master' && payload.superMegaRaids?.find(r => r.key === '362/Mega' && r.status === 'confirmed');
            assert.deepEqual(glalie, {tier:raid?.tier || 4,xl:['Ice'],unlocked:true,
                levels:[[50,50,170],[50,50,187],[50,50,204],[52,52,221]],
                move:[170,3500,-100],worker:['Ice Beam+'],status:['source','source']}, name);
        }
        if (name === 'pending move on one form') {
            assert.deepEqual(await page.evaluate(() => {
                const knows = future => GetCalculationPokemon(future).find(p =>
                    p.id === 25 && p.form === 'Normal').elite_cm?.includes('Moonblast') === true;
                const result = [knows(false)];
                SetIncludeUnreleased(true);
                result.push(knows(true),knows(false));
                SetIncludeUnreleased(false);
                return [...result,knows(false)];
            }),[false,true,false,false]);
        }
        if (name === 'confirmed raid') {
            const tiers = await page.evaluate(() => {
                const slowbro = p => p.id === 80 && p.form === 'Mega';
                return [GetRaidBosses().find(slowbro).raid_tier,
                    GetRaidLeaderboardSnapshot().pokemon.find(slowbro).raid_tier,
                    GetPokemonAuditInfo(80,'Mega',BuildPokemonAuditContext()).evidence];
            });
            assert.deepEqual(tiers,[8,8,'verified']);
        }
        const result = await page.evaluate(stagedIds => {
            const form = p => p.id === 248 && p.form === 'Mega';
            const eligible = future => IsPokemonCalculationEligible(GetCalculationPokemon(future).find(form), future);
            const boss = future => GetRaidBosses(null, null, future).some(form);
            const plus = FindChargedMove('Moonblast+');
            const snapshot = GetRaidLeaderboardSnapshot();
            const raw = jb_source_cm.find(m => m.name === 'Moonblast+');
            // A future candidate can legitimately promote some or all of these moves.
            const expected = BattleReleasePlan().moves.filter(m => !stagedIds || stagedIds.includes(m.id));
            const names = new Set(expected.map(m => m.name));
            const owners = roster => roster.filter(p => [773,936,937].includes(p.id))
                .flatMap(p => GetPokemonMoves(p).flat().filter(n => names.has(n)).map(n => PokemonDataKey(p) + ':' + n)).sort();
            const inspect = board => ({
                table:jb_cm.filter(m => names.has(m.name)).map(m => m.name).sort(),
                worker:board.chargedMoves.filter(m => names.has(m.name)).map(m => m.name).sort(),
                assignments:owners(board.pokemon), current:owners(GetCalculationPokemon(false))
            });
            const before = inspect(snapshot);
            SetIncludeUnreleased(true);
            const preview = [eligible(true), boss(true), eligible(false), boss(false)];
            const during = inspect(GetRaidLeaderboardSnapshot());
            SetIncludeUnreleased(false);
            return {
                expected:expected.map(m => m.previewFor + ':' + m.name).sort(), names:[...names].sort(),
                before, during, after:inspect(GetRaidLeaderboardSnapshot()),
                kind:jb_data_origin.kind, power:FindChargedMove('Moonblast').power,
                raw:raw.power, base:plus.power, effective:Math.round(ProcessPower(plus)),
                worker:snapshot.chargedMoves.find(m => m.name === 'Moonblast+').power,
                dugtrio:snapshot.pokemon.find(p => p.id === 51 && p.form === 'Normal').stats.baseDefense,
                preview, current:[eligible(false), boss(false)],
                overflow:document.documentElement.scrollWidth > innerWidth + 1
            };
        }, kind === 'master' ? payload.data[feeds[3]].filter(m => m._unreleased).map(m => m.id) : null);
        if (kind === 'fallback') assert.equal(result.names.length, 20, name);
        assert.deepEqual(result.before, {table:[], worker:[], assignments:[], current:[]}, name);
        assert.deepEqual(result.during, {table:result.names, worker:result.names, assignments:result.expected, current:[]}, name);
        assert.deepEqual(result.after, result.before, name);
        assert.equal(result.kind, kind, name);
        assert.equal(result.power, power, name);
        assert.equal(result.overflow, false, name);
        assert.equal(result.worker, result.base, name);
        if (kind === 'fallback') assert.equal(result.dugtrio, 136, name);
        assert.equal(result.base, Math.min(result.raw,160), name);
        if (body !== candidate) {
            assert.equal(result.raw, 192, name);
            assert.equal(result.base, 160, name);
            assert.equal(result.effective, 208, name);
            assert.deepEqual(result.preview, [true,true,false,false], name);
            assert.deepEqual(result.current, [false,false], name);
        }
        assert.deepEqual(errors, [], name);
        await page.close();
        console.log('Game data check passed:', name);
    }
} finally {
    await browser.close();
}
