import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const inputs = JSON.parse(read('./fixtures/audit-inputs.json'));
const manifest = JSON.parse(read('../data/audit-overrides.json'));
const strings = JSON.parse(read('../locales/en.json'));

function fixture({future = false, preview = true} = {}) {
    const context = vm.createContext({performance, setTimeout, structuredClone, URL, URLSearchParams,
        location: {href:'https://example.test/dialgadex/?audit'},
        FormatTranslation(key, params = {}) {
            let value = key.split('.').reduce((obj, key) => obj?.[key], strings) || key;
            for (const [key, replacement] of Object.entries(params)) value = value.replaceAll('{'+key+'}', replacement);
            return value;
        }});
    for (const name of ['dataload','settings','pokemon_enums','data-rules','pokemon_utils','raid-points','data-audit','boss-list'])
        vm.runInContext(read('../scripts/'+name+'.js'), context);
    context.inputs = structuredClone(inputs);
    context.manifest = structuredClone(manifest);
    vm.runInContext(`
        jb_source_pkm = structuredClone(inputs.pokemon);
        jb_pkm = ApplyPokemonAuditOverrides(structuredClone(inputs.pokemon), manifest);
        jb_spec = structuredClone(inputs.announced);
        jb_audit_manifest = manifest;
        jb_fm = inputs.fastMoves; jb_cm = inputs.chargedMoves; jb_max_id = 998;
        settings_speculative = ${preview}; settings_include_unreleased = ${future};
        GetIncludeUnreleased = () => settings_include_unreleased;
        currentLocale = 'en';
        if (settings_speculative) PatchSpeculative(true);
    `,context);
    const evaluate = expression => vm.runInContext(expression,context);
    const json = expression => JSON.parse(evaluate('JSON.stringify('+expression+')'));
    return {evaluate,json};
}

test('documented corrections preserve raw flags and remain reversible with preview toggles', () => {
    const {evaluate,json} = fixture();
    assert.equal(json('jb_source_pkm.find(p=>p.id===150&&p.form==="A").raid_tier ?? null'), null);
    assert.equal(json('GetCalculationPokemon(false).find(p=>p.id===150&&p.form==="A").raid_tier'), 5);
    for (const form of ['Meteor','Green']) {
        assert.equal(json(`jb_source_pkm.find(p=>p.id===774&&p.form==="${form}").released`),false);
        assert.equal(json(`GetCalculationPokemon(false).find(p=>p.id===774&&p.form==="${form}").released`),true);
    }
    const current = json('GetCalculationPokemon(false)');
    evaluate('PatchSpeculative(false);settings_speculative=false;PatchSpeculative(true);settings_speculative=true');
    assert.deepEqual(json('GetCalculationPokemon(false)'),current);
});

test('Solgaleo and Lunala retain sourced five-star corrections in both pools and through preview toggles', () => {
    const {evaluate,json} = fixture();
    evaluate(`for (const id of [791,792]) {
        const raw={...structuredClone(jb_source_pkm.find(p=>p.id===150&&p.form==='Normal')),
            id,name:id===791?'Solgaleo':'Lunala',form:'Normal',released:true,shadow:false,
            types:['Psychic',id===791?'Steel':'Ghost']};
        delete raw.raid_tier;
        jb_source_pkm.push(raw);
        jb_pkm.push(ApplyPokemonAuditOverrides([structuredClone(raw)],manifest)[0]);
    }`);
    for (const future of [false,true]) for (const id of [791,792]) {
        const boss=json(`GetRaidBosses(null,null,${future}).find(p=>p.id===${id})`);
        assert.equal(boss.raid_tier,5);
        assert.equal(boss.released,true);
        assert.equal(json(`GetRaidStats(GetRaidBosses(null,null,${future}).find(p=>p.id===${id})).hp`),15000);
    }
    for (const id of [791,792]) {
        const info=json(`GetPokemonAuditInfo(${id},'Normal',BuildPokemonAuditContext())`);
        assert.equal(info.bossIncluded,true);
        assert.equal(info.evidence,'verified');
        assert.equal(info.weight,1);
        assert.equal(info.source.raid_tier,undefined);
        assert(info.corrections.some(rule=>rule.sources.includes('https://pokemongo.com/news/road-of-legends-2026')));
    }
    evaluate('PatchSpeculative(false);settings_speculative=false;PatchSpeculative(true);settings_speculative=true');
    for (const id of [791,792]) {
        assert.equal(json(`GetCalculationPokemon(false).find(p=>p.id===${id}).raid_tier`),5);
        assert.equal(json(`jb_source_pkm.find(p=>p.id===${id}).raid_tier ?? null`),null);
    }
    evaluate('jb_pkm.find(p=>p.id===791).raid_tier=6;ApplyPokemonAuditOverrides(jb_pkm,manifest)');
    assert.equal(json('jb_pkm.find(p=>p.id===791).raid_tier'),6,'Do not override an explicit upstream raid profile.');
});

