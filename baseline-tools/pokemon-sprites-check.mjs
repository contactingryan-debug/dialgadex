import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const {species} = JSON.parse(read('locales/pokedata/en.json'));
const context = vm.createContext({performance, UntranslatedSpeciesName:id => species[id]});
for (const name of ['dataload', 'pokemon_enums', 'pokemon_utils', 'pokemon-sprites'])
    vm.runInContext(read('scripts/' + name + '.js'), context);
const {GetPokemonForms, GetPokemonIconCoords, GetPokemonSpriteSources:sources, PokemonSpriteKey:key} = context;
const forms = species.flatMap((_, id) => id ? Array.from(GetPokemonForms(id), form => [id,form]) : []);

test('animation and still coverage for every supported form in both colors', () => {
    const shared = new Map(), go = [], shinyStills = [];
    for (const [id, form] of forms) {
        const pair = id + '/' + form;
        const file = key(id, form);
        if (!file) go.push(pair);
        else {
            if (!shared.has(file)) shared.set(file, []);
            shared.get(file).push(pair);
        }
        for (const shiny of [false, true]) {
            const moving = sources(id, form, shiny, false);
            const still = sources(id, form, shiny, true);
            assert(!still.some(url => url.endsWith('.gif')), pair);
            assert.equal(new Set(moving).size, moving.length, pair);
            assert.deepEqual(moving.filter(url => !url.endsWith('.gif')), still, pair);
            assert.equal(still[0].includes('/black-white/'), Boolean(file), pair);
            assert(still[0].endsWith('.png'), pair);
            assert.equal(still[0].includes('shiny'), shiny, pair);
            if (!file) continue;
            if (shiny && !moving[0].endsWith('.gif')) shinyStills.push(pair);
            else {
                const path = '/black-white/animated/' + (shiny ? 'shiny/' : '') + file + '.gif';
                assert(moving[0].endsWith(path) && moving[1].endsWith(path), pair);
                assert.notEqual(new URL(moving[0]).host, new URL(moving[1]).host, pair);
            }
        }
    }
    assert.equal(forms.length, 1388);
    assert.equal(shared.size, 1381);
    assert.deepEqual([...shared.values()].filter(group => group.length > 1), [
        ['249/Normal','249/S'], ['250/Normal','250/S'],
        ['1012/Counterfeit','1012/Artisan'], ['1013/Unremarkable','1013/Masterpiece'],
    ]);
    assert.deepEqual(go, ['25/Flying_01','25/Horizons','150/A']);
    assert.deepEqual(shinyStills.sort(), ['351/Rainy','351/Snowy','351/Sunny','675/Normal','679/Normal','687/Normal']);
});

test('form identity survives aliases, GO fallbacks and new forms', () => {
    for (const [id, form, file] of [[6,'Mega','10034'],[6,'MegaY','10035'],[26,'MegaY','10305'],
        [359,'MegaZ','10307'],[382,'Mega','10077'],[484,'Origin','10246'],[493,'Normal','493-normal'],
        [609,'Mega','10291'],[678,'Mega','10314'],[716,'Normal','716-active'],[999,'Normal','10263']])
        assert.equal(key(id, form), file);
    for (const [id, form] of [[201,'A'],[412,'Plant'],[421,'Overcast'],[422,'West_sea'],[423,'West_sea'],
        [493,'Normal'],[585,'Spring'],[586,'Spring']])
        assert(sources(id, form, true, true)[0].endsWith('/shiny/' + id + '.png'));
    for (const [id, form, name, icon] of [[25,'Flying_01','pikachu-flying01','Pikachu-GO-Flying'],
        [25,'Horizons','pikachu-horizons','Pikachu-GO-Captain'], [150,'A','mewtwo-a','Mewtwo-GO-Armor']]) {
        for (const shiny of [false, true]) {
            const urls = sources(id, form, shiny);
            assert.equal(urls.length, 4);
            const path = shiny ? '/pogo-shiny-256/' : '/pogo-256/';
            assert(urls.slice(0,2).every(url => url.endsWith(path + name + '.png')));
            assert(urls.slice(2).every(url => decodeURI(url).endsWith('/' + icon + (shiny ? '-★' : '') + '.png')));
        }
    }
    assert(sources(150,'New_form').every(url => url.endsWith('/pogo-256/mewtwo-newform.png')));
    assert(sources(150,'New_form',true).every(url => url.endsWith('/pogo-shiny-256/mewtwo-newform.png')));
    assert(sources(609, 'Mega').includes('imgs/pokemon/chandelure-mega.png'));
    assert(!sources(609, 'Mega', true).includes('imgs/pokemon/chandelure-mega.png'));
});

test('compact sheet maps each transformation to a distinct tile', () => {
    const tile = (id, form) => {
        const {x,y} = GetPokemonIconCoords(id, form);
        return -(x / 40 + y / 30 * 12);
    };
    const megas = forms.filter(([,form]) => form.startsWith('Mega'));
    assert.equal(new Set(megas.map(pair => tile(...pair))).size, 95);
    for (const [id,form] of megas) assert(tile(id, form) >= 1320, id + '/' + form);
    assert.equal(tile(478,'Mega'), 1411);
    assert.equal(tile(678,'Mega'), 1440);
    assert.equal(tile(666,'Poke_ball'), 1117);
    assert.equal(tile(902,'Female'), 1254);
    assert.equal(tile(890,'Eternamax'), 1396);
    assert.equal(tile(999,'Normal'), 1268);
});
