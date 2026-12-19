import assert from 'node:assert/strict';
import {test} from 'node:test';
import {announcementCandidates} from './game-announcements.mjs';

const card = {slug:'event-2027', published:'2026-12-01T00:00:00.000Z'};
const date = 'Saturday, January 9, 2027, from 2:00 p.m. to 5:00 p.m. local time';
const since = '2027-01-09T00:00:00.000Z';
function parse(content, schedule = date) {
    return announcementCandidates(`<article><h2>Event</h2><p>${schedule}</p>${content}</article>`, card);
}

test('paired Community Day attacks retain the correct owner and raid power', () => {
    assert.deepEqual(parse(`<h2>Featured Attack</h2><p>Evolve Charcadet during the event to get either
        an Armarouge that knows the Charged Attack Armor Cannon or a Ceruledge that knows the Charged Attack Bitter Blade.</p>
        <h3>Armor Cannon</h3><li>Trainer Battles: 90 power</li><li>Gyms and raids: 160 power</li>
        <h3>Bitter Blade</h3><li>Trainer Battles: 60 power</li><li>Gyms and raids: 75 power</li>`), [
        {kind:'move',name:'Armarouge',move:'Armor Cannon',power:160,since,elite:true},
        {kind:'move',name:'Ceruledge',move:'Bitter Blade',power:75,since,elite:true}
    ]);
});

test('Super Mega boss and unlock are distinct, challenge powers are ignored', () => {
    assert.deepEqual(parse(`<h2>Mega-Evolved Pokémon Debut</h2>
        <p>The following Pokémon will make its Pokémon GO debut in Super Mega Raids!</p><p>Mega Froslass*</p>
        <h2>New Mega Level: Super Max</h2><p>Increase Mega Froslass’s Mega Level to Super Max!</p>
        <p>Froslass will now be able to use an additional Charged Attack, Ice-type Weather Ball+, when it's Mega Evolved.</p>
        <li>Trainer Battles: 50 power</li><li>Raid Battles: 125 power</li>
        <h2>Global Challenge</h2><li>Raid Battles: 250 power</li>`), [
        {kind:'raid',name:'Mega Froslass',raidTier:8,since},
        {kind:'mega',name:'Mega Froslass',move:'Weather Ball+',power:125,since}
    ]);
});

test('raid listings and ordinary evolutions stay separate from Trainer Battle changes', () => {
    assert.deepEqual(parse(`<h2>Pokémon Debut</h2><p>Example will make its Pokémon GO debut in raids!</p>
        <p>You can evolve Example into Other.</p><p>Other can evolve into Altered during Trainer Battles.</p>
        <h2>Raids</h2><p>Three-Star Raids<br/>Example*</p>
        <h2>Attack Availability Update</h2>
        <p>Starting with the event and continuing afterwards, Example will be able to learn the Fast Attack Soak.</p>
        <p>Soak</p><li>Raid Battles: 6 power</li>`), [
        {kind:'raid',name:'Example',raidTier:3,since}, {kind:'form',name:'Other',since},
        {kind:'move',name:'Example',move:'Soak',fast:true,power:6,since}
    ]);
});

test('dates validate calendar, weekday, ordering, publication and delays', () => {
    const body = '<h2>Pokémon Debut</h2><p>Wishiwashi will make its Pokémon GO debut in Party Play encounters!</p>';
    assert.equal(parse(body,'Tuesday, January 19, at 10:00 a.m. to Monday, January 25, 2027, at 8:00 p.m. local time')[0].since,
        '2027-01-18T20:00:00.000Z');
    for (const [candidate] of [parse(body,'January 9'),parse(body,date.replace('Saturday','Monday')),
        parse(body,date.replace('5:00','1:00')), parse(body,date.replace('local time','PST')),
        parse(body,date.replace('January 9, 2027','January 10, 2026')),parse(body + '<p>Postponed!</p>'),
        parse(body,date + '</p><p>' + date)]) {
        assert.equal(candidate.since,null);
        assert(candidate.reason);
    }
});

test('missing and conflicting raid powers are held and unsupported subjects ignored', () => {
    const attack = '<h2>New Attack</h2><p>Example will now be able to learn the Fast Attack Soak.</p>';
    for (const extra of ['<p>Trainer Battles: 10 power</p>', '<p>Raid Battles: 12 power</p><p>Raid Battles: 20 power</p>']) {
        const [candidate] = parse(attack + extra);
        assert.equal(candidate.since,null);
        assert(candidate.reason);
    }
    assert.deepEqual(parse(`<script>${attack}</script><h2>Pokémon Debuts</h2>
        <p>Costumed Example will make its Pokémon GO debut!</p>
        <h2>Event Bonuses</h2><p>Example will now be able to learn the Fast Attack Soak.</p>`),[]);
    assert.throws(() => announcementCandidates('<p>missing article</p>',card));
});

test('conflicting Raid Day title and temporary power boosts cannot unlock anything', () => {
    const [boss, ...other] = parse(`<h2>A Mega Raid Day</h2><h2>Mega-Evolved Pokémon Debut</h2>
        <p>Mega B will make its Pokémon GO debut in Mega Raids!</p>
        <h2>New Attack</h2><p>Temporary boost during this event!</p>
        <p>Example will now be able to learn the Fast Attack Soak.</p><p>Raid Battles: 18 power</p>`);
    assert.deepEqual(other, []);
    assert.equal(boss.since,null);
    assert.match(boss.reason,/Conflicting/);
});
