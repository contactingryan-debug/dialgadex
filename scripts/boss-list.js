/* The same eligible boss forms used by raid rankings, split by current availability. GPL-3.0. */
const OPTIONAL_BOSS_GROUPS = ['other'];
const BOSS_LIST_TIERS = [
    {key: 'super-mega', hp: 25000, egg: 'super-mega-egg.png'},
    {key: 'legendary-mega', hp: 22500, egg: 'legendary-mega-egg.png'},
    {key: 'five-star', hp: 15000, egg: 'legendary-egg.png',
        categories: ['legendary', 'sub-legendary', 'mythical', 'ultra-beasts', 'paradox', ...OPTIONAL_BOSS_GROUPS]},
    {key: 'mega', hp: 9000, egg: 'mega-egg.png'},
];

// Display categories follow https://www.serebii.net/pokemon/specialpokemon.shtml.
// Forms inherit their species. Grouping never changes raid eligibility or weights.
const BOSS_LIST_SPECIES_GROUPS = [
    {key: 'legendary', ids: new Set([
        150,249,250,382,383,384,483,484,487,643,644,646,716,717,718,
        789,790,791,792,800,888,889,890,898,1007,1008,1024,
    ])},
    {key: 'sub-legendary', ids: new Set([
        144,145,146,243,244,245,377,378,379,380,381,480,481,482,485,486,488,
        638,639,640,641,642,645,772,773,785,786,787,788,
        891,892,894,895,896,897,905,1001,1002,1003,1004,1014,1015,1016,1017,
    ])},
    {key: 'mythical', ids: new Set([
        151,251,385,386,489,490,491,492,493,494,647,648,649,719,720,721,
        801,802,807,808,809,893,1025,
    ])},
    {key: 'ultra-beasts', ids: new Set([
        793,794,795,796,797,798,799,803,804,805,806,
    ])},
    // Koraidon and Miraidon overlap both lists. Count them once under Legendary.
    {key: 'paradox', ids: new Set([
        984,985,986,987,988,989,990,991,992,993,994,995,1005,1006,1009,1010,1020,1021,1022,1023,
    ])},
];

function GetBossListSpeciesGroup(pokemon) {
    return BOSS_LIST_SPECIES_GROUPS.find(group => group.ids.has(pokemon.id))?.key || 'other';
}

function GetBossListCategory(pokemon) {
    const hp = GetRaidStats(pokemon).hp;
    return hp === 15000 ? GetBossListSpeciesGroup(pokemon)
        : BOSS_LIST_TIERS.find(tier => tier.hp === hp)?.key;
}

function BossListText(key, params = {}) {
    return FormatTranslation('boss-list.' + key, params);
}

function BossListPokemonName(pokemon) {
    // Source shadow flags describe attacker availability, not a Shadow raid form.
    const name = RaidLeaderboardName({...pokemon, shadow:false}, true).addClass('boss-name');
    const defaultForm = (pokemon.id === 487 && pokemon.form === 'Altered')
        || (pokemon.id === 649 && pokemon.form === 'Normal')
        || ([888,889].includes(pokemon.id) && pokemon.form === 'Hero')
        || ([386,493,773].includes(pokemon.id) && pokemon.form === 'Normal')
        || pokemon.form === 'Incarnate';
    if (defaultForm) {
        const species = name.children('.raid-species');
        return name.empty().append(species);
    }
    let shortForm;
    if (pokemon.id === 670 && pokemon.form === 'Mega')
        shortForm = TranslatedFormName('Eternal_flower');
    else if ([493,773].includes(pokemon.id) && POKEMON_TYPES.has(pokemon.form))
        shortForm = TranslatedTypeName(pokemon.form);
    else if (pokemon.id === 649 && ['Shock','Burn','Chill','Douse'].includes(pokemon.form))
        shortForm = BossListText('form-' + pokemon.form.toLowerCase());
    else if (pokemon.id === 386 && pokemon.form === 'Defense')
        shortForm = BossListText('form-defense');
    if (shortForm) {
        let form = name.children('.raid-form');
        if (!form.length) {
            form = $('<span class="raid-form"></span>');
            name.append(' ', form);
        }
        form.text('(' + shortForm + ')');
    }
    return name;
}

