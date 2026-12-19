const JB_URL = "https://raw.githubusercontent.com/mgrann03/pokemon-resources/main/";
const CDN_URL = "https://pokemon-resources.mgrann03.workers.dev/";
const GIFS_PATH = "graphics/ani/";
const SHINY_GIFS_PATH = "graphics/ani-shiny/";
const POGO_PNGS_PATH = "graphics/pogo-256/"
const SHINY_POGO_PNGS_PATH = "graphics/pogo-shiny-256/"
const ICONS_URL = CDN_URL + "graphics/pokemonicons-sheet.png";

const LOADING_MAX_VAL = 5; // four local files plus one complete battle dataset
let loading_val = 0; // number of files loaded so far

// jb json objects
let jb_names, jb_pkm, jb_max_id, jb_fm, jb_cm, jb_spec, jb_unpatch;
let jb_source_pkm, jb_source_cm, jb_audit_manifest, jb_plus_predictions;
let jb_catch_profiles;
const CATCH_XL_URL = 'data/catch-xl-profiles.json?v=ebb12b28669b';
const PLUS_PREDICTIONS_URL = 'data/plus-move-projections.json?v=020149956aa7';
const AUDIT_MANIFEST_URL = 'data/audit-overrides.json?v=cad61ca307ec';

// The refresh job publishes one complete, checked battle dataset beside both boards.
const GAME_DATA_URL = 'https://raw.githubusercontent.com/contactingryan-debug/dialgadex/leaderboard-data/game-data.json.gz';
const BATTLE_FILES = ['pogo_pkm.min.json', 'pogo_pkm_manual_announced.json', 'pogo_fm.json', 'pogo_cm.json'];
let jb_data_origin = null;

function ValidGameSnapshot(payload) {
    const {master, resources, data, coverage, conflicts} = payload;
    const pinned = (ref, repo) => ref?.repository === repo && /^[0-9a-f]{40}$/.test(ref.revision)
        && typeof ref.committedAt === 'string' && Number.isFinite(Date.parse(ref.committedAt));
    const minimum = {normal:800, transformed:50, other:300, moves:300, plus:15};
    if (payload.schema !== 1 || !pinned(master, 'alexelgt/game_masters')
            || !pinned(resources, 'mgrann03/pokemon-resources') || !data
            || !BATTLE_FILES.every(file => Array.isArray(data[file]))
            || !Object.keys(minimum).every(k => Number.isSafeInteger(coverage?.[k]) && coverage[k] >= minimum[k])
            || !Array.isArray(conflicts) || !conflicts.every(c => typeof c?.key === 'string' && typeof c.reason === 'string'))
        return false;
    const [roster, preview, fast, charged] = BATTLE_FILES.map(file => data[file]);
    const validId = entry => Number.isSafeInteger(entry.id) && entry.id > 0 && typeof entry.name === 'string' && entry.name.trim();
    const validForm = p => validId(p) && typeof p.form === 'string' && p.form.trim();
    const validMove = m => validId(m) && typeof m.type === 'string' &&
        [m.power, m.duration, m.energy_delta].every(Number.isFinite) && m.power >= 0 && m.duration > 0;
    return roster.length >= 1000 && fast.length >= 80 && charged.length >= 200
        && fast.some(move => move.name === 'Hidden Power')
        && roster.every(p => validForm(p) && p.id <= roster.at(-1).id && typeof p.released === 'boolean')
        && preview.every(validForm) && fast.every(validMove) && charged.every(validMove);
}

async function ReadGameSnapshot() {
    if (!globalThis.DecompressionStream || !globalThis.crypto?.subtle) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
        const response = await fetch(GAME_DATA_URL, {signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer'});
        if (!response.ok) return null;
        const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
        const {digest, ...payload} = await new Response(stream).json();
        if (!ValidGameSnapshot(payload)) return null;
        const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(payload)));
        const computed = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2,'0')).join('');
        if (digest !== computed) return null;
        const {master, resources, coverage, conflicts, data} = payload;
        return {origin:{kind:'master', master, resources, coverage, conflicts, digest}, data};
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

async function LoadBattleData() {
    const snapshot = await ReadGameSnapshot();
    if (snapshot) return snapshot;
    // Discard the entire failed candidate before requesting the fallback set.
    const files = await Promise.all(BATTLE_FILES.map(file => FetchJSONPokeData(file)));
    return {origin:{kind:'fallback'}, data:Object.fromEntries(BATTLE_FILES.map((k,i) => [k,files[i]]))};
}

