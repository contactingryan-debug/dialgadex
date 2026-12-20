let pokedexCounterRequest = 0;

/**
 * Loads a Pokémon page.
 */
async function LoadPokedex(pokedex_mon) {
    if (!pokedex_mon || pokedex_mon.pokemon_id == 0) {
        LoadPokedexAndUpdateURL(GetPokeDexMon(1, "Normal", null, null));
        return;
    }

    // displays what should be displayed
    if (!await LoadPage("pokedex-page")) return;

    // sets the page title
    const pokemon_name = TranslatedSpeciesName(pokedex_mon.pokemon_id);
    document.title = FormatTranslation("meta.pokedex.title", {
        id: pokedex_mon.pokemon_id,
        name: pokemon_name
    });

    // sets description
    $('meta[name=description]').attr('content',
        FormatTranslation("meta.pokedex.description", {
            name: pokemon_name
        }));

    // empties the search box
    $("#poke-search-box").val("");

    // empties the pokemon containers
    $("#main-container").empty();
    $("#previous-containers").empty();
    $("#next-containers").empty();
    $("#additional-containers").empty();

    const forms = GetPokemonForms(pokedex_mon.pokemon_id);
    const def_form = forms[0];

    window.scrollTo(0,0);

    // Keep the selected form above the details and the species in Dex order below.
    $("#pokedex").empty().append(GetPokemonContainer(pokedex_mon.pokemon_id, true, pokedex_mon.form));
    $("#main-container").append(GetPokemonContainer(pokedex_mon.pokemon_id, false, def_form));

    // sets previous and next pokemon containers
    for (let i = 1; i <= 2; i++) {
        const prev_pokemon_id = parseInt(pokedex_mon.pokemon_id) - i;
        if (prev_pokemon_id > 0) {
            $("#previous-containers").prepend(
                GetPokemonContainer(prev_pokemon_id, false,
                    GetPokemonDefaultForm(prev_pokemon_id)));
        }
        const next_pokemon_id = parseInt(pokedex_mon.pokemon_id) + i;
        if (next_pokemon_id <= jb_max_id) {
            $("#next-containers").append(
                GetPokemonContainer(next_pokemon_id, false,
                    GetPokemonDefaultForm(next_pokemon_id)));
        }
    }

    const additional = $("#additional-containers");
    for (const form of forms.slice(1)) {
        if (form !== pokedex_mon.form)
            additional.append(GetPokemonContainer(pokedex_mon.pokemon_id, false, form));
    }

    // Reset horizontal navigation without scrolling the page down to the tray.
    additional.scrollLeft(0);
    if (additional[0].scrollWidth > additional[0].clientWidth) {
        additional.prepend("<div class='scroll-portal scroll-portal-left'></div>");
        additional.append("<div class='scroll-portal scroll-portal-right'></div>");
    }

    LoadPokedexData(pokedex_mon);

    // Prevent Link
    return false;
}

/**
 * Calls the 'LoadPokemon' function and updates the url to match the
 * pokemon being loaded.
 */
function LoadPokedexAndUpdateURL(pokedex_mon) {
    LoadPokedex(pokedex_mon);
    UpdatePokedexURL(pokedex_mon);

    // Prevent Link
    return false;
}

/**
 * Updates the url to match the pokemon being loaded
 */
function UpdatePokedexURL(pokedex_mon) {
    let url = "?p=" + pokedex_mon.pokemon_id;

    if (pokedex_mon.form != "def")
        url += "&f=" + pokedex_mon.form;
    if (pokedex_mon.level)
        url += "&lvl=" + String(pokedex_mon.level);
    if (pokedex_mon.ivs) {
        url += "&ivs="
            + String(pokedex_mon.ivs.atk).padStart(2, "0")
            + String(pokedex_mon.ivs.def).padStart(2, "0")
            + String(pokedex_mon.ivs.hp).padStart(2, "0");
    }

    UpdateURL(url);
}

/**
 * Loads one pokemon data for the Pokemon GO section.
 */
