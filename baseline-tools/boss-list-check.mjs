import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');

function fixture(preview = true) {
    const context = vm.createContext({performance, setTimeout, structuredClone});
    for (const name of ['dataload', 'settings', 'pokemon_enums', 'data-rules', 'pokemon_utils', 'catch-xl', 'raid-points', 'boss-list'])
        vm.runInContext(read('../scripts/' + name + '.js'), context);
    context.manifest = JSON.parse(read('../data/audit-overrides.json'));
    vm.runInContext(`
        const make = (id, form, raid_tier, released) => ({id, name:'Test', form, raid_tier, released,
            types:['Normal'], fm:['Tackle'], cm:['Body Slam'],
            stats:{baseAttack:100, baseDefense:100, baseStamina:100}});
        jb_source_pkm = [make(6,'Mega',8,true), make(9,'Mega',8,false),
            make(380,'Mega',6,true), make(150,'Mega',6,false),
            make(894,'Normal',7,true), make(895,'Normal',7,true),
            make(905,'Incarnate',7,true), make(905,'Normal',7,true),
            make(647,'Resolute',5,false), make(3,'Mega',4,true), make(65,'Mega',4,false),
            {...make(800,'Ultra',6,false),cm:['Struggle']}, make(890,'Eternamax',5,true),
            make(772,'Normal',5,false),
            ...GetPokemonForms(773).map(form => make(773,form,5,true)),
            make(1,'Normal',1,true)];
        jb_pkm = ApplyPokemonAuditOverrides(structuredClone(jb_source_pkm), manifest);
        jb_audit_manifest = manifest;
        jb_fm = [{name:'Tackle', duration:500}];
        jb_cm = [{name:'Body Slam', duration:1000}, {name:'Struggle', duration:1000}];
        jb_spec = [{id:65, form:'Mega', released:true}, make(718,'Mega',9,true),
            {id:905,form:'Incarnate',raid_tier:7}];
        settings_speculative = ${preview};
        if (settings_speculative) PatchSpeculative(true);
    `, context);
    const evaluate = expression => vm.runInContext(expression, context);
    const json = expression => JSON.parse(evaluate('JSON.stringify(' + expression + ')'));
    return {evaluate, json};
}

test('former Elite bosses use the five-star profile in current and preview data without changing raw records', () => {
    const {evaluate, json} = fixture();
    for (const future of [false, true]) for (const [id, form] of [[894,'Normal'], [895,'Normal'], [905,'Incarnate']]) {
        assert.equal(json(`GetCalculationPokemon(${future}).find(p=>p.id===${id}&&p.form==='${form}').raid_tier`), 5);
        assert.equal(json(`GetRaidStats(GetCalculationPokemon(${future}).find(p=>p.id===${id}&&p.form==='${form}')).hp`), 15000);
        assert.equal(json(`jb_source_pkm.find(p=>p.id===${id}&&p.form==='${form}').raid_tier`), 7);
    }
    assert.equal(json('jb_pkm.find(p=>p.id===905&&p.form==="Normal").raid_tier'), 5);
    evaluate('jb_pkm.find(p=>p.id===895).raid_tier=6;ApplyPokemonAuditOverrides(jb_pkm,manifest)');
    assert.equal(json('jb_pkm.find(p=>p.id===895).raid_tier'), 6, 'Only stale Elite tags should be corrected.');
});

test('Boss List categories partition the ranking pool once and retain current release status under preview', () => {
    const {evaluate, json} = fixture();
    assert.deepEqual(json('GetBossListGroups().map(g=>g.key)'),
        ['super-mega','legendary-mega','legendary','sub-legendary','mythical','ultra-beasts','mega']);
    const released = json('GetBossListGroups().flatMap(g=>g.released.map(PokemonDataKey))');
    const unreleased = json('GetBossListGroups().flatMap(g=>g.unreleased.map(PokemonDataKey))');
    assert(released.includes('905/Incarnate'));
    assert(unreleased.includes('65/Mega') && unreleased.includes('718/Mega'));
    assert(!released.includes('65/Mega') && !released.includes('718/Mega'));
    assert.deepEqual([...released].sort(), json('GetRaidBosses(null,null,false).map(PokemonDataKey).sort()'));
    const union = [...new Set(json('GetRaidBosses(null,null,false).concat(GetRaidBosses(null,null,true)).map(PokemonDataKey)'))].sort();
    assert.deepEqual([...released, ...unreleased].sort(), union);
    assert.equal(new Set([...released, ...unreleased]).size, released.length + unreleased.length);
    const before = json('GetBossListGroups()');
    evaluate('settings_include_unreleased=true');
    assert.deepEqual(json('GetBossListGroups()'), before, 'Raid Bosses availability is independent of the leaderboard toggle.');
});

