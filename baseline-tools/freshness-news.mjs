// Read the English news cards and article text only. Never execute page scripts,
// follow embedded links or treat a future event date as evidence of release.
export const newsURL = 'https://www.pokemongo.com/en/news';
const plain = html => html.replace(/<[^>]*>/g, '').replace(/&(?:nbsp|#160);/gi, ' ')
    .replace(/&#39;|&apos;|’/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const normalize = s => s.toLowerCase().replace(/[^a-z0-9é]/g, '');

export function newsCards(html, checked) {
    const cards = new Map();
    for (const [, attrs, contents] of html.matchAll(/<a\s+([^>]+)>([\s\S]*?)<\/a>/gi)) {
        const slug = /\bhref=["']\/(?:en\/)?news\/([a-z0-9_-]{1,128})\/?["']/i.exec(attrs)?.[1];
        const time = /<pg-date-format\b[^>]*\btimestamp=["'](\d{13})["']/i.exec(contents)?.[1];
        if (!slug || !time || Number(time) > Date.parse(checked)) continue;
        cards.set(slug, {slug, published: new Date(Number(time)).toISOString()});
    }
    if (!cards.size) throw new Error('No dated Pokémon GO news cards found');
    return [...cards.values()].sort((a,b) => b.published.localeCompare(a.published)).slice(0, 30);
}

const ignored = /bonus|boost|global challenge|limited.time|temporar|shiny|costum|gigantamax|dynamax|raid hour|ticket|raid pass/i;
const attack = /(?:Fast|Charged) Attack[:,]?\s+(?:[a-z]+-type\s+)?([\p{L}\d ':-]+\+?)(?=[,!.]|$)/iu;

export function articleFacts(html) {
    const body = /<article\b[^>]*>([\s\S]*?)<\/article>/i.exec(html)?.[1];
    if (!body || !/<(?:h[1-4]|p)\b/i.test(body)) throw new Error('Unrecognized Pokémon GO article');
    if (/<title>\s*GO Battle League\b/i.test(html)) return [];
    // Move names can be subheadings inside the featured-attack section.
    const sections = body.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
        .split(/(?=<h[12]\b)/i);
    const facts = [];
    for (const section of sections) {
        const heading = plain(section.match(/^<h[1-4]\b[^>]*>([\s\S]*?)<\/h[1-4]>/i)?.[1] || '');
        if (ignored.test(heading)) continue;
        const lines = section.split(/<\/(?:p|li|h[1-4]|div)>|<br\s*\/?>/i).map(plain).filter(Boolean);
        const text = lines.join(' ');
        if (/debut/i.test(heading) && !/new costumed|wearing .*attire/i.test(text)) {
            const candidates = new Set();
            for (const line of lines.slice(1)) {
                const debut = /^(.{1,64}?)(?:,.*?,)? will make (?:its|their) Pokémon GO debuts?\b/i.exec(line);
                if (debut) {
                    for (const name of debut[1].replaceAll('*','').split(' and '))
                        if (name.length <= 40 && !ignored.test(name) && !/^The following/i.test(name)) candidates.add(name);
                    continue;
                }
                const name = line.replace(/\*+$/, '').trim();
                if (!/^[\p{L}\d][\p{L}\d ':.-]{1,39}$/u.test(name) || /[.!]$/.test(name)
                        || ignored.test(name) || /level|attack|power|learn more|event/i.test(name)) continue;
                candidates.add(name);
            }
            for (const name of candidates) facts.push({kind:'debut', name,
                raids: candidates.size === 1 ? /\braids?\b/i.test(text) :
                    lines.some(line => line.startsWith(name + ' ') && /\braids?\b/i.test(line))});
        }
        for (const [i, line] of lines.entries()) {
            if (ignored.test(line)) continue;
            // Featured attacks can be acquired for a limited time but have permanent raid stats.
            const raid = /^(?:Raid Battles?|Gyms and raids)\s*:\s*(\d+)\s+power\b/i.exec(line);
            if (raid && /featured attacks?/i.test(heading)) {
                const move = lines[i-2];
                if (move && move.length < 40 && /^Trainer Battles/i.test(lines[i-1]) && text.includes('Attack ' + move))
                    facts.push({kind: 'definition', name: move, move, power: Number(raid[1])});
                continue;
            }
            const match = line.match(attack);
            if (!match) continue;
            const move = match[1].trim();
            const plus = move.endsWith('+');
            if (!plus && !/starting|continuing afterwards|permanent|availability update/i.test(line + ' ' + heading)) continue;
            const owner = /([\p{L}0-9'\-]+) will (?:now )?be able to (?:use|learn)/iu.exec(line)?.[1];
            if (!owner) continue;
            const power = lines.slice(i + 1, i + 6).find(s => /^(?:Raid Battles?|Gyms and raids)\s*:/i.test(s));
            const value = power?.match(/:\s*(\d+)\s+power\b/i);
            if ((power && ignored.test(power)) || (!plus && !value)) continue;
            facts.push({kind: plus ? 'mega' : 'move', name: plus ? 'Mega ' + owner : owner,
                move, power: value ? Number(value[1]) : null});
        }
    }
    return facts;
}

export function compareNews(articles, app, powers = new Map()) {
    const byName = new Map();
    for (const [key, form] of app.forms) {
        const p = form.source || form.announced;
        if (!p) continue;
        const name = normalize(p.name);
        if (!byName.has(name) || form.current?.boss) byName.set(name, {key, ...form});
    }
    const comparisons = [];
    for (const article of articles) for (const fact of article.facts) {
        const entry = byName.get(normalize(fact.name));
        const check = {...fact, slug: article.slug, published: article.published};
        const released = entry?.source?.released;
        if (fact.kind === 'debut') {
            const raided = entry?.source?.raid_tier > 0 && entry.source.raid_released !== false;
            check.status = !released ? 'Review debut' : fact.raids && !raided ? 'Review raid access' : 'Matched';
        } else {
            const mega = fact.kind === 'mega';
            const move = mega ? entry?.current?.plus || entry?.preview?.plus :
                app.moves.get('Fast · ' + fact.move) || app.moves.get('Charged · ' + fact.move);
            check.site = move?.power ?? null;
            check.master = powers.get(mega ? entry?.key : fact.move) ?? null;
            const assigned = mega ? entry?.current?.plus?.status === 'source' && entry.current.superMax :
                ['fm','cm','elite_fm','elite_cm'].some(k => entry?.source?.[k]?.includes(fact.move));
            const same = (mega ? move?.move : move?.name) === fact.move;
            check.status = check.master != null && fact.power != null && check.master !== fact.power ? 'Check conflicting powers' :
                !move || !same ? (fact.kind === 'definition' ? 'Missing from feed' : 'Review assignment') :
                fact.power === null || move.power !== fact.power ? 'Review raid power' :
                move._unreleased ? 'Await release evidence' :
                fact.kind === 'definition' ? 'Matched' :
                !released || !assigned ? 'Await release evidence' : 'Matched';
        }
        comparisons.push(check);
    }
    return comparisons;
}
