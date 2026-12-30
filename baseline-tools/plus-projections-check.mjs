import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const inputs = JSON.parse(read('./fixtures/plus-inputs.json'));
const projections = JSON.parse(read('../data/plus-move-projections.json'));
const manifest = JSON.parse(read('../data/audit-overrides.json'));
const strings = JSON.parse(read('../locales/en.json'));

function fixture() {
    const context = vm.createContext({performance, setTimeout, structuredClone, URL, URLSearchParams,
        location: {href:'https://example.test/dialgadex/?audit'}, inputs: structuredClone(inputs),
        projections: structuredClone(projections), manifest: structuredClone(manifest), strings});
    for (const name of ['dataload','settings','pokemon_enums','data-rules','plus-projections','pokemon_utils','calc','translation','raid-points','data-audit','raid-leaderboard'])
        vm.runInContext(read('../scripts/' + name + '.js'), context);
    vm.runInContext(`
        jb_source_pkm=structuredClone(inputs.pokemon);jb_pkm=structuredClone(inputs.pokemon);
        jb_spec=structuredClone(inputs.announced);jb_fm=inputs.fastMoves;jb_cm=inputs.chargedMoves;
        jb_audit_manifest=manifest;jb_plus_predictions=projections;jb_max_id=998;
        fallbackMap=strings;GetIncludeUnreleased=()=>settings_include_unreleased;
        settings_speculative=true;settings_include_unreleased=false;settings_supermega_level=4;
        ApplyPokemonAuditOverrides(jb_pkm,manifest);PatchSpeculative(true);
    `, context);
    const evaluate = code => vm.runInContext(code, context);
    const json = code => JSON.parse(evaluate('JSON.stringify(' + code + ')'));
    return {evaluate, json};
}

test('all unknown powers match the saved forecasts at the reference inputs', () => {
    const {json} = fixture();
    const predicted = projections.assignments.filter(rule => rule.move && rule.publishedPower == null);
    assert.equal(predicted.length, 65);
    for (const rule of predicted)
        assert.equal(json(`PredictPlusMovePower(${rule.referenceAttack},${rule.referenceDuration})`), rule.referencePrediction, rule.pokemon);
});

test('future calculations add scoped moves without changing active source data', () => {
    const {evaluate,json}=fixture();
    const before=json('[jb_pkm,jb_cm]');
    evaluate('future=GetCalculationPokemon(true)');
    const pinsir=json('future.find(p=>p.id===127)');
    assert.equal(pinsir.temp_cm.length,1);
    assert.match(pinsir.temp_cm[0],/Aerial Ace\+ \[forecast:127\/Mega\]/);
    const move=json(`FindChargedMove(${JSON.stringify(pinsir.temp_cm[0])})`);
    assert.equal(move.power,150);assert.equal(move.energy_delta,-100);assert.equal(move.duration,2500);
    assert.deepEqual(json('[jb_pkm,jb_cm]'),before);
    assert(!json('GetCalculationPokemon(false).some(p=>p._plusProjections)'));
    assert(!json('jb_cm.some(m=>m._plus_projection)'));
    assert.equal(json(`TranslatedMoveName(${move.id},'Flying')`),'Aerial Ace+');
});