async function LoadPokedexData(pokedex_mon) {
    const pokemon = jb_pkm.find(entry =>
        entry.id == pokedex_mon.pokemon_id && entry.form == pokedex_mon.form);
    current_pkm_obj = pokemon;
    $('#best-against').prop('hidden', true).find('.card-body').empty();
    $('#not-released').toggle(!pokemon);
    $('#released').toggle(!!pokemon);
    if (!pokemon) return;

    ResetPokedexCounters();
    const counters = LoadPokedexCounters();
    if (IsPokemonCalculationEligible(pokemon, GetIncludeUnreleased()))
        LoadBestAgainst(pokemon);

    if (location.hash === '#counters') {
        const page = pageRequest, request = pokedexCounterRequest;
        await counters;
        if (page !== pageRequest || request !== pokedexCounterRequest || location.hash !== '#counters') return;
        const section = document.getElementById('counters');
        if (section.offsetWidth) {
            section.tabIndex = -1;
            section.focus({preventScroll:true});
            section.scrollIntoView({block:'start', behavior:'instant'});
        }
    }
}

/**
 * Returns an object representing the Pokemon being requested via URL params
 */
function GetPokeDexMon(pokemon_id, form = "def", level = null, ivs = null) {
    if (pokemon_id == 0)
        return;
    
    // sets the default form
    if (form == "def")
        form = GetPokemonDefaultForm(pokemon_id);

    // sets the default level
    if (level == null) {
        level = settings_default_level[0];
        const pkm_obj = jb_pkm.find(e=>e.id == pokemon_id && e.form == form);
        level = GetAttackerLevel(pkm_obj, level, GetIncludeUnreleased());
    }

    // sets the default ivs
    if (ivs == null)
        ivs = { atk: 15, def: 15, hp: 15 };

    return {
        pokemon_id: pokemon_id,
        form: form,
        level: level,
        ivs: ivs
    };
}

// Use the same scoring pool and build boundaries as the two raid leaderboards.
async function LoadBestAgainst(pokemon) {
    const request = raidLeaderboardRequest;
    const section = $('#best-against').prop('hidden', false);
    const body = section.find('.card-body').text(RaidLeaderboardText('preparing'));
    try {
        const mega = IsMegaPrimalUltraForm(pokemon);
        if (mega && !GetIncludeUnreleased() && GetRaidLeaderboardSuperMaxOnly() && !HasSuperMaxUnlocked(pokemon)) {
            section.prop('hidden', true);
            return;
        }
        const snapshot = GetRaidLeaderboardSnapshot(mega);
        const matrix = await LoadRaidMatrix(snapshot, request);
        if (!matrix || request !== raidLeaderboardRequest) return;
        const result = ScoreRaidMatrix(matrix, {
            scoring: mega ? 'mega-xl' : 'elite',
            superMaxOnly: GetRaidLeaderboardSuperMaxOnly(),
        });
        const rows = result.rows.filter(row => row.id === pokemon.id && row.form === pokemon.form && row.points > 0);
        body.empty();
        section.prop('hidden', !rows.length);
        for (const row of rows) {
            if (rows.length > 1 || row.shadow || GetRaidLeaderboardHiddenPowerType(row)) {
                body.append($('<div class="matchup-build"></div>').append(RaidLeaderboardName(row), ' · L' + row.level));
            }
            const grid = $('<div class="matchup-grid"></div>');
            for (const matchup of RankedRaidMatchups(row)) {
                const boss = matrix.bosses[matchup.bossIndex];
                const params = new URLSearchParams({p: boss.id, f: boss.form});
                if (currentLocale !== 'en') params.set('lang', currentLocale);
                const link = $('<a></a>').attr('href', '?' + params + '#counters');
                link.on('click', event => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button) return;
                    event.preventDefault();
                    history.pushState({}, '', link.attr('href'));
                    CheckURLAndAct();
                });
                const art = $('<span class="counter-art"></span>');
                art.append(BuildPokemonSprite(boss.id, boss.form, false, '', () => {}, () => art.remove()));
                grid.append(link.append(art, RaidLeaderboardName(boss),
                    $('<strong></strong>').text(RaidLeaderboardText('points-title', {
                        points: RaidLeaderboardNumber(matchup.weightedPoints, 2),
                    }))));
            }
            body.append(grid);
        }
    } catch (error) {
        if (request !== raidLeaderboardRequest || error.name === 'AbortError') return;
        body.text(RaidLeaderboardText('error') + ' ').append(
            $('<button type="button"></button>').text(RaidLeaderboardText('retry'))
                .one('click', () => LoadBestAgainst(pokemon)));
        console.error('Pokédex matchups:', error);
    }
}

