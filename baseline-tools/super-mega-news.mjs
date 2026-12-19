// Recognize the English single-boss Raid Day announcement used for Staraptor,
// Chandelure, Clefable and Froslass. An event is a candidate, never proof of release.
const months = 'January February March April May June July August September October November December'.split(' ');
const weekdays = 'Sunday Monday Tuesday Wednesday Thursday Friday Saturday'.split(' ');
const clock = '(1[0-2]|[1-9]):([0-5]\\d) ([ap])\\.m\\.';
const schedule = new RegExp('^([A-Za-z]+), ([A-Za-z]+) (\\d{1,2}), (20\\d{2}), from ' + clock + ' to ' + clock + ' local time\\.?$');
const minutes = (h, m, period) => (h % 12 + (period === 'p' ? 12 : 0)) * 60 + Number(m);

function localStart(line) {
    const match = schedule.exec(line);
    if (!match) return;
    const [,weekday, month, day, year] = match;
    const date = new Date(Date.UTC(Number(year), months.indexOf(month), Number(day)));
    if (months[date.getUTCMonth()] !== month || weekdays[date.getUTCDay()] !== weekday) return;
    const start = minutes(...match.slice(5,8));
    if (start >= minutes(...match.slice(8))) return;
    // Wait until even UTC−12 has reached the advertised local start.
    return {date: date.toISOString().slice(0,10),
        since: new Date(date.getTime() + (start + 720) * 60000).toISOString()};
}

const plain = text => text.replace(/<[^>]*>/g, '').replace(/&(?:nbsp|#160);/gi, ' ')
    .replace(/&#39;|&apos;|’/g, "'").replace(/\s+/g,' ').trim();

export function superMegaNews(html, slug, roster) {
    const body = html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
        .match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1] || '';
    const warn = reason => ({events:[], warnings:[slug + ': ' + reason]});
    if (!/super-mega-raid/i.test(slug) && !/\bSuper Mega Raids?\b/i.test(plain(body)))
        return {events:[], warnings:[]};
    if (/postpon|cancel|reschedul|delay|suspend|no longer|new (?:event )?date|instead of/i.test(plain(body)))
        return warn('Super Mega schedule needs review');

    const sections = body.split(/(?=<h[1-4]\b)/i).map(section =>
        section.split(/<\/(?:p|li|h[1-4]|div)>|<br\s*\/?>/i).map(plain).filter(Boolean));
    const days = sections.filter(([heading]) => / Super Mega Raid Day$/.test(heading));
    const debuts = sections.filter(([heading]) => heading === 'Mega-Evolved Pokémon Debut');
    if (days.length !== 1 || days[0].length !== 2 || debuts.length !== 1)
        return warn('Expected one dated Super Mega Raid Day and one debut');
    const [heading, line] = days[0];
    const start = localStart(line);
    if (!start || !slug.endsWith('-super-mega-raid-day-' + start.date.slice(0,4)))
        return warn('Unverified Super Mega Raid Day date');
    const [,intro, owner = '', ...notes] = debuts[0];
    const name = owner.replace(/\*$/, '').trim();
    const species = heading.slice(0, -' Super Mega Raid Day'.length);
    if (intro !== 'The following Pokémon will make its Pokémon GO debut in Super Mega Raids!' ||
            notes.some(note => !/^\*If you're lucky, you may encounter a Shiny [\p{L} '-]+!$/u.test(note)) ||
            name !== 'Mega ' + species ||
            slug.split('-super-mega-raid-day-')[0].replaceAll('-', '') !== species.toLowerCase().replace(/[^a-z0-9]/g, ''))
        return warn('Unverified Super Mega raid boss');
    const matches = roster.filter(p => p.name === name && /^Mega[YZ]?$/.test(p.form));
    if (matches.length !== 1 || !Number.isSafeInteger(matches[0].id) || matches[0].id <= 0)
        return warn('No unique Mega form for ' + name);
    const [{id, form}] = matches;
    return {events:[{key:id + '/' + form, name, slug, ...start}], warnings:[]};
}