test('placeholder moves are excluded as attackers and bosses even with unreleased enabled', async () => {
    const {evaluate,json} = fixture({future:true});
    const attackers = JSON.parse(await evaluate(`(async()=>{
        const keys=[];await SearchAll({...GetDefaultSearchParams(),unreleased:true},p=>keys.push(PokemonDataKey(p)));
        return JSON.stringify(keys);
    })()`));
    assert(!attackers.includes('800/Ultra'));
    assert(!attackers.includes('801/Normal'));
    assert(!attackers.includes('801/Mega'));
    assert(!json('GetRaidBosses(null,null,true).some(p=>p.id===800&&p.form==="Ultra")'));
    assert(attackers.includes('718/Mega') && attackers.includes('998/Mega'));
});

test('genuine Splash learnsets remain usable while Minior core raid restrictions are respected', async () => {
    const {evaluate,json} = fixture({future:true});
    assert.equal(json('GetPokemonDataQuality(jb_pkm.find(p=>p.id===129)).usable'),true);
    assert.equal(json('GetPokemonDataQuality(jb_pkm.find(p=>p.id===774&&p.form==="Green")).usable'),true);
    assert.equal(json('IsPokemonCalculationEligible(jb_pkm.find(p=>p.id===774&&p.form==="Green"),true)'),false);
    const keys=JSON.parse(await evaluate(`(async()=>{const keys=[];await SearchAll({...GetDefaultSearchParams(),unreleased:true},p=>keys.push(PokemonDataKey(p)));return JSON.stringify(keys)})()`));
    assert(keys.includes('129/Normal') && keys.includes('774/Meteor'));
    assert(!keys.includes('774/Green') && !keys.includes('774/Red'));
});

test('a preview release flag cannot make a new placeholder learnset usable', () => {
    const {evaluate,json}=fixture({future:true,preview:false});
    evaluate('jb_spec.find(p=>p.id===801).released=true;PatchSpeculative(true);settings_speculative=true');
    assert.equal(json('GetPokemonDataQuality(jb_pkm.find(p=>p.id===801&&p.form==="Mega")).code'),'placeholder-moves');
    assert.equal(json('GetPokemonAuditInfo(801,"Mega",BuildPokemonAuditContext()).attackerIncluded'),false);
});

test('a released alternate form is not blocked by an unreleased base form', async () => {
    const {evaluate}=fixture({preview:false});
    evaluate('jb_pkm.find(p=>p.id===800&&p.form==="Normal").released=false');
    const keys=JSON.parse(await evaluate(`(async()=>{const keys=[];await SearchAll({...GetDefaultSearchParams(),unreleased:false},p=>keys.push(PokemonDataKey(p)));return JSON.stringify(keys)})()`));
    assert(keys.includes('800/Dawn_wings') && !keys.includes('800/Normal'));
});