test('species categories preserve the supplied distinctions and apply to every form without changing eligibility', () => {
    const {evaluate,json} = fixture();
    const cases = [
        [150,'Normal','legendary'], [483,'Origin','legendary'], [800,'Dawn_wings','legendary'],
        [888,'Crowned_sword','legendary'], [1007,'Normal','legendary'], [1008,'Normal','legendary'],
        [380,'Normal','sub-legendary'], [486,'Normal','sub-legendary'], [773,'Fire','sub-legendary'],
        ...[793,794,795,796,797,798,799,803,804,805,806].map(id => [id,'Normal','ultra-beasts']),
        [807,'Normal','mythical'], [905,'Therian','sub-legendary'],
        [151,'Normal','mythical'], [386,'Defense','mythical'], [493,'Dragon','mythical'],
        [649,'Shock','mythical'], [720,'Unbound','mythical'], [893,'Normal','mythical'],
        [1009,'Normal','paradox'], [1010,'Normal','paradox'], [1020,'Normal','paradox'],
        [1021,'Normal','paradox'], [1022,'Normal','paradox'], [1023,'Normal','paradox'],
    ];
    for (const [id,form,expected] of cases)
        assert.equal(json(`GetBossListSpeciesGroup({id:${id},form:'${form}'})`), expected, `${id}/${form}`);
    // Mega/Primal/Super profiles take precedence over a species' classification.
    assert.equal(json('GetBossListCategory(jb_pkm.find(p=>p.id===380))'), 'legendary-mega');
    assert.equal(json('GetBossListCategory(jb_pkm.find(p=>p.id===150))'), 'legendary-mega');
    const before = json('GetRaidBosses(null,null,true)');
    evaluate('GetBossListGroups()');
    assert.deepEqual(json('GetRaidBosses(null,null,true)'), before);
    assert(!json('GetBossListGroups().flatMap(g=>g.released.concat(g.unreleased)).some(p=>p.id===151)'));
});

test('an unclassified future five-star species remains listed visibly instead of being mislabeled or dropped', () => {
    const {evaluate,json} = fixture(false);
    evaluate('jb_pkm.push({...structuredClone(jb_pkm.find(p=>p.id===895)),id:25,form:"Normal",released:false})');
    assert.equal(json('GetBossListGroups().find(g=>g.key==="other").unreleased[0].id'), 25);
    assert.equal(json('GetBossListGroups().find(g=>g.key==="other").released.length'), 0);
});

test('Paradox appears only when the roster has an eligible form', () => {
    const {evaluate,json} = fixture(false);
    assert(!json('GetBossListGroups().some(g=>g.key==="paradox")'));
    evaluate('jb_pkm.push({...structuredClone(jb_pkm.find(p=>p.id===895)),id:1009,form:"Normal",released:false})');
    assert.deepEqual(json('GetBossListGroups().find(g=>g.key==="paradox").unreleased.map(p=>p.id)'), [1009]);
    evaluate('jb_pkm.find(p=>p.id===1009).cm=["Struggle"]');
    assert(!json('GetBossListGroups().some(g=>g.key==="paradox")'));
    for (const id of [1007,1008]) assert.equal(json(`GetBossListSpeciesGroup({id:${id}})`), 'legendary');
});

