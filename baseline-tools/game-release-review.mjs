// Release decisions are scoped to an exact form, move or raid tier. This
// module never infers a live release from the clock, the GM or a calendar.
import {feeds, rules} from './freshness-model.mjs';
import {newsCards, newsURL} from './freshness-news.mjs';
import {announcementCandidates} from './game-announcements.mjs';
import {corroborate} from './game-release-proof.mjs';
import {liveSource} from './game-live-source.mjs';
import {indexGameMaster, plan, matchesForm} from './game-master-map.mjs';

const [roster, preview, fast, charged] = feeds;
const keyOf = p => p.id + '/' + p.form;
const slugOK = slug => typeof slug === 'string' && /^[a-z0-9_-]{1,128}$/.test(slug);
const normal = s => s.toUpperCase().replace(/[^A-Z0-9]/g,'');
const one = rows => rows.length === 1 ? rows[0] : undefined;
const unit = r => [r.kind,r.key || r.name,r.move || ''].join('/');
const same = (a,b) => a.slug === b.slug && unit(a) === unit(b);
const delay = /postpon|cancel(?:l?ed|lation)|reschedul|delay(?:ed|s)?\b|suspend|new (?:event )?date|pushed back|no longer available/i;

async function readArticles(get, now, prior) {
    let cards;
    try { cards = newsCards((await get(newsURL)).toString(), new Date(now).toISOString()); }
    catch { cards = []; }
    const sources = new Map(cards.map(c => [c.slug,c]));
    for (const r of prior) {
        if (!sources.has(r.slug) && r.status !== 'Live' && !r.hold && r.published)
            sources.set(r.slug, {slug:r.slug, published:r.published});
    }
    const pages = [], delays = [];
    let complete = cards.length > 0;
    const items = [...sources.values()].filter(c => slugOK(c.slug));
    for (let i=0; i<items.length; i+=4) {
        const batch = await Promise.all(items.slice(i,i+4).map(async card => {
            try {
                const html = (await get(newsURL + '/' + card.slug)).toString();
                const facts = announcementCandidates(html,card);
                return {...card, html, facts};
            } catch { return null; }
        }));
        for (const page of batch) {
            if (!page) { complete = false; continue; }
            const text = page.html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1]
                ?.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ') || '';
            if (delay.test(text)) delays.push(text.toLowerCase());
            pages.push(page);
        }
    }
    return {pages, delays, complete};
}

// Reviewed exceptions cover type-dependent attacks, multi-city events and
// other cases where a generic English name does not specify a unique form.
function scheduled(forms, releases) {
    const result = [];
    for (const rule of [...plan.forms, ...plan.moves]) {
        const {event:slug, since, power} = rule;
        if (!slug) continue;
        const key = rule.key || rule.previewFor;
        const name = forms.get(key)?.name || key;
        const base = {slug, since, key, name, reviewed:true};
        if (releases[slug]?.status === 'held') base.hold = 'Changed or delayed official announcement';
        if (rule.previewFor) result.push({...base,kind:'move',move:rule.name,power,moveId:rule.id,field:rule.previewField});
        else {
            if (key === '772/Normal' || key === '478/Mega')
                result.push({...base,kind:'raid',raidTier:key === '772/Normal' ? 5 : 8});
            if (!rule.move || key === '478/Mega') result.push({...base,kind:'form'});
            if (rule.move) result.push({...base,kind:'mega',move:rule.move,power});
        }
    }
    return result;
}

function alreadyKnown(row, p) {
    if (!p?.released) return false;
    if (row.kind === 'form') return true;
    if (row.kind === 'raid') return p.raid_released !== false && p.raid_tier === row.raidTier;
    if (row.kind === 'mega') return p.temp_cm?.includes(row.move) && p.super_max_released !== false;
    return ['cm','fm','elite_cm','elite_fm'].some(k => p[k]?.includes(row.move));
}

