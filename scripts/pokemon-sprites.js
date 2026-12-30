// Presentation only. Keys use the site's numeric species ID and untranslated GO
// form, including its Mega X and Primal convention. Values are PokéAPI filenames.
// Shared fronts: the two tea stamps are underneath, and Apex uses the species
// animation with its own form label. Never guess a base form for a new variant.
const BW_FORMS = {
    3: {Mega: '10033'},
    6: {Mega: '10034', MegaY: '10035'},
    9: {Mega: '10036'},
    15: {Mega: '10090'},
    18: {Mega: '10073'},
    19: {Alola: '10091'},
    20: {Alola: '10092'},
    25: {Doctor: '10083', Pop_star: '10082', Rock_star: '10080', Vs_2019: '10084'},
    26: {Alola: '10100', Mega: '10304', MegaY: '10305'},
    27: {Alola: '10101'},
    28: {Alola: '10102'},
    36: {Mega: '10278'},
    37: {Alola: '10103'},
    38: {Alola: '10104'},
    50: {Alola: '10105'},
    51: {Alola: '10106'},
    52: {Alola: '10107', Galarian: '10161'},
    53: {Alola: '10108'},
    58: {Hisuian: '10229'},
    59: {Hisuian: '10230'},
    65: {Mega: '10037'},
    71: {Mega: '10279'},
    74: {Alola: '10109'},
    75: {Alola: '10110'},
    76: {Alola: '10111'},
    77: {Galarian: '10162'},
    78: {Galarian: '10163'},
    79: {Galarian: '10164'},
    80: {Galarian: '10165', Mega: '10071'},
    83: {Galarian: '10166'},
    88: {Alola: '10112'},
    89: {Alola: '10113'},
    94: {Mega: '10038'},
    100: {Hisuian: '10231'},
    101: {Hisuian: '10232'},
    103: {Alola: '10114'},
    105: {Alola: '10115'},
    110: {Galarian: '10167'},
    115: {Mega: '10039'},
    121: {Mega: '10280'},
    122: {Galarian: '10168'},
    127: {Mega: '10040'},
    128: {Paldea_combat: '10250', Paldea_aqua: '10252', Paldea_blaze: '10251'},
    130: {Mega: '10041'},
    142: {Mega: '10042'},
    144: {Galarian: '10169'},
    145: {Galarian: '10170'},
    146: {Galarian: '10171'},
    149: {Mega: '10281'},
    150: {Mega: '10043', MegaY: '10044'},
    154: {Mega: '10282'},
    157: {Hisuian: '10233'},
    160: {Mega: '10283'},
    181: {Mega: '10045'},
    194: {Paldea: '10253'},
    199: {Galarian: '10172'},
    201: {A: '201-a', B: '201-b', C: '201-c', D: '201-d', E: '201-e', F: '201-f', G: '201-g', H: '201-h',
        I: '201-i', J: '201-j', K: '201-k', L: '201-l', M: '201-m', N: '201-n', O: '201-o', P: '201-p',
        Q: '201-q', R: '201-r', S: '201-s', T: '201-t', U: '201-u', V: '201-v', W: '201-w', X: '201-x',
        Y: '201-y', Z: '201-z', Exclamation_point: '201-exclamation', Question_mark: '201-question'},
    208: {Mega: '10072'},
    211: {Hisuian: '10234'},
    212: {Mega: '10046'},
    214: {Mega: '10047'},
    215: {Hisuian: '10235'},
    222: {Galarian: '10173'},
    227: {Mega: '10284'},
    229: {Mega: '10048'},
    248: {Mega: '10049'},
    249: {S: '249'},
    250: {S: '250'},
    254: {Mega: '10065'},
    257: {Mega: '10050'},
    260: {Mega: '10064'},
    263: {Galarian: '10174'},
    264: {Galarian: '10175'},
    282: {Mega: '10051'},
    302: {Mega: '10066'},
    303: {Mega: '10052'},
    306: {Mega: '10053'},
    308: {Mega: '10054'},
    310: {Mega: '10055'},
    319: {Mega: '10070'},
    323: {Mega: '10087'},
    334: {Mega: '10067'},
    351: {Sunny: '10013', Rainy: '10014', Snowy: '10015'},
    354: {Mega: '10056'},
    358: {Mega: '10306'},
    359: {Mega: '10057', MegaZ: '10307'},
    362: {Mega: '10074'},
    373: {Mega: '10089'},
    376: {Mega: '10076'},
    380: {Mega: '10062'},
    381: {Mega: '10063'},
    382: {Mega: '10077'},
    383: {Mega: '10078'},
    384: {Mega: '10079'},
    386: {Attack: '10001', Defense: '10002', Speed: '10003'},
    398: {Mega: '10308'},
    412: {Plant: '412-plant', Sandy: '412-sandy', Trash: '412-trash'},
    413: {Plant: '413', Sandy: '10004', Trash: '10005'},
    421: {Overcast: '421-overcast', Sunny: '421-sunshine'},
    422: {West_sea: '422-west', East_sea: '422-east'},
    423: {West_sea: '423-west', East_sea: '423-east'},
    428: {Mega: '10088'},
    445: {Mega: '10058', MegaZ: '10309'},
    448: {Mega: '10059', MegaZ: '10310'},
    460: {Mega: '10060'},
    475: {Mega: '10068'},
    478: {Mega: '10285'},
    479: {Heat: '10008', Wash: '10009', Frost: '10010', Fan: '10011', Mow: '10012'},
    483: {Origin: '10245'},
    484: {Origin: '10246'},
    485: {Mega: '10311'},
    487: {Altered: '487', Origin: '10007'},
    491: {Mega: '10312'},
    492: {Land: '492', Sky: '10006'},
    493: {Normal: '493-normal', Fire: '493-fire', Water: '493-water', Grass: '493-grass',
        Electric: '493-electric', Ice: '493-ice', Fighting: '493-fighting', Poison: '493-poison',
        Ground: '493-ground', Flying: '493-flying', Psychic: '493-psychic', Bug: '493-bug', Rock: '493-rock',
        Ghost: '493-ghost', Dragon: '493-dragon', Dark: '493-dark', Steel: '493-steel', Fairy: '493-fairy'},
    500: {Mega: '10286'},
    503: {Hisuian: '10236'},
    530: {Mega: '10287'},
    531: {Mega: '10069'},
    545: {Mega: '10288'},
    549: {Hisuian: '10237'},
    550: {Red_striped: '550', Blue_striped: '10016', White_striped: '10247'},
    554: {Galarian: '10176'},
    555: {Standard: '555', Zen: '10017', Galarian_standard: '10177', Galarian_zen: '10178'},
    560: {Mega: '10289'},
    562: {Galarian: '10179'},
    570: {Hisuian: '10238'},
    571: {Hisuian: '10239'},
    585: {Spring: '585-spring', Summer: '585-summer', Autumn: '585-autumn', Winter: '585-winter'},
    586: {Spring: '586-spring', Summer: '586-summer', Autumn: '586-autumn', Winter: '586-winter'},
    592: {Female: '592-female'},
    593: {Female: '593-female'},
    604: {Mega: '10290'},
    609: {Mega: '10291'},
    618: {Galarian: '10180'},
    623: {Mega: '10313'},
    628: {Hisuian: '10240'},
    641: {Incarnate: '641', Therian: '10019'},
    642: {Incarnate: '642', Therian: '10020'},
    645: {Incarnate: '645', Therian: '10021'},
    646: {White: '10023', Black: '10022'},
    647: {Ordinary: '647', Resolute: '10024'},
    648: {Aria: '648', Pirouette: '10018'},
    649: {Shock: '649-shock', Burn: '649-burn', Chill: '649-chill', Douse: '649-douse'},
    652: {Mega: '10292'},
    655: {Mega: '10293'},
    658: {Mega: '10294'},
    666: {Meadow: '666', Archipelago: '666-archipelago', Continental: '666-continental', Elegant: '666-elegant',
        Fancy: '666-fancy', Garden: '666-garden', High_plains: '666-high-plains', Icy_snow: '666-icy-snow',
        Jungle: '666-jungle', Marine: '666-marine', Modern: '666-modern', Monsoon: '666-monsoon',
        Ocean: '666-ocean', Poke_ball: '666-poke-ball', Polar: '666-polar', River: '666-river',
        Sandstorm: '666-sandstorm', Savanna: '666-savanna', Sun: '666-sun', Tundra: '666-tundra'},
    668: {Female: '668-female', Mega: '10295'},
    669: {Red: '669', Yellow: '669-yellow', Orange: '669-orange', Blue: '669-blue', White: '669-white'},
    670: {Red: '670', Yellow: '670-yellow', Orange: '670-orange', Blue: '670-blue', White: '670-white',
        Mega: '10296'},
    671: {Red: '671', Yellow: '671-yellow', Orange: '671-orange', Blue: '671-blue', White: '671-white'},
    676: {Natural: '676', Heart: '676-heart', Star: '676-star', Diamond: '676-diamond',
        Debutante: '676-debutante', Matron: '676-matron', Dandy: '676-dandy', La_reine: '676-la-reine',
        Kabuki: '676-kabuki', Pharaoh: '676-pharaoh'},
    678: {Female: '10025', Mega: '10314'},
    681: {Blade: '10026'},
    687: {Mega: '10297'},
    689: {Mega: '10298'},
    691: {Mega: '10299'},
    701: {Mega: '10300'},
    705: {Hisuian: '10241'},
    706: {Hisuian: '10242'},
    710: {Average: '710', Small: '10027', Large: '10028', Super: '10029'},
    711: {Average: '711', Small: '10030', Large: '10031', Super: '10032'},
    713: {Hisuian: '10243'},
    716: {Normal: '716-active'},
    718: {Fifty_percent: '718', Ten_percent: '10181', Complete: '10120', Mega: '10301'},
    719: {Mega: '10075'},
    720: {Confined: '720', Unbound: '10086'},
    724: {Hisuian: '10244'},
    740: {Mega: '10315'},
    741: {Baile: '741', Pompom: '10123', Pau: '10124', Sensu: '10125'},
    745: {Midday: '745', Midnight: '10126', Dusk: '10152'},
    746: {Solo: '746', School: '10127'},
    768: {Mega: '10316'},
    773: {Fire: '773-fire', Water: '773-water', Grass: '773-grass', Electric: '773-electric', Ice: '773-ice',
        Fighting: '773-fighting', Poison: '773-poison', Ground: '773-ground', Flying: '773-flying',
        Psychic: '773-psychic', Bug: '773-bug', Rock: '773-rock', Ghost: '773-ghost', Dragon: '773-dragon',
        Dark: '773-dark', Steel: '773-steel', Fairy: '773-fairy'},
    774: {Meteor: '774', Red: '10136', Orange: '10137', Yellow: '10138', Green: '10139', Blue: '10140',
        Indigo: '10141', Violet: '10142'},
    778: {Disguised: '778', Busted: '10143'},
    780: {Mega: '10302'},
    800: {Dawn_wings: '10156', Dusk_mane: '10155', Ultra: '10157'},
    801: {Mega: '10317'},
    807: {Mega: '10319'},
    845: {Gulping: '10182', Gorging: '10183'},
    849: {Amped: '849', Low_key: '10184'},
    854: {Phony: '854', Antique: '854-antique'},
    855: {Phony: '855', Antique: '855-antique'},
    870: {Mega: '10303'},
    875: {Ice: '875', Noice: '10185'},
    876: {Male: '876', Female: '10186'},
    877: {Full_belly: '877', Hangry: '10187'},
    888: {Hero: '888', Crowned_sword: '10188'},
    889: {Hero: '889', Crowned_shield: '10189'},
    890: {Eternamax: '10190'},
    892: {Single_strike: '892', Rapid_strike: '10191'},
    898: {Ice_rider: '10193', Shadow_rider: '10194'},
    902: {Female: '10248'},
    905: {Incarnate: '905', Therian: '10249'},
    916: {Female: '10254'},
    925: {Family_of_four: '925', Family_of_three: '10257'},
    931: {Green: '931', Blue: '10260', Yellow: '10261', White: '10262'},
    952: {Mega: '10320'},
    964: {Zero: '964', Hero: '10256'},
    970: {Mega: '10321'},
    978: {Curly: '978', Droopy: '10258', Stretchy: '10259', Mega: '10322'},
    982: {Two: '982', Three: '10255'},
    998: {Mega: '10325'},
    999: {Normal: '10263'}, // GO uses Roaming Form Gimmighoul
    1012: {Counterfeit: '1012', Artisan: '1012'},
    1013: {Unremarkable: '1013', Masterpiece: '1013'},
};

