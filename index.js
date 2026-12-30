/**
 * Author: Mikegrann
 * Based on the work of Javi Bonafonte
 */

$(document).ready(Main);

// global constants and variables
let current_pkm_obj = null; // current pokedex pokemon's pkm_obj
let pageRequest = 0;
let initialDataLoad;
let initialLocaleLoad;
let raidPreloadPending = false;
// Published files use the initial settings, independent of later calculator edits.
const raidFileSettings = [false, true].map(unreleased => GetRaidLeaderboardSettings(false, unreleased));

const pages = [
    {id: 'pokedex-page', template_path: 'templates/pokedex.html?v=e827a92ebf7f', binder: BindPokeDex},
    {id: 'strongest', template_path: 'templates/rankings.html?v=889850049abc', binder: BindRankings},
    {id: 'raid-leaderboard', template_path: 'templates/raid-leaderboard.html?v=708b6dd3f0c6', binder: BindRaidLeaderboard},
    {id: 'boss-list', template_path: 'templates/boss-list.html?v=d8ce799ccf5d', binder: BindBossList},
    {id: 'gbl', template_path: 'templates/gbl.html?v=51020ceaf5e7'},
    {id: 'data-audit', template_path: 'templates/data-audit.html?v=0f94bd0f83b1', binder: BindDataAudit},
    {id: 'move-data', template_path: 'templates/moves.html', binder: BindMoveData},
    {id: 'type-matrix', template_path: 'templates/typechart.html', binder: BuildTypeChart},
    {id: 'faq', template_path: 'templates/faq.html?v=0eeb85082a55'},
    {id: 'about', template_path: 'templates/about.html?v=0366f51b3f2c'}
];

/**
 * Main function.
 */
async function Main() {
    // when going back or forward in the browser history
    window.onpopstate = function() { CheckURLAndAct(); }

    // Bind Event Handlers
    BindAll();

    // The GBL roster is independent of raid data. A direct link can
    // display its searches even while the battle dataset is downloading.
    const params = new URLSearchParams(location.search);
    if (params.has('gbl')) LoadBattleLeague();

    const battle = LoadJSONData();
    initialLocaleLoad = Promise.all([SetLocale(undefined, {initial: true}), LoadFallbackLocale()]);
    initialDataLoad = Promise.all([battle, initialLocaleLoad]).then(([ready]) => {
        raidPreloadPending = ready && jb_data_origin.kind === 'master';
        return ready;
    });
    try {
        // The home page and direct leaderboard links can show saved rows as
        // soon as their language is ready. Other routes still need live data.
        const startBoard = !['gbl','bosses','audit','p'].some(key => params.has(key))
            && (params.has('leaderboard') || [...params.keys()].every(key => key === 'lang'));
        if (startBoard) {
            const board = pages.find(page => page.id === 'raid-leaderboard');
            board.templatePromise = FetchTemplate(board.template_path, {preload:true});
            LoadPokemonIconSheet();
        }
        await initialLocaleLoad;
        TranslateElement($('body'));
        DisplaySelectedLang();
        if (startBoard && !pageRequest) CheckURLAndAct();
        await initialDataLoad;
        BindRaidUpdates();
        // A click during startup owns navigation. Never replay it on refresh.
        if (!pageRequest) CheckURLAndAct();
        else if (!new URLSearchParams(location.search).has('leaderboard')) PreloadRaidPage();
        if (jb_pkm) InitializePokemonSearch();
    }
    catch (err) {
        console.error("Fatal error in JSON data load.");
        return false;
    }
}

// A tab switch, restoring a suspended page and returning to a desktop window
// can each produce several events. A normal first pageshow is part of startup.
function BindRaidUpdates() {
    let blurred = false;
    const resume = () => {
        if (document.hidden) return;
        blurred = false;
        CheckRaidUpdates();
    };
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('pageshow', event => { if (event.persisted) resume(); });
    window.addEventListener('blur', () => { blurred = true; });
    window.addEventListener('focus', () => { if (blurred) resume(); });
    window.addEventListener('online', resume);
}

// Run once, after the first successful navigation. A superseded template must
// never hold up the preload. A direct leaderboard visit supplies its own inputs.
function PreloadRaidPage(selected) {
    if (!raidPreloadPending) return false;
    raidPreloadPending = false;
    const board = pages.find(page => page.id === 'raid-leaderboard');
    // Keep the template detached. Translation and event binding belong to the first visit.
    if (!board.loadingPromise && !board.templatePromise) board.templatePromise = FetchTemplate(board.template_path, {preload:true});
    QueueRaidBoardPreload(selected);
    return true;
}

