// Extract evidence candidates only. The importer separately checks release status
// and the exact Game Master owner, move and raid data.
const weekdays = 'Sunday Monday Tuesday Wednesday Thursday Friday Saturday'.split(' ');
const months = 'January February March April May June July August September October November December'.split(' ');
const day = '([A-Za-z]+), ([A-Za-z]+) (\\d{1,2})';
const clock = '(1[0-2]|[1-9]):([0-5]\\d) ([ap])\\.m\\.';
const single = new RegExp('^' + day + ', (20\\d{2}), from ' + clock + ' to ' + clock + ' local time\\.?$');
const span = new RegExp('^' + day + ',(?: (20\\d{2}),)? at ' + clock + ' to ' + day + ', (20\\d{2}), at ' + clock + ' local time\\.?$');

function instant([weekday, month, date, year, hour, minute, ap]) {
    const time = new Date(Date.UTC(+year, months.indexOf(month), +date,
        +hour % 12 + (ap === 'p' ? 12 : 0), +minute));
    if (weekdays[time.getUTCDay()] === weekday && months[time.getUTCMonth()] === month) return +time;
}

function schedule(line) {
    const one = single.exec(line), range = span.exec(line);
    if (!one && !range) return;
    const start = (one || range).slice(1, 8);
    const end = one ? [...start.slice(0, 4), ...one.slice(8)] : range.slice(8);
    start[3] ||= end[3];
    if (!(instant(start) < instant(end))) return;
    // The first local start (UTC+14) is only a lower bound on actual availability.
    return new Date(instant(start) - 14 * 3600000).toISOString();
}