test('published and current source values take priority; Mega power applies once', () => {
    const {evaluate,json}=fixture();
    evaluate('future=GetCalculationPokemon(true)');
    const sableye=json('GetPlusMoveProjectionInfo(future.find(p=>p.id===302),true)');
    assert.equal(sableye.move.power,160);assert.equal(sableye.powerKind,'published');
    assert.notEqual(json(`PredictPlusMovePower(151,${sableye.move.duration})`),160);
    const bax=json('GetPlusMoveProjectionInfo(future.find(p=>p.id===998),true)');
    assert.equal(bax.move.power,140);
    assert.equal(json(`ProcessPower(FindChargedMove(${JSON.stringify(bax.move.name)}))`),140*Math.fround(1.3));
    const original=structuredClone(inputs.chargedMoves.find(move=>move.name==='Dynamic Punch+'));
    assert.deepEqual(json('FindChargedMove("Dynamic Punch+")'),original);
    assert.equal(json('GetPlusMoveProjectionInfo(future.find(p=>p.id===150&&p.form==="Mega"),true).status'),'source');
    evaluate(`jb_cm.push({id:99999,name:'Aerial Ace+',type:'Flying',mega_temp:true,power:210,energy_delta:-50,duration:3500})`);
    const newer=json('GetPlusMoveProjectionInfo(future.find(p=>p.id===127),true)');
    assert.equal(newer.move.power,210);assert.equal(newer.move.duration,3500);assert.equal(newer.move.energy_delta,-50);
    assert.equal(newer.powerKind,'source');
    assert.equal(json('jb_cm.find(m=>m.id===99999).power'),210);
});

test('reviewed raid bases exclude higher event values without inventing moves or changing ordinary powers', () => {
    const {evaluate, json}=fixture();
    const released=projections.assignments.filter(r=>r.publishedPower);
    assert.equal(released.length,23);
    assert.deepEqual(released.filter(r=>[80,362,478].includes(r.id)).map(r=>r.publishedPower),[160,170,125]);
    evaluate(`
        const sample = {name:'Ice Beam+',type:'Ice',power:204,mega_temp:true};
        const raw = [sample, {...sample,name:'Ice Beam'}, {...sample,mega_temp:false},
            {...sample,type:'Fire'}, {...sample,power:130}, {...sample,name:'Unknown+'}];
        const checked = ApplyChargedMoveCorrections(raw,manifest,projections.assignments);
    `);
    assert.deepEqual(json('checked.map(m=>m.power)'),[170,204,204,204,130,204]);
    assert.equal(json('raw[0].power'),204);
    assert.equal(json('checked[0]._basePowerReview.power'),170);
    assert.equal(json('checked.length'),json('raw.length'));
});

test('only the stale Moonblast+ record is corrected by the specific 192-power rule', () => {
    const {evaluate, json} = fixture();
    evaluate(`
        const stale = {id:506, name:'Moonblast+', type:'Fairy', mega_temp:true,
            power:192, duration:4000, energy_delta:-100};
        jb_source_cm = [stale, {...stale, name:'Moonblast'}, {...stale, mega_temp:false},
            {...stale, id:507}, {...stale, type:'Ice'}, {...stale, power:160}, {...stale, power:175}];
        jb_cm = ApplyChargedMoveCorrections(jb_source_cm, manifest);
        const clefable = {id:36, form:'Mega', temp_cm:['Moonblast+']};
    `);
    assert.deepEqual(json('jb_source_cm.map(m=>m.power)'), [192,192,192,192,192,160,175]);
    assert.deepEqual(json('jb_cm.map(m=>m.power)'), [160,192,192,192,192,160,175]);
    assert.equal(json('jb_cm.filter(m=>m._powerCorrection).length'), 1);
    for (const future of [false, true]) {
        const plus = json(`GetPlusMoveProjectionInfo(clefable, ${future})`);
        assert.equal(plus.status, 'source');
        assert.equal(plus.powerKind, 'corrected');
        assert.equal(plus.move.power, 160);
        assert.equal(plus.correction.when.power, 192);
    }
    assert.deepEqual(json(`[1,2,3,4].map(level => {
        settings_supermega_level = level;
        return Number(ProcessPower(FindChargedMove('Moonblast+')).toFixed(4));
    })`), [160,176,192,208]);
    evaluate('jb_cm = ApplyChargedMoveCorrections([{...stale, power:175}], manifest)');
    assert.equal(json('GetPlusMoveProjectionInfo(clefable).powerKind'), 'source');
    assert.equal(json("FindChargedMove('Moonblast+').power"), 175);
});