test('Eternamax is inspectable but never a usable ordinary raid form, while regular Eternatus remains eligible', async () => {
    const {evaluate,json}=fixture({future:true});
    assert.equal(json('GetPokemonDataQuality(jb_pkm.find(p=>p.id===890&&p.form==="Eternamax")).usable'),true);
    for(const future of [false,true]) {
        const keys=JSON.parse(await evaluate(`(async()=>{const keys=[];
            await SearchAll({...GetDefaultSearchParams(),unreleased:${future},mega:false},p=>keys.push(PokemonDataKey(p)));
            return JSON.stringify(keys)})()`));
        assert(keys.includes('890/Normal'));assert(!keys.includes('890/Eternamax'));
    }
    const info=json('GetPokemonAuditInfo(890,"Eternamax",BuildPokemonAuditContext())');
    assert.equal(info.supported,true);assert.equal(info.attackerIncluded,false);
    assert.equal(info.leaderboardIncluded,false);assert.equal(info.bossIncluded,false);
    assert(info.reasons.includes('max-battle-only'));
    assert.equal(json('jb_source_pkm.find(p=>p.id===890&&p.form==="Eternamax")._raidRestriction ?? null'),null);
    const copy=evaluate('PokemonAuditCopyText(GetPokemonAuditInfo(890,"Eternamax",BuildPokemonAuditContext()),BuildPokemonAuditContext())');
    assert.match(copy,/Max Battle boss only/);assert.match(copy,/https:\/\/pokemongo.com\/gofestmaxfinale/);
    // Even an erroneous future release flag/raid tag must not make a Max boss a raid form.
    evaluate('Object.assign(jb_pkm.find(p=>p.id===890&&p.form==="Eternamax"),{released:true,raid_tier:5})');
    assert.equal(json('IsPokemonCalculationEligible(jb_pkm.find(p=>p.id===890&&p.form==="Eternamax"),true)'),false);
    assert(!json('GetRaidBosses(null,null,true).some(p=>p.id===890&&p.form==="Eternamax")'));
    evaluate('PatchSpeculative(false);settings_speculative=false;PatchSpeculative(true);settings_speculative=true');
    assert.equal(json('GetPokemonAuditInfo(890,"Normal",BuildPokemonAuditContext()).attackerIncluded'),true);
    assert.equal(json('GetPokemonAuditInfo(890,"Eternamax",BuildPokemonAuditContext()).attackerIncluded'),false);
});

test('audit details distinguish projections, stored stats, hypothetical stats, and selected weights', () => {
    const {evaluate,json}=fixture({future:true});
    evaluate('auditContext=BuildPokemonAuditContext()');
    const ultra=json('GetPokemonAuditInfo(800,"Ultra",auditContext)');
    assert.equal(ultra.quality.code,'placeholder-moves');
    assert.equal(ultra.bossIncluded,false);
    assert.deepEqual(ultra.display.stats,manifest.statReviews.find(r=>r.id===800).expected);
    const copied=evaluate('PokemonAuditCopyText(GetPokemonAuditInfo(800,"Ultra",auditContext),auditContext)');
    assert.match(copied,/337 \/ 196 \/ 200/);
    assert.match(copied,/Separate hypothetical forecast: 359 \/ 209 \/ 213/);
    assert.match(copied,/Placeholder moves/);
    assert.match(copied,/https:\/\/example.test\/dialgadex\/\?p=800&f=Ultra/);
    for (const id of [718,998]) {
        const info=json(`GetPokemonAuditInfo(${id},"Mega",auditContext)`);
        assert.equal(info.projectedStats,true);
        assert.equal(info.statsChanged,false);
        assert.equal(info.weight,1);
    }
    const armored=json('GetPokemonAuditInfo(150,"A",auditContext)');
    assert.equal(armored.evidence,'verified');
    assert.equal(armored.weight,1);
    assert.equal(json('GetPokemonAuditInfo(150,"Normal",auditContext).weight'),1);
});

