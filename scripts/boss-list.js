/* The same eligible boss forms used by raid rankings, shown in Pokédex order. GPL-3.0. */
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
        history.replaceState({...history.state, bossView:{key:entry.dataset.key, top:scrollY}}, '');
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
    menu.replaceChildren(tiers);
    const categories = tier.querySelectorAll('.boss-category-tab');
    if (categories.length) {
        const sections = document.createElement('optgroup');
        sections.label = label;
        for (const tab of categories) sections.append(new Option(tab.textContent, tab.dataset.category));
        menu.append(sections);
    }
    const active = tier.querySelector('.boss-category-tab[aria-selected="true"]');
    const releases = tier.querySelector('.boss-tier-rosters:not([hidden]) .boss-release-tabs');
    if (releases) {
        const views = document.createElement('optgroup');
        views.label = BossListText('release-status');
        for (const tab of releases.children) views.append(new Option(tab.textContent, tab.id));
        menu.append(views);
    }
    menu.value = active?.dataset.category || key;
    const view = releases?.querySelector('[aria-selected="true"]');
    bar.children('span').text([active?.textContent, view?.textContent].filter(Boolean).join(' · '));
    UpdateBossJumpBar();
}

function UpdateBossJumpBar() {
    const bar = document.getElementById('boss-jump-bar');
    const roster = document.querySelector('.boss-tier-group:not([hidden]) .boss-tier-rosters:not([hidden])');
    bar.hidden = !matchMedia('(max-width:600px)').matches || !roster?.offsetWidth
        || roster.getBoundingClientRect().top > document.querySelector('header').getBoundingClientRect().bottom;
}

function JumpToBossSection() {
    const tab = document.getElementById('boss-tab-' + this.value)
        || document.getElementById('boss-category-' + this.value)
        || document.getElementById(this.value);
    HideBossListPopup();
    // Picking an active tab jumps to the top and resets the picker to the current section.
    if (tab.getAttribute('aria-selected') === 'true')
        BuildBossJumpMenu(document.querySelector('.boss-tier-group:not([hidden])'));
    else tab.click();
    window.scrollTo({top:0, behavior:'instant'});
    tab.focus({preventScroll:true});
    UpdateBossJumpBar();
}

let bossHoverOrigin = null;

function ActivateBossTab(tab, hover = false) {
    const same = tab.getAttribute('aria-selected') === 'true';
    const {tier, category, release} = tab.dataset;
    if (same && (hover || !bossHoverOrigin || tier === bossHoverOrigin.tier)) return;
    const url = new URL(location.href);
    const params = url.searchParams;
    const previousRelease = params.get('release') === 'unreleased' ? 'unreleased' : 'released';
    if (tier) {
        params.set('tier', tier);
        // Returning across the egg strip should bring back the original five-star category.
        if (tier === bossHoverOrigin?.tier && bossHoverOrigin.category)
            params.set('category', bossHoverOrigin.category);
        else if (!same)
            params.delete('category');
    } else if (category) {
        params.set('category', category);
    } else if (release === 'unreleased') {
        params.set('release', release);
    } else {
        params.delete('release');
    }

    if (hover) {
        // Keep the tab strip still if a short (or empty) roster would clamp scrollY.
        const panel = document.querySelector('.boss-tier-group:not([hidden])');
        const next = tier ? document.getElementById(tab.getAttribute('aria-controls')) : panel;
        next.style.minHeight = scrollY > 0 ? Math.ceil(innerHeight - panel.getBoundingClientRect().top) + 'px' : '';
        // A single pass of the mouse can cross all three rows of tabs.
        const active = panel.querySelector('.boss-category-tab[aria-selected="true"]')?.dataset.category;
        bossHoverOrigin ??= {
            tier:panel.dataset.category, category:active, release:previousRelease,
            url:location.href, state:history.state,
        };
        const nextCategory = tier ? params.get('category') || undefined : category || active;
        if (next.dataset.category === bossHoverOrigin.tier && nextCategory === bossHoverOrigin.category
                && (release || previousRelease) === bossHoverOrigin.release) {
            history.replaceState(bossHoverOrigin.state, '', bossHoverOrigin.url);
            bossHoverOrigin = null;
        } else {
            history.replaceState({...history.state, bossView:null}, '', url);
        }
    } else {
        // A click usually follows a mouse move. Back should go to the last explicit choice.
        if (bossHoverOrigin)
            history.replaceState(bossHoverOrigin.state, '', bossHoverOrigin.url);
        bossHoverOrigin = null;
        UpdateURL(params);
    }
    if (!same) SelectBossListTier();
}

