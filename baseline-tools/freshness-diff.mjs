import {isDeepStrictEqual as equal} from 'node:util';

function differences(before = {}, after = {}) {
    const result = {};
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
        if (!equal(before[key], after[key]))
            result[key] = {before: before[key] ?? null, after: after[key] ?? null};
    }
    return result;
}

function reviewForm(change, before, after) {
    const {source, current, preview} = change;
    const review = [];
    if (source.released || source.raid_released || current.boss)
        review.push('Verify release and raid access independently');
    if (source.raid_tier && Math.max(source.raid_tier.before, source.raid_tier.after) >= 4)
        review.push('Check the raid tier and HP');
    if (current.corrections?.after?.includes('unconfirmed-super-mega'))
        review.push('Regular raid profile retained. Verify a Super Mega raid appearance before promotion.');
    if (current.superMax?.before && !current.superMax.after && after.current?.level)
        review.push('Check whether Super Max should persist after the tier change');
    if (current.catch || current.xl || preview.catch || preview.xl)
        review.push('Check the encounter and XL types');
    if (current.corrections || preview.corrections)
        review.push('Check which local rules are still needed');
    if (current.quality || preview.quality)
        review.push('Check move and stat eligibility');
    if (before.preview?.plus?.status === 'applied' && after.preview?.plus?.status === 'source')
        review.push('Compare the forecast with the assigned source move');
    else if (source.temp_cm || preview.plus)
        review.push('Check +move assignment, source power and forecast');
    if (after.preview?.plus?.status === 'applied' && after.source?.temp_cm?.length)
        review.push('A source move and a forecast coexist for this form');
    return review;
}

export function compare(before, after) {
    const forms = [];
    for (const key of new Set([...before.forms.keys(), ...after.forms.keys()])) {
        const a = before.forms.get(key) || {}, b = after.forms.get(key) || {};
        const change = {key, name: (b.source || b.announced || a.source || a.announced).name};
        for (const field of ['source', 'announced', 'current', 'preview'])
            change[field] = differences(a[field], b[field]);
        if (!['source', 'announced', 'current', 'preview'].some(k => Object.keys(change[k]).length)) continue;
        change.newInactiveForm = !!b.source && !b.current && !a.source;
        change.review = change.newInactiveForm ? [] : reviewForm(change, a, b);
        forms.push(change);
    }
    const moves = [];
    for (const key of new Set([...before.moves.keys(), ...after.moves.keys()])) {
        const a = before.moves.get(key), b = after.moves.get(key);
        const fields = differences(a, b);
        if (Object.keys(fields).length)
            moves.push({key, fields, plus: !!(a?.mega_temp || b?.mega_temp), action: !a ? 'added' : !b ? 'removed' : 'changed'});
    }
    return {forms, moves};
}

// Standing checks also run when an update touched only unrelated files.
export function watch(model, today) {
    const notices = [];
    const audit = model.local['audit-overrides.json'];
    for (const entry of model.powerCorrections) {
        if (entry.held) {
            notices.push({key: entry.name, rule: entry.key,
                note: 'Using the published base. Confirm a permanent change before accepting the higher feed value.'});
            continue;
        }
        if (entry.active) continue;
        notices.push({key: entry.name, rule: entry.key, note: entry.source === entry.target
            ? 'Source now supplies the corrected base power. Review removal of the inactive override.'
            : 'Source no longer matches the reviewed move. The correction is inactive. Check the new definition.'});
    }
    for (const [key, record] of model.forms) {
        const date = record.announced?.eff_date;
        if (record.source?.released || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today) continue;
        if ((audit.releaseReviews || []).some(r => r.id + '/' + r.form === key)) continue;
        notices.push({key, rule: record.announced.name, date,
            note: 'Announcement date reached without a main-feed release. Check primary evidence.'});
    }
    for (const rule of audit.releaseReviews || []) {
        const key = rule.id + '/' + rule.form;
        const record = model.forms.get(key);
        if (!record?.source?.released) {
            const due = rule.effectiveDate && rule.effectiveDate <= today;
            notices.push({key, rule: rule.key, date: rule.effectiveDate,
                note: due ? 'Release date reached without a main-feed release. Verify before changing eligibility.'
                    : 'Waiting for main-feed release evidence.'});
        } else if (rule.raidStatus === 'announced') {
            notices.push({key, rule: rule.key, date: rule.effectiveDate,
                note: 'Main feed now marks this released. Verify the raid debut before updating the announcement review.'});
        }
    }
    for (const rule of audit.corrections || []) {
        for (const form of rule.forms || [rule.form]) {
            const key = rule.id + '/' + form;
            const entry = model.forms.get(key);
            if (!entry?.current || !entry.source) continue;
            const matches = Object.entries(rule.values).every(([k, v]) => equal(entry.source[k], v));
            if (rule.retainWhenMatched) {
                if (!matches) notices.push({key, rule: rule.key, note: entry.current.corrections.includes(rule.key)
                    ? 'The upstream raid tier regressed. The reviewed five-star safeguard is active.'
                    : 'The upstream raid profile changed. Check the new tier against raid history.'});
            } else if (matches) notices.push({key, rule: rule.key, note: 'Source already matches the correction. Review whether to retain it.'});
            else if (entry.current.corrections.includes(rule.key) && Object.keys(rule.values).some(k =>
                Object.hasOwn(entry.source, k) && !Object.hasOwn(rule.when || {}, k) && !equal(entry.source[k], rule.values[k])))
                notices.push({key, rule: rule.key, note: 'An unconditional correction overrides explicit source data.'});
        }
    }
    for (const rule of model.local['plus-move-projections.json'].assignments || []) {
        const key = rule.id + '/' + rule.form;
        const plus = model.forms.get(key)?.preview?.plus;
        if (rule.publishedPower != null && plus?.kind === 'source' && plus.power !== rule.publishedPower)
            notices.push({key, rule: rule.move,
                power: {published: rule.publishedPower, source: plus.power, level4: plus.level4},
                note: `Published base ${rule.publishedPower} vs source base ${plus.power}. The calculator uses ${plus.level4} at Mega level 4. Check temporary event boosts.`});
    }
    return notices;
}

// Vary a single definition in a detached copy. No change to the app, snapshot or rules.
export function powerScenario(data, notice) {
    const copy = structuredClone(data);
    const move = copy['pogo_cm.json'].find(m => m.mega_temp &&
        m.name.replace(/ Plus$/, '+') === notice.rule && m.power === notice.power.source);
    if (!move || !(notice.power.published > 0)) throw new Error('Cannot isolate ' + notice.rule);
    move.power = notice.power.published;
    return copy;
}

export function impact(before, after) {
    const a = new Map(before.map(row => [row.key, row]));
    const b = new Map(after.map(row => [row.key, row]));
    const rows = [];
    for (const key of new Set([...b.keys(), ...a.keys()])) {
        const prior = a.get(key), next = b.get(key);
        if (equal(prior, next)) continue;
        const gained = (next?.wins || []).filter(k => !prior?.wins.includes(k));
        const lost = (prior?.wins || []).filter(k => !next?.wins.includes(k));
        rows.push({key, name: (next || prior).name, before: prior ?? null, after: next ?? null, gained, lost});
    }
    return rows;
}