test('Boss names drop the Forme suffix while preserving meaningful form and Drive labels', () => {
    const {evaluate, json} = fixture();
    evaluate(read('../scripts/translation.js'));
    function useLocale(lang) {
        const locale = JSON.parse(read('../locales/' + lang + '.json'));
        locale.pokedata = JSON.parse(read('../locales/pokedata/' + lang + '.json'));
        evaluate(`currentLocale="${lang}"; translationMap=${JSON.stringify(locale)}`);
    }
    useLocale('en');
    evaluate('fallbackMap=translationMap');
    const parts = (id, form, name) => json(`PokemonNameParts(${JSON.stringify({id,form,name})})`);
    for (const [id, form, title, label] of [
        [905,'Incarnate','Enamorus','Incarnate'], [905,'Therian','Enamorus','Therian'],
        [642,'Incarnate','Thundurus','Incarnate'], [642,'Therian','Thundurus','Therian'],
        [150,'A','Mewtwo','Armored'], [150,'Normal','Mewtwo',''],
        [896,'Normal','Glastrier',''], [897,'Normal','Spectrier',''],
        [888,'Hero','Zacian','Hero of Many Battles'], [888,'Crowned_sword','Zacian','Crowned Sword'],
        [487,'Altered','Giratina','Altered'], [487,'Origin','Giratina','Origin'],
        [483,'Origin','Dialga','Origin'], [484,'Origin','Palkia','Origin'],
        [646,'Black','Kyurem','Black'], [720,'Unbound','Hoopa','Unbound'],
        [647,'Resolute','Keldeo','Resolute'], [26,'Alola','Raichu','Alolan'],
        [386,'Normal','Deoxys','Normal'], [386,'Defense','Deoxys','Defense'],
        [386,'Attack','Deoxys','Attack'], [386,'Speed','Deoxys','Speed'],
        [649,'Normal','Genesect',''], [649,'Shock','Genesect','Shock Drive'],
        [493,'Normal','Arceus',''], [493,'Electric','Arceus','Electric'],
        [493,'Grass','Arceus','Grass'],
        [670,'Mega','Mega Floette','Eternal Flower'],
        [383,'Mega','Primal Groudon',''], [381,'Mega','Mega Latios',''], [6,'MegaY','Mega Charizard Y',''],
    ]) assert.deepEqual(parts(id, form, title), {title, label}, id + '/' + form);
    assert.equal(evaluate('GetFormText(905, "Therian")'), 'Therian Forme', 'Keep the Pokédex label intact.');
    assert.equal(evaluate('GetFormText(493, "Electric")'), 'Electric-type');
    assert.equal(evaluate('GetFormText(649, "Normal")'), 'No Drive');
    const name = (id, form, name) => evaluate(`PokemonDisplayName(${JSON.stringify({id,form,name})})`);
    assert.equal(name(150,'Mega','Mega Mewtwo X'), 'Mega Mewtwo X');
    assert.equal(name(646,'White','Kyurem'), 'White Kyurem');
    assert.equal(name(800,'Dawn_wings','Necrozma'), 'Dawn Wings Necrozma');
    assert.equal(name(720,'Unbound','Hoopa'), 'Hoopa Unbound');
    assert.equal(name(800,'Ultra','Ultra Necrozma'), 'Ultra Necrozma');
    useLocale('es');
    assert.equal(name(646,'White','Kyurem'), 'Kyurem Blanco');
    assert.equal(parts(493,'Electric').label, 'Eléctrico');
    assert.equal(parts(649,'Normal').label, '');
    assert.equal(parts(646,'White').label, 'Blanco');
    assert.equal(parts(905,'Therian').label, 'Forma Tótem');
    useLocale('fr');
    assert.equal(parts(386,'Attack').label, 'Forme Attaque');
    assert.equal(parts(386,'Speed').label, 'Forme Vitesse');
    assert.equal(parts(386,'Defense').label, 'Forme Défense');
    useLocale('de');
    assert.equal(parts(386,'Defense').label, 'Verteidigungsform');
    useLocale('it');
    assert.equal(parts(386,'Defense').label, 'Forma Difesa');
});

test('Preview flames follow released Shadow forms, independent of raid debut and simulated availability', () => {
    const {evaluate, json} = fixture(false);
    evaluate(`
        jb_source_pkm.push(
            {...make(484,'Normal',5,true), shadow:true, raid_released:false},
            {...make(484,'Origin',5,true), shadow:false},
            {...make(150,'A',5,true), shadow:'false'},
            {...make(150,'Normal',5,false), shadow:true},
            {...make(487,'Altered',5,true), shadow:true}
        );
        jb_source_pkm.find(p=>p.id===380).shadow = true;
        jb_pkm = structuredClone(jb_source_pkm);
        jb_spec = [{id:484,form:'Origin',shadow:true}, {id:150,form:'Normal',released:true}];
    `);
    const expected = ['484/Normal','487/Altered'];
    const marked = () => json('jb_pkm.filter(HasReleasedBossShadow).map(PokemonDataKey).sort()');
    assert.deepEqual(marked(), expected);
    evaluate('settings_speculative=true; PatchSpeculative(true); settings_include_unreleased=true');
    evaluate('jb_pkm.find(p=>p.id===487).shadow=false');
    assert.deepEqual(marked(), expected);
});

test('Boss List honors preview settings and excludes placeholders, unsupported aliases, low tiers and Max-only forms', () => {
    for (const preview of [false,true]) {
        const {json} = fixture(preview);
        const keys = json('GetBossListGroups().flatMap(g=>g.released.concat(g.unreleased).map(PokemonDataKey))');
        for (const key of ['800/Ultra','890/Eternamax','905/Normal','1/Normal']) assert(!keys.includes(key), key);
        assert.equal(keys.includes('718/Mega'), preview);
        assert(json('GetBossListGroups().every(g=>g.released.concat(g.unreleased).every(p=>GetRaidStats(p).hp===g.hp))'));
    }
});