test('repeated filter and Data Preview toggles restore learnsets and source definitions', () => {
    const {evaluate,json}=fixture();
    const before=json('[jb_pkm,jb_cm]');
    for(let i=0;i<3;i++) {
        evaluate('settings_include_unreleased=true;RefreshPlusMoveProjections(true);RefreshPlusMoveProjections(true)');
        assert.equal(json('jb_pkm.find(p=>p.id===127).temp_cm.length'),1);
        const current=json('GetCalculationPokemon(false)');
        assert(!current.some(p=>p._plusProjections));
        assert(!current.some(p=>p.id===998));
        evaluate('PatchSpeculative(false);settings_speculative=false');
        assert(!json('jb_pkm.some(p=>p.id===998)'));
        assert.equal(json('jb_pkm.find(p=>p.id===127).temp_cm.length'),1);
        evaluate('settings_speculative=true;PatchSpeculative(true);settings_include_unreleased=false;RefreshPlusMoveProjections(false)');
        assert.deepEqual(json('[jb_pkm,jb_cm]'),before);
    }
});

test('forecasts neither invent unassigned moves nor enable placeholder learnsets', () => {
    const {evaluate,json}=fixture();
    evaluate('future=GetCalculationPokemon(true)');
    for(const id of [382,718,800,801])assert(!json(`future.find(p=>p.id===${id}).temp_cm?.length || false`));
    assert.equal(json('IsPokemonCalculationEligible(future.find(p=>p.id===800),true)'),false);
    assert.equal(json('IsPokemonCalculationEligible(future.find(p=>p.id===801),true)'),false);
    // Even a hypothetical assignment cannot repair the base Splash/Struggle placeholder.
    evaluate(`Object.assign(jb_plus_predictions.assignments.find(r=>r.id===800),
        {move:'Outrage+',baseMove:'Outrage',type:'Dragon',referenceDuration:4000,registryRow:999})`);
    assert.equal(json('GetPlusMoveProjectionInfo(jb_pkm.find(p=>p.id===800),true).status'),'incomplete');
    assert(!json('GetCalculationPokemon(true).find(p=>p.id===800).temp_cm?.length || false'));
});

test('same named predictions remain form-specific and evidence is exposed', () => {
    const {evaluate,json}=fixture();
    evaluate(`const venusaur=structuredClone(jb_pkm.find(p=>p.id===3));
        venusaur.form='MegaY';venusaur.stats.baseAttack=400;jb_pkm.push(venusaur);
        jb_plus_predictions.assignments.push({...jb_plus_predictions.assignments.find(r=>r.id===3),form:'MegaY',registryRow:999});
        future=GetCalculationPokemon(true)`);
    const moves=json('future.filter(p=>p.id===3).map(p=>GetPlusMoveProjectionInfo(p,true).move)');
    assert.notEqual(moves[0].name,moves[1].name);assert.notEqual(moves[0].power,moves[1].power);
    const aero=json('GetPlusMoveProjectionInfo(future.find(p=>p.id===142),true)');
    assert.equal(aero.move.projection_hypothesis,false);
    assert.doesNotMatch(evaluate(`PlusMoveProjectionSummary(FindChargedMove(${JSON.stringify(aero.move.name)}))`),/unverified hypothesis/);
    assert.equal(aero.move.id,1000000 + aero.rule.registryRow);
    evaluate('auditContext=BuildPokemonAuditContext()');
    const copy=evaluate('PokemonAuditCopyText(GetPokemonAuditInfo(127,"Mega",auditContext),auditContext)');
    assert.match(copy,/Game move ID: 513/);
    assert.match(copy,/Aerial Ace\+/);assert.match(copy,/150 \(estimated\)/);assert.match(copy,/base Attack 305/);
    assert.match(copy,/not used in current-only rankings/);
});

