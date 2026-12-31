let pokedexCounterRequest = 0;
let pokedexCounterData = null;

// Keep the compact layout scoped to the link, including form changes and Back.
function UseCompactCounters() {
    return new URLSearchParams(location.search).has('compact');
}

function PokedexHref({id, form}, {level, counters} = {}) {
    const params = new URLSearchParams({p:id, f:form});
    if (level != null) params.set('lvl', level);
    if (currentLocale !== 'en') params.set('lang', currentLocale);
    return '?' + params + (UseCompactCounters() ? '&compact' : '') + (counters ? '#counters' : '');
}

// Follow the same URL in the app, in a new tab and from a copied link.
function BuildPokedexLink(pokemon, options = {}) {
    const link = $('<a></a>').attr('href', PokedexHref(pokemon, options));
    if (options.label) {
        const label = FormatTranslation('raid-leaderboard.open-pokemon',
            {pokemon:options.label}, 'View {pokemon} in the Pokédex');
        link.attr({'aria-label':label, title:label});
    }
    // Some touch browsers send a compatibility mouse click after pointerdown.
    let pointer;
    if (options.beforeOpen) link.on('pointerdown', event => { pointer = event.pointerType; });
    return link.on('click', function(event) {
        // Saved boards and Great League can display before the Pokédex data is ready.
        if (!jb_pkm || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        if (options.beforeOpen) {
            const source = pointer || event.originalEvent?.pointerType;
            const touch = event.detail > 0 && (source ? source !== 'mouse' : HasTouchScreen());
            if (options.beforeOpen(event, touch) === false) return;
        }
        history.pushState({}, '', this.getAttribute('href'));
        CheckURLAndAct({navigation:true});
    });
}

/**
 * Loads a Pokémon page.
 */
async function LoadPokedex(pokedex_mon, navigation = false) {
    if (!pokedex_mon || pokedex_mon.pokemon_id == 0) {
        LoadPokedexAndUpdateURL(GetPokeDexMon(1, "Normal", null, null));
        return;
    }

    const sameForm = $('#pokedex-page').is(':visible')
        && current_pkm_obj?.id == pokedex_mon.pokemon_id && current_pkm_obj.form === pokedex_mon.form;
    if (!await LoadPage("pokedex-page")) return;
    // A form can be its own counter. Back is a navigation even when the form is unchanged.
    const saved = (navigation || !sameForm) && history.state?.dexCounters;
    if (navigation || !sameForm) {
        SetCounterMode(!!saved?.all);
        SetCounterFilters(saved?.filters ?? (location.hash === '#counters'));
        $('#dex-super-max, #counters-xl-only, #counters-hide-non-xl').prop('checked', false);
        if (saved) {
            for (const id of saved.checked) document.getElementById(id).checked = true;
        }
    }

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

    // Keep the selected form above the details and the species in Dex order below.
    $("#pokedex").empty().append(GetPokemonContainer(pokedex_mon.pokemon_id, false, pokedex_mon.form, {profile:true}));
    $("#main-container").append(GetPokemonContainer(pokedex_mon.pokemon_id, pokedex_mon.form === def_form, def_form));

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
        additional.append(GetPokemonContainer(pokedex_mon.pokemon_id, form === pokedex_mon.form, form));
    }

    LoadPokedexData(pokedex_mon, saved);

    // Prevent Link
    return false;
}

/**
 * Calls the 'LoadPokemon' function and updates the url to match the
 * pokemon being loaded.
 */
function LoadPokedexAndUpdateURL(pokedex_mon) {
    LoadPokedex(pokedex_mon, true);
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

    if (UseCompactCounters()) url += '&compact';
    UpdateURL(url);
}

/**
 * Loads one pokemon data for the Pokemon GO section.
 */