const BW_REVISION = 'd7b009d97244ac1454f6ef44ed808ad5b9f8edab';
const BW_DEFAULT_STILLS = new Set(['201-a', '412-plant', '421-overcast', '422-west',
    '423-west', '493-normal', '585-spring', '586-spring']);
// These shiny GIFs show the regular colors. The corresponding PNGs have
// the correct shiny palettes. Recheck them when upgrading the collection.
const BW_SHINY_STILLS = new Set(['675', '679', '687', '10013', '10014', '10015']);
const spriteMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
spriteMotion?.addEventListener('change', () => $('.pokemon-sprite').trigger('spriteMotionChange'));

// Use the battle form's own types. Reserve the icon space across both hosts.
function BuildPokemonTypeBadge(type, {iconOnly = false} = {}) {
    const name = TranslatedTypeName(type);
    const badge = $('<span class="pokemon-type">').attr('data-type', type);
    if (iconOnly) badge.attr({role:'img', 'aria-label':name, title:name});
    else badge.text(name);

    const file = 'Images/Types/POKEMON_TYPE_' + type.toUpperCase() + '.png';
    const revision = 'db10df75d6f6f92018d9786af0aecc238fecc4ef';
    const image = new Image();
    image.alt = '';
    image.referrerPolicy = 'no-referrer';
    image.onerror = () => {
        // Keep a type-colored marker and the localized name if both hosts fail.
        image.onerror = () => image.remove();
        image.src = 'https://cdn.jsdelivr.net/gh/PokeMiners/pogo_assets@' + revision + '/' + file;
    };
    image.src = 'https://raw.githubusercontent.com/PokeMiners/pogo_assets/' + revision + '/' + file;
    return badge.prepend($('<i aria-hidden="true">').append(image));
}