/**
 * Bind various event listeners
 */
function BindAll() {
    BindSettings();
    BindNavigation();
    BindFooter();
    BindDialogs();
    
    // Passthrough clicks for touchscreens
    $(document).click(function(event) { OnDocumentClick(event); });

    // Close dialog by clicking away or clicking X
    $("#overlay, .dialog-close").click(function(e) {
        $("#overlay").removeClass("active");
        $("dialog").toArray().forEach(e=>e.close());
    });
}

/**
 * Binds links in the primary navigation
 */
function BindNavigation() {
    $('#section-gbl').click(function(event) {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        UpdateURL('?gbl');
        LoadBattleLeague();
    });
    $('#raid-boss-list').click(function(event) {
        event.preventDefault();
        LoadBossListAndUpdateURL();
    });
    $('#section-leaderboard, #header-left').click(function(event) {
        event.preventDefault();
        LoadRaidLeaderboardAndUpdateURL();
    });
}


/**
 * Binds links in footer nav
 */
function BindFooter() {
    // Link to FAQ
    $("#faq-link").click(function(e) {
        LoadFAQAndUpdateURL();
        e.preventDefault();
        return false;
    });    
    // Link to About
    $("#contact-link, #credits-link, #privacy-link").click(function(e) {
        LoadAboutAndUpdateURL();
        e.preventDefault();
        return false;
    });
}

/**
 * Populates type chart, building headers and effectiveness matrix
 */
function BuildTypeChart() {
    // Build headers
    for (const def_type of POKEMON_TYPES) {
        const th_defending = $(`<th class="vertical"></th>`);
        th_defending.append(GetTypeLabel(def_type));
        $("#type-matrix-topaxis").append(th_defending);
    }

    // Build rows
    for (const att_type of POKEMON_TYPES) {
        // Header (attacking type axis)
        const tr_attacking = $("<tr></tr>");
        const td_header = $("<td></td>");
        td_header.append(GetTypeLabel(att_type));
        tr_attacking.append(td_header);

        const att_effects = POKEMON_TYPES_EFFECT.get(att_type);

        // Matrix
        for (const def_type of POKEMON_TYPES) {
            if (att_effects[0].includes(def_type)) { // immunity
                tr_attacking.append(`<td class="immune"><img src="imgs/double-resistance.svg" class="tripleshield-icon"></td>`);
            }
            else if (att_effects[1].includes(def_type)) { // resistance
                tr_attacking.append(`<td class="resist"><img src="imgs/resistance.svg" class="shield-icon"></td>`);
            }
            else if (att_effects[2].includes(def_type)) { // supereffective
                tr_attacking.append(`<td class="supereffective"><img src="imgs/effective.svg" class="sword-icon"></td>`);
            }
            else {
                tr_attacking.append("<td></td>");
            }
        }
        $("#type-matrix-body").append(tr_attacking);
    }
}

/**
 * Document's general click callback.
 */
function OnDocumentClick(event)  {

    // function only used on touch screen devices
    if (!HasTouchScreen())
        return;

    let target = $(event.target);

    // if not clicking the counters rating pct or the counters popup...
    if (!$(target).closest("#counters-popup").length
            && !$(target).closest(".counters-rat-row").length) {
        // hides the counters popup if visible
        if ($("#counter-popup").css("display") != "none")
            ShowCountersPopup(this, false);
        // removes rat pcts borders
        let rat_pcts = $(".counter-rat-pct > a");
        for (rat_pct of rat_pcts)
            $(rat_pct).css("border", "none");
    }

    // if clicking a drawer show only the associated popup
    if ($(target).closest(".drawer").length) {
        const this_popup = $(target).closest(".drawer").find(".drawer-popup");

        // hide any other visible drawer popups
        $(".drawer-popup").not(this_popup).css("display", "");
        $(".drawer-popup").not(this_popup).siblings(".drawer-icon").removeClass("drawer-icon-focused");

        // toggle this poup if we're clicking on the drawer icon
        if ($(target).is(".drawer-icon")) {
            if (this_popup.is(":visible")) {
                this_popup.css("display",  "");
                $(target).removeClass("drawer-icon-focused");
            }
            else {
                this_popup.css("display",  "revert");
                $(target).addClass("drawer-icon-focused");
            }
        }
    }
    else {
        $(".drawer-popup").css("display", "");
        $(".drawer-icon-focused").removeClass("drawer-icon-focused");
    }
}