test('preview-only records remain inspectable while excluded from the current calculation pool', () => {
    const {evaluate,json}=fixture();
    evaluate('auditContext=BuildPokemonAuditContext()');
    const info=json('GetPokemonAuditInfo(998,"Mega",auditContext)');
    assert.equal(info.currentReleased,false);
    assert.equal(info.weight,0);
    assert.equal(info.attackerIncluded,false);
    assert(info.reasons.includes('preview-only'));
});

test('confirmed announced-feed releases retain provenance and current audit inclusion through preview toggles', () => {
    const {evaluate,json}=fixture({preview:false});
    evaluate(`jb_spec.push({...structuredClone(jb_source_pkm.find(p=>p.id===150&&p.form==='Normal')),
        id:609,name:'Mega Chandelure',form:'Mega',released:true,shadow:false,raid_tier:8,
        stats:{baseAttack:335,baseDefense:227,baseStamina:155}});
        ApplyPokemonReleaseReviews(jb_pkm,jb_spec,manifest)`);
    for(const preview of [false,true,false]) {
        evaluate(`PatchSpeculative(${preview});settings_speculative=${preview}`);
        const info=json('GetPokemonAuditInfo(609,"Mega",BuildPokemonAuditContext())');
        assert.equal(info.currentReleased,true);
        assert.equal(info.source,undefined);
        assert.equal(info.attackerIncluded,true);
        assert.equal(info.bossIncluded,true);
        assert.equal(info.evidence,'verified');
        assert.equal(info.projectedStats,false);
        assert.equal(info.weight,1);
        assert.equal(info.applied[0].key,'mega-chandelure-release');
        const copied=evaluate('PokemonAuditCopyText(GetPokemonAuditInfo(609,"Mega",BuildPokemonAuditContext()),BuildPokemonAuditContext())');
        assert.match(copied,/Released: Yes; upstream: Unknown/);
        assert.match(copied,/evidence: verified/);
        assert.match(copied,/https:\/\/pokemongo.com\/news\/chandelure-super-mega-raid-day-2026/);
        assert.equal(json('jb_source_pkm.some(p=>p.id===609&&p.form==="Mega")'),false);
    }
});

test('Mega Clefable has a verified raid debut and stays released in both pools', () => {
    const {evaluate,json}=fixture({preview:false});
    evaluate(`jb_spec.push({...structuredClone(jb_source_pkm.find(p=>p.id===150&&p.form==='Normal')),
        id:36,name:'Mega Clefable',form:'Mega',released:true,shadow:false,raid_tier:8,
        types:['Fairy','Flying'],temp_cm:['Moonblast+']});
        ApplyPokemonReleaseReviews(jb_pkm,jb_spec,manifest)`);
    for (const preview of [false,true]) {
        evaluate(`PatchSpeculative(${preview});settings_speculative=${preview}`);
        const info=json('GetPokemonAuditInfo(36,"Mega",BuildPokemonAuditContext())');
        assert.equal(info.currentReleased,true);
        assert.equal(info.currentRaidReleased,true);
        assert.equal(info.attackerIncluded,true);
        assert.equal(info.bossIncluded,true);
        assert.equal(info.evidence,'verified');
        assert.equal(info.projectedStats,false);
        assert.equal(info.releaseReview.includeAsReleased,undefined);
        assert.equal(info.releaseReview.effectiveDate,'2026-11-28');
        assert.deepEqual(info.attackerLevels,[52]);
        assert.deepEqual(info.selected.temp_cm,['Moonblast+']);
        const group=json('GetBossListGroups().find(group=>group.key==="super-mega")');
        assert.equal(group.released.filter(p=>p.id===36&&p.form==='Mega').length,1);
        assert.equal(group.unreleased.some(p=>p.id===36&&p.form==='Mega'),false);
    }
});