// A retrospective post can list existing moves under display names. This
// check can only discard a repeat. It never selects a form for promotion.
function repeatAttack(fact, before) {
    if (fact.kind !== 'move') return false;
    const region = /^(Alolan|Hisuian|Galarian|Paldean) (.+)$/.exec(fact.name);
    const label = {Alolan:'Alola',Hisuian:'Hisuian',Galarian:'Galarian',Paldean:'Paldean'};
    const matches = before.filter(p => p.name === (region?.[2] ?? fact.name) &&
        (region ? p.form === label[region[1]] : !Object.values(label).includes(p.form)));
    const fields = fact.fast ? ['fm','elite_fm'] : ['cm','elite_cm'];
    return matches.length > 0 && matches.every(p => p.released &&
        fields.some(k => p[k]?.some(n => normal(n) === normal(fact.move))));
}

function discover({pages, delays}, forms, previous, releases, superMegaRaids) {
    const before = previous?.data?.[roster] || [];
    const prior = previous?.releaseReviews || [];
    const rows = scheduled(forms,releases);
    const managed = new Set(rows.map(r => r.slug));
    for (const {slug,published,facts} of pages) {
        if (managed.has(slug)) continue;
        for (const fact of facts) {
            const p = one([...forms.values()].filter(p => p.name === fact.name));
            const row = {...fact, slug, published};
            if (!p && repeatAttack(fact,before)) continue;
            if (p) {
                row.key = keyOf(p);
                if (p.class === 'POKEMON_CLASS_LEGENDARY' && [4,8].includes(row.raidTier))
                    row.raidTier = row.raidTier === 4 ? 6 : 9;
            }
            if (row.kind === 'raid' && [8,9].includes(row.raidTier)) {
                const event = superMegaRaids.find(e => e.key === row.key && e.slug === slug);
                if (event) {
                    row.since = event.since;
                    row.superRaid = true;
                    if (event.status === 'held') row.hold = 'Super Mega announcement changed';
                } else row.reason = 'Super Mega raid requires an exact Raid Day match';
            }
            const earlier = prior.find(r => same(row,r));
            if (earlier?.powerOnly) row.powerOnly = true;
            if (p && !row.superRaid && !earlier && alreadyKnown(row,before.find(a => keyOf(a) === row.key))) {
                // A late article can confirm a power already on the roster.
                // Keep it out of every availability decision.
                if (row.kind !== 'mega' || prior.some(r => unit(r) === unit(row)) ||
                    rules['plus-move-projections.json'].assignments.some(r => keyOf(r) === row.key && r.publishedPower))
                    continue;
                row.powerOnly = true;
            }
            if (!p) row.reason = 'Missing or ambiguous form';
            // An alternate post cannot unlock a separately reviewed event.
            if (rows.some(r => r.reviewed && unit(row) === unit(r))) continue;
            if (!rows.some(r => same(row,r) && r.since === row.since && r.power === row.power &&
                    r.raidTier === row.raidTier)) rows.push(row);
        }
    }
    // The dedicated Raid Day parser also handles formats without a generic debut section.
    for (const event of superMegaRaids) {
        const {slug,key,name,since,tier:raidTier} = event;
        if (managed.has(slug) || event.status === 'confirmed' ||
            rows.some(r => r.slug === slug && r.kind === 'raid' && r.key === key)) continue;
        const row = {slug,key,name,since,raidTier,kind:'raid',superRaid:true};
        if (event.status === 'held') row.hold = 'Super Mega announcement changed';
        rows.push(row);
    }
    for (const old of prior) {
        if (old.reviewed || !slugOK(old.slug) || (!old.key && repeatAttack(old,before))) continue;
        if (!old.key && rows.some(r => r.key && r.slug === old.slug && r.kind === old.kind &&
                r.name === old.name && r.move === old.move)) continue;
        const i = rows.findIndex(row => same(row,old));
        const current = rows[i];
        if (old.status === 'Live' || old.hold) {
            if (i < 0) rows.push({...old});
            else rows[i] = {...old};
        } else if (!current) {
            const found = pages.some(p => p.slug === old.slug);
            rows.push({...old, ...(found ? {hold:'Announcement no longer matches'} : {})});
        } else if (old.since !== current.since || old.power !== current.power ||
                old.raidTier !== current.raidTier || old.elite !== current.elite || old.fast !== current.fast) {
            current.hold = 'Official announcement changed';
        }
    }
    for (const r of rows) {
        if (r.status === 'Live' || r.reviewed) continue;
        if (rows.some(other => other !== r && unit(other) === unit(r)))
            r.hold = 'Conflicting release announcements';
        if (delays.some(text => text.includes(r.name.replace(/^Mega /,'').toLowerCase())))
            r.hold = 'Possible postponement or cancellation';
    }
    return rows;
}