/**
 * Resets the pokemon go counters section for the current selected pokemon.
 */
function ResetPokedexCounters() {
    pokedexCounterRequest++;
    const message = GetTranslation('dex.counters.loading', 'Loading counters…');
    const loading = $('<div id="counters-loading" role="status"></div>');
    loading.append($('<img class="loading" src="imgs/loading.gif">').attr('alt', message),
        $('<span></span>').text(message));
    $('#counters-grid').empty().append(loading);
}


/**
 * Loads best counters of selected pokemon.
 * Searches asynchronously through all the pokemon in the game and calculates
 * the best counters taking into account their effectiveness against the selected
 * mon and their resistance to the average of the selected mon's movesets.
 */
async function LoadPokedexCounters() {
    const request=++pokedexCounterRequest;
    const boss=current_pkm_obj;
    if (!GetPokemonDataQuality(current_pkm_obj).usable || current_pkm_obj._raidRestriction) {
        $('#counters-loading').empty();
        $('#counters').hide();
        return;
    }
    // Move filters for display
    MoveFilterPopup("#counters-filters");
    const moves = GetPokemonMoves(current_pkm_obj, "Type-Match");
    if (moves.length === 6 && moves[0].length > 0 && moves[1].length > 0) { // has non-elite moves
        let search_params = GetSearchParms("Any", false);
        search_params.real_damage = true;
        const xlOnly=$('#counters-xl-only').is(':checked');
        if (xlOnly) search_params.mega=true;

        const enemy_params = GetEnemyParams(current_pkm_obj);
        const counters = await GetStrongestVersus(enemy_params, search_params);
        if (request!==pokedexCounterRequest || current_pkm_obj!==boss) return;
        const roster=GetCalculationPokemon(search_params.unreleased);
        const byKey=new Map(roster.map(p=>[PokemonDataKey(p),p]));
        const encounter=GetRaidCatchEncounter(boss,roster);
        $('#counters-catch-note').text(XLText('catch-label',{pokemon:RaidCatchEncounterText(encounter)}));
        for (const counter of counters) {
            const pokemon=byKey.get(PokemonDataKey(counter)) || counter;
            counter._catchEncounter=encounter;
            counter._catchXL=GetCatchXLMatch(GetCatchXLBoostProfile(pokemon),encounter,settings_supermega_level,search_params.unreleased);
        }
        ProcessAndSetCountersFromArray(counters);
        
        $("#counters").css("display", "revert");
    }
    else { // Smeargle, invalid bosses
        $("#counters-loading").empty();
        $("#counters").css("display", "none");
    }
}


/**
 * Processes the counters in the 'counters' array and sets them in the page.
 * Maximum 'max_counters' unique pokemon are displayed.
 * Maximum 'max_per_counter' movesets are displayed for each pokemon, but
 * movesets past the 'extra_moveset_cutoff' (ratio to top counter) are hidden.
 * 
 * The array contains the counters sorted in ascending order.
 */