/**
 * Checks whether the current url contains search parameters that dictate
 * what to do. If it finds something, it does it.
 */
function CheckURLAndAct() {

    const params = new URLSearchParams(location.search);
    if (params.has('gbl')) {
        LoadBattleLeague();
        return;
    }
    if (params.has('bosses')) {
        LoadBossList();
        return;
    }
    if (params.has('audit')) {
        LoadDataAudit();
        return;
    }

    // if url has pokemon params...
    if (params.has("p")) {
        // loads pokemon
        LoadPokedex(ParsePokedexURL(params));

        return;
    }

    if (params.has('leaderboard')) {
        LoadRaidLeaderboard();
        return;
    }

    // if url has 'strongest' param...
    if (params.has("strongest")) {

        // preserve versus param
        const versus = params.has("v");

        // if url has 't' param...
        if (params.has("t")) {

            // sets type to 't' value with first char as upper and rest as lower
            let type = params.get("t");
            type = type.charAt(0).toUpperCase()
                + type.slice(1).toLowerCase();
            
            if (type == 'Each')
                LoadStrongest("Each", versus);
            else if (type == "Any")
                LoadStrongest("Any");
            else if (POKEMON_TYPES.has(type))
                LoadStrongest(type, versus);

            return;
        }

        // loads strongest (default)
        LoadStrongest();

        return;
    }

    // if url has 'moves' param...
    if (params.has("moves")) {

        // parse move kind
        let kind = "Fast";
        if (params.get("moves").toLowerCase() == "charged") kind = "Charged";

        // if url has 't' param...
        if (params.has("t")) {

            // sets type to 't' value with first char as upper and rest as lower
            let type = params.get("t");
            type = type.charAt(0).toUpperCase()
                + type.slice(1).toLowerCase();
            
            if (type == "Any")
                LoadMoves("Any", kind);
            else if (POKEMON_TYPES.has(type))
                LoadMoves(type, kind);

            return;
        }

        // loads moves (default)
        LoadMoves();

        return;
    }

    // if url has 'typechart' param...
    if (params.has("typechart")) {
        LoadTypeChartAndUpdateURL();

        return;
    }

    // if url has 'faq' param...
    if (params.has("faq")) {
        LoadFAQAndUpdateURL();

        return;
    }

    // if url has 'about' param...
    if (params.has("about")) {
        LoadAboutAndUpdateURL();

        return;
    }

    // The raid leaderboard is the site's home page.
    LoadRaidLeaderboardAndUpdateURL();
}

async function LoadBattleLeague() {
    try {
        if (!await LoadPage('gbl')) return;
        document.title = 'Great League filters - PalkiaDex';
        $('meta[name=description]').attr('content', 'Review Pokémon GO storage with Great League IV scans, transfer searches and ranked families.');
        const request = pageRequest;
        const {show} = await import('./scripts/gbl/page.js?v=b603fb276ed9');
        if (request === pageRequest) await show();
    } catch {
        if (!new URLSearchParams(location.search).has('gbl')) return;
        $('#gbl').empty().show().append($('<p role="alert">').text('Could not load Great League filters. '),
            $('<a href="?gbl">').text('Reload filters'));
    }
}

/**
 * Opens the Type Effectiveness Matrix and closes any other pages
 */
function LoadTypeChartAndUpdateURL() {
    UpdateURL("?typechart");
    
    // sets the page title
    document.title = GetTranslation("meta.typechart.title", "Type Chart - PalkiaDex");

    // sets description
    $('meta[name=description]').attr('content', 
        GetTranslation("meta.typechart.description", "Each attacking type's effectiveness against raid bosses in Pokémon Go."));

    LoadPage("type-matrix");
}

/**
 * Opens the FAQ and closes any other pages
 */
function LoadFAQAndUpdateURL() {
    UpdateURL("?faq");
    
    // sets the page title
    document.title = GetTranslation("meta.faq.title", "FAQ - PalkiaDex");

    // sets description
    $('meta[name=description]').attr('content', 
        GetTranslation("meta.faq.description", "Answers to common questions about PalkiaDex."));

    LoadPage("faq");
}

/**
 * Opens the About Page and closes any other pages
 */
function LoadAboutAndUpdateURL() {
    UpdateURL("?about");
    
    // sets the page title
    document.title = GetTranslation("meta.about.title", "About - PalkiaDex");

    // sets description
    $('meta[name=description]').attr('content', 
        GetTranslation("meta.about.description", "Credits, references, contact info, and details about PalkiaDex."));

    LoadPage("about");
}