test('Baxcalibur stamina is corrected before rounding only for the reviewed unreleased tuple', () => {
    const {evaluate,json}=fixture();
    assert.equal(json('jb_pkm.find(p=>p.id===998).stats.baseStamina'),244);
    for(const [released,stamina] of [[true,243],[false,250]]) {
        evaluate(`sample={id:998,form:'Mega',released:${released},stats:{baseAttack:331,baseDefense:221,baseStamina:${stamina}}};ApplyPokemonAuditOverrides([sample],manifest)`);
        assert.equal(json('sample.stats.baseStamina'),stamina);
    }
});

test('staged definitions and exact-form learnsets follow calculation scope independently of UI state', () => {
    const {evaluate, json} = fixture();
    evaluate(`
        jb_pkm.push({id:936,form:"Normal",cm:["Flamethrower"]}, {id:936,form:"Other",cm:[]});
        jb_future_moves = [
            {id:617, name:"Armor Cannon", energy_delta:-100, _unreleased:true,
             previewFor:"936/Normal", previewField:"elite_cm"},
            {id:9999, name:"Test Fast", energy_delta:10, _unreleased:true}
        ];
        owner = list => list.find(p => p.id === 936 && p.form === "Normal");
    `);
    const before=json('[jb_pkm,jb_cm,jb_fm]');
    evaluate('settings_include_unreleased=true; snapshot=GetRaidLeaderboardSnapshot()');
    assert.deepEqual(json('owner(snapshot.pokemon).elite_cm'), ['Armor Cannon']);
    assert.equal(json('snapshot.chargedMoves.filter(m=>m.id===617).length'), 1);
    assert.equal(json('snapshot.fastMoves.filter(m=>m.id===9999).length'), 1);
    assert.equal(json('FindChargedMove("Armor Cannon", true).id'), 617);
    assert.deepEqual(json('[jb_pkm,jb_cm,jb_fm]'), before);
    evaluate('RefreshPlusMoveProjections(true); RefreshPlusMoveProjections(true)');
    assert.equal(json('TranslatedMoveName(617, "Fire")'), 'Armor Cannon');
    assert.deepEqual(json('owner(jb_pkm).elite_cm'), ['Armor Cannon']);
    assert.equal(json('jb_pkm.filter(p=>p.elite_cm?.includes("Armor Cannon")).length'), 1);
    assert.equal(json('jb_cm.filter(m=>m.id===617).length'), 1);
    evaluate('settings_include_unreleased=false; snapshot=GetRaidLeaderboardSnapshot()');
    assert(!json('Object.hasOwn(owner(snapshot.pokemon), "elite_cm")'));
    assert(!json('[...snapshot.fastMoves,...snapshot.chargedMoves].some(m=>m._unreleased)'));
    evaluate('RefreshPlusMoveProjections(false)');
    assert.deepEqual(json('[jb_pkm,jb_cm,jb_fm]'), before);
});

