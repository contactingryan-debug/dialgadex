import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';

const base=process.env.FORK_URL;
if(!base)throw new Error('FORK_URL is required.');
const options={headless:true};
if(process.env.PLAYWRIGHT_PROXY){const proxy=new URL(process.env.PLAYWRIGHT_PROXY);
    options.proxy={server:proxy.protocol+'//'+proxy.host,bypass:'<-loopback>,127.0.0.1,localhost'};}
const browser=await chromium.launch(options);
try {
    const page=await browser.newPage({...devices['iPhone 13'],locale:'en-US',permissions:['clipboard-read','clipboard-write'],
        ignoreHTTPSErrors:process.env.PLAYWRIGHT_IGNORE_HTTPS_ERRORS==='1'});
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    const start=new URL(base);start.search='?leaderboard&xl&sort=xl&no-super-max';
    await page.goto(start.toString(),{waitUntil:'domcontentloaded'});
    async function ready(future=false) {
        await page.waitForFunction(future=>typeof raidLeaderboardResult!=='undefined'&&raidLeaderboardResult
            &&raidLeaderboardMatrix?.settings.includeUnreleased===future&&raidLeaderboardMatrix.settings.includeMegas,
            future,{timeout:240000});
    }
    async function fits() {assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'XL view overflows.');}
    await ready();
    assert.equal(await page.locator('#raid-megas').isChecked(),true);
    assert.equal(await page.locator('#raid-xl-only').count(),0);
    assert.equal(await page.evaluate(()=>raidLeaderboardResult.scoring),'mega-xl');
    assert(await page.locator('.raid-entry').count()>0);
    const verified=await page.evaluate(()=>{
        let matches=0;
        const winners=new Map();
        for(const row of raidLeaderboardMatrix.attackers.filter(r=>r.transformed))for(const m of row.matchups){
            if(m.xl?.eligible!==true||!Number.isFinite(m.ratio)||m.ratio<=0)continue;
            const previous=winners.get(m.bossIndex);
            if(!previous||m.ratio>previous.ratio||(m.ratio===previous.ratio&&row.key.localeCompare(previous.key)<0))
                winners.set(m.bossIndex,{key:row.key,ratio:m.ratio});
        }
        const awarded=new Set();
        for(const row of raidLeaderboardResult.rows) {
            const wins=row.matchups.filter(m=>m.points>0);
            const near=wins.reduce((sum,m)=>sum+(m.ratio>=.95-1e-9?raidLeaderboardResult.weights[m.bossIndex]:0),0);
            const positive=wins.reduce((sum,m)=>sum+raidLeaderboardResult.weights[m.bossIndex],0);
            const weakPoints=wins.filter(m=>m.ratio<.95-1e-9)
                .reduce((sum,m)=>sum+raidLeaderboardResult.weights[m.bossIndex]*m.ratio/.95,0);
            if(Math.abs(row.near-near)>1e-10||Math.abs(row.positive-positive)>1e-10
                ||Math.abs(row.points-(10*near+weakPoints))>1e-9
                ||Math.abs(row.score-100*row.points/raidLeaderboardResult.bestPoints)>1e-9)
                throw new Error('Weighted XL-winning coverage or proportional Mega score differs.');
            for(const m of wins) {
                if(winners.get(m.bossIndex)?.key!==row.key||awarded.has(m.bossIndex))throw new Error('A runner-up or duplicate received points.');
                awarded.add(m.bossIndex);
                if(Math.abs(m.points-(m.ratio>=.95-1e-9?10:m.ratio/.95))>1e-10)throw new Error('Wrong XL winner points.');
                const encounter=raidLeaderboardMatrix.bosses[m.bossIndex].catch;
                if(!m.xl.matchedTypes.length||m.xl.matchedTypes.some(t=>!encounter.types.includes(t)||!row.xlProfile.types.includes(t)))
                    throw new Error('XL type intersection differs.');
                matches++;
            }
        }
        if(awarded.size!==winners.size)throw new Error('A boss with a positive XL option was omitted.');
        for(const [id,form,types] of [[888,'Crowned_sword',['Fairy']],[889,'Crowned_shield',['Fighting']],
            [800,'Dawn_wings',['Psychic']],[800,'Dusk_mane',['Psychic']]]) {
            const encounter=raidLeaderboardMatrix.bosses.find(b=>b.id===id&&b.form===form)?.catch;
            if(JSON.stringify(encounter?.types)!==JSON.stringify(types))throw new Error('Incorrect catch typing '+id+'/'+form);
        }
        const visible=[...document.querySelectorAll('.raid-entry')].map(el=>raidLeaderboardResult.rows.find(r=>r.key===el.dataset.key));
        if(visible.some(r=>!(r.positive>0)))throw new Error('A non-winning attacker was displayed.');
        if(visible.some((r,i)=>i&&r.score>visible[i-1].score+1e-10))throw new Error('Score sort is incorrect.');
        return {matches,winningBuilds:raidLeaderboardResult.rows.length,bossWinners:winners.size};
    });
    assert.equal(await page.locator('.raid-score-options').count(),0);
    assert.equal(await page.locator('#raid-column-headings, .raid-method').count(),0);
    assert(await page.locator('.raid-entry .raid-score').first().isVisible());
    assert.equal(await page.locator('.raid-first,.raid-near,.raid-positive').count(),0);
    await page.locator('.raid-entry > summary').first().click();
    await page.locator('.raid-breakdown .raid-matchup').first().waitFor();
    const breakdown = page.locator('.raid-breakdown');
    assert.doesNotMatch(await breakdown.innerText(), /XL wins:|Catch:|Scoring details|% · eDPS/);
    assert.equal(await breakdown.locator('.raid-selected, .raid-scoring, .raid-xl-summary').count(), 0);
    for(const width of [320,390,900]){await page.setViewportSize({width,height:844});await fits();}
    // Mewtwo has both strong and weak compatible Megas. Capture the full native
    // result so XL-only percentages can be checked against the unfiltered pool.
    await page.evaluate(()=>{
        const search=GetStrongestVersus;
        window.counterSearches=0;
        GetStrongestVersus=async(...args)=>{
            window.counterSearches++;
            window.counterInputs=await search(...args);
            return window.counterInputs;
        };
        const render=RenderPokedexCounters;
        window.counterRenders=0;
        RenderPokedexCounters=(...args)=>{render(...args);window.counterRenders++;};
        SetXLStrongThreshold(100);
        LoadPokedexAndUpdateURL(GetPokeDexMon(150,'Normal'));
    });
    await page.locator('#dex-party a').first().waitFor();
    await page.locator('#dex-all').click();
    await page.locator('#dex-filters').click();
    assert.equal(await page.locator('#counters-xl-threshold').count(),0);
    assert.match(await page.locator('.counters-xl-controls').innerText(),/XL boosting options only/);
    assert.equal(await page.locator('#counters-hide-non-xl').isChecked(),false);
    async function setCounterFilter(selector,checked) {
        const before=await page.evaluate(()=>window.counterRenders);
        await page.locator(selector).setChecked(checked);
        await page.waitForFunction(n=>window.counterRenders>n&&!document.querySelector('#counters-loading'),before,{timeout:120000});
    }
    async function checkXLCounters(mode='only') {
        const expected=await page.evaluate(mode=>{
            const all=[...window.counterInputs].reverse();
            const reference=all.find(p=>!IsMegaPrimalUltraForm(p)).rat;
            const baseline=GetComparisonMon(all);
            if(baseline!==reference)throw new Error('Best must use the non-Mega reference before XL filtering.');
            const roster=GetCalculationPokemon(false);
            const encounter=GetRaidCatchEncounter(current_pkm_obj,roster);
            const forms=new Map(roster.map(p=>[PokemonDataKey(p),p]));
            const groups=new Map();
            for(const p of all) {
                const key=GetUniqueIdentifier(p,false,false);
                if(groups.has(key))continue;
                const form=forms.get(PokemonDataKey(p));
                const mega=IsMegaPrimalUltraForm(form);
                const xl=GetCatchXLMatch(GetCatchXLBoostProfile(form),encounter,settings_supermega_level,false).eligible===true;
                if(mode==='only'&&!xl||mode==='mixed'&&mega&&!xl||mode==='super'&&mega&&!HasSuperMaxUnlocked(form))continue;
                groups.set(key,[p.id,p.form,Math.round(100*p.rat/baseline),xl,p.rat/baseline>=.95]);
                if(groups.size===12)break;
            }
            return [...groups.values()];
        },mode);
        const actual=await page.locator('#dex-party a').evaluateAll(links=>links.map(link=>{
            const params=new URL(link.href).searchParams;
            return [Number(params.get('p')),params.get('f'),parseInt(link.querySelector('.strength-mark').textContent),
                !!link.querySelector('.party-xl'),!!link.querySelector('.party-strong')];
        }));
        assert.deepEqual(actual,expected,'Keep the native order, unrounded cutoff and prefilter baseline.');
        if(mode==='only')assert(actual.some(p=>p[2]<95),'Compatible options below the strength threshold must remain visible.');
        if(mode==='mixed')assert(actual.some(p=>!p[3]),'The mixed filter must keep regular counters.');
        return actual;
    }
    const allCounters=await checkXLCounters('all');
    await setCounterFilter('#dex-super-max',true);
    await checkXLCounters('super');
    await setCounterFilter('#dex-super-max',false);
    await setCounterFilter('#counters-hide-non-xl',true);
    await checkXLCounters('mixed');
    for(const width of [320,390,900]){await page.setViewportSize({width,height:844});await fits();}
    await setCounterFilter('#counters-hide-non-xl',false);
    assert.deepEqual(await checkXLCounters('all'),allCounters,'Clearing the filter must restore the original counters.');
    await setCounterFilter('#counters-hide-non-xl',true);
    await setCounterFilter('#counters-xl-only',true);
    await page.locator('#dex-party a').first().tap();
    assert.equal(await page.locator('#dex-party .party-selected .counter-metric:visible').count(),1);
    const bothFilters=await checkXLCounters();
    await setCounterFilter('#counters-hide-non-xl',false);
    assert.deepEqual(await checkXLCounters(),bothFilters,'XL-only must take precedence when both filters are selected.');
    assert.equal(await page.evaluate(()=>window.counterSearches),1,
        'Opening details and filtering XL options should reuse the original party ranking.');
    assert.equal(await page.locator('#dex-party .party-selected').count(),0,
        'Clear the name and rating over the sprite when changing a filter.');
    // The leaderboard threshold has no effect here, and DPS remains the selected metric.
    const beforeDPS=await page.evaluate(()=>{const n=window.counterRenders;SetMetric('DPS');return n;});
    await page.waitForFunction(n=>window.counterRenders>n&&!document.querySelector('#counters-loading'),beforeDPS,{timeout:120000});
    const dpsCounters=await checkXLCounters();
    await page.evaluate(async()=>{SetXLStrongThreshold(90);ResetPokedexCounters();await LoadPokedexCounters();});
    assert.deepEqual(await checkXLCounters(),dpsCounters);
    assert.equal(await page.evaluate(()=>settings_metric),'DPS');
    assert.match(await page.locator('#counters-catch-note').innerText(),/Catch:/);await fits();
    // The same Best option is used in typed Attackers and Counters rankings.
    let megaAbove100=false;
    for(const versus of [false,true]) {
        const baseline=await page.evaluate(async versus=>{
            await LoadStrongestAndUpdateURL('Psychic',versus);
            const reference=str_pokemons.find(p=>!IsMegaPrimalUltraForm(p));
            return {reference:reference.pct,megaAbove100:str_pokemons.some(p=>IsMegaPrimalUltraForm(p)&&p.pct>100),
                correct:str_pokemons.every(p=>Math.abs(p.pct-100*p.rat/reference.rat)<1e-9)};
        },versus);
        assert.equal(baseline.reference,100);assert(baseline.correct);
        megaAbove100 ||= baseline.megaAbove100;
    }
    assert(megaAbove100,'Mega percentages must be allowed to exceed the best non-Mega reference.');
    assert.equal(await page.locator('#cmp-top [data-i18n="filters.display.best"]').innerText(),'Best');
    await page.evaluate(()=>{SetXLStrongThreshold(95);settings_metric='eDPS';});
    await page.evaluate(()=>{SetIncludeUnreleased(true);return LoadDataAuditAndUpdateURL('800 Ultra');});
    await page.locator('#audit-quality').selectOption('xl');
    const ultra=page.locator('.audit-entry[data-key="800/Ultra"]');
    await ultra.locator('summary').click();await ultra.locator('.audit-copy').waitFor();
    assert.match(await ultra.innerText(),/Dragon \/ Psychic/);assert.match(await ultra.innerText(),/User-approved assumption/);
    assert.match(await ultra.innerText(),/Unconfirmed encounter/);
    await ultra.locator('.audit-copy').click();await ultra.locator('.audit-copy-status').filter({hasText:'Copied'}).waitFor();
    const copied=await page.evaluate(()=>navigator.clipboard.readText());
    assert.match(copied,/Catch XL boost profile:.*Dragon.*Psychic.*projected/);
    assert.match(copied,/Raid catch mapping:.*unknown/);
    assert(await page.evaluate(()=>!GetPokemonAuditInfo(800,'Ultra',BuildPokemonAuditContext()).attackerIncluded));
    await page.setViewportSize({width:320,height:740});await fits();
    await page.locator('#audit-quality').selectOption('catch-unknown');
    assert(await page.locator('.audit-entry').count()>0);
    await page.evaluate(()=>LoadRaidLeaderboardAndUpdateURL());await ready(true);
    // Without active catch-XL eligibility, the new Mega leaderboard awards no points.
    const levelState=await page.evaluate(async()=>{
        const before=raidLeaderboardMatrix.attackers.map(r=>[r.key,r.matchups.map(m=>m.ratio)]);
        for(const row of raidLeaderboardMatrix.attackers)for(const m of row.matchups)
            m.xl=GetCatchXLMatch(row.xlProfile,raidLeaderboardMatrix.bosses[m.bossIndex].catch,1,true);
        RefreshRaidLeaderboardScores();
        return {before,after:raidLeaderboardMatrix.attackers.map(r=>[r.key,r.matchups.map(m=>m.ratio)]),
            qualifying:raidLeaderboardResult.rows.length};
    });
    assert.deepEqual(levelState.after,levelState.before);assert.equal(levelState.qualifying,0);
    await page.reload();
    await page.waitForFunction(()=>document.querySelector('#raid-title'),null,{timeout:120000});
    await page.evaluate(()=>LoadFAQAndUpdateURL());
    assert.deepEqual(errors,[]);
    console.log('Catch mappings, weighted XL coverage, filters, thresholds, counter badges, Ultra audit/copy and mobile:',JSON.stringify(verified));
} finally {await browser.close();}
