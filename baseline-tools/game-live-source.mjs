// Require a post-start roster transition. Form availability and a Mega's
// extra charged attack are separate facts. Never import PvP battle stats.
import {download} from './freshness-inputs.mjs';

const file = 'src/data/gamemaster/pokemon.json';
const repo = 'pvpoke/pvpoke';
const history = 'https://api.github.com/repos/' + repo +
    '/commits?' + new URLSearchParams({path:file, sha:'master', per_page:5});

function identity({kind, key, name, since, move, baseMove, type}, now) {
    if (!since || !(Date.parse(since) <= now) || !key) return;
    if (kind === 'mega') {
        const match = /^Mega ([A-Z][a-z]+)(?: ([XYZ]))?$/.exec(name);
        const variant = match?.[2] || '';
        if (!match || !/^[1-9]\d{0,4}\/Mega[YZ]?$/.test(key) ||
            key.split('/')[1] !== 'Mega' + (variant === 'X' ? '' : variant) ||
            !/^[A-Za-z]+(?:[ -][A-Za-z]+)*\+$/.test(move) || !type) return;
        const stem = move.slice(0,-1);
        if (baseMove !== stem && baseMove !== stem + ' ' + type) return;
        const label = 'Mega' + (variant ? ' ' + variant : '');
        const slug = (match[1] + '_' + label).toLowerCase().replace(' ','_');
        const codes = [stem,baseMove].map(n => n.toUpperCase().replace(/[ -]/g,'_') + '_PLUS');
        return [+key.split('/')[0], slug, match[1] + ' (' + label + ')', false, codes];
    }
    if (kind !== 'form') return;
    const [dex, form] = key.split('/');
    // Reviewed crosswalks for nonstandard names and alternate forms.
    if (key === '478/Mega' && name === 'Mega Froslass')
        return [478, 'froslass_mega', 'Froslass (Mega)'];
    if (key === '746/Solo' && name === 'Wishiwashi')
        return [746, 'wishiwashi_solo', 'Wishiwashi (Solo)'];
    if (key === '772/Normal' && name === 'Type: Null')
        return [772, 'type_null', 'Type (Null)'];
    if (dex === '773' && name === 'Silvally' && key === '773/' + form &&
        'Bug Dark Dragon Electric Fairy Fighting Fire Flying Ghost Grass Ground Ice Poison Psychic Rock Steel Water'.split(' ').includes(form))
        return [773, 'silvally_' + form.toLowerCase(), 'Silvally (' + form + ')'];
    // A plain, unambiguous species can be matched without a manual crosswalk.
    // Never substitute a generic record for a managed form or a typed variant.
    if (/^[1-9][0-9]{0,4}\/Normal$/.test(key) && ![362,478,746,772,773].includes(+dex) &&
        typeof name === 'string' && /^[A-Z][a-z]+$/.test(name))
        return [+dex, name.toLowerCase(), name, true];
}

function released(rows, [dex, slug, name, normalOnly, codes]) {
    // Both revisions must have exactly one record at this dex number. A
    // missing entry, alias, shadow or another form leaves the result unknown.
    const matches = rows.filter(row => row.speciesId === slug || row.speciesName === name ||
        (normalOnly && Number(row.dex) === dex));
    // A newly added Mega can be absent before its debut. Require the base
    // species on that revision so a truncated/empty file cannot prove this.
    if (!codes && !matches.length && slug === 'froslass_mega' &&
        rows.some(p => p.dex === 478 && p.speciesId === 'froslass' && p.released === true)) return false;
    const [p] = matches;
    if (matches.length !== 1 || p.dex !== dex || p.speciesId !== slug ||
        p.speciesName !== name || typeof p.released !== 'boolean') return;
    if (!codes) return p.released;
    if (!Array.isArray(p.tags) || !p.tags.includes('mega')) return;
    const {extraChargedMoves = []} = p;
    if (!Array.isArray(extraChargedMoves)) return;
    if (!extraChargedMoves.length) return false;
    // A tag change on a preloaded move is not a new assignment.
    if (p.released && p.tags.includes('supermega') && extraChargedMoves.length === 1 &&
        codes.includes(extraChargedMoves[0])) return true;
}

export async function liveSource({token, now = Date.now(), get = download, candidates = []} = {}) {
    try {
        let pending = candidates.map(c => ({...c, match:identity(c, now)})).filter(c => c.match);
        if (!pending.length) return [];
        const headers = token ? {Authorization:'Bearer ' + token} : undefined;
        const commits = JSON.parse(await get(history, headers));
        if (!Array.isArray(commits) || commits.length < 2 || commits.length > 5) return [];
        let newer;
        const reports = [];
        for (const entry of commits) {
            const sha = entry.sha, date = entry.commit.committer.date;
            const time = Date.parse(date);
            if (!/^[a-f0-9]{40}$/.test(sha) || !(time <= now) ||
                (newer && (newer.time <= time || newer.sha === sha))) return [];
            if (!pending.some(c => Date.parse(c.since) <= (newer?.time ?? time))) break;
            const rows = JSON.parse(await get('https://raw.githubusercontent.com/' + repo + '/' + sha + '/' + file));
            pending = pending.filter(c => {
                const flag = released(rows, c.match);
                if (flag === false && newer && newer.time >= Date.parse(c.since))
                    reports.push({key:c.key, ...(c.kind === 'mega' ? {move:c.move} : {}),
                        since:newer.date, source:'https://github.com/' + repo + '/commit/' + newer.sha});
                return flag === true && time >= Date.parse(c.since);
            });
            if (!pending.length) break;
            newer = {sha, date, time};
        }
        return reports;
    } catch {
        // Optional corroboration cannot interrupt imports or authorize a debut.
        return [];
    }
}