/**
 * Shows appropriate part of SPA, hiding all other parts
 */
async function LoadPage(pageName) {
    const request = ++pageRequest;
    if (pageName !== 'raid-leaderboard') CancelRaidLeaderboardLoad();
    if (pageName !== 'boss-list') HideBossListPopup();
    ApplyPendingRaidUpdate(true);
    if (pageName === 'raid-leaderboard') await initialLocaleLoad;
    else if (pageName !== 'gbl' && !jb_pkm) await initialDataLoad;
    if (request !== pageRequest) return false;
    for (const page of pages) $('#' + page.id).css('display', 'none');
    const page = pages.find(page => page.id === pageName);
    if (page) {
        if (!page.loadingPromise) page.loadingPromise = LoadAndApplyTemplate(page);
        await page.loadingPromise;
        if (request !== pageRequest) return false;
        $('#' + page.id).css('display', 'revert');
    }

    $('.raid-page-links a').attr('aria-current', function() {
        return this.getAttribute('aria-controls') === pageName ? 'page' : null;
    });

    $('#footer-links, #footer-trademark').css('display', pageName === 'boss-list' ? 'none' : '');
    $("#footer").css("display", (!!pageName ? "revert" : "none"));

    window.scrollTo({
        top: 0,
        left: 0,
        behavior: "smooth",
    });
    if (pageName !== 'raid-leaderboard') PreloadRaidPage();
    return true;
}

/**
 * Shows appropriate part of SPA, hiding all other parts
 */
async function LoadAndApplyTemplate(page) {
    try {
        const pageDiv = $("#"+page.id);

        const preloaded = page.templatePromise && await page.templatePromise;
        delete page.templatePromise;
        const templateElement = preloaded || await FetchTemplate(page.template_path);
        TranslateElement(templateElement);
        templateElement.children().appendTo(pageDiv);

        if (page.binder) page.binder();

        pageDiv.attr('data-loaded', true);
    } catch (err) {
        delete page.loadingPromise; // Clear promise for a retry
        
        console.error("Failed to load page:", err);
        throw err; 
    }
}

let pokemonSearch;
/**
 * Sets up autocomplete for the Pokemon Search Box
 */