function GetBossListGroups() {
    const released = GetRaidBosses(null, null, false);
    const releasedKeys = new Set(released.map(PokemonDataKey));
    const unreleased = GetRaidBosses(null, null, true).filter(pokemon => !releasedKeys.has(PokemonDataKey(pokemon)));
    const groups = BOSS_LIST_TIERS.flatMap(({key, hp, categories = [key]}) =>
        categories.map(category => ({key: category, hp, released: [], unreleased: []})));
    const byCategory = new Map(groups.map(group => [group.key, group]));
    for (const [availability, bosses] of [['released', released], ['unreleased', unreleased]]) {
        for (const pokemon of bosses) {
            const group = byCategory.get(GetBossListCategory(pokemon));
            if (group) group[availability].push(pokemon);
        }
    }
    for (const group of groups) for (const availability of ['released', 'unreleased']) {
        group[availability].sort((a, b) => a.id - b.id
            || GetPokemonForms(a.id).indexOf(a.form) - GetPokemonForms(b.id).indexOf(b.form));
    }
    return groups.filter(group => !OPTIONAL_BOSS_GROUPS.includes(group.key)
        || group.released.length || group.unreleased.length);
}

let bossListPopupTarget = null;
let bossListTouchTarget = null;

function HideBossListPopup() {
    bossListPopupTarget?.removeAttribute('aria-describedby');
    if (bossListTouchTarget) {
        bossListTouchTarget.classList.remove('boss-selected');
        bossListTouchTarget.removeAttribute('aria-controls');
        $('#boss-preview').prop('hidden', true);
        clearTimeout(bossPartyTimer);
        $('#boss-party').empty();
        $('#boss-preview-art').empty();
        $('#boss-list').css('padding-bottom', '');
    }
    bossListPopupTarget = bossListTouchTarget = null;
    $('#boss-name-popup').prop('hidden', true).empty();
}

function PositionBossListPopup() {
    const popup = document.getElementById('boss-name-popup');
    if (!bossListPopupTarget || !popup) return;
    const target = bossListPopupTarget.getBoundingClientRect();
    if (!target.width || !target.height || target.bottom <= 0 || target.top >= innerHeight) {
        popup.hidden = true;
        bossListPopupTarget.removeAttribute('aria-describedby');
        return;
    }
    popup.hidden = false;
    bossListPopupTarget.setAttribute('aria-describedby', 'boss-name-popup');
    const size = popup.getBoundingClientRect();
    const left = Math.max(8, Math.min(target.left + (target.width - size.width) / 2, innerWidth - size.width - 8));
    const below = target.bottom + 4;
    const top = below + size.height <= innerHeight - 8 ? below : Math.max(8, target.top - size.height - 4);
    popup.style.left = left + 'px';
    popup.style.top = top + 'px';
}

function BuildBossPopupImage(id, form) {
    return BuildPokemonSprite(id, form, false, '', PositionBossListPopup, PositionBossListPopup)
        .addClass('boss-popup-image');
}

function ShowBossListPopup(entry) {
    if (bossListPopupTarget === entry) {
        PositionBossListPopup();
        return;
    }
    HideBossListPopup();
    bossListPopupTarget = entry;

    const popup = $('#boss-name-popup');
    popup.append(BuildBossPopupImage(Number(entry.dataset.id), entry.dataset.form));
    popup.append($(entry).children('.boss-name').clone().removeAttr('aria-hidden'));
    PositionBossListPopup();
}

// Match the Pokédex grouping and tie order, reserving the last slot for catch XL.
function SelectBossParty(counters, roster, boss, level, unreleased) {
    const encounter = GetRaidCatchEncounter(boss, roster);
    const attackers = new Map();
    let booster;
    for (let i = counters.length - 1; i >= 0; --i) {
        const counter = counters[i];
        const key = GetUniqueIdentifier(counter, false, false);
        if (IsMegaPrimalUltraForm(counter)) {
            if (booster) continue;
            const pokemon = roster.find(p => PokemonDataKey(p) === PokemonDataKey(counter));
            if (!pokemon) continue;
            const match = GetCatchXLMatch(GetCatchXLBoostProfile(pokemon), encounter, level, unreleased);
            if (match.eligible === true) booster = {...counter, projected:match.projected};
        } else if (attackers.size < 5 && !attackers.has(key)) {
            attackers.set(key, counter);
        }
        if (attackers.size === 5 && booster) break;
    }
    const party = [...attackers.values()];
    party[5] = booster;
    return party;
}