test('the December fit uses one permanent base power per verified Plus move', () => {
    const known = projections.assignments.filter(r => r.publishedPower != null);
    assert.equal(known.length,23);
    assert.equal(new Set(known.map(r=>r.move)).size,known.length);
    assert.equal(new Set(known.map(r=>r.id+'/'+r.form)).size,known.length);
    assert.ok(known.every(r=>!r.hypothesis && r.move && r.referenceAttack > 0 && r.referenceDuration > 0));
    assert.deepEqual(known.filter(r=>[36,80,362,478].includes(r.id))
        .map(r=>[r.move,r.referencePrediction,r.publishedPower]),[
            ['Moonblast+',185,160],['Chilling Water+',180,160],['Ice Beam+',175,170],['Weather Ball+',135,125]
        ]);

    // Independent two-variable least squares with centered predictors.
    const attack = known.map(r=>r.referenceAttack);
    const seconds = known.map(r=>r.referenceDuration / 1000);
    const power = known.map(r=>r.publishedPower);
    const mean = a => a.reduce((sum,x)=>sum+x,0) / a.length;
    const cov = (a,b) => {
        const x = mean(a), y = mean(b);
        return mean(a.map((v,i)=>(v-x)*(b[i]-y)));
    };
    const aa = cov(attack,attack), tt = cov(seconds,seconds), at = cov(attack,seconds);
    const ap = cov(attack,power), tp = cov(seconds,power);
    const det = aa*tt-at*at;
    assert.ok(det>0);
    const a = (ap*tt-tp*at)/det, t = (tp*aa-ap*at)/det;
    const model = projections.model;
    assert.ok(Math.abs(model.attackCoefficient-a)<1e-10);
    assert.ok(Math.abs(model.durationCoefficient-t)<1e-10);
    assert.ok(Math.abs(model.intercept-(mean(power)-a*mean(attack)-t*mean(seconds)))<1e-10);
    assert.equal(model.roundTo,5);
    assert.equal(projections.energy,100);
    const deltas = {};
    for (const r of projections.assignments.filter(r=>r.move && r.publishedPower == null)) {
        const old = 5*Math.round((147.391-0.125502*r.referenceAttack+16.80809*r.referenceDuration/1000)/5);
        const delta = r.referencePrediction - old;
        deltas[delta] = (deltas[delta] || 0) + 1;
    }
    assert.deepEqual(deltas,{'-5':30,'0':34,'5':1});
});

test('the 96 game IDs identify forms independently of internal forecast IDs', () => {
    const rows=projections.assignments;
    assert.equal(rows.length,96);
    assert.equal(new Set(rows.map(r=>r.gameMoveId)).size,96);
    assert.ok(rows.every(r=>Number.isSafeInteger(r.gameMoveId) && r.gameMoveId>0));
    assert.equal(new Set(rows.map(r=>r.id+'/'+r.form)).size,96);
    assert.deepEqual(Object.fromEntries(rows.filter(r=>!r.move).map(r=>[r.id+'/'+r.form,r.gameMoveId])),{
        '115/Mega':511,'382/Mega':588,'383/Mega':589,'491/Mega':557,
        '670/Mega':570,'718/Mega':576,'800/Ultra':596,'801/Mega':581
    });
    for (const [id,gameMoveId,move,power] of [[142,619,'Rock Slide+',150],[978,586,'Dragon Pulse+',170]]) {
        const r=rows.find(r=>r.id===id);
        assert.equal(r.gameMoveId,gameMoveId);
        assert.equal(r.move,move);
        assert.equal(r.assignmentEvidence,'Datamined assignment');
        assert.equal(r.publishedPower,null);
        assert.equal(r.referencePrediction,power);
        assert.equal(r.hypothesis,false);
    }
    assert.deepEqual(rows.filter(r=>[6,150,359].includes(r.id)).map(r=>r.gameMoveId),[499,500,495,496,539,540]);
});

