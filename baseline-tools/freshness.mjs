import {mkdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {parseArgs} from 'node:util';
import {baseline, latest, loadInputs, output, readManifest, ruleHashes} from './freshness-inputs.mjs';
import {feeds, manifests, model} from './freshness-model.mjs';
import {compare, impact, powerScenario, watch} from './freshness-diff.mjs';
import {markdown} from './freshness-report.mjs';
import {independent, warnings, readPublished, checkPublished} from './freshness-evidence.mjs';

async function main() {
    const {values} = parseArgs({options: {
        baseline: {type: 'string', default: baseline},
        offline: {type: 'string'},
        independent: {type: 'boolean'},
        impact: {type: 'boolean'},
        preview: {type: 'boolean'}
    }});
    const offline = values.offline !== undefined;
    if (offline && values.independent) throw new Error('Independent sources require an online run');
    const from = readManifest(values.baseline);
    const to = offline ? readManifest(values.offline) : await latest(process.env.FRESHNESS_GITHUB_TOKEN);
    const prior = await loadInputs(from, {offline});
    const next = from.revision === to.revision && !offline ? prior : await loadInputs(to, {offline});
    const live = values.independent ? await readPublished(undefined, {push:process.env.GITHUB_EVENT_NAME === 'push'}) : null;
    const inputs = live?.data ?? next.data;
    const before = await model(prior.data);
    const after = await model(inputs, undefined, live);
    const fallback = live ? await model(next.data) : after;
    const checked = new Date().toISOString();
    const changes = compare(before, after);
    const report = {
        checked, offline, from, to: next.manifest, rules: ruleHashes,
        changedFeeds: feeds.filter(f => from.sha256[f] !== next.manifest.sha256[f]),
        changedRules: manifests.filter(f => from.sha256[f] !== ruleHashes[f] ||
            (offline && to.sha256[f] !== ruleHashes[f])),
        counts: {before: before.counts, after: after.counts},
        ...changes, powerCorrections: after.powerCorrections, watch: watch(after, checked.slice(0, 10))
            .filter(n => !fallback.powerCorrections.some(m => m.active && m.key === n.rule && !m.held)),
        rankings: {}, scenarios: [], bossNames: {}
    };
    if (values.independent) {
        report.evidence = await independent(after, next.manifest, checked, {token: process.env.FRESHNESS_GITHUB_TOKEN});
        checkPublished(report.evidence, live, next.manifest, checked);
        if (live) {
            report.fallback = {...compare(before, fallback), powerCorrections:fallback.powerCorrections};
            report.evidence.published.superMegaRaids = live.superMegaRaids || [];
        }
        report.warnings = warnings(report.evidence);
        if (live?.superMegaRaids?.some(r => r.status === 'held') || live?.conflicts.some(c => c.field === 'superMegaRaid'))
            report.warnings.push('Super Mega raid evidence needs review. See the published battle data.');
    }
    for (const scope of ['impact', 'preview']) {
        if (!values[scope]) continue;
        const future = scope === 'preview';
        const name = future ? 'Preview' : 'Released';
        console.error('Calculating ' + name + ' Mega XL winners…');
        const a = await before.rank(future);
        const b = changes.forms.length || changes.moves.length ? await after.rank(future) : a;
        report.rankings[name] = impact(a, b);
        if (!future) for (const notice of report.watch.filter(n => n.power)) {
            const current = after.forms.get(notice.key)?.current;
            if (!current?.superMaxPool || current.plus?.status !== 'source') continue;
            const trial = await model(powerScenario(inputs, notice), undefined, live);
            const plus = trial.forms.get(notice.key).current.plus;
            if (plus?.power !== notice.power.published) throw new Error('Unconfirmed power scenario for ' + notice.rule);
            report.scenarios.push({move: notice.rule, ...notice.power, trialLevel4: plus.level4,
                changes: impact(b, await trial.rank(false))});
        }
    }
    const groups = [...Object.values(report.rankings), ...report.scenarios.map(s => s.changes)];
    for (const row of groups.flat()) {
        const keys = [...row.gained, ...row.lost, ...(row.before?.bonus || []), ...(row.after?.bonus || [])];
        for (const key of keys) {
            const form = after.forms.get(key) || before.forms.get(key);
            report.bossNames[key] = (form?.source || form?.announced)?.name || key;
        }
    }
    const summary = markdown(report);
    mkdirSync(output, {recursive: true});
    writeFileSync(join(output, 'changes.json'), JSON.stringify(report, null, 2) + '\n');
    writeFileSync(join(output, 'changes.md'), summary);
    if (process.env.GITHUB_ACTIONS === 'true') {
        // Only controlled messages and counts go to the Actions command stream.
        for (const message of report.warnings || []) console.log('::warning title=Data freshness::' + message);
    } else console.log(summary.split('\n## Input details')[0]);
    console.log('Full report and JSON in ' + output);
}

main().catch(error => {
    console.error('Freshness check failed. No new comparison is available.', error.message, error.cause?.message || '');
    process.exitCode = 1;
});