async function LoadJSONData() {
    const local = url => FetchJSON(url, null, IncreaseLoadingVal);
    try {
        const [battle, names, audit, predictions, catchProfiles] = await Promise.all([
            LoadBattleData(), local('locales/pokedata/en.json'), local(AUDIT_MANIFEST_URL),
            local(PLUS_PREDICTIONS_URL), local(CATCH_XL_URL)
        ]);
        jb_names = names.species;
        jb_audit_manifest = audit;
        jb_plus_predictions = predictions;
        jb_catch_profiles = catchProfiles;
        jb_data_origin = battle.origin;
        const [roster, announced, fast, charged] = BATTLE_FILES.map(file => battle.data[file]);
        jb_source_pkm = structuredClone(roster);
        // DialgaDex can still supply the generic Dugtrio stats. Preserve the raw
        // input for comparisons and leave future Game Master updates alone.
        if (battle.origin.kind === 'fallback') {
            const dugtrio = roster.find(p => p.id === 51 && p.form === 'Normal' && p.name === 'Dugtrio');
            const stats = dugtrio?.stats;
            if (stats?.baseAttack === 167 && stats.baseDefense === 134 && stats.baseStamina === 111)
                stats.baseDefense = 136;
        }
        jb_max_id = roster.at(-1).id;
        jb_pkm = roster.filter(p => GetPokemonForms(p.id).includes(p.form));
        jb_spec = announced;
        jb_fm = fast;
        jb_fm.find(move => move.name === 'Hidden Power').type = 'None';
        jb_source_cm = charged;
        jb_cm = ApplyChargedMoveCorrections(jb_source_cm, jb_audit_manifest, jb_plus_predictions.assignments);
        ApplyPokemonReleaseReviews(jb_pkm, jb_spec, jb_audit_manifest);
        ApplyPokemonAuditOverrides(jb_pkm, jb_audit_manifest);
        if (settings_speculative) PatchSpeculative(settings_speculative);
        RefreshPlusMoveProjections(settings_include_unreleased);
        IncreaseLoadingVal();
        $("#loading-bar").css("display", "none");
        return true;
    } catch (err) {
        console.error("Fatal error in JSON data load.", err);
        return false;
    }
}

/**
 * Fetch JSON from a URL, with automatic fallback to CDN on failure. Additionally calls a function
 * with the returned JSON for processing or other steps.
 */
async function FetchJSON(URL, fallbackURL, onSuccess, onFallback, onFailure) {
    let json;

    try { // check direct URL
        const response = await fetch(URL);
        if (!response.ok) throw new Error(`Primary failed: ${response.status}`);
        json = await response.json();
        if (onSuccess) onSuccess(json);
    } catch (primaryError) {
        if (fallbackURL) {
            console.warn("Primary fetch failed, trying fallback...", primaryError.message);
            
            try { // fallback to CDN URL
                const fallbackResponse = await fetch(fallbackURL);
                if (!fallbackResponse.ok) throw new Error(`Fallback failed: ${fallbackResponse.status}`);
                json = await fallbackResponse.json();
                if (onFallback) onFallback(json);
            } catch (fallbackError) {
                console.error("Critical Error: Both primary and fallback failed.");
                if (onFailure) onFailure(fallbackError);
                throw fallbackError;
            }
        }
        else {
            throw "No fallback URL provided";
        }
    }

    // Success path
    return json;
}

/**
 * Fetch template from a URL and return as a temporary div (not yet loaded into page)
 */
async function FetchTemplate(URL) {
    try {
        const response = await fetch(URL);
        if (!response.ok) throw new Error(`Template load request failed: ${response.status}`);

        const innerHTML = await response.text();
        const temporaryElement = $('<div>');
        temporaryElement.html(innerHTML);
        return temporaryElement
    } catch (err) {
        console.error("Critical Error: Template load failed", err.message);
        throw err;
    }
}

/**
 * Automatically builds URL and fallback for pokemon-resources data loads
 */
async function FetchJSONPokeData(path, onSuccess) {
    return FetchJSON(JB_URL + path, CDN_URL + path, onSuccess, onSuccess);
}

/**
 * Increases value that represents number of files loaded so far
 * and updates its html loading bar on the page.
 */
function IncreaseLoadingVal() {
    loading_val++;
    let pct = 100 * loading_val / LOADING_MAX_VAL;
    $("#loading-bar").css("width", pct + "%");
}

/**
 * Removes duplicate objects (matching JSON strings)
 */
function DeDuplicate(arr, keyGen = JSON.stringify) {
    let seen = new Set();
    
    return arr.filter((item) => {
        let k = keyGen(item);
        return seen.has(k) ? false : seen.add(k);
    });
}