let bossPartyTimer;
function ShowBossParty(boss) {
    const row = $('#boss-party').empty().attr('aria-busy', 'true');
    const status = $('#boss-party-status').text(GetTranslation('dex.counters.loading', 'Loading counters…'));
    const slots = Array.from({length:6}, () => $('<li></li>').appendTo(row));
    // A fresh set of slots also distinguishes reopening the very same boss.
    bossPartyTimer = setTimeout(async () => {
        try {
            const search = {...GetSearchParms('Any', false), real_damage:true, mega:true};
            const counters = await GetStrongestVersus(GetEnemyParams(boss), search);
            if (!slots[0][0].isConnected) return;
            const party = SelectBossParty(counters, GetCalculationPokemon(search.unreleased),
                boss, settings_supermega_level, search.unreleased);
            status.text(party[5] ? GetTranslation('strongest.counters', 'Counters') : BossListText('no-xl'));
            party.forEach((counter, i) => {
                if (!counter) return;
                const name = RaidLeaderboardName(counter).text() + (i === 5 ? ' · XL' : '')
                    + (counter.projected ? ' (P)' : '');
                const button = $('<button type="button" aria-pressed="false"></button>')
                    .attr('aria-label', name).appendTo(slots[i]);
                const icon = $('<span class="pokemon-icon" aria-hidden="true"></span>').appendTo(button);
                SetPokemonIcon(icon, counter.id, counter.form);
                if (counter.shadow) button.addClass('party-shadow');
                button.on('click', () => {
                    row.find('button').attr('aria-pressed', 'false');
                    button.attr('aria-pressed', 'true');
                    status.text(name);
                    FitBossPreview();
                });
            });
        } catch (error) {
            if (slots[0][0].isConnected) status.text(BossListText('party-error'));
            console.error(error);
        } finally {
            if (slots[0][0].isConnected) {
                row.attr('aria-busy', 'false');
                FitBossPreview();
            }
        }
    }, 90);
}

function ShowBossPreview(entry, restoreTop) {
    HideBossListPopup();
    bossListTouchTarget = entry;
    entry.classList.add('boss-selected');
    entry.setAttribute('aria-controls', 'boss-preview');
    const pokemon = $(entry).data('boss');
    const {id, form, types} = pokemon;
    const name = $(entry).find('.boss-name').text();
    let title = name;
    if (IsMegaPrimalUltraForm(pokemon))
        title = TranslatedSpeciesName(id, pokemon.name);
    else if (form === 'Incarnate' || form === 'Altered' || form === 'Hero')
        title += ' (' + GetFormText(id, form) + ')';
    const weak = [...GetTypesEffectivenessAgainstTypes(types)]
        .filter(([, multiplier]) => multiplier > 1.01)
        .sort((a, b) => b[1] - a[1])
        .map(([type]) => TranslatedTypeName(type));
    $('#boss-preview-name').text(title);
    $('#boss-weaknesses').text(weak.length ? BossListText('weak', {types:weak.join(' · ')}) : '');
    $('#boss-preview-close').attr('aria-label', BossListText('close'));
    const art = $('#boss-preview-art').empty();
    // Reserve the image space while the exact form loads, including on slow connections.
    if (id !== 150 || form !== 'A') art.append($(entry).find('.boss-sprite').clone());
    art.append(BuildBossPopupImage(id, form));
    $('#boss-view-dex').attr('href', entry.getAttribute('href'));
    $('#boss-view-counters').attr('href', entry.getAttribute('href') + '#counters');
    ShowBossParty(pokemon);
    $('#boss-preview').prop('hidden', false);
    FitBossPreview(restoreTop);
    document.getElementById('boss-preview-close').focus({preventScroll:true});
}

function DismissBossPreview() {
    bossListTouchTarget?.focus({preventScroll:true});
    HideBossListPopup();
}

function FitBossPreview(restoreTop) {
    if (!bossListTouchTarget) return;
    const card = document.getElementById('boss-preview').getBoundingClientRect();
    document.getElementById('boss-list').style.paddingBottom = card.height + 'px';
    if (restoreTop != null) window.scrollTo({top:restoreTop, behavior:'instant'});
    UpdateBossJumpBar();
    const selected = bossListTouchTarget.getBoundingClientRect();
    const top = Math.max(document.querySelector('header').getBoundingClientRect().bottom,
        document.getElementById('boss-jump-bar').getBoundingClientRect().bottom);
    if (selected.bottom > card.top - 12)
        window.scrollBy({top:selected.bottom - card.top + 12, behavior:'instant'});
    else if (selected.top < top)
        window.scrollBy({top:selected.top - top - 6, behavior:'instant'});
}