function InitializePokemonSearch() {
    // Keep localized labels out of calculation inputs and reuse the same listeners.
    const search_values = jb_pkm.map(({id, form, types, name}) =>
        ({id, form, types, search_name:TranslatedSpeciesName(id, name)}));

    let idSet = new Set(Array.from({ length: jb_max_id }, (_, i) => i + 1));
    search_values.forEach(e => { 
        idSet.delete(e.id);
    });

    // Add entries for mons completely missing from game data
    for (const idx of idSet) {
        search_values.push({id: idx, search_name: TranslatedSpeciesName(idx), form: 'Normal', types: []});
    }

    if (pokemonSearch) {
        pokemonSearch.data.src = search_values;
        return;
    }
    pokemonSearch = new autoComplete({
        selector: "#poke-search-box",
        data: {
            src: search_values,
            filter: (list) => {
                const inputValue = pokemonSearch.input.value.toLowerCase();
                return list.sort((a, b) => {
                    if (a.value.search_name.toLowerCase().startsWith(inputValue)) 
                        return b.value.search_name.toLowerCase().startsWith(inputValue) ? a.value.id - b.value.id : -1;
                    else if (b.value.search_name.toLowerCase().startsWith(inputValue))
                        return 1;

                    return a.value.id - b.value.id;
                });
            }
        },
        searchEngine: (query, record) => {
            const sanitize = (str) => String(str).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[\u2018-\u2019]/g, "'").normalize("NFC");

            const sanQuery = sanitize(query);
            const pokeName = record.search_name + ((record.form !== "Normal") ? " (" + GetFormText(record.id, record.form).replace(/\s+Forme?/,"") + ")" : "");

            const idSearch = sanQuery.match(/#?(\d+).*/);
            if (idSearch && idSearch.length >= 2) {
                const pokemon_id = record.id;
                if (pokemon_id.toString().startsWith(idSearch[1]) && pokemon_id) {
                    return {match_type: 'id', match_value: pokemon_id.toString().replace(idSearch[1], "<mark>" + idSearch[1] + "</mark>")};
                }
            }
            else { // string search
                const sanPokeName = sanitize(record.search_name);
                let match = sanPokeName.indexOf(sanQuery);
                if (~match) {
                    const matchPart = record.search_name.substring(match, match + query.length);
                    return {match_type: 'name', match_value: record.search_name.replace(matchPart, "<mark>" + matchPart + "</mark>")};
                }

                if (record.form !== "Normal") {
                    const formName = GetFormText(record.id, record.form).replace(/\s+Forme?/,"");
                    const sanPokeForm = sanitize(formName);
                    match = sanPokeForm.indexOf(sanQuery);
                    if (~match) {
                        const matchPart = formName.substring(match, match + query.length);
                        return {match_type: 'form', match_value: formName.replace(matchPart, "<mark>" + matchPart + "</mark>")};
                    }
                }
            }
        },
        resultsList: {
            id: "poke-suggestions",
            tag: "table",
            class: "suggestions",
            maxResults: 10
        },
        resultItem: {
            highlight: true,
            tag: "tr",
            element: (item, data) => {
                // Clear existing text
                $(item).html('');

                // Add Number
                const idTD = $("<td class='poke-number'></td>");
                idTD.html("#" + ((data.match.match_type == "id") ? data.match.match_value : data.value.id));
                $(item).append(idTD);
                
                // Add Icon
                $(item).append(SetPokemonIcon($('<td class="pokemon-icon"></td>'), data.value.id, data.value.form));

                // Add Name
                const nameTD = $("<td class='poke-search-name'></td>");
                nameTD.html((data.match.match_type == "name") ? data.match.match_value : data.value.search_name);
                $(item).append(nameTD);

                // Add Form
                if (data.value.form !== "Normal"
                    && data.value.form !== "Mega" && data.value.form !== "MegaY" && data.value.form !== "MegaZ") {
                    const formSpan = $("<span class='poke-form-name'></span>");
                    formSpan.html(" (" + ((data.match.match_type == "form") ? data.match.match_value : GetFormText(data.value.id, data.value.form).replace(/\s+Forme?/,"")) + ")");
                    nameTD.append(formSpan);
                }
                
                // Add types
                for (type of data.value.types) {
                    $(item).append($("<td><img src='imgs/types/"
                        + type.toLowerCase() + ".gif' alt='"
                        + type + "'></img></td>"));
                }
                if (data.value.types.length == 1) $(item).append("<td></td>");
            }
        },
        events: {
            input: {
                focus() {
                    const inputValue = pokemonSearch.input.value;

                    if (inputValue.length) pokemonSearch.start();
                },
            },
        },
    });

    pokemonSearch.input.addEventListener("render", function(e) {
        if (pokemonSearch.cursor == -1) { pokemonSearch.goTo(0); }
    });
    pokemonSearch.input.addEventListener("selection", function(e) {
        LoadPokedexAndUpdateURL(GetPokeDexMon(e.detail.selection.value.id, e.detail.selection.value.form));
        document.activeElement.blur();
    });
}

/**
 * Check whether we're on mobile
 */
function HasTouchScreen() {
    let has_touch_screen = false;
    if ("maxTouchPoints" in navigator) {
        // Some WebKit touch views report zero touch points but still use a coarse pointer.
        has_touch_screen = navigator.maxTouchPoints > 0 || matchMedia("(pointer:coarse)").matches;
    } else if ("msMaxTouchPoints" in navigator) {
        has_touch_screen = navigator.msMaxTouchPoints > 0;
    } else {
        let mq = window.matchMedia && matchMedia("(pointer:coarse)");
        if (mq && mq.media === "(pointer:coarse)") {
            has_touch_screen = !!mq.matches;
        } else if ('orientation' in window) {
            has_touch_screen = true; // deprecated, but good fallback
        } else {
            // Only as a last resort, fall back to user agent sniffing
            let UA = navigator.userAgent;
            has_touch_screen = (
                /\b(BlackBerry|webOS|iPhone|IEMobile)\b/i.test(UA) ||
                /\b(Android|Windows Phone|iPad|iPod)\b/i.test(UA)
            );
        }
    }
    return has_touch_screen
}

/**
 * Update browser history to push new url and persist locale
 */
function UpdateURL(url) {
    const urlParams = new URLSearchParams(url);
    if (currentLocale == 'en') {
        urlParams.delete("lang");
    }
    else {
        urlParams.set("lang", currentLocale);
    }

    url = "?" + urlParams.toString();
    window.history.pushState({}, "", url);
}