const plain = s => s.replace(/<[^>]*>/g, '').replace(/&(?:nbsp|#160);/gi, ' ')
    .replace(/&#39;|&apos;|’/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const ignored = /costum|wearing|attire|shiny|gigantamax|dynamax|clone |bonus|global challenge|temporar|boost|limited.time|ticket|raid pass/i;
const owner = /^(?:[\p{Lu}][\p{L}\d.'’:♀♂-]*)(?: [\p{Lu}][\p{L}\d.'’:♀♂-]*){0,3}$/u;
const tier = text => {
    const match = /\b(super mega|mega|five-star|three-star|one-star) raids?\b/i.exec(text);
    return match && {'one-star':1, 'three-star':3, 'five-star':5, mega:4, 'super mega':8}[match[1].toLowerCase()];
};

function debuts(lines, raids, add) {
    const names = new Set();
    const remember = name => {
        name = name.replace(/\*+$/, '').trim();
        if (!name.endsWith('.') && owner.test(name) && !ignored.test(name) && !/Pokémon|Raids?$/.test(name)) names.add(name);
    };
    for (const line of lines) {
        if (ignored.test(line) || /Trainer Battles/.test(line)) continue;
        const match = /^(.{1,100}?)(?:, [^,]+,)? will (?:make (?:its|their) Pokémon GO debuts?|debut in Pokémon GO)\b/.exec(line);
        if (match && !match[1].startsWith('The following'))
            match[1].split(' and ').forEach(remember);
        else if (/^The following Pokémon .*debut/.test(lines[0])) remember(line);
        const evolution = /\bevolve .{1,48}? into ([^.!?,]+?)(?: after | by | with |[.!]|$)/i.exec(line);
        if (evolution) remember(evolution[1]);
    }
    for (const name of names) {
        const evidence = lines.filter(s => !ignored.test(s) && (names.size === 1 || s.startsWith(name + ' ')));
        const tiers = new Set(evidence.map(tier).filter(Boolean));
        let current;
        for (const line of raids) {
            if (/^(?:One-Star|Three-Star|Five-Star|Mega|Super Mega) Raids$/i.test(line)) current = tier(line);
            else if (current && line.replace(/\*+$/, '') === name) tiers.add(current);
        }
        if (names.size > 1 && !tiers.size && lines.some(s => /\braids?\b/i.test(s) && /debuts? in/i.test(s)
                && (s.includes(name) && s.includes(' and ') || s.startsWith('The following Pokémon'))))
            add({kind:'raid', name, reason:'Multiple possible raid bosses'});
        else if (tiers.size === 1) add({kind:'raid', name, raidTier:[...tiers][0]});
        else if (tiers.size || evidence.some(s => /\braids?\b/i.test(s)))
            add({kind:'raid', name, reason:'Uncertain raid tier'});
        else add({kind:'form', name});
    }
}

function attacks(heading, lines, add) {
    const mega = /Super Max/.test(heading);
    const featured = /^Featured Attack/.test(heading);
    if (lines.some(s => /temporar|boost|global challenge|event.only power|increased power|power bonus/i.test(s))) return;
    if (mega && lines.some(s => /only during|during (?:this|the) event|for the duration|event.only|limited.time/i.test(s))) return;
    for (const [i, line] of lines.entries()) {
        if (ignored.test(line) || !/(?:Charged|Fast) Attack/.test(line)) continue;
        const matches = featured && /^Evolve /.test(line)
            ? [...line.matchAll(/\ban? (.{1,42}?) that knows the (?:Fast|Charged) Attack (.{1,48}?)(?= or an? |[.!]|$)/g)]
            : [...line.matchAll(/^(?:Starting with the event and continuing afterwards, |When evolved, )?(.{1,42}?) will (?:now )?(?:be able to (?:use|learn) |learn )(?:an additional|the) (?:Charged|Fast) Attack,? (?:[A-Za-z]+-type )?([^,.!]{1,48})(?:[,!.]|$)/g)];
        for (const [, raw, move] of matches) {
            if (!owner.test(raw) || !/^[\p{L}\d ':-]+\+?$/u.test(move)) continue;
            const name = mega && !raw.startsWith('Mega ') ? 'Mega ' + raw : raw;
            const fact = {kind:mega ? 'mega' : 'move',name,move};
            const attack = matches.find(match => match[1] === raw && match[2] === move)[0];
            if (attack.includes('Fast Attack')) fact.fast = true;
            if (featured) fact.elite = true;
            const titles = lines.flatMap((s,j) => s === move && j > i ? [j] : []);
            const pos = titles.length ? titles[0] : i;
            const index = pos + (/^Trainer Battles?:/.test(lines[pos+1]) ? 2 : 1);
            const power = lines[index]
                ?.match(/^(?:Gyms and raids|Raid Battles?): ([1-9]\d{0,2}) power\.?$/i);
            if (power) fact.power = Number(power[1]);
            if (!power || titles.length > 1 || (!titles.length && matches.length > 1)
                    || /^(?:Gyms and raids|Raid Battles?):/i.test(lines[index+1]))
                fact.reason = 'Missing or ambiguous raid power';
            if (mega !== move.endsWith('+') || (mega && !lines.some(s => s.includes(name + "'s Mega Level"))))
                fact.reason = 'Unverified Super Max assignment';
            if (!mega && !featured && (!/continuing afterwards|permanent|When evolved|will now/.test(line)
                    || /only during|during (?:this|the) event|for the duration/i.test(line)))
                fact.reason = 'Unverified permanent availability';
            add(fact);
        }
    }
}

export function announcementCandidates(html, card) {
    const body = html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
        .match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1];
    if (!body) throw new Error('Unreadable Pokémon GO announcement');
    if (/^go-battle-league/.test(card.slug) || /<title>\s*GO Battle League/i.test(html)) return [];
    const sections = body.split(/(?=<h[12]\b)/i).map(s =>
        s.split(/<\/(?:p|li|h[1-4]|div)>|<br\s*\/?>/i).map(plain).filter(Boolean)).filter(s => s.length);
    const delayed = /postpon|cancel|reschedul|pushed back|delay|suspend|no longer|new (?:event )?date/i.test(plain(body));
    const dates = sections.slice(0,2).flat().filter(line => /^[A-Za-z]+, [A-Za-z]+ \d/.test(line)).map(schedule);
    const since = dates.length === 1 && Date.parse(dates[0]) >= Date.parse(card.published) ? dates[0] : null;
    const raidTitle = sections.map(s => s[0]).find(s => / Raid Day$/.test(s));
    const raids = sections.find(([title]) => title === 'Raids') || [];
    const result = [];
    const add = fact => {
        if (raidTitle && fact.kind === 'raid' && raidTitle.replace(/ (?:Super Mega |Mega )?Raid Day$/, '').replace(/^Mega /, '') !== fact.name.replace(/^Mega /, ''))
            fact.reason = 'Conflicting Raid Day boss';
        if (delayed) fact.reason = 'Schedule change needs review';
        if (!since) fact.reason ||= 'Missing or ambiguous event start';
        result.push({...fact, since:fact.reason ? null : since});
    };
    for (const [heading, ...lines] of sections) {
        if (ignored.test(heading)) continue;
        // Never infer a start from the main schedule when the release section
        // supplies its own separate timing.
        const emit = fact => {
            if (lines.some(line => /(?:starting|from|beginning) (?:on )?(?:[A-Z][a-z]+, )?[A-Z][a-z]+ \d|\d+:\d\d [ap]\.m\. (?:PST|PDT|UTC)/i.test(line)))
                fact.reason = 'Separate release schedule';
            add(fact);
        };
        if (/^(?:Mega-Evolved )?Pokémon Debuts?$/.test(heading)) debuts(lines, raids, emit);
        if (/^(?:Featured Attacks?|Attack Availability Updates?|New Attacks?|Super Max Debut|New Mega Level: Super Max|Changing .+ Type)$/.test(heading))
            attacks(heading, lines, emit);
    }
    return result;
}