function OpenBossEntry(entry, counters = false) {
    if (bossListTouchTarget) {
        const closed = [...entry.closest('.boss-tier-group').querySelectorAll('details:not([open])')];
        history.replaceState({...history.state, bossView:{
            key:entry.dataset.key, top:scrollY, closed:closed.map(el => el.id),
        }}, '');
    }
    HideBossListPopup();
    if (counters) {
        history.pushState({}, '', entry.getAttribute('href') + '#counters');
        CheckURLAndAct();
    } else {
        LoadPokedexAndUpdateURL(GetPokeDexMon(Number(entry.dataset.id), entry.dataset.form));
    }
}

function BuildBossJumpMenu(tier) {
    const key = tier.dataset.category;
    const label = BossListText(key);
    const bar = $('#boss-jump-bar').prop('hidden', true);
    bar.children('img').attr('src', $('#boss-tab-' + key + ' img').attr('src'));
    bar.children('strong').text(BossListText(key === 'five-star' ? 'five-star-short' : key));
    const menu = document.getElementById('boss-jump');
    menu.setAttribute('aria-label', BossListText('jump'));
    const tiers = document.createElement('optgroup');
    tiers.label = BossListText('raid-tiers');
    for (const option of BOSS_LIST_TIERS) tiers.append(new Option(BossListText(option.key), option.key));
    const sections = document.createElement('optgroup');
    sections.label = label;
    for (const roster of tier.querySelectorAll('.boss-release-roster')) {
        const group = roster.parentElement.dataset.category;
        const prefix = key === group ? '' : BossListText(group) + ' · ';
        sections.append(new Option(prefix + BossListText(roster.dataset.availability), roster.id));
    }
    menu.replaceChildren(tiers, sections);
    UpdateBossJumpBar();
}

function UpdateBossJumpBar() {
    const bar = document.getElementById('boss-jump-bar');
    const tier = document.querySelector('.boss-tier-group:not([hidden])');
    if (!tier || !tier.offsetWidth || !matchMedia('(max-width:600px)').matches) {
        bar.hidden = true;
        return;
    }
    const header = document.querySelector('header').getBoundingClientRect().bottom;
    const title = tier.querySelector('.boss-tier-heading');
    bar.hidden = title.getBoundingClientRect().top > header;
    if (bar.hidden) return;
    // The last group may be too short to reach the fixed bar before the page ends.
    const atEnd = scrollY + innerHeight >= document.documentElement.scrollHeight - 1;
    const boundary = bar.getBoundingClientRect().bottom + 8;
    const menu = document.getElementById('boss-jump');
    let current = '';
    for (const section of tier.querySelectorAll('.boss-release-roster')) {
        if (!atEnd && current && section.getBoundingClientRect().top > boundary) break;
        current = section.id;
    }
    if (bar.dataset.section !== current || menu.value !== current) {
        bar.dataset.section = current;
        menu.value = current;
        bar.querySelector('span').textContent = menu.selectedOptions[0]?.text || '';
    }
}

function JumpToBossSection() {
    const tab = document.getElementById('boss-tab-' + this.value);
    HideBossListPopup();
    if (tab) {
        tab.click();
        window.scrollTo({top:0, behavior:'instant'});
        tab.focus({preventScroll:true});
    } else {
        const roster = document.getElementById(this.value);
        roster.open = true;
        roster.scrollIntoView({block:'start', behavior:'instant'});
        roster.querySelector('summary').focus({preventScroll:true});
    }
    UpdateBossJumpBar();
}

