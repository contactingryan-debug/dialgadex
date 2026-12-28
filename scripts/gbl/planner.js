// Only English storage searches. Raid preferences never enter this calculation.
import * as IV from './iv.js?v=71599155265b';

export function readSettings(search, data) {
    const params = new URLSearchParams(search);
    const option = (key, choices, fallback) => choices.find(v => String(v) === params.get(key)) ?? fallback;
    const target = params.get('mon') || '';
    if (target && !data.targets.some(t => t.id === target)) throw new Error('Unknown target');
    return {
        view: option('view', target ? ['review','scan'] : ['review','scan','families'], 'review'),
        target,
        limit: option('top', [1,10,25,50,100,200], 100),
        cap: option('cap', [50,51], 'both'),
        parts: option('parts', [1,2,3], 2),
    };
}

export function searchURL({view, target, limit, cap, parts}, locale) {
    const params = new URLSearchParams();
    if (view !== 'review') params.set('view', view);
    if (target) params.set('mon', target);
    if (limit !== 100) params.set('top', limit);
    if (cap !== 'both') params.set('cap', cap);
    if (parts !== 2) params.set('parts', parts);
    if (locale && locale !== 'en') params.set('lang', locale);
    return '?gbl' + (params.size ? '&' + params : '');
}

// Ranking the same roster again is unnecessary when switching targets or
// copy modes. Retain only the current rank settings and up to three splits.
export function createPlanner() {
    let key, rows;
    const batches = new Map();
    return (data, {target, limit, cap, parts}) => {
        const next = JSON.stringify([data.targets, limit, cap]);
        if (key !== next) {
            rows = IV.prepare(data.targets, limit, cap);
            batches.clear();
            key = next;
        }
        const selected = rows.find(t => t.id === target);
        if (target && !selected) throw new Error('Unknown target');
        let result;
        if (selected) {
            const pair = IV.searches(rows, target);
            result = {scans:[pair], reviews:[pair.review]};
        } else {
            if (!batches.has(parts)) batches.set(parts, IV.batches(rows, parts));
            result = batches.get(parts);
        }

        // A new encounter rule can affect multiple forms through shared
        // stages. Withhold the whole affected review, never just one part.
        const blocked = rows.filter(t => data.unverified?.includes(t.id) &&
            (!selected || t.dexes.some(n => selected.dexes.includes(n)))).map(t => t.names.at(-1));
        const scans = result.scans.map(s => s.scan);
        const reviews = blocked.length ? [] : result.reviews;
        if ([...scans, ...reviews].some(text => !text || text.length > 1950) ||
            reviews.some(text => !text.endsWith('&!favorite'))) throw new Error('Incomplete search');

        const ranks = {};
        if (selected) {
            ranks[cap === 'both' ? 50 : cap] = selected.top;
            if (selected.buddy.length) ranks[51] = selected.buddy;
        }
        return {
            scans, reviews, blocked, ranks, shared:result.scans[0].shared || [],
            matches:result.scans.reduce((sum, s) => sum + s.matches, 0),
            total:result.scans.reduce((sum, s) => sum + s.total, 0),
            roster:rows.map(t => ({id:t.id, best:t.top[0], matches:t.matches})),
        };
    };
}
