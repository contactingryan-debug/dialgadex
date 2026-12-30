/* The same eligible boss forms used by raid rankings, shown in Pokédex order. GPL-3.0. */
const OPTIONAL_BOSS_GROUPS = ['paradox', 'other'];
const BOSS_CATEGORY_ART = {
    legendary: 'Images/Pokestops%20and%20Gyms/ic_Legendary_small.png',
    'sub-legendary': 'Images/Pokemon%20-%20256x256/Addressable%20Assets/pm144.icon.png',
    mythical: 'Images/Filters/ic_mythical.png',
    paradox: 'sprites/pokemon/other/home/1009.png',
};
const BOSS_LIST_TIERS = [
    {key: 'super-mega', hp: 25000, egg: 'super-mega-egg.png'},
    {key: 'legendary-mega', hp: 22500, egg: 'legendary-mega-egg.png'},
    {key: 'five-star', hp: 15000, egg: 'legendary-egg.png',
        categories: ['legendary', 'sub-legendary', 'mythical', 'ultra-beasts', ...OPTIONAL_BOSS_GROUPS]},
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

function BossTierLabel(key) {
    return BossListText(key === 'five-star' ? 'five-star-short' : key);
}

// Keep a short label until a usable silhouette is available on either host.
function LoadBossCategoryIcon(tab, key) {
    const file = BOSS_CATEGORY_ART[key];
    if (!file) return;
    const home = key === 'paradox';
    const repo = home ? 'PokeAPI/sprites' : 'PokeMiners/pogo_assets';
    const revision = home ? BW_REVISION : 'db10df75d6f6f92018d9786af0aecc238fecc4ef';
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.referrerPolicy = 'no-referrer';
    image.onload = () => tab.css('--category-icon', 'url("' + image.src + '")').addClass('boss-icon');
    image.onerror = () => {
        image.onerror = null;
        image.src = 'https://cdn.jsdelivr.net/gh/' + repo + '@' + revision + '/' + file;
    };
    image.src = 'https://raw.githubusercontent.com/' + repo + '/' + revision + '/' + file;
}

// Keep raid labels separate from the species and the full Pokédex form names.
function BossListNameParts(pokemon) {
    const {id, form} = pokemon;
    const title = TranslatedSpeciesName(id, pokemon.name);
    // Base Arceus and Genesect need no extra label. Other Arceus forms use the type icon's name.
    if (form === 'Normal' && (id === 493 || id === 649)) return {title, label:''};
    if (id === 493 && POKEMON_TYPES.has(form)) return {title, label:TranslatedTypeName(form)};
    if (IsMegaPrimalUltraForm(pokemon)) {
        const label = id === 670 && form === 'Mega' ? TranslatedFormName('Eternal_flower') : '';
        return {title, label};
    }

    // The form data uses the British key Defence. Keep the US spelling in English.
    let label = GetFormText(id, id === 386 && form === 'Defense' ? 'Defence' : form);
    if (id === 386 && form === 'Defense' && currentLocale === 'en') label = BossListText('form-defense');
    if (id === 386 && currentLocale === 'fr' && ['Attack','Speed'].includes(form))
        label = BossListText('form-' + form.toLowerCase());
    // Some localized forms include the species at either end, e.g. Black Kyurem or Hoopa Unbound.
    if (label.startsWith(title + ' ')) label = label.slice(title.length + 1);
    if (label.endsWith(' ' + title)) label = label.slice(0, -title.length - 1);
    if (currentLocale === 'en') label = label.replace(/ Forme$/, '');
    return {title, label};
}

function BossListPokemonName(pokemon) {
    const {title, label} = BossListNameParts(pokemon);
    const name = $('<span class="raid-name boss-name">').append($('<span class="raid-species">').text(title));
    if (label) name.append(' ', $('<span class="raid-form">').text(label));
    return name;
}

// Ignore simulated Pokédex toggles, preview patches and raid debut dates.
function HasReleasedBossShadow(pokemon) {
    const key = PokemonDataKey(pokemon);
    return jb_source_pkm.some(p => p.released === true && p.shadow === true
        && PokemonDataKey(p) === key && !IsMegaPrimalUltraForm(p));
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
let bossPreviewTarget = null;
let bossPreviewHover = false;
let bossHoverCandidate, bossOpenTimer, bossCloseTimer;

function CancelBossHover() {
    clearTimeout(bossOpenTimer);
    bossHoverCandidate = null;
}

function LeaveBossPreview() {
    if (!bossPreviewHover) return;
    // Bridge the gap to the card, including a diagonal path across a neighboring cell.
    clearTimeout(bossCloseTimer);
    bossCloseTimer = setTimeout(HideBossListPopup, 180);
}

function HideBossListPopup() {
    CancelBossHover();
    clearTimeout(bossCloseTimer);
    bossListPopupTarget?.removeAttribute('aria-describedby');
    if (bossPreviewTarget) {
        bossPreviewTarget.classList.remove('boss-selected');
        bossPreviewTarget.removeAttribute('aria-controls');
        $('#boss-preview').prop('hidden', true).removeClass('boss-preview-hover');
        clearTimeout(bossPartyTimer);
        $('#boss-party').empty();
        $('#boss-preview-art').empty();
        if (!bossPreviewHover) $('#boss-list').css('padding-bottom', '');
    }
    bossListPopupTarget = bossPreviewTarget = null;
    bossPreviewHover = false;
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

// Walk the native ranking strongest first, preserving the Pokédex grouping and tie order.
function SelectBossParty(counters, roster, boss, level, unreleased) {
    const encounter = GetRaidCatchEncounter(boss, roster);
    const forms = new Map(roster.map(p => [PokemonDataKey(p), p]));
    const party = [];
    const attackers = new Set();
    let hasBooster = false;
    for (let i = counters.length - 1; i >= 0; --i) {
        const counter = counters[i];
        if (IsMegaPrimalUltraForm(counter)) {
            if (hasBooster) continue;
            const pokemon = forms.get(PokemonDataKey(counter));
            if (!pokemon) continue;
            const unlocked = HasSuperMaxUnlocked(pokemon);
            if (!unreleased && !unlocked) continue;
            const match = GetCatchXLMatch(GetCatchXLBoostProfile(pokemon), encounter, level, unreleased);
            if (match.eligible !== true) continue;
            // Keep a sixth ordinary counter unless a matching booster is found farther down.
            if (party.length === 6) party.pop();
            party.push({...counter, projected:match.projected || !unlocked});
            hasBooster = true;
        } else if (party.length < 6) {
            const key = GetUniqueIdentifier(counter, false, false);
            if (attackers.has(key)) continue;
            attackers.add(key);
            party.push(counter);
        }
        if (party.length === 6 && hasBooster) break;
    }
    // The raid rankings use the strongest non-Mega (including Shadow) as 100%.
    const best = party.find(p => !IsMegaPrimalUltraForm(p))?.rat;
    return party.map(counter => {
        const ratio = best > 0 ? counter.rat / best : null;
        return {...counter, ratio, strong:RaidAttackerPointValue(ratio) > 0};
    });
}

function BossPartyPercent(counter) {
    if (!Number.isFinite(counter.ratio)) return '';
    return Math.round(counter.ratio * 100).toLocaleString(currentLocale) + '%';
}

function BuildPartyMove(id, type, name, elite) {
    const move = $('<span class="party-move"></span>')
        .text(TranslatedMoveName(id, type, name) + (elite ? '*' : ''));
    if (type && type !== 'None') move.prepend(BuildPokemonTypeBadge(type, {iconOnly:true}));
    return move;
}

// GetStrongestVersus returns ascending ratings. The first charged move of each
// weakness in the full attacker list determines its place, even beyond the preview.
function OrderBossWeaknesses(types, counters) {
    const remaining = new Set(types);
    const ordered = [];
    for (let i = counters.length - 1; i >= 0 && remaining.size; --i) {
        const counter = counters[i];
        if (remaining.has(counter.cm_type) && !IsMegaPrimalUltraForm(counter)) {
            ordered.push(counter.cm_type);
            remaining.delete(counter.cm_type);
        }
    }
    return [...ordered, ...remaining];
}

// Each page owns its controls. The template, party selection and rendering are shared.
function BindRaidParty(prefix) {
    const panel = $('#' + prefix + '-party-panel');
    panel.append(document.getElementById('raid-party-template').content.cloneNode(true));
    panel.find('.party-weaknesses').attr('id', prefix + '-weaknesses');
    panel.find('.raid-party').attr('id', prefix + '-party');
    panel.find('.party-status').attr('id', prefix + '-party-status');
    panel.find('.party-modes').attr({id:prefix + '-party-modes', 'aria-controls':prefix + '-party'});
    panel.find('input').each(function() {
        this.id = prefix + '-' + this.value;
        this.name = prefix + '-party-mode';
    });
    TranslateElement(panel);
}

// Reserve the final layout and start loading all icons before the ranking finishes.
function PrepareRaidParty(prefix, boss, onResize) {
    const label = GetTranslation('strongest.counters', 'Counters');
    const modes = $('#' + prefix + '-party-modes').attr({'aria-label':label, title:BossListText('party-help')});
    modes.find(GetIncludeUnreleased() ? '[value=unreleased]' : '[value=current]').prop('checked', true);
    const row = $('#' + prefix + '-party').empty().attr({'aria-busy':'true', 'aria-label':label,
        'aria-description':BossListText('strength-help'), title:BossListText('strength-help')});
    const status = $('#' + prefix + '-party-status').empty();
    const slots = Array.from({length:6}, () => $('<li></li>').appendTo(row));
    LoadPokemonIconSheet();
    const weak = [...GetTypesEffectivenessAgainstTypes(boss.types)]
        .filter(([, multiplier]) => multiplier > 1.01)
        .sort((a, b) => b[1] - a[1])
        .map(([type]) => type);
    const weaknesses = $('#' + prefix + '-weaknesses').text(weak.length ? BossListText('weak', {types:''}).trim() : '');
    const icons = new Map(weak.map(type => [type, BuildPokemonTypeBadge(type, {iconOnly:true})[0]]));
    weaknesses.append(...icons.values());

    // A detached slot means a later selection replaced this request, even for the same form.
    return function show(counters, roster, unreleased) {
        if (!slots[0][0].isConnected) return;
        try {
            if (!counters?.length) {
                row.empty();
                status.text(BossListText('party-error'));
                return;
            }
            const order = OrderBossWeaknesses(weak, counters);
            weaknesses.append(...order.map(type => icons.get(type)));
            const party = SelectBossParty(counters, roster, boss, settings_supermega_level, unreleased);
            if (!party.some(IsMegaPrimalUltraForm))
                status.text(GetRaidCatchEncounter(boss, roster).status === 'unknown' ? XLText('unknown') : BossListText('no-xl'));
            party.forEach((counter, i) => {
                const xl = IsMegaPrimalUltraForm(counter);
                const badge = counter.projected ? 'XL (' + AuditText('projected') + ')' : 'XL';
                const percent = BossPartyPercent(counter);
                const name = RaidLeaderboardName(counter).text();
                // A rounded 95% can fall just short of the aura. Convey that distinction without relying on color.
                const damage = !counter.strong && Math.round(counter.ratio * 100) === 95
                    ? BossListText('just-under', {percent}) : percent;
                const detail = [damage, xl && badge].filter(Boolean).join(' · ');
                slots[i].toggleClass('party-mega', xl).toggleClass('party-strong', counter.strong);
                if (counter.strong && counter.cm_type) slots[i].attr('data-type', counter.cm_type);
                const link = BuildPokedexLink(counter, {
                    level:counter.level,
                    beforeOpen(event, touch) {
                        if (touch && !link.hasClass('party-selected')) {
                            inspect();
                            return false;
                        }
                        if (prefix === 'boss') SaveBossViewForBack(bossPreviewTarget);
                    },
                })
                    .attr('aria-label', detail ? name + ' · ' + detail : name).appendTo(slots[i]);
                const icon = $('<span class="pokemon-icon" aria-hidden="true"></span>').appendTo(link);
                SetPokemonIcon(icon, counter.id, counter.form);
                link.append($('<span class="party-name" aria-hidden="true"></span>').text(name));
                if (xl) {
                    const candy = $('<span class="party-xl" aria-hidden="true"></span>');
                    candy.append($('<img alt="" src="imgs/rare-candy-xl.svg">').one('error', function() {
                        this.replaceWith('XL');
                    }));
                    if (counter.projected) candy.append(
                        '<svg class="xl-clock" viewBox="0 0 16 16" fill="#fffaff" stroke="#32194e">' +
                        '<circle cx="8" cy="8" r="7.25" stroke-width="1.5"/>' +
                        '<path d="M8 3.6V8l3.2 1.9" fill="none" stroke-width="2" stroke-linecap="round"/>' +
                        '</svg>');
                    link.append('<span class="mega-mark" aria-hidden="true"></span>', candy);
                }
                if (percent) link.append($('<span class="strength-mark" aria-hidden="true"></span>').text(percent));
                if (counter.shadow) link.addClass('party-shadow');
                function inspect() {
                    if (link.hasClass('party-selected')) return;
                    row.find('.party-selected').removeClass('party-selected').removeAttr('aria-description title');
                    const open = RaidLeaderboardText('open-pokemon', {pokemon:name});
                    link.addClass('party-selected').attr({'aria-description':open, title:open});
                    status.text(name).append(
                        BuildPartyMove(counter.fm_id, counter.fm_type, counter.fm, counter.fm_is_elite),
                        BuildPartyMove(counter.cm_id, counter.cm_type, counter.cm, counter.cm_is_elite));
                    onResize?.();
                }
                link.on('pointerenter', event => {
                    if (event.pointerType === 'mouse' && !event.buttons) inspect();
                }).on('focus', function() {
                    if (this.matches(':focus-visible')) inspect();
                });
            });
        } finally {
            row.attr('aria-busy', 'false');
            onResize?.();
        }
    };
}

let bossPartyTimer;
function ShowBossParty(boss) {
    clearTimeout(bossPartyTimer);
    const show = PrepareRaidParty('boss', boss, FitBossPreview);
    bossPartyTimer = setTimeout(async () => {
        try {
            const search = {...GetSearchParms('Any', false), real_damage:true, mega:true};
            const counters = await GetStrongestVersus(GetEnemyParams(boss), search);
            show(counters, GetCalculationPokemon(search.unreleased), search.unreleased);
        } catch (error) {
            show(null);
            console.error(error);
        }
    }, 90);
}

function ShowBossPreview(entry, {restoreTop, hover = false} = {}) {
    HideBossListPopup();
    bossPreviewTarget = entry;
    bossPreviewHover = hover;
    entry.classList.add('boss-selected');
    entry.setAttribute('aria-controls', 'boss-preview');
    const pokemon = $(entry).data('boss');
    const {id, form, types} = pokemon;
    const name = $(entry).find('.boss-name');
    const heading = $('#boss-preview-name').text(name.children('.raid-species').text());
    if (HasReleasedBossShadow(pokemon))
        heading.append($('<img class="shadow-icon filter-shadow" src="imgs/flame.svg" width="20" height="20">')
            .attr('alt', GetTranslation('data-audit.shadow-available')));
    $('#boss-preview-form').text(name.children('.raid-form').text());
    const badges = $('#boss-preview-types').attr('aria-label', GetTranslation('terms.type')).empty();
    for (const type of types) badges.append(BuildPokemonTypeBadge(type, {iconOnly:true}));
    $('#boss-preview-close').attr('aria-label', BossListText('close'));
    const art = $('#boss-preview-art').empty();
    // Reserve the image space while the exact form loads, including on slow connections.
    if (id !== 150 || form !== 'A') art.append($(entry).find('.boss-sprite').clone());
    art.append(BuildBossPopupImage(id, form));
    $('#boss-view-dex, #boss-preview-profile').attr('href', entry.getAttribute('href'));
    $('#boss-view-counters').attr('href', entry.getAttribute('href') + '#counters');
    ShowBossParty(pokemon);
    $('#boss-preview').toggleClass('boss-preview-hover', hover).prop('hidden', false).scrollTop(0);
    FitBossPreview(restoreTop);
    if (!hover) document.getElementById('boss-preview-close').focus({preventScroll:true});
}

function DismissBossPreview() {
    if (!bossPreviewHover) bossPreviewTarget?.focus({preventScroll:true});
    HideBossListPopup();
}

function FitBossPreview(restoreTop) {
    if (!bossPreviewTarget) return;
    const preview = document.getElementById('boss-preview');
    if (bossPreviewHover) {
        // A hover must never move the grid out from under the pointer.
        const cell = bossPreviewTarget.getBoundingClientRect();
        const top = Math.max(document.querySelector('header').getBoundingClientRect().bottom,
            document.getElementById('boss-jump-bar').getBoundingClientRect().bottom);
        const above = cell.top - top - 12, below = innerHeight - cell.bottom - 12;
        const viewportWidth = document.documentElement.clientWidth;
        const right = viewportWidth - cell.right;
        const sideRoom = Math.max(cell.left, right) - 12;
        preview.style.setProperty('--boss-room', Math.max(above, below, 0) + 'px');
        preview.style.removeProperty('--boss-side-width');
        // Use the side of the boss if the moves would be clipped. Leave room for three tiles.
        const beside = sideRoom >= 280 && preview.scrollHeight > preview.clientHeight;
        if (beside) {
            preview.style.setProperty('--boss-room', Math.max(innerHeight - top - 16, 0) + 'px');
            preview.style.setProperty('--boss-side-width', sideRoom + 'px');
        }
        const {width, height} = preview.getBoundingClientRect();
        let left = cell.left + (cell.width - width) / 2;
        let y = below >= height ? cell.bottom + 4 : cell.top - height - 4;
        if (beside) {
            left = right >= cell.left ? cell.right + 4 : cell.left - width - 4;
            y = Math.max(top + 8, Math.min(cell.top + (cell.height - height) / 2, innerHeight - height - 8));
        }
        preview.style.setProperty('--boss-left', Math.max(8, Math.min(left, viewportWidth - width - 8)) + 'px');
        preview.style.setProperty('--boss-top', y + 'px');
        return;
    }
    const card = preview.getBoundingClientRect();
    document.getElementById('boss-list').style.paddingBottom = card.height + 'px';
    if (restoreTop != null) window.scrollTo({top:restoreTop, behavior:'instant'});
    UpdateBossJumpBar();
    const selected = bossPreviewTarget.getBoundingClientRect();
    const top = Math.max(document.querySelector('header').getBoundingClientRect().bottom,
        document.getElementById('boss-jump-bar').getBoundingClientRect().bottom);
    if (selected.bottom > card.top - 12)
        window.scrollBy({top:selected.bottom - card.top + 12, behavior:'instant'});
    else if (selected.top < top)
        window.scrollBy({top:selected.top - top - 6, behavior:'instant'});
}

function SaveBossViewForBack(entry) {
    if (bossPreviewTarget && !bossPreviewHover) {
        history.replaceState({...history.state, bossView:{key:entry.dataset.key, top:scrollY}}, '');
        // A smooth scroll into the Pokédex can outlast a quick Back in WebKit.
        window.scrollTo({top:0, behavior:'instant'});
    } else if (history.state?.bossView) {
        // A mouse visit should not revive a previously dismissed touch or keyboard card.
        history.replaceState({...history.state, bossView:null}, '');
    }
}

function OpenBossEntry(entry, counters = false) {
    SaveBossViewForBack(entry);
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
    bar.children('strong').text(BossTierLabel(key));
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
    menu.value = active?.dataset.category || key;
    bar.children('span').text(active?.textContent || '');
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
        || document.getElementById('boss-category-' + this.value);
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
    const {tier, category} = tab.dataset;
    if (same && (hover || !bossHoverOrigin || tier === bossHoverOrigin.tier)) return;
    const url = new URL(location.href);
    const params = url.searchParams;
    params.delete('release');
    if (tier) {
        params.set('tier', tier);
        // Returning across the egg strip should bring back the original five-star category.
        if (tier === bossHoverOrigin?.tier && bossHoverOrigin.category)
            params.set('category', bossHoverOrigin.category);
        else if (!same)
            params.delete('category');
    } else {
        params.set('category', category);
    }

    if (hover) {
        // Keep the tab strip still if a short (or empty) roster would clamp scrollY.
        const panel = document.querySelector('.boss-tier-group:not([hidden])');
        const next = tier ? document.getElementById(tab.getAttribute('aria-controls')) : panel;
        next.style.minHeight = scrollY > 0 ? Math.ceil(innerHeight - panel.getBoundingClientRect().top) + 'px' : '';
        // A single pass of the mouse can cross both rows of tabs.
        const active = panel.querySelector('.boss-category-tab[aria-selected="true"]')?.dataset.category;
        bossHoverOrigin ??= {
            tier:panel.dataset.category, category:active,
            url:location.href, state:history.state,
        };
        const nextCategory = tier ? params.get('category') || undefined : category || active;
        if (next.dataset.category === bossHoverOrigin.tier && nextCategory === bossHoverOrigin.category) {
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
    if (!same) SwitchBossTab(tab);
}

function SwitchBossTab(tab) {
    const row = tab.parentElement;
    const eggs = !!tab.dataset.tier;
    const marker = eggs ? '.boss-egg-highlight' : '.boss-category-pill';
    const current = row.querySelector('[aria-selected="true"] ' + marker);
    const animate = current && tab.animate && row.getAnimations
        && !matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)').matches;

    // A shorter roster can change scrollY. Keep the motion relative to the row.
    const positions = parts => {
        const origin = row.getBoundingClientRect();
        return parts.map(el => {
            const box = el.getBoundingClientRect();
            return {x:box.left + box.width / 2 - origin.left, y:box.top - origin.top, width:box.width};
        });
    };
    // Start at the painted positions, even if another tap interrupts a slide.
    const pieces = [...row.querySelectorAll(eggs ? '.boss-egg, .boss-egg-base' : '.boss-category-icon')];
    const from = animate && positions([current, ...pieces]);
    for (const animation of row.getAnimations?.({subtree:true}) || []) animation.cancel();
    SwitchBossRoster(animate);
    if (!from) return;

    // Let flex lay out the new name first. Only the artwork moves, never the hit targets.
    const next = tab.querySelector(marker);
    const parts = [next, ...pieces];
    const to = positions(parts);
    parts.forEach((el, i) => {
        if (!from[i].width || !to[i].width) return;
        const dx = from[i].x - to[i].x;
        const dy = from[i].y - to[i].y;
        const scale = from[i].width / to[i].width;
        if (!dx && !dy && scale === 1) return;
        const transform = `translate(${dx}px, ${dy}px) scaleX(${scale})`;
        const timing = el === next
            ? {duration:230, easing:'cubic-bezier(.3,.3,.22,1)'}
            : {duration:160, easing:'cubic-bezier(.22,.75,.25,1)'};
        // A moving egg can cross another button. Keep that button tappable.
        el.animate([{transform, pointerEvents:'none'}, {transform:'none', pointerEvents:'none'}], timing);
    });
    // Give the wider egg tabs time to slide underneath longer tier names.
    const fade = eggs ? {delay:135, duration:95} : {delay:105, duration:115};
    tab.querySelector(eggs ? '.boss-egg-label' : '.boss-category-label').animate([{opacity:0}, {opacity:1}],
        {...fade, easing:'ease-out', fill:'backwards'});
}

// Keep a visual copy of the departing grid without duplicating links or tab panels.
function BossRosterArtwork(roster) {
    const layer = document.createElement('div');
    layer.className = 'boss-roster-exit';
    layer.inert = true;
    layer.setAttribute('aria-hidden', 'true');
    const grid = roster.firstElementChild.cloneNode(true);
    for (const link of grid.querySelectorAll('.boss-entry')) {
        link.parentElement.dataset.availability = link.dataset.availability;
        link.replaceWith(...link.children);
    }
    layer.append(grid);
    return layer;
}

function SwitchBossRoster(animate) {
    const groups = document.getElementById('boss-list-groups');
    const active = () => groups.querySelector('.boss-tier-group:not([hidden]) .boss-tier-rosters:not([hidden])');
    const previous = active();
    const leaving = groups.querySelector('.boss-roster-exit');
    const bounds = animate && groups.getBoundingClientRect();
    const top = animate && previous.getBoundingClientRect().top - bounds.top;
    const appearing = previous.getAnimations?.()[0] || previous.parentElement.getAnimations?.()[0];
    const opacity = appearing ? Number(getComputedStyle(appearing.effect.target).opacity) : 1;
    // Redirect the incoming fade while it is faint. Repeated taps must not restart it at zero.
    const retain = animate && leaving && opacity < .5;
    const elapsed = retain ? appearing.currentTime : 0;
    if (!retain) leaving?.remove();
    // Keep scrollY from being clamped while we measure a much shorter list.
    if (animate) groups.style.height = bounds.height + 'px';
    appearing?.cancel();
    for (const animation of groups.getAnimations?.() || []) animation.cancel();
    SelectBossListTier();
    if (!animate) return;

    const next = active();
    const height = next.parentElement.getBoundingClientRect().height;
    groups.style.height = '';
    if (height !== bounds.height) {
        groups.animate([{height:bounds.height + 'px'}, {height:height + 'px'}],
            {duration:220, easing:'cubic-bezier(.35,0,.2,1)'});
    }
    if (!retain && opacity) {
        const layer = BossRosterArtwork(previous);
        layer.style.top = top + 'px';
        groups.append(layer);
        const fade = layer.animate([{opacity}, {opacity:0}], {duration:105, easing:'ease-in-out', fill:'forwards'});
        fade.onfinish = fade.oncancel = () => layer.remove();
    }
    // Bring the Special controls in with the grid, but keep them steady between subcategories.
    const target = next.parentElement === previous.parentElement ? next : next.parentElement;
    const fade = target.animate([{opacity:0}, {opacity:1}],
        {duration:165, delay:30, easing:'cubic-bezier(.35,0,.2,1)', fill:'backwards'});
    if (elapsed) fade.currentTime = elapsed;
}

function BindBossList() {
    BindRaidParty('boss');
    $('#boss-jump').on('change', JumpToBossSection);
    $('#boss-preview-close').on('click', DismissBossPreview);
    $('#boss-party-modes input').on('change', function() {
        const unreleased = this.id === 'boss-unreleased';
        SetIncludeUnreleased(unreleased);
        // Keep the open card, selected tier and scroll position while changing the counter pool.
        const url = new URL(location.href);
        if (unreleased) url.searchParams.set('unreleased', '');
        else url.searchParams.delete('unreleased');
        bossHoverOrigin = null;
        history.replaceState(history.state, '', url);
        ShowBossParty($(bossPreviewTarget).data('boss'));
    });
    $('#boss-preview').on('pointerenter', () => {
        clearTimeout(bossCloseTimer);
        CancelBossHover();
    }).on('pointerleave', LeaveBossPreview).on('click', '#boss-preview-profile, .boss-preview-actions a', function(event) {
        if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        OpenBossEntry(bossPreviewTarget, this.id === 'boss-view-counters');
    });
    const canHover = matchMedia('(any-hover:hover) and (any-pointer:fine)');
    let hoverTimer, lastX, lastY;
    const movedMouse = event => event.pointerType === 'mouse' && !event.buttons && canHover.matches
        && (event.clientX !== lastX || event.clientY !== lastY);
    $('#boss-tier-tabs, #boss-list-groups').on('pointermove', '[role="tab"]', function(event) {
        if (!movedMouse(event)) return;
        // WebKit can report zero movementY throughout a diagonal pointer gesture.
        const movingDown = event.originalEvent.movementY > 0 || event.clientY > lastY;
        if (this.getAttribute('aria-selected') === 'true') return;
        // Moving diagonally down to a category can cross the bottom of another egg.
        // Switch immediately across the strip, but let the pointer pass through that edge.
        const egg = this.dataset.tier && this.getBoundingClientRect();
        const crossing = egg && event.clientY > egg.top + egg.height / 2 && (movingDown || hoverTimer);
        if (!crossing) {
            ActivateBossTab(this, true);
        } else {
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
    let pressedWith;
    $('#boss-list-groups').off('.bossNames')
    // Ignore scrolling under a stationary pointer and passing quickly over a sprite.
    .on('pointermove.bossNames', '.boss-entry', function(event) {
        if (!movedMouse(event)) return;
        if (bossPreviewTarget && !bossPreviewHover) return;
        clearTimeout(bossCloseTimer);
        if (bossPreviewTarget === this) return;
        if (bossHoverCandidate?.entry === this && bossHoverCandidate.top === scrollY) return;
        CancelBossHover();
        bossHoverCandidate = {entry:this, top:scrollY};
        bossOpenTimer = setTimeout(() => {
            const {top} = bossHoverCandidate;
            bossHoverCandidate = null;
            if (top === scrollY && this.matches(':hover') && this.offsetWidth)
                ShowBossPreview(this, {hover:true});
        }, 100);
    })
    .on('pointerleave.bossNames', '.boss-entry', () => {
        CancelBossHover();
        LeaveBossPreview();
    })
    .on('pointerdown.bossNames', '.boss-entry', function(event) {
        CancelBossHover();
        // Some browsers report the compatibility click after a tap as a mouse click.
        pressedWith = event.pointerType;
    })
    .on('focusin.bossNames', '.boss-entry', function() {
        if (!HasTouchScreen() && this.matches(':focus-visible') && bossPreviewTarget !== this)
            ShowBossListPopup(this);
    })
    .on('focusout.bossNames', '.boss-entry', function() {
        if (bossListPopupTarget === this) HideBossListPopup();
    })
    .on('keydown.bossNames', '.boss-entry', function(event) {
        if (event.key !== ' ' || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        ShowBossPreview(this);
    })
    .on('click.bossNames', '.boss-entry', function(event) {
        // Keep normal link behavior for opening another tab or window.
        if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        const pointer = event.detail && (pressedWith || event.originalEvent?.pointerType);
        const touch = pointer === 'touch' || (pointer !== 'mouse' && (HasTouchScreen() || !canHover.matches));
        if (touch && (bossPreviewTarget !== this || bossPreviewHover)) {
            ShowBossPreview(this);
            return;
        }
        OpenBossEntry(this);
    });
    $(document).off('.bossNames')
    // WebKit can repeat a stationary pointer position after scrolling or going Back.
    // Remember it across pages, after the tab and sprite handlers have run.
    .on('pointermove.bossNames', event => {
        if (event.pointerType !== 'mouse') return;
        lastX = event.clientX;
        lastY = event.clientY;
    })
    .on('click.bossNames', event => {
        if (!$(event.target).closest('.boss-entry, #boss-preview').length) HideBossListPopup();
    })
    .on('keydown.bossNames', event => {
        if (event.key === 'Escape') DismissBossPreview();
    });
    $(window).off('.bossNames').on('scroll.bossNames resize.bossNames', event => {
        if (bossPreviewHover) HideBossListPopup();
        else if (event.type === 'resize' && bossPreviewTarget) FitBossPreview();
        UpdateBossJumpBar();
        if (bossListPopupTarget?.matches(':focus-visible, :hover')) PositionBossListPopup();
        else if (bossListPopupTarget) HideBossListPopup();
    });
}

function LoadBossListAndUpdateURL() {
    UpdateURL('?bosses' + (GetIncludeUnreleased() ? '&unreleased' : ''));
    return LoadBossList();
}

async function LoadBossList() {
    if (!await LoadPage('boss-list')) return;
    const unreleased = new URLSearchParams(location.search).has('unreleased');
    if (GetIncludeUnreleased() !== unreleased) SetIncludeUnreleased(unreleased);
    document.title = BossListText('meta-title');
    $('meta[name=description]').attr('content', BossListText('description'));
    RenderBossList();
    const saved = history.state?.bossView;
    if (saved) {
        const tier = document.querySelector('.boss-tier-group:not([hidden])');
        const entry = [...tier.querySelectorAll('.boss-tier-rosters:not([hidden]) .boss-entry')]
            .find(el => el.dataset.key === saved.key);
        if (!entry) return;
        // Browsers can restore the previous scroll offset after popstate handlers run.
        // Fit the card once that step is over and the correct roster is laid out.
        const request = pageRequest;
        await new Promise(requestAnimationFrame);
        if (request !== pageRequest || !entry.offsetWidth || bossPreviewTarget) return;
        ShowBossPreview(entry, {restoreTop:saved.top});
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
    // Changing eggs mid-slide must not leave an animation running in a hidden row.
    if (active.getAttribute('aria-selected') === 'false') {
        const row = document.querySelector('.boss-tier-group:not([hidden]) .boss-categories');
        for (const animation of row?.getAnimations?.({subtree:true}) || []) animation.cancel();
    }
    SelectBossTab(tabs, active);
    const tier = document.getElementById(active.getAttribute('aria-controls'));
    const categories = [...tier.querySelectorAll('.boss-category-tab')];
    SelectBossTab(categories, categories.find(tab => tab.dataset.category === params.get('category')) || categories[0]);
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
            $('<span class="boss-egg-base" aria-hidden="true"></span>'),
            $('<span class="boss-egg-highlight" aria-hidden="true"></span>'),
            $('<img class="boss-egg" width="28" height="28" alt="">').attr('src', 'imgs/raids/' + tier.egg),
            $('<span class="boss-egg-label" aria-hidden="true"></span>').text(BossTierLabel(tier.key))));
        const section = $('<section class="boss-tier-group" role="tabpanel"></section>').attr({
            id: panelID, 'data-hp': tier.hp, 'data-category': tier.key, 'aria-labelledby': tabID,
        });
        if (tier.categories) {
            const categories = $('<div class="boss-categories" role="tablist"></div>')
                .attr('aria-label', tierName).appendTo(section);
            for (const group of tierGroups) {
                const categoryID = 'boss-category-' + group.key;
                const rosterID = 'boss-roster-' + group.key;
                const label = BossListText(group.key);
                const tab = $('<button type="button" class="boss-category-tab" role="tab"></button>').attr({
                    id: categoryID, 'data-category': group.key,
                    'aria-controls': rosterID, 'aria-label': label,
                }).append(
                    $('<span class="boss-category-pill" aria-hidden="true"></span>'),
                    $('<span class="boss-category-icon" aria-hidden="true"></span>').attr('data-short', label.slice(0, 2)),
                    $('<span class="boss-category-label" aria-hidden="true"></span>').text(label));
                LoadBossCategoryIcon(tab, group.key);
                categories.append(tab);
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
    const bosses = group.released.concat(group.unreleased);
    if (!bosses.length) {
        return panel.attr('tabindex', 0).append($('<p class="boss-list-note"></p>').text(BossListText(emptyMessage)));
    }
    // Raid debut can differ from a form's availability as an attacker.
    const unreleased = new Set(group.unreleased);
    const roster = $('<ul class="boss-roster"></ul>');
    bosses.sort((a, b) => a.id - b.id
        || GetPokemonForms(a.id).indexOf(a.form) - GetPokemonForms(b.id).indexOf(b.form));
    for (const pokemon of bosses) {
        const availability = unreleased.has(pokemon) ? 'unreleased' : 'released';
        const name = BossListPokemonName(pokemon).attr('aria-hidden', 'true');
        const status = availability === 'unreleased' ? BossListText('unreleased') : '';
        const link = $('<a class="boss-entry"></a>').attr({
            href: PokedexHref(pokemon),
            'aria-keyshortcuts': 'Space',
            'data-key': PokemonDataKey(pokemon), 'data-id': pokemon.id, 'data-form': pokemon.form,
            'data-availability': availability,
            'aria-label': status ? name.text() + ', ' + status : name.text(),
        });
        const sprite = $('<span class="pokemon-icon boss-sprite" aria-hidden="true"></span>');
        SetPokemonIcon(sprite, pokemon.id, pokemon.form);
        link.data('boss', pokemon).append($('<span class="boss-art"></span>').append(sprite), name);
        roster.append($('<li></li>').append(link));
    }
    return panel.append(roster);
}