async function LoadPokedexData(pokedex_mon, saved) {
    const pokemon = jb_pkm.find(entry =>
        entry.id == pokedex_mon.pokemon_id && entry.form == pokedex_mon.form);
    current_pkm_obj = pokemon;
    $('#not-released').toggle(!pokemon);
    $('#released').toggle(!!pokemon);
    if (!pokemon) return;

    const counters = RefreshPokedexMatchups(pokemon, saved?.count);
    if (saved || location.hash === '#counters') {
        const page = pageRequest, request = pokedexCounterRequest;
        await counters;
        if (page !== pageRequest || request !== pokedexCounterRequest) return;
        if (saved) {
            const target = [...document.querySelectorAll('#dex-party a')].find(a => a.getAttribute('href') === saved.href);
            if (target) {
                target.focus({preventScroll:true});
                window.scrollBy({top:target.getBoundingClientRect().top - saved.top, behavior:'instant'});
                return;
            }
        }
        if (location.hash !== '#counters') return;
        const section = document.getElementById('counters');
        if (section.offsetWidth) {
            section.tabIndex = -1;
            section.focus({preventScroll:true});
            document.getElementById('pokedex').scrollIntoView({block:'start', behavior:'instant'});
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
                const build = $('<div class="matchup-build"></div>').append(RaidLeaderboardName(row));
                if (row.level !== 50) build.append(' · L' + row.level);
                body.append(build);
            }
            body.append(BuildRaidMatchupGroups(row, matrix.bosses, result, {counters:true}));
        }
    } catch (error) {
        if (request !== raidLeaderboardRequest || error.name === 'AbortError') return;
        body.text(RaidLeaderboardText('error') + ' ').append(
            $('<button type="button"></button>').text(RaidLeaderboardText('retry'))
                .one('click', () => LoadBestAgainst(pokemon)));
        console.error('Pokédex matchups:', error);
    }
}

function RefreshPokedexMatchups(pokemon, limit) {
    $('#best-against').prop('hidden', true).find('.card-body').empty();
    ResetPokedexCounters();
    const counters = LoadPokedexCounters(limit);
    if (IsPokemonCalculationEligible(pokemon, GetIncludeUnreleased()))
        LoadBestAgainst(pokemon);
    return counters;
}

function ResetPokedexCounters() {
    pokedexCounterRequest++;
    pokedexCounterData = null;
    $('#dex-party').empty().attr('aria-busy', 'true');
    $('#dex-more').prop('hidden', true);
    $('#counters-catch-note').empty();
    const message = GetTranslation('dex.counters.loading', 'Loading counters…');
    $('#dex-party-status').empty().append($('<span id="counters-loading"></span>').append(
        $('<img class="loading" src="imgs/loading.gif">').attr('alt', message), $('<span></span>').text(message)));
}

function SetCounterFilters(open) {
    $('#dex-filters').attr('aria-expanded', String(open));
    $('#counters-filters').prop('hidden', !open);
}

function SetCounterMode(all) {
    $('#dex-top').attr('aria-pressed', String(!all));
    $('#dex-all').attr('aria-pressed', String(all));
    $('.counters-xl-controls').prop('hidden', !all);
    $('#dex-mode-help').text(all ? GetTranslation('dex.counters.all-help') : BossListText('party-help'));
}

function SaveCounterView(link) {
    const checked = $('#dex-super-max:checked, #counters-xl-only:checked, #counters-hide-non-xl:checked')
        .map((_, input) => input.id).get();
    const dexCounters = {all:$('#dex-all').attr('aria-pressed') === 'true',
        filters:!$('#counters-filters').prop('hidden'), checked, count:$('#dex-party li').length,
        href:link.getAttribute('href'), top:link.getBoundingClientRect().top};
    history.replaceState({...history.state, dexCounters}, '');
}