function PokemonSpriteKey(id, form) {
    const forms = BW_FORMS[id];
    if (forms && Object.hasOwn(forms, form)) return forms[form];
    return form === 'Normal' ? String(id) : null;
}

function GetPokemonSpriteSources(id, form = 'Normal', shiny = false, still = spriteMotion?.matches) {
    const key = PokemonSpriteKey(id, form);
    const sources = [];
    function addPixelArt(filename) {
        const path = '/sprites/pokemon/versions/generation-v/black-white/' + filename;
        sources.push('https://raw.githubusercontent.com/PokeAPI/sprites/' + BW_REVISION + path,
            'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@' + BW_REVISION + path);
    }
    if (key) {
        const color = shiny ? 'shiny/' : '';
        if (!still && !(shiny && BW_SHINY_STILLS.has(key)))
            addPixelArt('animated/' + color + key + '.gif');
        addPixelArt(color + (BW_DEFAULT_STILLS.has(key) ? id : key) + '.png');
    }
    const name = GetPokemonImgSrcName(id, form);
    if (name === 'chandelure-mega' && !shiny) sources.push('imgs/pokemon/chandelure-mega.png');
    const go = (shiny ? SHINY_POGO_PNGS_PATH : POGO_PNGS_PATH) + name + '.png';
    sources.push(JB_URL + go, CDN_URL + go);
    const costume = COSTUME_ICONS[id + '/' + form];
    if (costume) sources.push(...CostumeIconSources(costume, shiny));
    return sources;
}