/**
 * Receives the pokemon image that just loaded as an argument.
 * Hides the placeholder loading image and shows the loaded pokemon image.
 */
function HideLoading(element) {

    const loading = $(element).parent().children(".loading");
    loading.css("display", "none");
    $(element).css("display", "inherit");
}

/**
 * When a pokemon image source couldn't be loaded, this function tries the 
 * next option.
 * Eventually it will just load the 'notfound' image and stop trying.
 * 
 * JB/GIF -> CDN/GIF -> JB/PNG -> CDN/PNG
 */
function TryNextSrc(element) {

    const src = $(element).attr("src");

    if (src.includes(JB_URL)) {
        let next_src = src.replace(JB_URL, CDN_URL);
        $(element).attr("src", next_src);
    } 
    else if (src.includes(GIFS_PATH)) {
        // loads pogo-256 image
        let next_src = src.replace(GIFS_PATH, POGO_PNGS_PATH);
        next_src = next_src.replace(CDN_URL, JB_URL);
        next_src = next_src.replace(".gif", ".png");
        $(element).attr("src", next_src);
        $(element).css("width", "140px");
        $(element).css("height", "140px");

    } 
    else {
        // loads notfound image and stops trying (disables error callback)
        const next_src = "imgs/notfound.png";
        $(element).attr("src", next_src);
        $(element).css("width", "96px");
        $(element).css("height", "96px");
        $(element).css("cursor", "default");
        $(element).off("onerror");
    }
}

/**
 * Swaps the pokemon image for its shiny form.
 */
function SwapShiny(element) {

    const pokemon_container = $(element).parent().parent();
    const shiny_img =
        pokemon_container.children(".shiny-img-div").children("img");

    let src = $(element).attr("src");

    if (src.includes(GIFS_PATH)) {
        src = src.replace(GIFS_PATH, SHINY_GIFS_PATH);
        shiny_img.css("display", "revert");

    } else if (src.includes(SHINY_GIFS_PATH)) {
        src = src.replace(SHINY_GIFS_PATH, GIFS_PATH);
        shiny_img.css("display", "none");

    } else if (src.includes(POGO_PNGS_PATH)) {
        src = src.replace(POGO_PNGS_PATH, SHINY_POGO_PNGS_PATH);
        shiny_img.css("display", "revert");

    } else if (src.includes(SHINY_POGO_PNGS_PATH)) {
        src = src.replace(SHINY_POGO_PNGS_PATH, POGO_PNGS_PATH);
        shiny_img.css("display", "none");
    }

    $(element).attr("src", src);
}

/**
 * Modifies jb_pkm either direction (applying or un-applying patches)
 */
function PatchSpeculative(useUpcoming) {
    if (typeof RefreshPlusMoveProjections === 'function') RefreshPlusMoveProjections(false);
    if (useUpcoming && jb_spec) {
        jb_unpatch = [];

        for (const patch of jb_spec) {
            let pkm_obj = jb_pkm.find(e=>e.id==patch.id&&e.form==patch.form);
            if (!pkm_obj) {
                jb_pkm.push(MarkPokemonMovePlaceholder(structuredClone(patch), true));

                jb_unpatch.push({
                    id: patch.id,
                    name: patch.name,
                    form: patch.form,
                    delete: true
                });
                continue;
            }

            let unpatch_obj = {
                id: pkm_obj.id,
                name: pkm_obj.name,
                form: pkm_obj.form
            };

            for (const k of Object.keys(patch)) {
                if (!["id", "name", "form"].includes(k)) {
                    unpatch_obj[k] = pkm_obj[k];
                    pkm_obj[k] = patch[k];
                }
            }

            jb_unpatch.push(unpatch_obj);
        }
    }
    else if (!useUpcoming && jb_unpatch) {
        for (const unpatch of jb_unpatch) {
            const pkm_obj = jb_pkm.find(e=>e.id==unpatch.id&&e.form==unpatch.form);
            if (!pkm_obj)
                continue;

            if (unpatch.delete) {
                jb_pkm.splice(jb_pkm.findIndex(e=>e.id==unpatch.id&&e.form==unpatch.form), 1);
                continue;
            }
            
            for (const k of Object.keys(unpatch)) {
                if (!["id", "name", "form"].includes(k)) {
                    pkm_obj[k] = unpatch[k];
                }
            }
        }
    }
    ApplyPokemonAuditOverrides(jb_pkm, jb_audit_manifest);
    if (typeof RefreshPlusMoveProjections === 'function') RefreshPlusMoveProjections(settings_include_unreleased);
}