function gameMatch(r, p, gm, data, old) {
    if (!p) return false;
    const entries = gm.pokemon.get(r.key.toUpperCase());
    const learnset = !!(p.fm?.length && p.cm?.length);
    if (!matchesForm(p, entries) || (!learnset && r.kind !== 'mega')) return false;
    if (r.kind === 'raid' || r.kind === 'form') return true;
    if (r.kind === 'mega') {
        const special = gm.specials.get(r.key.toUpperCase());
        if (!special || !special.vfxName || !entries.every(e => e.special === special.movementId)) return false;
        const parent = one(data[charged].filter(m => !m.mega_temp && gm.moves.get(m.id)?.vfxName === special.vfxName &&
            gm.moves.get(m.id)?.pokemonType === special.pokemonType));
        if (!parent || ![parent.name, parent.name.replace(' ' + parent.type,'')].includes(r.move.slice(0,-1))) return false;
        r.baseMove = parent.name;
        r.type = parent.type;
        const valid = special.energyDelta < 0 && special.durationMs > 0 && special.power > 0;
        // Record the matched GM inputs before launch, even when the roster
        // still has preview stats. A later event boost cannot replace a
        // verified observation or serve as first confirmation of a power.
        const prior = old?.name === r.name && old.baseMove === r.baseMove && old.type === r.type
            ? old.powerInputs : undefined;
        // A carried-forward row can still have the previous launch check's
        // reason during a news outage. Preserve its verified inputs only.
        if (valid && !r.reviewed && !r.hold && r.since && !r.fast && (prior || !r.reason)) {
            const attack = entries[0].stats.baseAttack;
            const durationMs = gm.moves.get(parent.id).durationMs;
            if (prior && special.power >= r.power) r.powerInputs = prior;
            else if (special.power === r.power && Number.isSafeInteger(attack) && attack > 0 && attack < 2000 &&
                Number.isSafeInteger(durationMs) && durationMs > 0 && durationMs <= 60000)
                r.powerInputs = {attack,durationMs};
        }
        if (!r.reviewed && special.power !== r.power) r.reason = 'Conflicting permanent Mega power';
        if (r.powerInputs && !learnset && !r.reason) r.reason = 'Awaiting form learnset';
        return valid && learnset;
    }
    const match = one([...gm.moves].filter(([id, move]) => (!r.moveId || id === r.moveId)
        && normal(move.code.replace(/_FAST$/,'')) === normal(r.move)));
    if (!match) return false;
    const [id, m] = match;
    const field = m.code.endsWith('_FAST') ? 'fm' : 'cm';
    if (!r.reviewed && !!r.fast !== (field === 'fm')) {
        r.reason = 'Conflicting attack category';
        return false;
    }
    const table = data[field === 'fm' ? fast : charged];
    if (table.some(x => (x.id === id || x.name === r.move) && (x.id !== id || x.name !== r.move))) {
        r.reason = 'Conflicting move identity';
        return false;
    }
    r.moveId = id;
    r.field ||= (r.elite ? 'elite_' : '') + field;
    if (!r.reviewed && m.power !== r.power) r.reason = 'Conflicting permanent move power';
    return m.power > 0 && m.durationMs > 0 && (field === 'fm' ? m.energyDelta > 0 : m.energyDelta < 0);
}

