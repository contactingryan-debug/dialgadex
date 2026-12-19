// Scheduling only. A date never grants eligibility or bypasses the importer.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import vm from 'node:vm';
import {publishedGameData} from './game-data.mjs';

const plan = vm.runInNewContext(
    readFileSync(new URL('../scripts/dataload.js', import.meta.url), 'utf8') + '\nBattleReleasePlan();');
const hour = 60 * 60 * 1000;

export async function refreshDue(now = Date.now(), load = publishedGameData, {forms, moves} = plan) {
    function near({since}) {
        const start = typeof since === 'string' ? Date.parse(since) : NaN;
        return now >= start - 2 * hour && now <= start + 36 * hour;
    }
    if (forms.some(near) || moves.some(near)) return true;
    const {releaseReviews = [], superMegaRaids = []} = await load();
    return releaseReviews.some(entry => entry.status !== 'Live' && near(entry))
        || superMegaRaids.some(entry => entry.status === 'matched' && near(entry));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
    console.log('due=' + await refreshDue());
