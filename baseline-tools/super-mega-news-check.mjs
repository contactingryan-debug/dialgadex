import test from 'node:test';
import assert from 'node:assert/strict';
import {superMegaNews} from './super-mega-news.mjs';

const slug = 'sample-super-mega-raid-day-2027';
const roster = [{id:123, form:'Mega', name:'Mega Sample'}];
const story = `<article>
    <h2>Sample Super Mega Raid Day</h2>
    <p>Saturday, January 9, 2027, from 2:00 p.m. to 5:00 p.m. local time</p>
    <h2>Mega-Evolved Pokémon Debut</h2>
    <p>The following Pokémon will make its Pokémon GO debut in Super Mega Raids!</p>
    <p><strong>Mega Sample</strong>*</p>
    <p>*If you’re lucky, you may encounter a Shiny one!</p>
    <h2>New Mega Level: Super Max</h2><p>Mega Sample can learn Wave+.</p>
    <h2>Global Challenge</h2><p>Friday, January 8, 2027</p>
</article>`;

test('single named debut uses the event start in the last time zone', () => {
    assert.deepEqual(superMegaNews(story, slug, roster), {warnings:[], events:[
        {key:'123/Mega', name:'Mega Sample', slug, date:'2027-01-09', since:'2027-01-10T02:00:00.000Z'}
    ]});
});

test('Super Max, plus attacks and hidden markup cannot establish a raid', () => {
    const other = '<article><h2>Super Max Debut</h2><p>Mega Sample can learn Wave+.</p></article>';
    for (const prefix of ['', '<!--' + story + '-->', '<script>' + story + '</script>'])
        assert.deepEqual(superMegaNews(prefix + other, 'holiday', roster), {events:[],warnings:[]});
});

test('conflicting or incomplete evidence goes to review', () => {
    for (const [html, source = slug, forms = roster] of [
        [story.replace('Saturday','Sunday')], [story.replace('January 9','February 30')],
        [story.replace('2:00','6:00')], [story.replace('local time','PST')],
        [story.replace('Mega Sample','Mega Other')], [story.replace('in Super Mega Raids','in Mega Raids')],
        [story.replace('</strong>*</p>', '</strong>*</p><p>Mega Other</p>')],
        [story.replace('Global Challenge','Event postponed')], [story.replace('</article>',story + '</article>')],
        [story,slug.replace('sample','other')], [story,slug.replace('2027','2026')],
        [story,slug,[]], [story,slug,[...roster,{...roster[0],form:'MegaY'}]],
        [story,slug,[{...roster[0],form:'Normal'}]], ['<article>Super Mega Raids</article>']
    ]) {
        const {events, warnings} = superMegaNews(html, source, forms);
        assert.deepEqual(events, []);
        assert.equal(warnings.length, 1);
        assert(warnings[0].includes(source));
    }
});