export async function reviewAnnouncements({get, now, previous, records, data, releases, superMegaRaids = [],
        resources, token, proof = corroborate, species = liveSource}) {
    const prior = previous?.releaseReviews || [];
    const news = await readArticles(get,now,prior);
    const forms = new Map([...data[preview],...data[roster]].map(p => [keyOf(p),p]));
    const reviews = discover(news,forms,previous,releases,superMegaRaids);
    const gm = indexGameMaster(records);
    const due = [];
    for (const r of reviews) {
        const p = forms.get(r.key);
        const old = prior.find(a => same(a,r) && a.since === r.since && a.power === r.power && a.raidTier === r.raidTier);
        delete r.powerInputs;
        const match = gameMatch(r,p,gm,data,old);
        delete r.awaitingProof;
        r.status = 'Announced';
        if (r.reason || r.hold || !r.since || !r.key) r.status = 'Needs review';
        else if (match && !r.powerOnly) {
            r.status = 'Scheduled';
            if (Date.parse(r.since) > now) continue;
            if (old?.status === 'Live' && old.evidence && Date.parse(old.observedAt) >= Date.parse(r.since) && Date.parse(old.observedAt) <= now) {
                Object.assign(r, {status:'Live', evidence:old.evidence, observedAt:old.observedAt, source:old.source});
                continue;
            }
            if (!news.complete && !r.reviewed) {
                r.status = 'Needs review';
                r.reason = 'Official news incomplete';
            } else due.push(r);
        } else if (!match && Date.parse(r.since) <= now) {
            r.status = 'Needs review';
            r.reason = 'Waiting for a matching Game Master record';
        }
    }
    if (due.length) {
        const [reports, flags] = await Promise.all([
            proof({candidates:due,pages:news.pages,data,resources,now,token,get}),
            species({candidates:due,now,token,get})
        ]);
        for (const [i,r] of due.entries()) {
            // A form flag alone cannot grant a move. The extra assignment
            // must match the announcement and permanent GM power exactly.
            const plus = r.kind === 'mega' && gm.specials.get(r.key.toUpperCase())?.power === r.power &&
                (!r.reviewed || ['matched','confirmed'].includes(releases[r.slug]?.status));
            const flag = flags.find(x => x.key === r.key &&
                ((r.kind === 'form' && !x.move) || (plus && x.move === r.move)));
            const report = reports[i] || (flag && {evidence:'PvPoke',observedAt:flag.since,source:flag.source});
            if (report && Date.parse(report.observedAt) >= Date.parse(r.since) && Date.parse(report.observedAt) <= now) {
                Object.assign(r, report, {status:'Live'});
            } else {
                r.status = 'Needs review';
                r.reason = 'Awaiting post-start confirmation';
                if (!r.reviewed && ['move','mega'].includes(r.kind)) r.awaitingProof = true;
            }
        }
    }
    // The exact assignment check also verified a released owner. Only
    // corroborate a matching, independently eligible form in this event.
    for (const form of due.filter(r => r.kind === 'form' && r.status !== 'Live')) {
        const plus = due.find(r => r.kind === 'mega' && r.key === form.key && r.slug === form.slug &&
            r.since === form.since && r.status === 'Live' && r.evidence === 'PvPoke');
        if (plus) {
            delete form.reason;
            Object.assign(form, {status:'Live', evidence:plus.evidence, observedAt:plus.observedAt, source:plus.source});
        }
    }
    // A live raid constitutes an encounter. Neither a form flag nor a raid
    // alone proves a specific move, and a form flag never grants a raid.
    for (const form of reviews.filter(r => r.kind === 'form' && r.status !== 'Live' && !r.hold)) {
        const raid = reviews.find(r => r.key === form.key && r.slug === form.slug &&
            r.kind === 'raid' && r.status === 'Live');
        if (raid) {
            delete form.reason;
            Object.assign(form, {status:'Live', evidence:raid.evidence, observedAt:raid.observedAt, source:raid.source});
        }
    }
    return reviews.sort((a,b) => a.slug.localeCompare(b.slug) || unit(a).localeCompare(unit(b)));
}