test('unsupported preview aliases never become boss opportunities', () => {
    const {evaluate,json}=fixture({future:true});
    evaluate('jb_pkm.push({...structuredClone(jb_pkm.find(p=>p.id===800&&p.form==="Normal")),form:"Unsupported_alias"})');
    assert.equal(json('GetRaidBosses(null,null,true).some(p=>p.form==="Unsupported_alias")'),false);
});

test('audit inclusion and copied details reflect explicit custom calculation edits', () => {
    const {evaluate,json}=fixture({future:true});
    evaluate('jb_pkm.find(p=>p.id===800&&p.form==="Ultra").cm_add=["Outrage"]');
    assert.equal(json('GetPokemonAuditInfo(800,"Ultra",BuildPokemonAuditContext()).attackerIncluded'),true);
    assert.match(evaluate('PokemonAuditCopyText(GetPokemonAuditInfo(800,"Ultra",BuildPokemonAuditContext()),BuildPokemonAuditContext())'),/Custom move edits:.*Outrage/);
    assert.equal(json('jb_source_pkm.find(p=>p.id===800&&p.form==="Ultra").cm_add ?? null'),null);
});

test('audit eligibility follows the exclusive Attacker and Mega leaderboard views',()=>{
    const {evaluate,json}=fixture();
    assert.equal(json('GetPokemonAuditInfo(150,"Mega",BuildPokemonAuditContext()).leaderboardIncluded'),false);
    assert.equal(json('GetPokemonAuditInfo(150,"Normal",BuildPokemonAuditContext()).leaderboardIncluded'),true);
    evaluate('GetRaidLeaderboardIncludeMegas=()=>true');
    assert.equal(json('GetPokemonAuditInfo(150,"Mega",BuildPokemonAuditContext()).leaderboardIncluded'),true);
    assert.equal(json('GetPokemonAuditInfo(150,"Normal",BuildPokemonAuditContext()).leaderboardIncluded'),false);
    assert.match(evaluate('PokemonAuditCopyText(GetPokemonAuditInfo(150,"Mega",BuildPokemonAuditContext()),BuildPokemonAuditContext())'),/Raid leaderboard: Included; view: Mega\/Primal\/Ultra only/);
    assert.match(evaluate('PokemonAuditCopyText(GetPokemonAuditInfo(150,"Normal",BuildPokemonAuditContext()),BuildPokemonAuditContext())'),/Select the Attacker leaderboard/);
    assert.equal(json('GetPokemonAuditInfo(800,"Ultra",BuildPokemonAuditContext()).leaderboardIncluded'),false);
});

const regularSuperMaxMegas = [[15,'Mega'],[26,'Mega'],[26,'MegaY'],[71,'Mega'],[80,'Mega'],[121,'Mega'],
    [149,'Mega'],[227,'Mega'],[229,'Mega'],[302,'Mega'],[310,'Mega'],[687,'Mega'],[870,'Mega']];
const researchMegas = [[652,'Mega'],[655,'Mega'],[658,'Mega']];

function addReleasedMegas(evaluate, forms) {
    evaluate(`for (const [id,form] of ${JSON.stringify(forms)}) {
        const raw={...structuredClone(jb_source_pkm.find(p=>p.id===150&&p.form==='Normal')),
            id,form,name:'Mega test '+id,released:true,shadow:false,raid_tier:8,temp_cm:['Published plus move']};
        delete raw.class;
        jb_source_pkm.push(raw);
        jb_pkm.push(ApplyPokemonAuditOverrides([structuredClone(raw)],manifest)[0]);
        jb_spec.push({id,form,released:true,raid_tier:8});
    }`);
}