function BindBossList() {
    $('#boss-jump').on('change', JumpToBossSection);
    $('#boss-preview-close').on('click', DismissBossPreview);
    $('#boss-preview').on('click', 'a', function(event) {
        if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        OpenBossEntry(bossListTouchTarget, this.id === 'boss-view-counters');
    });
    $('#boss-tier-tabs').on('click', '.boss-egg-tab', function() {
        if (this.getAttribute('aria-selected') === 'true') return;
        const params = new URLSearchParams(location.search);
        params.set('tier', this.dataset.tier);
        UpdateURL(params);
        SelectBossListTier(this.dataset.tier);
    }).on('keydown', '.boss-egg-tab', function(event) {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        const tabs = Array.from(this.parentElement.children);
        const current = tabs.indexOf(this);
        let next;
        switch (event.key) {
            case 'ArrowLeft': next = (current + tabs.length - 1) % tabs.length; break;
            case 'ArrowRight': next = (current + 1) % tabs.length; break;
            case 'Home': next = 0; break;
            case 'End': next = tabs.length - 1; break;
            default: return;
        }
        event.preventDefault();
        tabs[next].click();
        tabs[next].focus();
    });
    $('#boss-list-groups').off('.bossNames')
    // Keyboard scrolling can move other sprites under a stationary pointer.
    .on('pointermove.bossNames focusin.bossNames', '.boss-entry', function(event) {
        if (event.pointerType === 'touch' || bossListPopupTarget === this || bossListTouchTarget === this) return;
        if (event.type === 'focusin' && (HasTouchScreen() || !this.matches(':focus-visible'))) return;
        ShowBossListPopup(this);
    })
    .on('mouseleave.bossNames', '.boss-entry', function() {
        if (bossListPopupTarget === this && bossListTouchTarget !== this && !this.matches(':focus-visible'))
            HideBossListPopup();
    })
    .on('focusout.bossNames', '.boss-entry', function() {
        if (bossListPopupTarget === this) HideBossListPopup();
    })
    .on('click.bossNames', '.boss-entry', function(event) {
        // Keep normal link behavior for opening another tab or window.
        if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        if (HasTouchScreen() && bossListTouchTarget !== this) {
            ShowBossPreview(this);
            return;
        }
        OpenBossEntry(this);
    });
    $(document).off('.bossNames')
    .on('click.bossNames', event => {
        if (!$(event.target).closest('.boss-entry, #boss-preview').length) HideBossListPopup();
    })
    .on('keydown.bossNames', event => {
        if (event.key === 'Escape') DismissBossPreview();
    });
    $(window).off('.bossNames').on('scroll.bossNames resize.bossNames', event => {
        if (event.type === 'resize' && bossListTouchTarget) FitBossPreview();
        UpdateBossJumpBar();
        if (bossListPopupTarget?.matches(':focus-visible, :hover')) PositionBossListPopup();
        else if (bossListPopupTarget) HideBossListPopup();
    });
}

function LoadBossListAndUpdateURL() {
    UpdateURL('?bosses');
    return LoadBossList();
}

async function LoadBossList() {
    if (!await LoadPage('boss-list')) return;
    document.title = BossListText('meta-title');
    $('meta[name=description]').attr('content', BossListText('description'));
    RenderBossList();
    const saved = history.state?.bossView;
    if (saved) {
        const tier = document.querySelector('.boss-tier-group:not([hidden])');
        const entry = [...tier.querySelectorAll('.boss-entry')].find(el => el.dataset.key === saved.key);
        if (!entry) return;
        for (const section of tier.querySelectorAll('details')) section.open = !saved.closed.includes(section.id);
        // Browsers can restore the previous scroll offset after popstate handlers run.
        // Fit the card once that step is over and the correct roster is laid out.
        const request = pageRequest;
        await new Promise(requestAnimationFrame);
        if (request !== pageRequest || !entry.offsetWidth || bossListTouchTarget) return;
        ShowBossPreview(entry, saved.top);
    }
}

function SelectBossListTier(key) {
    HideBossListPopup();
    $('#boss-tier-tabs .boss-egg-tab').each(function() {
        const selected = this.dataset.tier === key;
        this.setAttribute('aria-selected', selected);
        this.tabIndex = selected ? 0 : -1;
    });
    $('#boss-list-groups .boss-tier-group').each(function() {
        this.hidden = this.dataset.category !== key;
    });
    BuildBossJumpMenu(document.getElementById('boss-tier-' + key));
}

