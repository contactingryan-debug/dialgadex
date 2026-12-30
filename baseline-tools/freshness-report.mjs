// Escape untrusted feed text before putting it into Markdown tables.
function text(value) {
    return String(value).replace(/[\r\n]+/g, ' ').replace(/([\\|<>*_[\]`&])/g, '\\$1');
}
function table(headings, rows) {
    if (!rows.length) return '';
    return [headings, headings.map(() => '---'), ...rows].map(row =>
        '| ' + row.map(text).join(' | ') + ' |').join('\n') + '\n';
}
const arrow = (a, b) => `${a ?? '—'} → ${b ?? '—'}`;
const label = form => form.name + ' (' + form.key + ')';
const plus = p => !p ? '—' : p.power == null ? (p.move || '+move') + ' ' + p.status :
    `${p.move} (${p.status === 'source' ? (p.kind === 'corrected' ? 'corrected' : 'assigned') : p.kind + ' forecast'}, base ${p.power}, L4 ${p.level4})`;
const names = {hp: 'HP', tier: 'Raid tier', level: 'Attacker level', superMax: 'Super Max unlocked',
    superMaxPool: 'Super Max pool', boss: 'Raid boss', quality: 'Data', xl: 'XL profile', catch: 'Catch'};
const display = value => value === true ? 'yes' : value === false ? 'no' : value;
function fields(changes) {
    return Object.entries(changes).map(([k, {before, after}]) => {
        if (k === 'plus') return arrow(plus(before), plus(after));
        if (k === 'corrections') return arrow(before?.join(', ') || 'no override', after?.join(', ') || 'no override');
        return (names[k] || k) + ' ' + arrow(display(before), display(after));
    }).join(' · ');
}

function rankSummary(rows, names) {
    const notable = rows.filter(r => r.gained.length || r.lost.length || r.before?.tier !== r.after?.tier ||
        r.before?.bonus.some(key => !r.after?.bonus.includes(key)) ||
        r.after?.bonus.some(key => !r.before?.bonus.includes(key)));
    if (!notable.length) return rows.length ? 'No changes to wins, bonuses or tiers. See the JSON for rank and score changes.\n'
        : 'No ranking changes.\n';
    const describe = r => {
        if (!r) return 'Unranked';
        const label = r.bonus.length === 1 ? 'bonus' : 'bonuses';
        return `#${r.rank} · ${r.tier} · ${r.score} pts · ${r.wins.length} won · ${r.bonus.length} ${label}`;
    };
    const bosses = keys => keys.map(k => names[k] + ' (' + k + ')').join(', ') || '—';
    const result = table(['Build', 'Before', 'After', 'Wins gained', 'Wins lost'], notable.map(row =>
        [row.name, describe(row.before), describe(row.after), bosses(row.gained), bosses(row.lost)]));
    const notes = [];
    for (const {name, before, after} of notable) {
        if (!before || !after) continue;
        const gained = after.bonus.filter(k => before.wins.includes(k) && !before.bonus.includes(k));
        const lost = before.bonus.filter(k => after.wins.includes(k) && !after.bonus.includes(k));
        if (gained.length) notes.push(text(name + ' kept the win and reached 95% against ' + bosses(gained) + '.'));
        if (lost.length) notes.push(text(name + ' kept the win but fell below 95% against ' + bosses(lost) + '.'));
    }
    return [result, ...notes].join('\n');
}

function sourceSummary({ages, errors, master, news, threshold, published, plusText}, link) {
    const rows = ['## Independent checks', '',
        'A warning appears after ' + threshold + ' full days without updates. DialgaDex age uses the newest change across its four files.', '',
        table(['Source', 'Updated (UTC)', 'Days old', 'Age check'],
            ages.map(a => [a.source, a.date.slice(0,10), a.days, a.stale ? 'Stale' : 'Within threshold']))];
    if (published) {
        const c = published.coverage;
        const labels = {matched:'Await start or Game Master match', confirmed:'Released', held:'Held for review',
            unavailable:'Official check unavailable, using fallback rules'};
        rows.push('### Published battle data', '',
            'Game Master ' + link(published.master) + ' with the DialgaDex roster at ' + link(published.resources) + '.', '',
            (c.normal + c.transformed + c.other) + ' released forms, ' + c.moves + ' PvE moves and ' + c.plus + ' assigned +moves mapped.', '',
            table(['Official announcement', 'Release evidence'], Object.entries(published.releases || {}).map(
                ([slug, record]) => [slug, labels[record.status] || 'Unknown'])),
            table(['Record', 'Held for review'], published.conflicts.map(c => [c.key, c.reason])));
        if (published.seasonRaids?.length) {
            rows.push('### Seasonal Raid Days', '',
                table(['Form', 'Status', 'Official season'], published.seasonRaids.map(r =>
                    [r.name + ' (' + r.key + ')', 'Announced, awaiting release evidence', r.sources[0]])));
        }
        if (published.releaseReviews?.length) {
            rows.push('### Announcement details', '',
                'The start is the earliest check time. Only Live records have post-start corroboration.', '',
                table(['Form or move', 'Scope', 'Start (UTC)', 'Status', 'Evidence or reason', 'Announcement'],
                    published.releaseReviews.map(r => [
                        [r.name, r.key, r.move].filter(Boolean).join(' · '),
                        r.kind + (r.raidTier ? ' T' + r.raidTier : ''), r.since || '—', r.status,
                        r.reason || r.hold || [r.evidence, r.observedAt, r.source].filter(Boolean).join(' ') || '—',
                        r.slug ? 'https://www.pokemongo.com/en/news/' + r.slug : '—'])));
        }
        if (published.superMegaRaids?.length) {
            const status = {confirmed:'Confirmed', matched:'Awaiting game data', held:'Needs review'};
            rows.push('### Super Mega raid announcements', '',
                table(['Form', 'Tier', 'Earliest confirmation (UTC)', 'Result', 'Official post'], published.superMegaRaids.map(r =>
                    [(r.name || '') + ' (' + r.id + '/' + r.form + ')', r.tier, r.since, status[r.status] || 'Needs review',
                        'https://www.pokemongo.com/en/news/' + r.slug])));
        }
    }
    if (errors.length) rows.push('**Incomplete verification**', '', ...errors.map(e => '- ' + text(e)), '');
    if (plusText) {
        const {rows: watched, files, missing} = plusText;
        rows.push('### Reserved transformation moves · ' + link(plusText), '',
            `Checked ${files.length} of ${files.length + missing.length} app and remote text files. ` +
            'Review new names against battle data before assigning a move. The JSON includes every language match.', '',
            table(['Form', 'Game move ID', 'Text to review', 'Matches'], watched.map(r => {
                const sample = r.hits[0];
                return [r.pokemon, r.gameMoveId, sample
                    ? sample.name.slice(0,100) + ' (' + sample.source + '/' + sample.locale + ')'
                    : missing.length ? 'Incomplete check' : 'Unnamed', r.hits.length];
            })));
    }
    if (master) {
        rows.push('### Game Master · ' + link(master), '',
            `Compared ${master.matched} ordinary PvE moves, ${master.regular} normal forms and ${master.mega} transformations. ` +
            `${master.confirmed.length} assigned +moves match the calculator after corrections.`, '',
            table(['Record', 'Check', 'Resource or site', 'Game Master'],
                master.findings.map(f => [f.name, f.field, f.site, f.master])));
        if (master.staged?.length) rows.push('**Unreleased moves**', '',
            'These definitions are excluded from current rankings until release is verified.', '',
            table(['Move', 'Preview assignment', 'Raid power'], master.staged.map(m =>
                [m.name, m.previewFor || 'Unassigned', m.power])));
        const variants = master.pending.filter(p => p.move?.startsWith('Multi Attack '));
        const grouped = variants.length > 1 && variants.every(p => p.power === variants[0].power);
        const pending = grouped ? [{form: variants.length + ' types', move:'Multi-Attack', power:variants[0].power},
            ...master.pending.filter(p => !variants.includes(p))] : master.pending;
        if (pending.length) rows.push('**Definitions outside the live feed**', '',
            'Game Master entries alone do not confirm a release. Check these against official announcements.', '',
            table(['Record', 'Move or form', 'Raid power'], pending.map(p =>
                [p.form || p.id, p.move?.replaceAll('_',' ') || p.key, p.power ?? '—'])));
    }
    if (news) {
        rows.push('### Pokémon GO announcements', '',
            `Read ${news.articles.length} of ${news.listed} recent posts. Dates indicate publication. Upcoming features stay pending. Temporary bonuses are excluded.`, '');
        const posts = [...new Set(news.checks.map(c => c.slug))];
        if (!posts.length) rows.push('No supported announcements recognized.', '');
        else rows.push(table(['Post', 'Pokémon or move', 'Official base', 'Game Master', 'Site or preview', 'Result'], news.checks.map(c =>
            [posts.indexOf(c.slug)+1, c.move && c.name !== c.move ? c.name + ' · ' + c.move : c.name,
                c.power ?? '—', c.master ?? '—', c.site ?? '—', c.status])),
            ...posts.map((slug, i) => `${i+1}. [${news.checks.find(c => c.slug === slug).published.slice(0,10)} · ${slug}](https://www.pokemongo.com/en/news/${slug})`), '');
    }
    return rows;
}

export function markdown(report) {
    const {from, to, checked, offline, forms, moves, counts, rankings, watch} = report;
    const link = ref => `[${ref.revision.slice(0, 7)}](https://github.com/${ref.repository}/commit/${ref.revision})`;
    const scope = p => `${p.bosses} bosses in ${p.groups} groups, ${p.transformations} transformations`;
    const review = forms.filter(f => f.review.length);
    const excluded = forms.filter(f => f.newInactiveForm);
    const effects = forms.filter(f => [...Object.keys(f.current), ...Object.keys(f.preview)].some(k => k !== 'tier') ||
        Math.max(f.source.raid_tier?.before || 0, f.source.raid_tier?.after || 0) >= 4);
    const lines = ['# PalkiaDex · What changed', '',
        `${offline ? 'Offline replay' : 'Data check'} on ${checked}  `,
        'DialgaDex baseline and latest roster  ',
        `${from.committedAt.slice(0,10)} ${link(from)} → ${to.committedAt.slice(0,10)} ${link(to)}`, '',
        `${report.changedFeeds.length} of 4 feeds changed. ` +
            (report.evidence?.published ? 'The published Game Master snapshot' : 'The DialgaDex input') +
            ` differs from the baseline for ${forms.length} form${forms.length === 1 ? '' : 's'} and ` +
            `${moves.length} move${moves.length === 1 ? '' : 's'}.`, '',
        'Both snapshots use the current checkout’s rules. Source flags and scheduled dates alone do not confirm a live release. No rules or release flags were edited.', ''];
    if (report.warnings?.length) lines.push(...report.warnings.map(w => '- **' + text(w) + '**'), '');
    if (report.changedRules.length) lines.push('**Review changed local rules** · ' + report.changedRules.join(', '), '');
    if (report.evidence) lines.push(...sourceSummary(report.evidence, link));
    else lines.push('Independent source checks skipped. Run online with `--independent` to include them.', '');
    lines.push('## What the calculator picked up', '',
        table(['Pool', 'Before', 'After'], [
            ['Released', scope(counts.before.current), scope(counts.after.current)],
            ['Super Max forms', counts.before.current.superMax, counts.after.current.superMax],
            ['With preview', scope(counts.before.preview), scope(counts.after.preview)]
        ]),
        'Move power is shown before scaling and at Mega level 4 (L4). Attacker level is separate.', '',
        ...(report.powerCorrections?.length ? [table(['Move', 'Input base', 'Site base', 'Mega L4', 'Correction'],
            report.powerCorrections.map(m => [m.name, m.source ?? 'Missing', m.base ?? '—', m.level4 ?? '—',
                m.active ? 'Applied' : m.source === m.target ? 'Already matches' : 'Inactive']))] : []),
        ...(report.fallback?.powerCorrections.length ? [table(['DialgaDex fallback', 'Input base', 'Site base', 'Mega L4'],
            report.fallback.powerCorrections.map(m => [m.name, m.source ?? 'Missing', m.base ?? '—', m.level4 ?? '—']))] : []),
        table(['Form', 'Released results', 'Projection and preview'], effects.map(f =>
            [label(f), fields(f.current) || 'Unchanged', fields(f.preview) || 'Unchanged'])),
        '## Local corrections and release reviews', '',
        ...(!watch.length && !review.length && !excluded.length ? ['No records need review in this section.', ''] : []),
        table(['Local record', 'Follow-up'], watch.map(r => [r.key + ' · ' + r.rule + (r.date ? ' · ' + r.date : ''), r.note])),
        table(['Changed form', 'Review'], review.map(f => [label(f), f.review.join('. ')])),
        ...(excluded.length ? ['New forms outside the active list include ' + excluded.map(f => text(label(f))).join(', ') + '.', ''] : []),
        '## Investment rankings', '');
    if (!Object.keys(rankings).length) lines.push('Skipped. Use --impact for released Super Max and --preview for the projected pool.', '');
    else {
        lines.push('Wins count boss forms before weighting. Bonuses count wins at or above 95% of the non-Mega benchmark. Scores and tiers use group weights. Hidden Power types stay separate. Score-only changes are in the JSON.', '');
        for (const trial of report.scenarios) {
            lines.push('### What if only ' + text(trial.move) + ' changed?', '',
                `Released Super Max with all other inputs fixed. Source base ${trial.source} (L4 ${trial.level4}) → published base ${trial.published} (L4 ${trial.trialLevel4}). This is a simulation.`, '',
                rankSummary(trial.changes, report.bossNames));
        }
        lines.push('### All changes between snapshots', '');
        for (const [name, rows] of Object.entries(rankings))
            lines.push('#### ' + name, '', rankSummary(rows, report.bossNames));
    }
    lines.push('## Input details', '',
        ...(!moves.length && !forms.length ? ['No move or form records changed.', ''] : []),
        table(['Move', 'Event', 'Fields'], moves.map(m => [m.key, m.action, fields(m.fields)])),
        table(['Form', 'Main feed fields', 'Announcement fields'], forms.map(f =>
            [label(f), Object.keys(f.source).join(', ') || '—', Object.keys(f.announced).join(', ') || '—'])),
        'The JSON includes input fingerprints and field differences. Both ranking pools use local rules. Independent checks are advisory.', '');
    return lines.join('\n');
}