test('Silvally remains usable as an attacker while only Type: Null enters the projected boss pool', () => {
    for (const preview of [false, true]) {
        const {json} = fixture(preview);
        assert.equal(json('jb_source_pkm.filter(p => p.id === 773 && p.raid_tier === 5).length'), 18);
        for (const future of [false, true]) {
            assert.equal(json(`GetCalculationPokemon(${future}).filter(p => p.id === 773
                && IsPokemonCalculationEligible(p, ${future}) && !p.raid_tier).length`), 18);
            assert.deepEqual(json(`GetRaidBosses(null, null, ${future})
                .filter(p => [772, 773].includes(p.id)).map(PokemonDataKey)`), future ? ['772/Normal'] : []);
        }
    }
});

function partyFixture() {
    const {evaluate,json} = fixture(false);
    evaluate(`
        const boss = {id:6,form:'Mega',types:['Fire','Dragon'],_catchXLProjected:false};
        const base = {id:6,form:'Normal',types:['Fire','Flying']};
        const mega = {form:'Mega', released:true, raid_tier:4, super_max_released:true, _catchXLProjected:false};
        const flying = {...mega, id:18, types:['Flying']};
        const locked = {...mega, id:142, types:['Flying'], raid_tier:8, super_max_released:false};
        const dragon = {...mega, id:381, types:['Dragon']};
        const fire = {...mega, id:229, types:['Fire']};
        const roster = [base, flying, dragon, fire, locked];
        // Ascending native ratings. The top Dragon matches the battle but not the catch.
        const ranked = [fire, ...[1,2,3,4,5,6].map(id=>({id,form:'Normal'})),
            flying, {id:6,form:'Normal',shadow:true}, locked, dragon]
            .map((p,rat)=>({id:p.id,form:p.form,shadow:!!p.shadow,rat:rat+1}));
        const partyAt = (level, future = false) => RankRaidCounters(ranked,roster,boss,level,future).party;
    `);
    return {evaluate,json};
}

test('a projected catch can use a current XL booster with Unreleased off', () => {
    const {evaluate,json} = partyFixture();
    evaluate('boss._catchXLProjected = true');
    assert.deepEqual(json('partyAt(4).map(p=>p.id)'),[6,18,5,4,3,2]);
    assert.equal(evaluate('partyAt(4)[1].projected'),false, 'The catch is projected, the current booster is not.');
    assert.deepEqual(json('partyAt(1).map(p=>p.id)'),[6,5,4,3,2,1]);
    assert.equal(evaluate('partyAt(4,true)[0].id'),142);
});

test('party keeps one current Level 4 catch match in native order among five unique attackers', () => {
    const {evaluate,json} = partyFixture();
    const before = json('[ranked,roster]');
    assert.deepEqual(json('partyAt(4).map(p=>p.id)'),[6,18,5,4,3,2]);
    assert.equal(evaluate('partyAt(4)[0].shadow'),true);
    assert.deepEqual(json('partyAt(2).map(p=>p.id)'),[6,18,5,4,3,2]);
    assert.deepEqual(json('[ranked,roster]'),before);
    // Tied counters retain the Pokédex traversal order.
    evaluate('ranked[7].rat = ranked[8].rat');
    assert.deepEqual(json('partyAt(4).map(p=>p.id)'),[6,18,5,4,3,2]);
});

test('a lower matching Mega still makes the team and six attackers fill a party without one', () => {
    const {evaluate,json} = partyFixture();
    evaluate('flying._catchXLProjected = true');
    assert.deepEqual(json('partyAt(4).map(p=>p.id)'),[6,5,4,3,2,229]);
    assert.deepEqual(json('partyAt(1).map(p=>p.id)'),[6,5,4,3,2,1]);
    evaluate('fire.released = false');
    assert.deepEqual(json('partyAt(4).map(p=>p.id)'),[6,5,4,3,2,1]);
    assert.deepEqual(json('RankRaidCounters(ranked,[flying,dragon],boss,4,true).party.map(p=>p.id)'),[6,5,4,3,2,1]);
});

test('Unreleased can put a projected Level 4 in first place without changing current eligibility', () => {
    const {evaluate,json} = partyFixture();
    assert.deepEqual(json('partyAt(4,true).map(p=>p.id)'),[142,6,5,4,3,2]);
    assert.equal(evaluate('partyAt(4,true)[0].projected'),true);
    evaluate('locked.released = false; locked._catchXLProjected = true');
    assert.equal(evaluate('partyAt(4,true)[0].projected'),true);
    assert.deepEqual(json('partyAt(4).map(p=>p.id)'),[6,18,5,4,3,2]);
});