test('regular Mega raid profiles retain released Super Max levels and raw upstream provenance',()=>{
    const {evaluate,json}=fixture({preview:false});
    addReleasedMegas(evaluate,regularSuperMaxMegas);
    for(const preview of [false,true,false]) {
        evaluate(`PatchSpeculative(${preview});settings_speculative=${preview}`);
        for(const [id,form] of regularSuperMaxMegas) for(const future of [false,true]) {
            const pokemon=json(`GetCalculationPokemon(${future}).find(p=>p.id===${id}&&p.form==='${form}')`);
            assert.equal(pokemon.released,true);
            assert.equal(pokemon.raid_tier,4);
            assert.equal(pokemon.super_max_released,true);
            assert.deepEqual(pokemon.temp_cm,['Published plus move']);
            assert.equal(json(`GetRaidStats(${JSON.stringify(pokemon)}).hp`),9000);
            assert.equal(json(`GetAttackerLevel(${JSON.stringify(pokemon)},50,${future})`),52);
            assert.equal(json(`UsesProjectedAttackerLevel(${JSON.stringify(pokemon)},${future})`),false);
            assert(json(`GetRaidBosses(null,null,${future}).some(p=>p.id===${id}&&p.form==='${form}')`));
            const info=json(`GetPokemonAuditInfo(${id},'${form}',BuildPokemonAuditContext())`);
            assert.equal(info.currentRaidReleased,true);
            assert.equal(info.evidence,'verified');
            assert.equal(info.source.raid_tier,8);
            assert.equal(info.source.super_max_released,undefined);
            assert.equal(info.weight,1);
        }
    }
    // If upstream adopts the correct raid profile, the independent unlock survives.
    evaluate(`for(const p of jb_source_pkm) if(${JSON.stringify(regularSuperMaxMegas)}
        .some(([id,form])=>p.id===id&&p.form===form))p.raid_tier=4;
        jb_pkm=ApplyPokemonAuditOverrides(structuredClone(jb_source_pkm),manifest)`);
    assert.equal(json('GetAttackerLevel(jb_pkm.find(p=>p.id===15&&p.form==="Mega"),50,false)'),52);
});

test('research-released Megas remain current attackers while their raid debuts stay in the future boss pool',async()=>{
    const {evaluate,json}=fixture({preview:false});
    addReleasedMegas(evaluate,researchMegas);
    for(const preview of [false,true,false]) {
        evaluate(`PatchSpeculative(${preview});settings_speculative=${preview}`);
        const attackers=JSON.parse(await evaluate(`(async()=>{const keys=[];
            await SearchAll({...GetDefaultSearchParams(),mega:true,unreleased:false},p=>keys.push(PokemonDataKey(p)));
            return JSON.stringify(keys)})()`));
        for(const [id,form] of researchMegas) {
            assert(attackers.includes(id+'/'+form));
            assert.equal(json(`GetRaidBosses().some(p=>p.id===${id}&&p.form==='${form}')`),false);
            assert.equal(json(`GetRaidBosses(null,null,true).some(p=>p.id===${id}&&p.form==='${form}')`),true);
            const groups=json('GetBossListGroups()');
            assert(groups.some(g=>g.unreleased.some(p=>p.id===id&&p.form===form)));
            assert(!groups.some(g=>g.released.some(p=>p.id===id&&p.form===form)));
            const info=json(`GetPokemonAuditInfo(${id},'${form}',BuildPokemonAuditContext())`);
            assert.equal(info.currentReleased,true);
            assert.equal(info.currentRaidReleased,false);
            assert.equal(info.attackerIncluded,true);
            assert.equal(info.bossIncluded,false);
            assert.equal(info.evidence,'projected');
            assert.equal(info.weight,0);
            assert(info.bossReasons.includes('raid-unreleased'));
            assert.deepEqual(info.attackerLevels,[52]);
            const copied=evaluate(`PokemonAuditCopyText(GetPokemonAuditInfo(${id},'${form}',BuildPokemonAuditContext()),BuildPokemonAuditContext())`);
            assert.match(copied,/Released: Yes/);
            assert.match(copied,/Released in raids: No/);
            assert.match(copied,/Super Max available: Yes/);
            assert.equal(info.source.released,true);
            assert.equal(info.source.raid_released,undefined);
        }
    }
    evaluate('settings_include_unreleased=true');
    const future=json('GetPokemonAuditInfo(652,"Mega",BuildPokemonAuditContext())');
    assert.equal(future.bossIncluded,true);
    assert.equal(future.weight,1);
    assert.equal(future.currentRaidReleased,false);
    // An explicit future upstream raid release supersedes the temporary exception.
    evaluate(`raw=jb_source_pkm.find(p=>p.id===652&&p.form==='Mega');
        raw.raid_released=true;raw.raid_tier=4;
        updated=ApplyPokemonAuditOverrides([structuredClone(raw)],manifest)[0]`);
    assert.equal(json('IsRaidBossReleased(updated)'),true);
    assert.equal(json('GetAttackerLevel(updated,50,false)'),52);
    assert.equal(json('IsRaidBossReleased({...updated,raid_tier:3})'),true);
});