// Each selection gets a fresh image. Removing it also detaches its callbacks,
// so a late response cannot change the next form or shiny selection.
function BuildPokemonSprite(id, form, shiny, alt, loaded, unavailable) {
    let sources = GetPokemonSpriteSources(id, form, shiny);
    const image = $('<img class="pokemon-sprite" hidden>').attr({alt, referrerpolicy: 'no-referrer'});
    let index = 0;
    function next() {
        const url = sources[index++];
        if (!url) {
            image.remove();
            unavailable();
            return;
        }
        image.toggleClass('pixel-art', url.includes('/black-white/') || url.includes('/pokemon-sprite/sprites/'))
            .attr('src', url);
    }
    image.on('spriteMotionChange', () => {
        const updated = GetPokemonSpriteSources(id, form, shiny);
        if (updated[0] === sources[0]) return;
        sources = updated;
        index = 0;
        image.prop('hidden', true);
        next();
    }).on('error', next).on('load', () => {
        image.prop('hidden', false);
        loaded();
    });
    next();
    return image;
}

function BuildPokemonSpriteButton(id, form, label, selected) {
    const button = $('<button type="button" class="img-container"></button>')
        .toggleClass('container-selected', selected)
        .attr('aria-label', FormatTranslation('terms.shiny-sprite', {pokemon:label}, 'Shiny colors for {pokemon}'));
    let shiny = false;
    function show(nextShiny) {
        shiny = nextShiny;
        button.empty().attr('aria-pressed', String(shiny));
        const loading = $('<img class="loading" src="imgs/loading.gif" alt="">');
        const image = BuildPokemonSprite(id, form, shiny, label, () => {
            loading.remove();
            if (shiny && !button.children('.shiny-marker').length)
                button.append('<img class="shiny-marker" src="imgs/shiny.png" alt="">');
        }, () => {
            if (shiny) show(false);
            else button.text(label).prop('disabled', true);
        });
        button.append(loading, image.addClass('pokemon-img'));
    }
    button.on('click', () => show(!shiny));
    show(false);
    return button;
}