test('party highlights use the best non-Mega, including Shadows, even when a Mega leads', () => {
    const {evaluate,json} = partyFixture();
    evaluate(`
        ranked[8].rat = 10;
        ranked[7].rat = 9.5;
        ranked[6].rat = 9.496;
        ranked[9].rat = 12;
        SetXLStrongThreshold(100);
    `);
    assert.deepEqual(json('partyAt(4,true).slice(0,2).map(p=>[p.ratio,p.strong])'), [[1.2,true],[1,true]]);
    assert.deepEqual(json('partyAt(4).slice(0,2).map(p=>[p.ratio,p.strong])'), [[1,true],[.95,true]]);
    evaluate('ranked[7].rat = 9.499');
    assert.equal(evaluate('partyAt(4)[1].strong'), false, 'Do not round up to the highlight threshold.');
    assert.equal(evaluate('RankRaidCounters([ranked[7]],roster,boss,4,false).party[0].strong'), false);
    assert.deepEqual(json('RankRaidCounters([],roster,boss,4,false).party'), []);
});

test('party percentages round directly to whole numbers without changing highlights', () => {
    const {evaluate,json} = fixture(false);
    evaluate(`let currentLocale = 'en';
        const percent = ratio => BossPartyPercent({ratio, strong:RaidAttackerPointValue(ratio) > 0});`);
    assert.deepEqual(json('[null, .9449, .945, .9495882, .95, .9676, .9996, 1, 1.216].map(percent)'),
        ['', '94%', '95%', '95%', '95%', '97%', '100%', '100%', '122%']);
    evaluate("currentLocale = 'fr'");
    assert.equal(evaluate('percent(.9058)'), '91%');
});

test('weaknesses follow visible charged moves in display order, including transformations', () => {
    const {evaluate,json} = fixture(false);
    evaluate(`
        const types = ['Bug','Ghost','Dark','Fairy','Steel'];
        // First to last as displayed. Ignore repeated types, neutral moves and fast moves.
        const counters = [
            {cm_type:'Bug'}, {cm_type:'Dark'}, {cm_type:'Dark'}, {cm_type:'Dark'},
            {cm_type:'Dark'}, {cm_type:'Dark'}, {cm_type:'Ghost',shadow:true,fm_type:'Bug'},
            {cm_type:'Water'}, {cm_type:'Steel',form:'Ultra'}, {cm_type:'Bug',form:'Primal'},
            {cm_type:'Fairy',form:'Mega'}
        ];
    `);
    const before = json('[types,counters]');
    assert.deepEqual(json('OrderBossWeaknesses(types,counters)'), ['Bug','Dark','Ghost','Steel','Fairy']);
    assert.deepEqual(json('OrderBossWeaknesses(types,counters.slice(6,9))'), ['Ghost','Steel','Bug','Dark','Fairy']);
    assert.deepEqual(json('OrderBossWeaknesses(types,counters.slice(-2))'), ['Bug','Fairy','Ghost','Dark','Steel']);
    assert.deepEqual(json('OrderBossWeaknesses(types,[])'), before[0]);
    assert.deepEqual(json('OrderBossWeaknesses([],counters)'), []);
    assert.deepEqual(json('[types,counters]'), before);
});

test('All keeps the best build for each form, all transformations and the same damage benchmark', () => {
    const {evaluate, json} = partyFixture();
    evaluate('ranked.unshift({...ranked[7], rat:.5})');
    const all = 'RankRaidCounters(ranked,roster,boss,4,false).ranked';
    assert.deepEqual(json(all + '.map(c=>c.id)'), [381,142,6,18,5,4,3,2,1,229]);
    assert.deepEqual(json(all + '.filter(c=>c.xl).map(c=>c.id)'), [142,18,229]);
    assert.deepEqual(json(all + '.filter(c=>c.unlocked).map(c=>c.id)'), [381,18,229]);
    assert.deepEqual(json(all + '.filter(c=>c.strong).map(c=>c.id)'), [381,142,6]);
    assert.deepEqual(json(all + '.slice(0,3).map(c=>c.ratio)'), [11/9,10/9,1]);
    assert.equal(evaluate(all + '[2].shadow'), true);
    evaluate('base.types = []');
    assert.deepEqual(json(all + '.filter(c=>c.xl)'), [], 'Unknown catches cannot award candy.');
});