function ProcessAndSetCountersFromArray(counters, 
    max_counters = 10, max_per_counter = 3, extra_moveset_cutoff = 0.7) {

    // reverses counters arrays to be in descending order
    counters = [...counters].reverse();

    // Preserve the selected metric and baseline before narrowing to XL boosters.
    const top_compare = GetComparisonMon(counters);
    if ($('#counters-xl-only').is(':checked'))
        counters = counters.filter(counter => counter._catchXL?.eligible === true);
    else if ($('#counters-hide-non-xl').is(':checked'))
        counters = counters.filter(counter => !IsMegaPrimalUltraForm(counter) || counter._catchXL?.eligible === true);
    $('#counters-xl-empty').prop('hidden', counters.length > 0).text(XLText('counter-empty'));

    // simplifies counters arrays into maps where each pokemon species is a key
    let counters_s = new Map();
    for (let counter of counters) {
        const pok_uniq_id = GetUniqueIdentifier(counter, false, false);

        if (!counters_s.has(pok_uniq_id))
            counters_s.set(pok_uniq_id, [])
        counters_s.get(pok_uniq_id).push(counter);
    }

    // converts simplified maps into one array containing arrays of counters
    // for each pokemon species
    const all_counters = Array.from(counters_s.values()).slice(0, max_counters);

    // sets counters in the page

    $("#counters-grid").empty();

    for (let i = 0; i < all_counters.length; i++) { // for each counter...

        let counter_0 = all_counters[i][0];

        // sets counter's rating percentage span
        const table_ratings = $("<table></table>");
        for (let j = 0; j < all_counters[i].length && j < max_per_counter; j++) {
            let counter = all_counters[i][j];

            let rat_pct = 100 * counter.rat / top_compare;

            if (j > 0 && rat_pct < extra_moveset_cutoff * 100)
                continue;

            const rat_pct_td = $("<td></td>");
            rat_pct_td.append("<b>" + rat_pct.toFixed(0) + "</b><span style='font-size: 0.9em'>%</span>");

            const rat_info_td = $("<td class=counters-rat-info></td>");
            rat_info_td.html(((counter.mega)?"&nbsp;"+GetTranslation("dex.counters.mega-abbrev", " (M)"):"")
                + ((counter.shadow)?"&nbsp;"+GetTranslation("dex.counters.shadow-abbrev", " (Sh)"):""));
            if (rat_info_td.html() == "") rat_info_td.css("width", "25%");
            const xlBadge=GetCatchXLBadge(counter._catchXL,true);
            if (xlBadge) rat_info_td.append(xlBadge);
            
            const rat_tr = $("<tr class=counters-rat-row></tr>");
            rat_tr.append(rat_pct_td);
            rat_tr.append(rat_info_td);

            if (Math.abs(rat_pct - 100) < 0.000001) {
                rat_tr.addClass("contrast");
            }

            if (HasTouchScreen()) {
                rat_tr.click(function() {
                    ShowCountersPopup(this, true, counter);
                });
            } else {
                rat_tr.mouseenter(function() {
                    ShowCountersPopup(this, true, counter);
                });
                rat_tr.mouseleave(function() {
                    ShowCountersPopup(this, false);
                });
                rat_tr.click(function() {
                    LoadPokedexAndUpdateURL(GetPokeDexMon(counter.id, counter.form));
                    window.scrollTo(0, 0);
                });
            }
            table_ratings.append(rat_tr);
        }

        const label = [TranslatedSpeciesName(counter_0.id, counter_0.name),
            GetFormText(counter_0.id, counter_0.form)].filter(Boolean).join(' ');
        const div = $("<div></div>");

        const div_img_wrapper = $('<div class="counter-art"></div>');
        const loading = $('<img class="loading" src="imgs/loading.gif" alt="">');
        div_img_wrapper.append(loading, BuildPokemonSprite(counter_0.id, counter_0.form, false, label,
            () => loading.remove(), () => div_img_wrapper.text(label)));

        const div_align_ratings = $("<div class='counter-ratings'></div>");
        div_align_ratings.append(table_ratings);

        // sets table cell and appends it to the row
        div.append(div_align_ratings);
        div.append(div_img_wrapper);
        $("#counters-grid").append(div);
    }
}

/**
 * Shows or hides the popup of the counter whose rating percentage label is
 * currently being hovered.
 * 
 * Receives the object of the element being hovered, whether it should show or
 * hide the popup, and the counter object.
 */
