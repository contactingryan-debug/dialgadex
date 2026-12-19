// Season pages announce participants. They cannot establish raid format,
// event dates, live game availability, stats or learnsets.
import {newsURL} from './freshness-news.mjs';
import {feeds} from './freshness-model.mjs';
import {currentSeasonURL, seasonRaidDays} from './game-season-news.mjs';

const keyOf = p => p.id + '/' + p.form;
export async function seasonCandidates(get, previous, data, conflicts, reviewed, lookup) {
    const warn = (key, reason) => conflicts.push({key,field:'seasonRaid',reason});
    const managed = new Set(reviewed.map(keyOf));
    const pending = new Map((previous?.seasonRaids || []).filter(e => !managed.has(e.key))
        .map(e => [e.key,e]));
    const forms = new Map([...data[feeds[1]], ...data[feeds[0]]].map(p => [keyOf(p),p]));
    let url, result;
    try {
        url = await currentSeasonURL((await get(newsURL)).toString(),lookup);
        result = seasonRaidDays((await get(url)).toString(), [...forms.values()]);
    } catch {
        warn('season','Official season information unavailable. Keeping existing candidates.');
        return [...pending.values()];
    }
    const slug = url.split('/').at(-1);
    for (const reason of result.warnings) warn(slug,reason);
    for (const event of result.events) {
        if (managed.has(event.key)) continue;
        const prior = (previous?.data ?? data)[feeds[0]].find(p => keyOf(p) === event.key);
        const known = pending.get(event.key);
        // A seasonal return must not take an existing boss out of rotation.
        if (!known && prior?.released && prior.raid_tier > 0 && prior.raid_released !== false) continue;
        pending.set(event.key,{...event,slug,sources:[url],status:'announced',
            priorAttacker:known?.priorAttacker ?? !!prior?.released});
    }
    for (const event of pending.values()) {
        if (!result.events.some(e => e.key === event.key))
            warn(event.key,'Seasonal Raid Day no longer listed. Check the debut before releasing.');
    }
    return [...pending.values()].sort((a,b) => a.key.localeCompare(b.key));
}
