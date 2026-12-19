import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {feeds, manifests, validate} from './freshness-model.mjs';

export const repository = 'mgrann03/pokemon-resources';
export const output = fileURLToPath(new URL('./results/freshness/', import.meta.url));
export const baseline = fileURLToPath(new URL('./fixtures/freshness-baseline.json', import.meta.url));
export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
export const ruleHashes = Object.fromEntries(manifests.map(file =>
    [file, digest(readFileSync(new URL('../data/' + file, import.meta.url)))]));

function validateRevision(ref) {
    if (ref.repository !== repository || !/^[0-9a-f]{40}$/.test(ref.revision) ||
        !/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(ref.committedAt) ||
        !Number.isFinite(Date.parse(ref.committedAt))) throw new Error('Invalid resource revision');
}

export function readManifest(file) {
    const ref = JSON.parse(readFileSync(file, 'utf8'));
    validateRevision(ref);
    for (const key of [...feeds, ...manifests]) {
        if (!/^[0-9a-f]{64}$/.test(ref.sha256?.[key])) throw new Error('Missing fingerprint for ' + key);
    }
    return ref;
}

export async function download(url, headers) {
    const response = await fetch(url, {headers, signal: AbortSignal.timeout(30000), redirect: 'error'});
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
    return Buffer.from(await response.arrayBuffer());
}

export async function latest(token) {
    // Only fixed GitHub API lookups use the job's read-only token. Feed downloads stay anonymous.
    const headers = token ? {Authorization: 'Bearer ' + token} : undefined;
    const commit = JSON.parse(await download('https://api.github.com/repos/' + repository + '/commits/main', headers));
    return {repository, revision: commit.sha, committedAt: commit.commit.committer.date};
}

export const gmRepo = 'alexelgt/game_masters';

// A documentation commit must not make a stale data file look current.
export async function fileRevision(file, head, token) {
    const master = file === 'GAME_MASTER.json';
    if (!master && (!feeds.includes(file) || !/^[0-9a-f]{40}$/.test(head)))
        throw new Error('Unknown source file');
    const repo = master ? gmRepo : repository;
    const query = new URLSearchParams({path: file, sha: master ? 'master' : head, per_page: 1});
    const headers = token ? {Authorization: 'Bearer ' + token} : undefined;
    const [commit] = JSON.parse(await download(`https://api.github.com/repos/${repo}/commits?${query}`, headers));
    const revision = commit?.sha, committedAt = commit?.commit?.committer?.date;
    if (!/^[0-9a-f]{40}$/.test(revision) || !Number.isFinite(Date.parse(committedAt)))
        throw new Error('Missing file history for ' + file);
    return {repository: repo, revision, committedAt};
}

// A moving branch is resolved only once. Never mix revisions or silently fall
// back to potentially stale input. Offline replay requires both manifests.
export async function loadInputs(ref, {offline = false, dir = output, get = download} = {}) {
    validateRevision(ref);
    const folder = join(dir, ref.revision);
    const sha256 = {...ruleHashes};
    const data = {};
    const raw = await Promise.all(feeds.map(async file => {
        const hash = ref.sha256?.[file];
        const bytes = offline ? readFileSync(join(folder, file)) :
            await get(`https://raw.githubusercontent.com/${repository}/${ref.revision}/${file}`);
        sha256[file] = digest(bytes);
        if ((offline || ref.sha256) && hash !== sha256[file]) throw new Error('Fingerprint mismatch for ' + file);
        try { data[file] = JSON.parse(bytes); }
        catch { throw new Error('Invalid JSON in ' + file); }
        return [file, bytes];
    }));
    validate(data);
    const manifest = {...ref, sha256};
    if (!offline) {
        mkdirSync(folder, {recursive: true});
        for (const [file, bytes] of raw) writeFileSync(join(folder, file), bytes);
        writeFileSync(join(folder, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    }
    return {data, manifest};
}
