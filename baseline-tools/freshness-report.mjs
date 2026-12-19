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

export function markdown(report) {
    const {from, to, checked, offline, forms, moves, counts, rankings, watch} = report;
    const link = ref => `[${ref.revision.slice(0, 7)}](https://github.com/${ref.repository}/commit/${ref.revision})`;
    const scope = p => `${p.bosses} bosses in ${p.groups} groups, ${p.transformations} transformations`;
    const review = forms.filter(f => f.review.length);
    const excluded = forms.filter(f => f.newInactiveForm);
    const effects = forms.filter(f => [...Object.keys(f.current), ...Object.keys(f.preview)].some(k => k !== 'tier') ||
        Math.max(f.source.raid_tier?.before || 0, f.source.raid_tier?.after || 0) >= 4);
    const lines = ['# PalkiaDex · What changed', '',
        `${offline ? 'Offline replay' : 'Upstream check'} on ${checked}  `,
        `${from.committedAt.slice(0,10)} ${link(from)} → ${to.committedAt.slice(0,10)} ${link(to)}`, '',
        `${report.changedFeeds.length} of 4 feeds changed. ${forms.length} form records and ${moves.length} move definitions differ.`, '',
        'Both snapshots use the current checkout’s rules. Source flags and scheduled dates alone do not confirm a live release. No rules or release flags were edited.', ''];
    if (report.changedRules.length) lines.push('**Review changed local rules** · ' + report.changedRules.join(', '), '');
    lines.push('## What the calculator picked up', '',
        table(['Pool', 'Before', 'After'], [
            ['Released', scope(counts.before.current), scope(counts.after.current)],
            ['Super Max forms', counts.before.current.superMax, counts.after.current.superMax],
            ['With preview', scope(counts.before.preview), scope(counts.after.preview)]
        ]),
        'Move power is shown before scaling and at Mega level 4 (L4). Attacker level is separate.', '',
        ...(report.powerCorrections?.length ? [table(['Move', 'Upstream base', 'Site base', 'Mega L4', 'Correction'],
            report.powerCorrections.map(m => [m.name, m.source ?? 'Missing', m.base ?? '—', m.level4 ?? '—',
                m.active ? 'Applied' : 'Inactive']))] : []),
        table(['Form', 'Released results', 'Projection and preview'], effects.map(f =>
            [label(f), fields(f.current) || 'Unchanged', fields(f.preview) || 'Unchanged'])),
        '## Check against evidence', '',
        ...(!watch.length && !review.length && !excluded.length ? ['No records need review.', ''] : []),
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
        'The JSON includes full input fingerprints and field differences. Announcements are limited to the upstream preview and local release reviews.', '');
    return lines.join('\n');
}
