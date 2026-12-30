// Apply a checked claim only to the indicated form and acquisition method.
// Moves are resolved by numeric GM identity, never by inserting article text.
import {feeds} from './freshness-model.mjs';

const [roster,preview,fast,charged] = feeds;
const key = p => p.id + '/' + p.form;
const find = (list,r) => list?.find(p => key(p) === r.key);
const live = r => r.status === 'Live';
const active = r => r.key && !r.reviewed && !r.powerOnly;
const clean = (p, fields, name) => {
    for (const field of fields) if (p?.[field]) p[field] = p[field].filter(n => n !== name);
};

export function prepareDebuts(out, previous, reviews) {
    for (const r of reviews.filter(active)) {
        const old = find(previous?.[roster],r);
        const patch = find(out[preview],r);
        let p = find(out[roster],r);
        if (r.kind === 'move' || r.kind === 'mega') {
            const fields = r.kind === 'move' ? ['fm','cm','elite_fm','elite_cm','fm_add','cm_add'] : ['temp_cm'];
            clean(patch,fields,r.move);
            if (!live(r)) {
                clean(p,fields,r.move);
                if (r.kind === 'mega') {
                    for (const form of [p,patch]) if (form) form.super_max_released = false;
                    if (!out[roster].some(f => f.temp_cm?.includes(r.move)))
                        out[charged] = out[charged].filter(m => m.name !== r.move);
                }
            }
            continue;
        }
        if (patch) patch.released = false;
        if (live(r)) {
            if (!p && patch?.fm?.length && patch.cm?.length) {
                p = structuredClone(patch);
                const at = out[roster].findIndex(q => q.id > p.id);
                out[roster].splice(at < 0 ? out[roster].length : at,0,p);
            }
            if (!p) continue;
            p.released = true;
            if (r.kind === 'raid') {
                p.raid_tier = r.raidTier;
                p.raid_released = true;
            } else if (old?.released && old.raid_tier > 0 && old.raid_released !== false) {
                p.raid_tier = old.raid_tier;
                p.raid_released = true;
            } else p.raid_released = false;
            out[preview] = out[preview].filter(q => key(q) !== r.key);
        } else if (p) {
            if (!old?.released) p.released = false;
            if (r.kind === 'raid') {
                if (old?.released && old.raid_tier && old.raid_released !== false && old.raid_tier !== r.raidTier) {
                    p.raid_tier = old.raid_tier;
                    p.raid_released = true;
                } else p.raid_released = false;
            }
        }
    }
}

export function applyAttacks(out, previous, reviews, gm, copyMove, assignments) {
    for (const r of reviews.filter(active)) {
        const owner = find(out[roster],r);
        if (r.kind === 'mega' && live(r) && owner?.released) {
            const g = gm.specials.get(r.key.toUpperCase());
            if (!g || g.power !== r.power || !r.baseMove || !r.type) continue;
            const move = out[charged].find(m => m.name === r.move) ||
                {id:2000000 + owner.id, name:r.move, power:1, energy_delta:-1, mega_temp:true};
            if (!move.mega_temp) throw new Error('Ambiguous Mega move identity');
            copyMove(move,g,false);
            if (!out[charged].includes(move)) out[charged].push(move);
            owner.super_max_released = true;
            owner.temp_cm = [...new Set([...(owner.temp_cm || []),move.name])];
            assignments.unshift({id:owner.id,form:owner.form,move:r.move,baseMove:r.baseMove,
                publishedPower:r.power,type:r.type,hypothesis:false});
        }
        if (r.kind !== 'move' || !r.field || !r.moveId) continue;
        const file = r.field.endsWith('fm') ? fast : charged;
        const move = out[file].find(m => m.id === r.moveId && m.name === r.move);
        if (!move) continue;
        const prior = previous?.[file].find(m => m.id === move.id && !m._unreleased);
        if ((!prior || prior._verified) && r.power > 0 && move.power > r.power) move.power = r.power;
        if (live(r) && owner?.released && move.power === r.power) {
            if (![r.field, r.field.replace('elite_',''), 'elite_' + r.field.replace('elite_','')]
                    .some(field => owner[field]?.includes(move.name)))
                owner[r.field] = [...(owner[r.field] || []),move.name];
            delete move._unreleased;
            delete move.previewFor;
            delete move.previewField;
            move._verified = true;
        } else if (!prior && !out[roster].some(p => p.released &&
                ['fm','cm','elite_fm','elite_cm'].some(field => p[field]?.includes(move.name)))) {
            move._unreleased = true;
            delete move._verified;
        }
    }
}

// Keep a source observation distinct from acceptance by the calculator.
export function finalizeReviews(reviews, data, superMegaRaids) {
    for (const r of reviews.filter(live)) {
        const p = find(data[roster],r);
        let accepted = p?.released;
        if (r.kind === 'raid') accepted &&= p.raid_tier === r.raidTier && p.raid_released !== false &&
            (!r.superRaid || superMegaRaids.some(e => e.slug === r.slug && e.key === r.key && e.status === 'confirmed'));
        if (r.kind === 'mega') accepted &&= p.super_max_released && p.temp_cm?.includes(r.move);
        if (r.kind === 'move') accepted &&= ['fm','cm','elite_fm','elite_cm'].some(f => p[f]?.includes(r.move));
        if (!accepted) {
            r.status = 'Needs review';
            r.reason = 'Waiting for matching form, assignment or raid checks';
        }
    }
    for (const file of [fast,charged]) for (const move of data[file]) {
        if (move._unreleased && !reviews.some(r => r.moveId === move.id))
            reviews.push({kind:'move', move:move.name, name:'Unassigned', moveId:move.id, status:'Discovered', since:null});
    }
    return reviews;
}
