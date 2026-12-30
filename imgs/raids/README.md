# Raid graphics

The table below lists the unmodified Pokémon GO assets from
[PokeMiners/pogo_assets](https://github.com/PokeMiners/pogo_assets/tree/db10df75d6f6f92018d9786af0aecc238fecc4ef/Images/Raids),
pinned to commit `db10df75d6f6f92018d9786af0aecc238fecc4ef`. Additional Super Mega
and Shadow graphics come from the linked Serebii and GO Hub raid guides below.
Artwork belongs to its respective Pokémon GO rights holders. The tier headers
use the Super Mega, Legendary Mega, Legendary, and Mega eggs.

The Legendary Mega tab uses `legendary-mega-egg.png`, a direct recolor of
`super-legendary-mega-egg.png`. It keeps the front-facing sprite's 128 × 128
pixel grid and alpha channel. Every visible pixel uses an RGB color sampled
from `dark-mega-egg.png`. Both source sprites remain unchanged.

| Local file | Original file under `Images/Raids/` |
|---|---|
| `normal-egg.png` | `raid_egg_0_icon.png` |
| `rare-egg.png` | `raid_egg_1_icon.png` |
| `legendary-egg.png` | `raid_egg_2_icon.png` |
| `mega-egg.png` | `raid_egg_3_icon.png` |
| `dark-mega-egg.png` | `raid_egg_4_icon.png` |
| `blue-egg.png` | `raid_egg_5_icon.png` |
| `red-egg.png` | `raid_egg_extended_icon.png` |
| `primal-egg.png` | `raid_egg_primal_icon.png` |
| `ultra-wormhole.png` | `raid_ultra_icon.png` |

The PokeMiners subset contains eight distinct egg designs; it is not an
exhaustive list of raid egg artwork available elsewhere.
The `ic_raid_egg_*` aliases duplicate the normal/rare/legendary PNGs; notification
assets are smaller versions of the same designs. The legacy `dark-mega-egg.png`
filename is the Legendary Mega egg; `blue-egg.png` is the event/four-star egg,
and `red-egg.png` is the Elite egg. Emblems are omitted.

Additional assets were downloaded unchanged on November 1, 2026:

| Local file | Source |
|---|---|
| `super-mega-egg.png` | [Serebii](https://serebii.net/pokemongo/items/supermegaegg.png) |
| `super-legendary-mega-egg.png` | [Serebii](https://serebii.net/pokemongo/items/supermegalegendegg.png) |
| `shadow-normal-egg.webp` | [GO Hub](https://pokemongohub.net/wp-content/uploads/2023/07/Egg_Raid_Normal_shadow.webp) |
| `shadow-rare-egg.webp` | [GO Hub](https://pokemongohub.net/wp-content/uploads/2023/07/Egg_Raid_Rare_shadow.webp) |
| `shadow-legendary-egg.webp` | [GO Hub](https://pokemongohub.net/wp-content/uploads/2023/07/Egg_Raid_Legendary_shadow.webp) |

Category labels are cross-checked against [Serebii's raid guide](https://serebii.net/pokemongo/raidbattles.shtml)
and [GO Hub's raid guide](https://pokemongohub.net/post/guide/go-hub-guide-to-raid-battles/).
Shadow options show the standard Normal, Rare and Legendary eggs with their
purple Shadow aura. They do not imply that Shadow Mega raids are available.

## Category icons

The Special tab uses these images as silhouettes in both themes. The Legendary
and Mythical images are GO interface graphics. Articuno and Walking Wake are
representative Pokémon chosen for PalkiaDex. The Ultra Beasts tab keeps the
full-color `ultra-wormhole.png` listed above.

| Category | Artwork |
|---|---|
| Legendary | [GO Legendary icon](https://github.com/PokeMiners/pogo_assets/blob/db10df75d6f6f92018d9786af0aecc238fecc4ef/Images/Pokestops%20and%20Gyms/ic_Legendary_small.png) |
| Sub-Legendary | [Articuno](https://github.com/PokeMiners/pogo_assets/blob/db10df75d6f6f92018d9786af0aecc238fecc4ef/Images/Pokemon%20-%20256x256/Addressable%20Assets/pm144.icon.png) |
| Mythical | [GO Mythical filter](https://github.com/PokeMiners/pogo_assets/blob/db10df75d6f6f92018d9786af0aecc238fecc4ef/Images/Filters/ic_mythical.png) |
| Paradox | [Walking Wake from the PokéAPI HOME collection](https://github.com/PokeAPI/sprites/blob/d7b009d97244ac1454f6ef44ed808ad5b9f8edab/sprites/pokemon/other/home/1009.png) |

The browser loads the silhouettes from pinned revisions on GitHub with
jsDelivr as a fallback. If both hosts fail, the inactive tab shows the
first two letters of the localized name. Selecting it still shows the full name.