// Search once for both views. The Mega and XL controls only filter that ranking.
async function LoadPokedexCounters(limit) {
    const request = ++pokedexCounterRequest;
    const boss = current_pkm_obj;
    const moves = GetPokemonDataQuality(boss).usable && !boss._raidRestriction && GetPokemonMoves(boss, 'Type-Match');
    if (!moves || moves.length !== 6 || !moves[0].length || !moves[1].length) {
        $('#counters').hide();
        return;
    }
    const title = GetTranslation('dex.counters.title');
    $('#counters').show().attr('aria-label', title);
    $('#dex-party').empty().attr({'aria-label':title, 'aria-description':BossListText('strength-help'), 'aria-busy':'true'});
    const orderWeaknesses = PrepareRaidWeaknesses('dex', boss);
    const search = {...GetSearchParms('Any', false), real_damage:true, suboptimal:false};
    $('#counters-filters input[value]').each(function() { this.checked = search[this.value]; });
    SetCounterMode($('#dex-all').attr('aria-pressed') === 'true');
    $('#dex-unreleased').prop('checked', search.unreleased);
    $('#dex-super-max').prop('disabled', search.unreleased);
    try {
        const counters = await GetStrongestVersus(GetEnemyParams(boss), {...search, mega:true});
        if (request !== pokedexCounterRequest || current_pkm_obj !== boss) return;
        const roster = GetCalculationPokemon(search.unreleased);
        pokedexCounterData = {...RankRaidCounters(counters, roster, boss, settings_supermega_level, search.unreleased),
            search, orderWeaknesses};
        const {encounter} = pokedexCounterData;
        $('#counters-catch-note').text(XLText('catch-label', {pokemon:RaidCatchEncounterText(encounter)}));
        RenderPokedexCounters(limit);
    } catch (error) {
        if (request !== pokedexCounterRequest || current_pkm_obj !== boss) return;
        $('#dex-party').empty().attr('aria-busy', 'false');
        $('#dex-party-status').text(BossListText('party-error'));
        console.error(error);
    }
}

function BuildPokedexCounter(counter, compact) {
    const name = PartyCounterName(counter);
    const link = BuildPokedexLink(counter, {
        level:counter.level,
        beforeOpen(event, touch) {
            if (touch && !link.hasClass('party-selected')) {
                $('#dex-party .party-selected').removeClass('party-selected');
                link.addClass('party-selected');
                return false;
            }
            SaveCounterView(link[0]);
        }
    }).addClass('counter-link');
    const art = $('<span class="counter-art"></span>').appendTo(link);
    const face = $('<span></span>').appendTo(art);
    const loading = $('<img class="loading" src="imgs/loading.gif" alt="">');
    face.append(loading, BuildPokemonSprite(counter.id, counter.form, false, '', () => loading.remove(), () => {
        loading.remove();
        SetPokemonIcon($('<span class="pokemon-icon"></span>').appendTo(face), counter.id, counter.form);
    }));
    const summary = DecoratePartyArt(art, face, counter, name);
    const metric = settings_metric + ' ' + FormatDecimal(counter.rat,1,2,2);
    const rating = $('<span class="counter-metric"></span>').text(metric).appendTo(face);
    const fast = BuildPartyMove(counter.fm_id, counter.fm_type, counter.fm, counter.fm_is_elite);
    const charged = BuildPartyMove(counter.cm_id, counter.cm_type, counter.cm, counter.cm_is_elite);
    const label = $('<span class="party-name"></span>').text(name);
    if (compact) {
        rating.prepend(label);
        fast.attr('data-type', counter.fm_type);
        charged.attr('data-type', counter.cm_type);
        link.append($('<span class="counter-moves"></span>').append(fast, charged));
    } else {
        link.append(label, fast, charged);
    }
    const moveDescription = move => [move.text(), move.children('.pokemon-type').attr('aria-label')].filter(Boolean).join(' ');
    link.attr({'aria-label':summary, 'aria-description':[moveDescription(fast), moveDescription(charged), metric].join(' · ')});
    return $('<li></li>').append(link);
}