test('a confirmed pre-release power refits other forecasts once without granting a release', () => {
    const {evaluate,json} = fixture();
    evaluate(`
        const review = {kind:'mega',key:'780/Mega',name:'Mega Drampa',slug:'test-raid-day',
            since:'2027-01-09T00:00:00Z',move:'Twister+',type:'Dragon',baseMove:'Twister',
            power:130,status:'Scheduled',powerInputs:{attack:278,durationMs:3000}};
        const preview = {id:780,form:'Mega',name:'Mega Drampa',released:false,stats:{baseAttack:278}};
        const rebuild = (releaseReviews, kind='master') => {
            jb_plus_predictions=BuildPlusMovePredictions(projections,{kind,releaseReviews},
                inputs.pokemon,[preview]);
            return jb_plus_predictions;
        };
        const initial = rebuild([]);
        const scheduled = rebuild([review]);
        const check = () => [jb_plus_predictions.calibrationCount,
            PredictPlusMovePower(359,3500),GetPlusMoveRule(preview).publishedPower];
    `);
    assert.equal(json('initial.calibrationCount'),23);
    assert.deepEqual(json('check()'),[24,155,130]);
    assert.equal(json('PredictPlusMovePower(359,3500,initial.model)'),160);
    assert.ok(Math.abs(evaluate('scheduled.model.intercept')-145.6015887506266)<1e-10);
    assert.ok(Math.abs(evaluate('scheduled.model.attackCoefficient')+0.10155626431007608)<1e-10);
    assert.ok(Math.abs(evaluate('scheduled.model.durationCoefficient')-13.5470531808611)<1e-10);
    assert.equal(json('preview.released'),false);
    assert.equal(json('GetPlusMoveRule(preview).gameMoveId'),580);
    assert.equal(json('GetPlusMoveRule(preview).publishedPower'),130);
    assert.equal(json('GetPlusMoveRule(preview).referencePrediction'),160);
    assert.equal(json('projections.assignments.find(r=>r.id===780).publishedPower'),null);
    // Older snapshots can supply a published power but lack verified training inputs.
    assert.deepEqual(json('rebuild([{...review,powerInputs:undefined}]).model'),json('initial.model'));
    assert.equal(json('GetPlusMoveRule(preview).publishedPower'),130);
    assert.deepEqual(json('rebuild([review,review]).model'),json('scheduled.model'));
    assert.deepEqual(json(`rebuild([{...review,status:'Needs review',awaitingProof:true,
        reason:'Awaiting post-start confirmation'}]).model`),json('scheduled.model'));
    assert.deepEqual(json(`rebuild([{...review,status:'Live'}]).model`),json('scheduled.model'));
    assert.deepEqual(json('rebuild([]).model'),json('initial.model'));
    assert.equal(json('GetPlusMoveRule(preview).publishedPower'),null);
    for (const change of [{hold:'Changed announcement'},{status:'Announced'},{status:'Needs review'},
        {status:'Needs review',reason:'Conflicting permanent Mega power',awaitingProof:true,powerInputs:null},
        {status:'Needs review',reason:'Announcement withdrawn',powerInputs:{attack:278,durationMs:3000}},
        {kind:'move'},{power:0},{power:NaN},{key:'780/Normal'},{type:'Fire'},{baseMove:'Other'},
        {name:'Mega Other'},{fast:true}]) {
        evaluate(`rebuild([{...review,...${JSON.stringify(change)}}])`);
        assert.deepEqual(json('jb_plus_predictions.model'),json('initial.model'));
    }
    assert.deepEqual(json('rebuild([review,{...review,power:200}]).model'),json('initial.model'));
    assert.equal(json("rebuild([review],'fallback').calibrationCount"),23);
    assert.equal(json("rebuild([{...review,key:'478/Mega',name:'Mega Froslass',move:'Weather Ball+',baseMove:'Weather Ball Ice',type:'Ice',power:250}]).assignments.find(r=>r.id===478).publishedPower"),125);
});

test('calibration uses unique verified raw inputs and fails safely for a singular fit', () => {
    const {evaluate,json} = fixture();
    evaluate(`
        const verified = projections.assignments.filter(r=>r.publishedPower);
        const fit = entries => FitPlusMoveModel(entries);
        const model = fit(verified);
    `);
    assert.equal(json('model.count'),23);
    assert.deepEqual(json('fit([...verified,...verified]).model'),json('model.model'));
    assert.deepEqual(json(`fit([...verified,{...verified[0],form:'MegaY',gameMoveId:999}]).model`),json('model.model'));
    assert.equal(evaluate('fit(verified.slice(0,2))'),null);
    assert.equal(evaluate('fit(verified.map(r=>({...r,referenceAttack:250})))'),null);
    assert.deepEqual(json('fit([...verified,{...verified[0],move:"Other+",id:1234,hypothesis:true}]).model'),json('model.model'));
    assert.equal(json('fit(verified.filter(r=>r.id!==478)).count'),22);
    assert.notDeepEqual(json('fit(verified.filter(r=>r.id!==478)).model'),json('model.model'));
});
