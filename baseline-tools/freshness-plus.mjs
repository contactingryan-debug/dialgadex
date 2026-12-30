// Read-only evidence for reserved transformation moves. A name is never a release.
import {digest} from './freshness-inputs.mjs';

const repository = 'sora10pls/holoholo-text';
const languages = {
    'en-us':'English', 'ja-jp':'Japanese', 'es-es':'Spanish', 'es-mx':'Latin American Spanish',
    'fr-fr':'French', 'de-de':'German', 'it-it':'Italian', 'pt-br':'Brazilian Portuguese',
    'ko-kr':'Korean', 'zh-tw':'Traditional Chinese', 'ru-ru':'Russian', 'tr-tr':'Turkish',
    'hi-in':'Hindi', 'id-id':'Indonesian', 'th-th':'Thai'
};
const moveKey = id => 'move_name_' + String(id).padStart(4,'0');

function readNames(bytes, source) {
    const {data} = JSON.parse(bytes);
    if (!Array.isArray(data) || data.length % 2) throw new Error('Malformed text pairs');
    const names = new Map();
    for (let i = 0; i < data.length; i += 2) {
        const key = data[i], value = data[i+1];
        if (typeof key !== 'string' || typeof value !== 'string') throw new Error('Invalid text');
        if (!/^move_name_\d+$/.test(key)) continue;
        if (names.has(key)) throw new Error('Duplicate move name');
        names.set(key, value.trim());
    }
    // Remote contains only patches. The complete app catalog must include known +moves.
    if (source === 'Release' && (!names.get(moveKey(619)) || !names.get(moveKey(586))))
        throw new Error('Incomplete move catalog');
    return names;
}

function resolveName(raw, names) {
    // The APK also stores names as <<move_name_0064>>+ with locale-specific spacing.
    const alias = /^<<(move_name_\d+)>>\s*([+＋]?)$/u.exec(raw);
    const parent = alias && names.get(alias[1]);
    if (alias && parent && !parent.includes('<<')) return parent + alias[2];
    return raw;
}

export async function checkPlusText(assignments, {get, token, retry}) {
    const rows = assignments.filter(r => r.move === null).map(r => ({
        key:r.id + '/' + r.form, pokemon:r.pokemon, gameMoveId:r.gameMoveId, hits:[]
    }));
    if (!rows.length) return null;
    if (rows.some(r => !Number.isSafeInteger(r.gameMoveId) || r.gameMoveId <= 0)
            || new Set(rows.map(r => r.gameMoveId)).size !== rows.length)
        throw new Error('Invalid reserved move IDs');
    const headers = token ? {Authorization:'Bearer ' + token} : undefined;
    const head = JSON.parse(await retry(() => get('https://api.github.com/repos/' + repository + '/commits/main', headers)));
    const revision = head.sha, committedAt = head.commit?.committer?.date;
    if (!/^[a-f0-9]{40}$/.test(revision) || !Number.isFinite(Date.parse(committedAt)))
        throw new Error('Invalid text revision');

    const locales = Object.keys(languages);
    const files = [], missing = [];
    async function readLocale(locale) {
        const catalogs = [];
        for (const source of ['Release','Remote']) {
            const path = source + '/' + encodeURIComponent(languages[locale]) + '/' + locale + '_raw.json';
            try {
                const bytes = await retry(() => get('https://raw.githubusercontent.com/' + repository + '/' + revision + '/' + path));
                catalogs.push({source, names:readNames(bytes, source), sha256:digest(bytes)});
            } catch { catalogs.push({source}); }
        }
        return {locale, catalogs};
    }
    // Bound memory and traffic. Preserve discoveries even during a partial outage.
    for (let i = 0; i < locales.length; i += 3) {
        const group = await Promise.all(locales.slice(i, i+3).map(readLocale));
        for (const {locale, catalogs} of group) {
            const names = new Map(catalogs.flatMap(c => c.names ? [...c.names] : []));
            for (const {source, names:catalog, sha256} of catalogs) {
                if (!catalog) { missing.push(source + '/' + locale); continue; }
                files.push({source, locale, sha256});
                for (const row of rows) {
                    const raw = catalog.get(moveKey(row.gameMoveId));
                    if (!raw) continue;
                    row.hits.push({source, locale, raw, name:resolveName(raw, names)});
                }
            }
        }
    }
    return {repository, revision, committedAt, files, missing, rows};
}