test('unreviewed Mega level unlocks cannot promote current raids, even under preview', () => {
    const {evaluate,json} = fixture({preview:false});
    addReleasedMegas(evaluate, [[362,'Mega'],[6,'MegaY']]);
    for (const preview of [false,true,false]) {
        evaluate(`settings_speculative=${preview};PatchSpeculative(${preview})`);
        for (const future of [false,true]) {
            const boss = json(`GetRaidBosses(null,null,${future}).find(p=>p.id===362&&p.form==='Mega')`);
            assert.equal(boss.raid_tier,4);
            assert.equal(boss.super_max_released,true);
            assert.equal(json(`GetAttackerLevel(${JSON.stringify(boss)},50,${future})`),52);
        }
        const info = json('GetPokemonAuditInfo(362,"Mega",BuildPokemonAuditContext())');
        assert.equal(info.source.raid_tier,8);
        assert.equal(info.tier,4);
        assert.equal(info.evidence,'unconfirmed-super-mega');
        assert(json("GetBossListGroups().find(g=>g.key==='mega').released.some(p=>p.id===362)"));
    }
});

test('Super Mega confirmation is specific to a released form and raid profile', () => {
    const {evaluate,json} = fixture({preview:false});
    const apply = p => json(`ApplyPokemonAuditOverrides([${JSON.stringify({form:'Mega',released:true,raid_tier:8,...p})}],manifest)[0]`);
    for (const id of [36,398,609]) assert.equal(apply({id}).raid_tier,8);
    for (const form of ['Mega','MegaY']) assert.equal(apply({id:150,form,raid_tier:9}).raid_tier,9);
    assert.equal(apply({id:398,form:'MegaY'}).raid_tier,4);
    assert.equal(apply({id:380,raid_tier:9}).raid_tier,6);
    assert.equal(apply({id:362,super_max_released:false}).super_max_released,false);
    assert.equal(apply({id:478,released:false}).raid_tier,8);
    assert.equal(apply({id:652}).raid_released,false);
    assert.equal(apply({id:6,form:'Normal'}).raid_tier,8);
    evaluate(`manifest.superMegaRaids.push({id:6,form:'Mega',tier:8,status:'announced',sources:['https://example.org/event']})`);
    assert.equal(apply({id:6}).raid_tier,4);
    evaluate("manifest.superMegaRaids.at(-1).status='verified'");
    assert.equal(apply({id:6}).raid_tier,8);
    assert.equal(apply({id:6,form:'MegaY'}).raid_tier,4);
    evaluate('manifest.superMegaRaids.at(-1).sources=[]');
    assert.equal(apply({id:6}).raid_tier,4);
});