function ShowCountersPopup(hover_element, show, counter = null) {

    if (show && counter) {

        // sets hover element's border for touch screens
        if (HasTouchScreen()) {
            $(".counters-rat-row").removeClass("rat-selected");
            $(hover_element).addClass("rat-selected");
        }

        // sets the popup's position

        let pos = $(hover_element).offset();
        let w = $(hover_element).width();
        let h = $(hover_element).height();
        let x = pos.left + 0.5 * w;
        let y = pos.top + h;

        $("#counters-popup").css("left", x);
        $("#counters-popup").css("top", y);

        // sets the popup's content

        const form_text = GetFormText(counter.id, counter.form);

        const name = "<p class='counter-name'>"
            + TranslatedSpeciesName(counter.id, counter.name, counter.shadow)
            + ((form_text.length > 0)
                ? " <span class=small-text>(" + form_text + ")</span>" : "")
            + "</p>"

        $("#counters-popup").html(name
            + "<p class='counter-metric'>" + settings_metric + " " + FormatDecimal(counter.rat,1,2,2) + "</p>"
            + "<p class='counter-types'><span class='type-text bg-"
                + ((counter.fm == "Hidden Power") ? "any-type" : counter.fm_type) + "'>"
                + TranslatedMoveName(counter.fm_id, counter.fm_type, counter.fm) + ((counter.fm_is_elite) ? "*" : "")
            + "</span> "
            + "<span class='type-text bg-" + counter.cm_type + "'>"
                + TranslatedMoveName(counter.cm_id, counter.cm_type, counter.cm) + ((counter.cm_is_elite) ? "*" : "") 
            + "</span></p>");
        if (counter._catchXL) $('#counters-popup').append($('<p class="counter-xl-note"></p>')
            .text(XLText('catch-label',{pokemon:RaidCatchEncounterText(counter._catchEncounter)})+' · '+CatchXLMatchText(counter._catchXL)));

        // sets popup's click callback for touch devices
        if (HasTouchScreen()) {
            $("#counters-popup").unbind("click");
            $("#counters-popup").click( function() {
                $("#counters-popup").css("display", "none");
                LoadPokedexAndUpdateURL(GetPokeDexMon(counter.id, counter.form));
                window.scrollTo(0, 0);
            });
        }

        // shows the popup
        $("#counters-popup").css("display", "inline");

    } else {
        $(".counters-rat-row").removeClass("rat-selected");
        // hides the popup
        $("#counters-popup").css("display", "none");
    }
}

/**
 * Parse all parts of the URL related to a Pokedex page entry
 * Returns object representing the pokemon to be loaded
 */
function ParsePokedexURL(params) {
    const pkm = params.get("p");

    let form = "def";
    if (params.has("f"))
        form = params.get("f");
    if (params.has("m"))
        form = "Mega";
    if (params.has("y"))
        form = "MegaY";
    if (params.has("z"))
        form = "MegaZ";

    let level = null;
    if (params.has("lvl"))
        level = Number(params.get("lvl"));

    let ivs = null;
    if (params.has("ivs")) {
        let ivs_str = params.get("ivs");
        ivs = {
            atk: parseInt(ivs_str.slice(0, 2)),
            def: parseInt(ivs_str.slice(2, 4)),
            hp: parseInt(ivs_str.slice(4, 6))
        };
        function IsValidIV(val) {
            return (Number.isInteger(val) && val >= 0 && val <= 15);
        }
        if (!IsValidIV(ivs.atk) || !IsValidIV(ivs.def)
            || !IsValidIV(ivs.hp)) {
            ivs = null;
        }
    }
    return GetPokeDexMon(GetPokemonId(pkm), form, level, ivs);
}

// Legacy editor and shadow controls can still change the calculation inputs.
function UpdatePokemonStatsAndURL() {
    const params = new URLSearchParams(location.search);
    if (params.has('p')) LoadPokedex(ParsePokedexURL(params));
}

function BindPokeDex() {

    // Options for Counters
    $("#counters").on("change", ":checkbox", function() {
        if (current_pkm_obj) {
            ResetPokedexCounters();
            LoadPokedexCounters();
        }
    });
}

/**
 * Add a move to a Pokemon and refresh dialog
 */
function AddPokemonMove(pkm_obj, move_name, moveType) {
    if (move_name == "")
        return;

    if (moveType == "fm" || (moveType == "any" && jb_fm.map(e => e.name).includes(move_name))) {
        if (!pkm_obj.fm_add) 
            pkm_obj.fm_add = [];
        pkm_obj.fm_add.push(move_name);
        UpdateMovesetEditor();
    }
    else if (moveType == "cm" || (moveType == "any" && jb_cm.map(e => e.name).includes(move_name))) {
        if (!pkm_obj.cm_add) 
            pkm_obj.cm_add = [];
        pkm_obj.cm_add.push(move_name);
        UpdateMovesetEditor();
    }
}