// The 68px menu canvases have transparent margins. Align the visible art
// inside the same 40×30 slot as the sheet, before any grid scaling.
const COSTUME_ICONS = {
    '25/Flying_01': {file:'Pikachu-GO-Flying', size:68, x:-15, y:-34},
    '25/Horizons': {file:'Pikachu-GO-Captain', size:68, x:-15, y:-40},
    '150/A': {file:'Mewtwo-GO-Armor', size:46, x:-5, y:-15},
};
const costumeIconLoads = new Map();

function CostumeIconSources(icon, shiny = false) {
    const path = 'koenigderluegner/pokemon-sprites';
    const file = '/apps/pokemon-sprite/sprites/' + icon.file + (shiny ? '-%E2%98%85' : '') + '.png';
    const revision = '9fdd7c616bf0e76ef39c946c005a5e43e9a4dd2e';
    // The CDN serves all three icons at the short revision, including Captain Pikachu.
    return ['https://raw.githubusercontent.com/' + path + '/' + revision + file,
        'https://cdn.jsdelivr.net/gh/' + path + '@' + revision.slice(0, 12) + file];
}

let pokemonIconSheet;
function LoadPokemonIconSheet(priority = 'auto') {
    if (pokemonIconSheet) return;
    const sheet = pokemonIconSheet = new Image();
    sheet.fetchPriority = priority;
    sheet.onerror = () => {
        sheet.onerror = () => document.documentElement.classList.add('icon-sheet-unavailable');
        sheet.src = JB_URL + 'graphics/pokemonicons-sheet.png';
        document.documentElement.style.setProperty('--pokemon-icons', 'url(' + sheet.src + ')');
    };
    sheet.src = ICONS_URL;
}

function SetPokemonIcon(element, id, form) {
    LoadPokemonIconSheet();
    const coords = GetPokemonIconCoords(Number(id), form);
    element.css({backgroundImage:'var(--pokemon-icons, url(' + ICONS_URL + '))',
        backgroundPosition:coords.x + 'px ' + coords.y + 'px'});
    const icon = COSTUME_ICONS[id + '/' + form];
    if (!icon) return element;

    // Keep the labeled sheet icon until a costume image has actually loaded.
    if (!costumeIconLoads.has(icon)) {
        const image = new Image();
        const [primary, backup] = CostumeIconSources(icon);
        image.src = primary;
        costumeIconLoads.set(icon, image.decode().catch(() => {
            image.src = backup;
            return image.decode();
        }).then(() => image.src).catch(() => null));
    }
    costumeIconLoads.get(icon).then(url => {
        if (url) element.css({backgroundImage:'url(' + url + ')', backgroundRepeat:'no-repeat',
            backgroundPosition:icon.x + 'px ' + icon.y + 'px', backgroundSize:icon.size + 'px'});
    });
    return element;
}