test('preview tier changes never leak a level unlock into current calculations', () => {
    const {evaluate,json} = fixture({preview:false});
    evaluate(`jb_pkm=[{id:6,form:'Mega',released:true,raid_tier:4}];
        jb_spec=[{id:6,form:'Mega',raid_tier:8}]; settings_speculative=true;PatchSpeculative(true)`);
    assert.equal(json('GetCalculationPokemon(true)[0].raid_tier'),4);
    assert.equal(json('IsSuperMaxAvailable(GetCalculationPokemon(false)[0])'),false);
    evaluate('PatchSpeculative(false);settings_speculative=false');
    assert.deepEqual(json('jb_pkm[0]'),{id:6,form:'Mega',released:true,raid_tier:4});
});

test('a scheduled Super Mega debut requires the released Game Master roster after launch', () => {
    const {evaluate,json} = fixture({preview:false});
    evaluate(`const scheduled = {id:478,form:'Mega',released:true,raid_tier:8,
            super_max_released:true,temp_cm:['Weather Ball+']};
        const after = {kind:'master',resources:{committedAt:'2027-01-09T00:00:01Z'}};
        const tier = (origin, p) => ApplyPokemonAuditOverrides([structuredClone(scheduled)],
            ConfirmScheduledRaids(manifest,origin,[p]))[0].raid_tier;`);
    assert.equal(json('tier(after,scheduled)'),8);
    assert.equal(json("tier({kind:'master'}, {...scheduled,_officialRelease:'froslass-super-mega-raid-day-2027'})"),8);
    assert.equal(json("tier({kind:'master'}, {...scheduled,_officialRelease:'other'})"),4);
    assert.equal(json('tier({...after,kind:"fallback"},scheduled)'),4);
    assert.equal(json('tier({...after,resources:{committedAt:"2027-01-08T23:59:59Z"}},scheduled)'),4);
    for (const missing of ['released','super_max_released','temp_cm'])
        assert.equal(json(`tier(after,{...scheduled,${missing}:undefined})`),4);
    assert.equal(json("manifest.superMegaRaids.find(r=>r.id===478).status"),'scheduled');
});

test('season announcements link the exact unreleased form without granting a raid or inferring a date', () => {
    const {evaluate,json} = fixture({preview:false});
    evaluate(`const season = {id:780,form:'Mega',name:'Mega Drampa',slug:'daydream-destinations',
        status:'announced',sources:['https://pokemongo.com/en/seasons/daydream-destinations']};
        jb_data_origin = {kind:'master',master:{revision:'a'.repeat(40),committedAt:'2026-12-19'},resources:{committedAt:'2026-12-19'},conflicts:[],seasonRaids:[season]};
        const drampa = {...structuredClone(jb_source_pkm.find(p=>p.id===150&&p.form==='Normal')),
            id:780,name:'Mega Drampa',form:'Mega',released:false,raid_tier:8};
        jb_spec.push(drampa);
        const info = () => GetPokemonAuditInfo(780,'Mega',BuildPokemonAuditContext())`);
    const audit = json('info()');
    assert.equal(audit.evidence,'announced');
    assert.equal(audit.currentRaidReleased,false);
    assert.equal(audit.bossIncluded,false);
    assert.equal(audit.releaseReview.effectiveDate,undefined);
    assert.match(evaluate('PokemonAuditCopyText(info(),BuildPokemonAuditContext())'),/season announcement.*\nhttps:\/\/pokemongo.com\/en\/seasons\/daydream-destinations/);
    evaluate("season.form='MegaY'");
    assert.equal(json('info().evidence'),'projected');
    evaluate("season.form='Mega';jb_data_origin.kind='fallback'");
    assert.equal(json('info().evidence'),'projected');
    evaluate(`jb_data_origin.kind='master';
        const released = {...drampa,released:true};
        manifest.superMegaRaids.push({id:780,form:'Mega',tier:8,status:'verified',sources:season.sources});
        jb_source_pkm.push(released);
        jb_pkm.push(released)`);
    assert.equal(json('info().evidence'),'verified');
    assert.equal(json('info().releaseReview ?? null'),null);
});