function RenderBossList() {
    const tabs = $('#boss-tier-tabs').empty().attr('aria-label', BossListText('raid-tiers'));
    const container = $('#boss-list-groups').empty();
    const groups = GetBossListGroups();
    const requestedTier = new URLSearchParams(location.search).get('tier');
    const selectedTier = BOSS_LIST_TIERS.find(tier => tier.key === requestedTier) || BOSS_LIST_TIERS[0];
    for (const tier of BOSS_LIST_TIERS) {
        const tierGroups = groups.filter(group => group.hp === tier.hp);
        const total = tierGroups.reduce((sum, group) => sum + group.released.length + group.unreleased.length, 0);
        const tabID = 'boss-tab-' + tier.key;
        const panelID = 'boss-tier-' + tier.key;
        const tierName = BossListText(tier.key);
        tabs.append($('<button type="button" class="boss-egg-tab" role="tab"></button>').attr({
            id: tabID, 'data-tier': tier.key, 'aria-controls': panelID, 'aria-label': tierName,
        }).append(
            $('<img class="boss-egg" width="56" height="56" alt="">').attr('src', 'imgs/raids/' + tier.egg)));
        const section = $('<section class="boss-tier-group" role="tabpanel" tabindex="0"></section>').attr({
            id: panelID, 'data-hp': tier.hp, 'data-category': tier.key, 'aria-labelledby': tabID,
        });
        section.append($('<h2 class="boss-tier-heading boss-tier-title"></h2>').append(
            $('<span></span>').text(tierName),
            $('<span class="boss-tier-meta"></span>').append(
                $('<span class="boss-hp"></span>').text(BossListText('hp', {
                    hp: tier.hp.toLocaleString(currentLocale),
                })),
                $('<span class="boss-total-count"></span>').text(BossListText('total-count', {
                    count: total.toLocaleString(currentLocale),
                })))));
        if (!total) section.append($('<p class="boss-list-note"></p>').text(BossListText('empty-tier')));
        for (const group of tierGroups) {
            const optional = OPTIONAL_BOSS_GROUPS.includes(group.key);
            if (tier.categories && !optional) {
                const count = group.released.length + group.unreleased.length;
                section.append($('<div class="boss-subsection-heading boss-tier-title"></div>').append(
                    $('<h3></h3>').text(BossListText(group.key)),
                    $('<span class="boss-total-count"></span>').text(BossListText('total-count', {
                        count: count.toLocaleString(currentLocale),
                    }))));
                if (!count) {
                    section.append($('<p class="boss-list-note"></p>').text(BossListText('empty-category')));
                    continue;
                }
            }
            section.append(BuildBossRosters(group, optional));
        }
        container.append(section);
    }
    SelectBossListTier(selectedTier.key);
}

function BuildBossRosters(group, optional) {
    const rosters = $('<div class="boss-tier-rosters"></div>').attr('data-category', group.key)
        .toggleClass('boss-extra-roster', optional);
    for (const availability of ['released', 'unreleased']) {
        const pokemonList = group[availability];
        if (!pokemonList.length) continue;

        const labelID = 'boss-' + group.key + '-' + availability;
        const label = BossListText(availability);
        const groupLabel = optional ? BossListText(group.key) + ' · ' + label : label;
        const section = $('<details class="boss-release-roster" open></details>').attr({
            id: labelID + '-roster',
            'data-availability': availability,
            'aria-labelledby': labelID,
        });
        const heading = $('<summary class="boss-release-heading"></summary>').append(
            $('<span class="boss-release-label"></span>').attr('id', labelID).text(groupLabel),
            $('<span></span>').text(pokemonList.length.toLocaleString(currentLocale)));
        const roster = $('<ul class="boss-roster"></ul>');
        for (const pokemon of pokemonList) {
            const name = BossListPokemonName(pokemon).attr('aria-hidden', 'true');
            const query = new URLSearchParams({p: pokemon.id, f: pokemon.form});
            if (currentLocale !== 'en') query.set('lang', currentLocale);
            const link = $('<a class="boss-entry"></a>').attr({
                href: '?' + query,
                'data-key': PokemonDataKey(pokemon), 'data-id': pokemon.id, 'data-form': pokemon.form,
                'aria-label': name.text(),
            });
            const sprite = $('<span class="pokemon-icon boss-sprite" aria-hidden="true"></span>');
            SetPokemonIcon(sprite, pokemon.id, pokemon.form);
            link.data('boss', pokemon).append(sprite, name);
            roster.append($('<li></li>').append(link));
        }
        rosters.append(section.append(heading, roster));
    }
    return rosters;
}