const DEX_BATCH_SIZE = 12;
function RenderPokedexCounters(limit = DEX_BATCH_SIZE, append = false) {
    if (!pokedexCounterData) return;
    const {ranked, party, encounter, search, orderWeaknesses} = pokedexCounterData;
    const all = $('#dex-all').attr('aria-pressed') === 'true';
    const xlOnly = $('#counters-xl-only').is(':checked');
    const hideNonXL = $('#counters-hide-non-xl').is(':checked');
    const superMax = !search.unreleased && $('#dex-super-max').is(':checked');
    const mega = $('#dex-mega').is(':checked');
    const entries = all ? ranked.filter(c => {
        if (!IsMegaPrimalUltraForm(c)) return !xlOnly;
        if (superMax && !c.unlocked) return false;
        return xlOnly ? c.xl : mega && (!hideNonXL || c.xl);
    }) : party;
    const compact = UseCompactCounters();
    const row = $('#dex-party').toggleClass('compact', compact);
    // A compact name sits over the sprite. Clear it before the list changes.
    if (compact) row.find('.party-selected').removeClass('party-selected');
    const selected = row.find('.party-selected').attr('href');
    if (!append) row.empty();
    const start = row.children().length;
    const end = Math.min(entries.length, Math.max(DEX_BATCH_SIZE, limit));
    orderWeaknesses(entries.slice(0, end));
    row.append(entries.slice(start, end).map(c => BuildPokedexCounter(c, compact)[0])).attr('aria-busy','false');
    if (selected && !append) row.find('a').filter((_, a) => a.getAttribute('href') === selected).addClass('party-selected');
    const status = $('#dex-party-status').empty();
    if (!entries.length) status.text(all && xlOnly ? XLText('counter-empty') : BossListText('party-error'));
    else if (!all && !party.some(c => c.xl) && encounter.types.length) status.text(BossListText('no-xl'));
    $('#dex-more').prop('hidden', end === entries.length).text(FormatTranslation('dex.counters.more',
        {count:Math.min(DEX_BATCH_SIZE, entries.length - end)}));
    $('#dex-filters').toggleClass('has-filters', search.unreleased || !search.shadow || !search.legendary
        || !search.elite || !search.mixed || (all && (xlOnly || hideNonXL || superMax || !mega)));
    if (append) {
        const first = row.children().eq(start).find('a')[0];
        first.focus({preventScroll:true});
        first.scrollIntoView({block:'start', behavior:'instant'});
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
function UpdatePokemonStatsAndURL(edited = true) {
    if (edited) battleDataEdited = true;
    const params = new URLSearchParams(location.search);
    if (params.has('p')) LoadPokedex(ParsePokedexURL(params));
}

function BindPokeDex() {
    $('#dex-filters').on('click', () => SetCounterFilters($('#counters-filters').prop('hidden')));
    $('#dex-party-panel').on('keydown', event => {
        if (event.key === 'Escape' && !$('#counters-filters').prop('hidden')) {
            SetCounterFilters(false);
            $('#dex-filters').trigger('focus');
        }
    });
    $('#dex-top, #dex-all').on('click', function() {
        if (this.getAttribute('aria-pressed') === 'true') return;
        SetCounterMode(this.id === 'dex-all');
        RenderPokedexCounters();
    });
    $('#dex-more').on('click', () => RenderPokedexCounters($('#dex-party li').length + DEX_BATCH_SIZE, true));
    $('#dex-unreleased').on('change', function() {
        SetIncludeUnreleased(this.checked);
        CancelRaidLeaderboardLoad();
        RefreshPokedexMatchups(current_pkm_obj);
    });
    $('#counters-filters input[value]').on('change', function() {
        $('#filter-settings input[value="' + this.value + '"]').prop('checked', this.checked);
        if (this.value !== 'mega') {
            ResetPokedexCounters();
            LoadPokedexCounters();
        }
    });
    $('.counters-xl-controls input').on('change', () => RenderPokedexCounters());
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