function BindBossList() {
    $('#boss-jump').on('change', JumpToBossSection);
    $('#boss-preview-close').on('click', DismissBossPreview);
    $('#boss-preview').on('click', 'a', function(event) {
        if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        OpenBossEntry(bossListTouchTarget, this.id === 'boss-view-counters');
    });
    // An enter event can also fire when scrolling brings a tab under a stationary mouse.
    const canHover = matchMedia('(any-hover:hover) and (any-pointer:fine)');
    let hoverTimer;
    $('#boss-tier-tabs, #boss-list-groups').on('pointermove', '[role="tab"]', function(event) {
        if (event.pointerType !== 'mouse' || event.buttons || !canHover.matches) return;
        if (this.getAttribute('aria-selected') === 'true') return;
        // Moving diagonally down to a category can cross the bottom of another egg.
        // Switch immediately across the strip, but let the pointer pass through that edge.
        const egg = this.dataset.tier && this.getBoundingClientRect();
        const crossing = egg && event.clientY > egg.top + egg.height / 2
            && (event.originalEvent.movementY > 0 || hoverTimer);
        if (!this.dataset.release && !crossing) {
            ActivateBossTab(this, true);
        } else if (!hoverTimer || crossing) {
            clearTimeout(hoverTimer);
            hoverTimer = setTimeout(() => {
                hoverTimer = null;
                if (this.matches(':hover') && this.offsetWidth) ActivateBossTab(this, true);
            }, 75);
        }
    }).on('pointerleave pointerdown keydown', '[role="tab"]', () => {
        clearTimeout(hoverTimer);
        hoverTimer = null;
    });
    $('#boss-tier-tabs, #boss-list-groups').on('click', '[role="tab"]', function() {
        ActivateBossTab(this);
    }).on('keydown', '[role="tab"]', function(event) {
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
        const entry = [...tier.querySelectorAll('.boss-tier-rosters:not([hidden]) .boss-release-panel:not([hidden]) .boss-entry')]
            .find(el => el.dataset.key === saved.key);
        if (!entry) return;
        // Browsers can restore the previous scroll offset after popstate handlers run.
        // Fit the card once that step is over and the correct roster is laid out.
        const request = pageRequest;
        await new Promise(requestAnimationFrame);
        if (request !== pageRequest || !entry.offsetWidth || bossListTouchTarget) return;
        ShowBossPreview(entry, saved.top);
    }
}

function SelectBossTab(tabs, active) {
    for (const tab of tabs) {
        const selected = tab === active;
        tab.setAttribute('aria-selected', selected);
        tab.tabIndex = selected ? 0 : -1;
        document.getElementById(tab.getAttribute('aria-controls')).hidden = !selected;
    }
}

function SelectBossListTier() {
    HideBossListPopup();
    const params = new URLSearchParams(location.search);
    const tabs = [...document.querySelectorAll('.boss-egg-tab')];
    const active = tabs.find(tab => tab.dataset.tier === params.get('tier')) || tabs[0];
    SelectBossTab(tabs, active);
    const tier = document.getElementById(active.getAttribute('aria-controls'));
    const categories = [...tier.querySelectorAll('.boss-category-tab')];
    SelectBossTab(categories, categories.find(tab => tab.dataset.category === params.get('category')) || categories[0]);
    const releases = [...tier.querySelectorAll('.boss-tier-rosters:not([hidden]) .boss-release-tab')];
    SelectBossTab(releases, releases.find(tab => tab.dataset.release === params.get('release')) || releases[0]);
    BuildBossJumpMenu(tier);
}

function RenderBossList() {
    bossHoverOrigin = null;
    const tabs = $('#boss-tier-tabs').empty().attr('aria-label', BossListText('raid-tiers'));
    const container = $('#boss-list-groups').empty();
    const groups = GetBossListGroups();
    for (const tier of BOSS_LIST_TIERS) {
        const tierGroups = groups.filter(group => group.hp === tier.hp);
        const tabID = 'boss-tab-' + tier.key;
        const panelID = 'boss-tier-' + tier.key;
        const tierName = BossListText(tier.key);
        tabs.append($('<button type="button" class="boss-egg-tab" role="tab"></button>').attr({
            id: tabID, 'data-tier': tier.key, 'aria-controls': panelID, 'aria-label': tierName, title: tierName,
        }).append(
            $('<img class="boss-egg" width="56" height="56" alt="">').attr('src', 'imgs/raids/' + tier.egg)));
        const section = $('<section class="boss-tier-group" role="tabpanel"></section>').attr({
            id: panelID, 'data-hp': tier.hp, 'data-category': tier.key, 'aria-labelledby': tabID,
        });
        if (tier.categories) {
            const categories = $('<div class="boss-categories" role="tablist"></div>')
                .attr('aria-label', tierName).appendTo(section);
            for (const group of tierGroups) {
                const categoryID = 'boss-category-' + group.key;
                const rosterID = 'boss-roster-' + group.key;
                categories.append($('<button type="button" class="boss-category-tab" role="tab"></button>').attr({
                    id: categoryID, 'data-category': group.key, 'aria-controls': rosterID,
                }).text(BossListText(group.key)));
                section.append(BuildBossRoster(group, 'empty-category').attr({
                    id: rosterID, role: 'tabpanel', 'aria-labelledby': categoryID,
                }));
            }
        } else {
            section.append(BuildBossRoster(tierGroups[0], 'empty-tier'));
        }
        container.append(section);
    }
    SelectBossListTier();
}

function BuildBossRoster(group, emptyMessage) {
    const panel = $('<div class="boss-tier-rosters"></div>').attr('data-category', group.key);
    const views = ['released', 'unreleased'].filter(key => group[key].length);
    if (!views.length) {
        return panel.attr('tabindex', 0).append($('<p class="boss-list-note"></p>').text(BossListText(emptyMessage)));
    }
    const tabs = $('<div class="boss-release-tabs" role="tablist"></div>').attr('aria-label', BossListText('release-status'));
    if (views.length > 1) {
        panel.append($('<div class="boss-release-strip"></div>').append(tabs));
    } else {
        panel.append($('<div class="boss-release-only"></div>').attr('data-release', views[0])
            .text(BossListText('all-' + views[0])));
    }
    for (const key of views) {
        const view = $('<div class="boss-release-panel"></div>').attr('data-release', key).appendTo(panel);
        if (views.length > 1) {
            const id = 'boss-release-' + group.key + '-' + key;
            tabs.append($('<button type="button" class="boss-release-tab" role="tab"></button>').attr({
                id, 'data-release':key, 'aria-controls':id + '-panel',
            }).text(BossListText(key)));
            view.attr({id:id + '-panel', role:'tabpanel', 'aria-labelledby':id});
        }
        view.append(BuildBossGrid(group[key], key));
    }
    return panel;
}

function BuildBossGrid(bosses, availability) {
    const roster = $('<ul class="boss-roster"></ul>').toggleClass('boss-lineup', bosses.length === 5);
    const ordered = [...bosses].sort((a, b) => a.id - b.id
        || GetPokemonForms(a.id).indexOf(a.form) - GetPokemonForms(b.id).indexOf(b.form));
    for (const pokemon of ordered) {
        const name = BossListPokemonName(pokemon).attr('aria-hidden', 'true');
        const status = availability === 'unreleased' ? BossListText('unreleased') : '';
        const query = new URLSearchParams({p: pokemon.id, f: pokemon.form});
        if (currentLocale !== 'en') query.set('lang', currentLocale);
        const link = $('<a class="boss-entry"></a>').attr({
            href: '?' + query,
            'data-key': PokemonDataKey(pokemon), 'data-id': pokemon.id, 'data-form': pokemon.form,
            'data-availability': availability,
            'aria-label': status ? name.text() + ', ' + status : name.text(),
        });
        const sprite = $('<span class="pokemon-icon boss-sprite" aria-hidden="true"></span>');
        SetPokemonIcon(sprite, pokemon.id, pokemon.form);
        link.data('boss', pokemon).append($('<span class="boss-art"></span>').append(sprite), name);
        roster.append($('<li></li>').append(link));
    }
    return roster;
}
