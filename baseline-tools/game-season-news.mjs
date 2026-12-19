// Season notices identify candidates only. They never supply a date, tier or release.
const host = 'https://www.pokemongo.com';
const clean = html => html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi,'');
const path = /^\/en\/seasons\/([a-z0-9][a-z0-9-]{0,127})\/?$/;

// The official English navbar points at a rotating route. Resolve its single
// redirect manually without allowing redirects on ordinary feed requests.
export async function currentSeasonURL(newsHTML, lookup = fetch) {
    const links = [...clean(newsHTML).matchAll(/<a\b[^>]*?\shref=["']([^"']+)["']/gi)]
        .map(m => m[1].replace(/^https:\/\/www\.pokemongo\.com\//,'/'));
    let targets = links.filter(link => path.test(link));
    if (links.some(link => /^\/en\/seasons\/?$/.test(link))) {
        const response = await lookup(host + '/en/seasons', {redirect:'manual',signal:AbortSignal.timeout(15000)});
        const location = response.headers.get('location');
        if (![301,302,303,307,308].includes(response.status) || !location)
            throw new Error('No official season redirect');
        targets = [location.replace(/^https:\/\/www\.pokemongo\.com\//,'/')];
    }
    const slugs = new Set(targets.map(link => path.exec(link)?.[1]));
    if (slugs.size !== 1 || slugs.has(undefined)) throw new Error('No unique official season URL');
    return host + '/en/seasons/' + [...slugs][0];
}

const normalize = s => s.replace(/&#39;|&apos;|’/g,"'").replace(/&(?:nbsp|#160);/gi,' ').replace(/\s+/g,' ').trim();
const notice = /^(Mega .{1,160}?) will be featured in (?:Super Mega )?Raid Days?(?: events?)?(?: during [\p{L}\d ':!-]+)?[.!]?$/u;

export function seasonRaidDays(html, roster) {
    const lines = clean(html).split(/<\/(?:p|div|li|h[1-6])>|<br\s*\/?>/i)
        .map(line => normalize(line.replace(/<[^>]*>/g,''))).filter(Boolean);
    const events = new Map(), warnings = new Set();
    if (!lines.length) warnings.add('Unreadable season announcement');
    for (const line of lines) {
        if (!/\bRaid Days?\b/i.test(line) || !/\bMega\b/i.test(line)) continue;
        const matches = line.split(/(?<=[.!?])\s+/).map(sentence => notice.exec(sentence)).filter(Boolean);
        if (!matches.length || /postpon|cancel|reschedul|delay|suspend|no longer|instead of/i.test(line)) {
            warnings.add('Unclear seasonal Mega Raid Day announcement');
            continue;
        }
        for (const [,list] of matches) for (const name of list.split(/, (?:and )?| and /)) {
            const rows = roster.filter(p => /^Mega[YZ]?$/.test(p.form) && normalize(p.name) === name);
            if (!name.startsWith('Mega ') || rows.length !== 1 || !Number.isSafeInteger(rows[0].id) || rows[0].id <= 0) {
                warnings.add('No unique Mega form for seasonal Raid Day');
                continue;
            }
            const [{id,form}] = rows;
            const key = id + '/' + form;
            events.set(key, {key,id,form,name});
        }
    }
    return {events:[...events.values()], warnings:[...warnings]};
}
