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
    bossListTouchTarget?.classList.remove('boss-selected');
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
    const name = GetPokemonImgSrcName(id, form);
    const sources = [
        JB_URL + GIFS_PATH + name + '.gif',
        CDN_URL + GIFS_PATH + name + '.gif',
        JB_URL + POGO_PNGS_PATH + name + '.png',
        CDN_URL + POGO_PNGS_PATH + name + '.png',
    ];
    // Use the Pokémon GO still from PokeMiners until the shared feed has this form's GIF.
    if (name === 'chandelure-mega') sources.splice(2, 0, 'imgs/pokemon/chandelure-mega.png');
    let sourceIndex = 0;
    const image = $('<img class="boss-popup-image" alt="" hidden>')
        .one('load', function() {
            this.hidden = false;
            PositionBossListPopup();
        })
        .on('error', function() {
            const next = sources[++sourceIndex];
            if (next) this.src = next;
            else $(this).remove();
        });
    return image.attr('src', sources[0]);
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

function BindBossList() {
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
        if (event.pointerType !== 'touch' && bossListPopupTarget !== this) ShowBossListPopup(this);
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
        if (HasTouchScreen() && event.originalEvent?.detail !== 0 && bossListTouchTarget !== this) {
            ShowBossListPopup(this);
            bossListTouchTarget = this;
            this.classList.add('boss-selected');
            return;
        }
        HideBossListPopup();
        LoadPokedexAndUpdateURL(GetPokeDexMon(Number(this.dataset.id), this.dataset.form));
    });
    $(document).off('.bossNames')
    .on('pointerdown.bossNames', event => {
        if (!$(event.target).closest('.boss-entry').length) HideBossListPopup();
    })
    .on('keydown.bossNames', event => {
        if (event.key === 'Escape') HideBossListPopup();
    });
    $(window).off('.bossNames').on('scroll.bossNames resize.bossNames', () => {
        if (bossListPopupTarget?.matches(':focus-visible, :hover') || bossListTouchTarget) PositionBossListPopup();
        else HideBossListPopup();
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

// The raw source permits canvas reads. The usual CDN still works as a
// background if the sheet cannot be read or a tile has no opaque pixels.
let bossIconSheet;
const bossIconCrops = new Map();

function CropBossIcon(sheet, x, y) {
    const tile = document.createElement('canvas');
    tile.width = 40;
    tile.height = 30;
    const ctx = tile.getContext('2d');
    ctx.drawImage(sheet, x, y, 40, 30, 0, 0, 40, 30);
    const pixels = ctx.getImageData(0, 0, 40, 30);
    let left = 40, top = 30, right = -1, bottom = -1;
    for (let row = 0; row < 30; row++) {
        for (let col = 0; col < 40; col++) {
            if (!pixels.data[(row * 40 + col) * 4 + 3]) continue;
            left = Math.min(left, col);
            right = Math.max(right, col);
            top = Math.min(top, row);
            bottom = row;
        }
    }
    if (right < 0) return null;
    tile.width = right - left + 1;
    tile.height = bottom - top + 1;
    ctx.putImageData(pixels, -left, -top);
    return {'--w': tile.width, '--h': tile.height, 'background-position': 'center',
        'background-image': 'url(' + tile.toDataURL() + ')'};
}

function BossListSprite({x, y}) {
    const sprite = $('<span class="pokemon-icon boss-sprite" aria-hidden="true"></span>');
    sprite.css({'background-image': 'url(' + ICONS_URL + ')',
        'background-position': x + 'px ' + y + 'px'});
    if (!bossIconSheet) {
        const image = new Image();
        image.crossOrigin = 'anonymous';
        image.src = JB_URL + 'graphics/pokemonicons-sheet.png';
        bossIconSheet = image.decode().then(() => image).catch(() => null);
    }
    bossIconSheet.then(sheet => {
        const key = x + ',' + y;
        if (sheet && !bossIconCrops.has(key)) {
            try {
                bossIconCrops.set(key, CropBossIcon(sheet, -x, -y));
            } catch {
                // Browsers can restrict canvas pixel access. Keep the original tile.
                bossIconCrops.set(key, null);
            }
        }
        const crop = bossIconCrops.get(key);
        if (crop) sprite.addClass('cropped').css(crop);
    });
    return sprite;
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
        const section = $('<div class="boss-release-roster" role="group"></div>').attr({
            'data-availability': availability,
            'aria-labelledby': labelID,
        });
        const heading = $('<div class="boss-release-heading"></div>').append(
            $('<span class="boss-release-label"></span>').attr('id', labelID).text(groupLabel),
            $('<span></span>').text(pokemonList.length.toLocaleString(currentLocale)));
        const roster = $('<ul class="boss-roster"></ul>');
        for (const pokemon of pokemonList) {
            const name = BossListPokemonName(pokemon).attr('aria-hidden', 'true');
            const link = $('<a class="boss-entry"></a>').attr({
                href: '?' + new URLSearchParams({p: pokemon.id, f: pokemon.form}),
                'data-key': PokemonDataKey(pokemon), 'data-id': pokemon.id, 'data-form': pokemon.form,
                'aria-label': name.text(),
            });
            const sprite = BossListSprite(GetPokemonIconCoords(pokemon.id, pokemon.form));
            link.append(sprite, name);
            roster.append($('<li></li>').append(link));
        }
        rosters.append(section.append(heading, roster));
    }
    return rosters;
}
