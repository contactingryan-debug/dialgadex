# PalkiaDex — MEGA project fork

Personal research fork of [DialgaDex](https://github.com/mgrann03/dialgadex),
based on upstream commit `0f958e7b09375fd58f327e42e3c41b2a7d18f27f`.

This fork preserves the native calculation engine and verifies current-only
raid-counter results against upstream. Optional future assumptions are enabled
through Unreleased and are identified in Data Audit.

**Baseline verified:** the local fork matches the official production site
exactly for all three reference bosses. See the
[validation summary](baseline-tools/validation-summary.json). The hosted copy is
[available here](https://contactingryan-debug.github.io/dialgadex/).

## GO Battle League

Open [Great League filters](https://contactingryan-debug.github.io/dialgadex/?gbl)
from the **GO Battle League** tab. The searches use English Pokémon GO terms.

- **Transfer review** opens first. Copy one numbered search at a time. You can
  start here without scanning or tagging. Progress records successful copies
  in this tab. Expand a row to select the full text manually.
- **IV scans** find possible keepers. Choose one to three scans, a top IV rank
  and level 50, 51 (Best Buddy) or both. The defaults are two scans, the top
  100 IV spreads and both caps. The review count adjusts to fit each search
  within 1,950 characters. Scans and reviews cover the same ranked stages.
- **Families** shows or hides whole evolution families without IV or CP limits.
  Search the directory by name, earlier evolution or Dex number to inspect one
  target's IV table and searches. **All targets** returns to the combined set.
  Select the name to choose a target or its sprite to open that form in the Pokédex.

The [Open Great League Overall](https://pvpoke.com/rankings/all/1500/overall/)
top 100 includes Shadows and forms in their ranked slots. Only Mega Evolutions
from the [Mega Great League Overall](https://pvpoke.com/rankings/mega/1500/overall/)
top 100 join those searches. Expand the Open ranking label to see their ranks.
The bundled roster has 68 families and 76 IV targets, including Mega Sableye
and Mega Malamar. A shared stage such as Inkay retains candidate spreads for
each ranked destination. The game groups IVs into ranges, so extra spreads
can also stay out of review.

Review searches exclude favorites, tagged Pokémon, shinies, luckies, costumes,
perfect IVs and 0/0/0. Check that every paste ends with `&!favorite` and test a
known keeper before acting. Inspect form, level, CP, moves and other uses yourself.
The app cannot see your collection or verify how your client interprets a search.

**Refresh** checks [PvPoke data](https://github.com/pvpoke/pvpoke/tree/master/src/data)
([MIT license](data/PvPoke-LICENSE.txt)) and [PvP IVs](https://pvpivs.com/).
A failed ranking update retains the last good roster and date. Unverified IV
settings pause affected reviews. The bundled roster works without reaching
those services. Raid settings and projections never change these searches.

To replace the bundled roster, run `node tools/gbl-snapshot.mjs <full-pvpoke-commit>`
from the repository root. Review paths, form rules, pinned expectations and
the reference comparison before committing. Run `python3 -B tools/update-assets.py`
after edits and the GBL checks below. Revert the feature commit to roll back
the tab and its assets together.

## Default settings

New page loads use **eDPS, L50, Super Mega L4, 6-Stack, Type Affinity on,
Off Types on, Mixed Types on, Party Power off, a 10-second relobby, and the
Best baseline**. This reference excludes Mega, Primal, and Ultra forms;
transformations can exceed 100%.
The selected controls and the internal default filters use the same preset.
The settings remain adjustable through the normal controls.

With **Unreleased on** and **Super Mega level 4**, all **Mega, Primal,
and Ultra transformations** use the selected base level +2, once: normally
L50 → L52. The rule uses form identity, including Ultra Necrozma, rather than
requiring a Super Mega raid tag. Existing native +2 boosts do not stack.
Current-only mode retains the native tier-8/9 level treatment; Data Preview
is independent of the projected level rule. Ultra Beasts, fusions, and Crowned
forms retain their normal levels. The actual CPM changes Attack, Defense,
and HP before native eDPS calculations. Boss HP/stat profiles do not change.

Type rankings and counters share the rule with default Pokédex levels.
Explicit calculator/URL levels remain the effective levels entered by the user.
Rankings show a projection note, and Data details / Copy details include the
default attacker level and its assumption. Placeholder move exclusions still
apply to Ultra Necrozma. Mega, Primal, and Ultra forms share the transformation
filter/team-size setting and are excluded from the non-Mega investment pool.

Moonblast+ uses **160 base power** and reaches **208 at Mega level 4**.
The [correction](data/audit-overrides.json) handles the old 192-power event
record. Ordinary Moonblast is unaffected. For all +moves with a unique
[reviewed base](data/plus-move-projections.json) matching the name and type,
the site holds higher feed values for review. Confirm a permanent increase
before updating that base. Lower values still pass through. Data Audit
explains each held value. Forecasts alone never override live powers.

With **Unreleased on**, the saved +move assignments are also available.
Existing definitions take priority after reviewed corrections. For missing
definitions, the forecast uses published power when available. Otherwise,
the December 30, 2026 baseline before automatic updates is approximately
`round_to_5(145.335712 − 0.102913263 × Mega base GO Attack +
14.246417317 × parent PvE seconds)`. Unknown definitions assume 100 energy and inherit
the ordinary parent move's type and timing. The native Mega level power scaling
is applied once, separately from power prediction and the level +2 projection.

**P** marks a projected move. Click it to inspect its base power and assumptions,
or choose **Projected +moves** in Data Audit and use Copy details. Assignments
are scoped to individual forms, so identical move names can have different
estimated powers. The [game move IDs](https://cdn.jsdelivr.net/npm/@na-ji/pogo-protos@2.271.0/compiled.d.ts)
and [game text](https://github.com/sora10pls/holoholo-text/tree/e5813dbbb07827b826e06425806ad04dcc30391f)
pair Mega Aerodactyl with Rock Slide+ (619) and Mega Tatsugiri with Dragon
Pulse+ (586). Both powers remain estimates. The Tatsugiri ID is shared at the
species level and does not establish eligibility for every base form.
Data Audit and Copy details show the game move ID for all 96 transformations.
The calculator keeps its own forecast IDs separate. A reserved ID alone
does not grant an attack, and forecasts
do not make placeholder learnsets eligible. Data Preview is needed only for
forms absent from the current source roster. The December 30 battle data
includes 22 current +moves. Unreleased adds the announced Weather Ball+ (125)
for Mega Froslass and 65 estimates.

Every battle data load fits the model from the reviewed
[assignment file](data/plus-move-projections.json) and any additional verified
powers in the snapshot. Each distinct +move counts once. A matching official
raid power and Game Master assignment with the same permanent power can enter
before launch. The importer saves the Mega's base Attack and the ordinary
move's PvE duration at confirmation. Event boosts, PvP powers, game IDs alone
and predictions never train the model. Withdrawn claims drop out on refresh.
A separate release check controls current rankings.

The calculator applies the fitted coefficients to the selected form’s base
Attack and parent duration. Data Audit and the move dialog show the active
sample size for estimates. Saved coefficients are a fallback for a singular
fit. The dated reference predictions stay available for backtesting.

To reproduce the baseline and test an additional pre-release observation, run
`node --test baseline-tools/{plus-projections,game-release-review}-check.mjs`.
The test compares the refit with the [October 17 model](https://github.com/contactingryan-debug/dialgadex/blob/7f8e8413837630b135cb7a937c71c7b27cb9d23a/data/plus-move-projections.json).
The 19 original powers are joined by Moonblast+ (160), Chilling Water+ (160),
Ice Beam+ (170) and Weather Ball+ (125).

The Mega Baxcalibur 3% projection is **331/221/244**. The stamina correction uses
`round((50 + 1.75 × 115) × .97) = 244`, applying the adjustment before rounding.
It is guarded to the reviewed unreleased source tuple 331/221/243; changed or
released source records are preserved.

The rankings type selector remembers the chosen Attackers/Counters mode for
the current browser tab, including detours through All types, reloads,
and returning through the main navigation. All types shows Attackers while
preserving the choice used when returning to a supported Counters view.
Direct links and Back/Forward navigation restore their specified view. The
highlighted type stays synchronized with the displayed rankings.

**Each type** supports both modes. In **Counters**, its 18 rows show the best
counter against each defending type under the current settings. With Type
Affinity on, each row uses raid bosses that have that type; with it off, each
row uses the same single-type target as the individual Counters page. Winners,
movesets, and scores follow the corresponding individual view, including ties.

## Pokémon artwork

The Pokédex, raid previews and counters use front sprites from the
[PokéAPI Black & White collection](https://github.com/PokeAPI/sprites/tree/d7b009d97244ac1454f6ef44ed808ad5b9f8edab/sprites/pokemon/versions/generation-v/black-white).
Select a Pokémon tile to open the form shown. In the Pokédex, the large
profile sprite toggles shiny colors. The tiles below the profile open nearby
species and alternate forms. Reduced motion uses stills. Search, lists and
raid grids keep compact, static icons.

Pokédex profiles pair a [Pokémon GO type icon](https://github.com/PokeMiners/pogo_assets/tree/db10df75d6f6f92018d9786af0aecc238fecc4ef/Images/Types)
with each localized type name in a tinted badge. Raid previews put just the
icons beside the boss name. In both views, the smaller “Weak to” icons
appear in a centered row directly above the six suggested attackers.
Both rows provide localized names on hover and to screen readers.
Both views use the selected form's battle types. If the images cannot load
from GitHub or jsDelivr, colored markers keep their place.

Both views reveal weaknesses and attackers together using a single ranking.
The “Weak to” row follows the first appearance of each matching charged
move type in the displayed counters, including Megas and other transformations.
It updates when you switch between Top 6 and All, change filters or show
another batch of counters.
Weaknesses without a matching counter follow in type-effectiveness order.
If the calculation fails, all weaknesses appear in type-effectiveness order.

The [form map](scripts/pokemon-sprites.js) uses the same species and form keys
as the battle data. It covers 1,388 forms with 1,381 distinct animations.
The two tea stamps are underneath the Pokémon. Artisan Poltchageist and
Masterpiece Sinistcha share their standard front views. Apex Lugia and Ho-Oh
share the regular artwork and keep their Apex labels. Flying Pikachu, Captain
Pikachu and Armored Mewtwo use their own GO stills and pixel icons.
If both GO hosts fail, the larger preview uses the matching costume icon.

For shiny Pangoro, Honedge, Malamar and the three weather forms of Castform,
the stills preserve the correct colors. Check these exceptions when updating
the sprite revision. A missing animation falls back to the corresponding pixel
still, then GO artwork. If shiny artwork fails, the toggle returns to regular
colors. The form name remains available when all images fail.

Run `npm run check:boss-list` and `FORK_URL=http://localhost:8000/ npm run check:boss-list-browser`
from `baseline-tools` to check the map, interactions and failure cases.
See [About](templates/about.html) for artist credits.

## Raid attacker leaderboard

**Raid Leaderboard** is the home page. Open it with the PalkiaDex logo, the
**Leaderboard** tab, or
[`?leaderboard`](https://contactingryan-debug.github.io/dialgadex/?leaderboard).
It defaults to released non-Mega/Primal/Ultra attackers, including Shadows,
fusions, and Crowned forms, against released tier 4+ bosses using native eDPS.
Use **Attackers** and **Megas** above the rankings to switch between separate
leaderboards. **Attacker** shows only non-Mega forms; **Mega** shows only Mega,
Primal, and Ultra transformations. The benchmark remains the best non-Mega
attacker per boss. Both leaderboards scale their leading weighted total to 100.
Raw weighted points remain in expanded details. Matchup percentages may exceed 100. The Mega view
is recorded in `?leaderboard&megas` and remembered for navigation in the tab.
The current level, team size, Party Power, and relobby settings apply; eDPS
remains the scoring metric.

**Best Against** shows every scoring boss on both leaderboards and individual
Pokédex pages. Bosses are grouped by moveset, then by displayed point value,
highest first. Each group explains the award above its point value.
For example, a 2-point win against one of four Deoxys forms contributes
0.5 points. Select a move to inspect it. On a leaderboard, the attacker's
name expands the row. Its sprite opens the Pokédex whether the row is open
or closed. Each boss tile opens that boss's Pokédex entry. From an
attacker's Pokédex page, the boss tile goes straight to the raid counters.

The funnel in the leaderboard header contains the Species Filters: Unreleased,
Shadow, and Legendary. Shadow is shown in the Attacker view. Legendary also
includes Mythical Pokémon and Ultra Beasts, as in Type Rankings.
The Mega funnel also contains **Super Max**, on by default. With Unreleased
off, it restricts the competing pool to released forms with Super Max unlocked
and a known, non-projected XL boost profile. Each boss then awards its best eligible XL
option within that pool, and that pool's leader scores 100. Toggling Super Max
reuses the native battle matrix; it does not change the non-Mega benchmark.
With Unreleased on, every transformation is assumed Super Max, so the filter
does not change results. Its selection is remembered for the tab and encoded
as `super-max` in Mega URLs, or `no-super-max` when explicitly disabled.

Both views show tiers S through D by default. The arrow at the bottom shows
or hides tier F when available. All tiers use native mini sprites and tier colors.
Jenks natural breaks assign tiers from Raid Score
within the selected view. Species display filters keep those tier assignments.
Each consecutive tier forms an uninterrupted color band with one letter,
centered in its visible portion as you scroll or expand an entry. Form labels
omit Form/Forme and repeated species names. A relevant fixed Hidden Power type
appears as a compact parenthesized type; unused Hidden Power labels stay hidden.
Mega leaderboard names omit the redundant Mega label, retaining X/Y/Z, Primal,
Ultra, and any relevant Hidden Power type. Leaderboard rows have no dividers.
Both views show Score as the only numeric result column and always rank by it.
S/A/B/C entries use larger sprites and a little more row space; D/F entries
remain compact. This emphasis follows the relative Jenks tiers, rather than
defining a fixed performance or investment threshold.
Calculation notes appear below the list. The species funnel opens and closes
on hover, matching Type Rankings, and retains touch and keyboard controls.
**Raid Bosses** opens Super Mega raids at `?bosses`. Select an egg for Super
Mega, Legendary Mega, Special (five-star) or Mega raids. The selected egg shows
the tier name beside it, and its background color extends across the roster.
Each tier and five-star category can be bookmarked, for example at
`?bosses&tier=five-star&category=mythical`.
Special follows [Serebii’s Pokémon categories](https://www.serebii.net/pokemon/specialpokemon.shtml).
The icons represent Legendary, Sub-Legendary, Mythical and Ultra Beasts.
The selected icon and name share a rounded highlight on the roster background.
The other categories show just their icons. The raised tab slides between
eggs, and the rounded highlight slides between Special categories. The
bosses crossfade as the card adjusts to the new roster's height. Only the
new bosses respond to taps or keyboard focus during the transition.
Reduced motion and forced colors switch both the tabs and roster instantly.
The Walking Wake tab appears when at least one Paradox form qualifies for
the roster. An old link to an empty Paradox category opens Legendary.
Koraidon and Miraidon appear once
under Legendary. See the [icon sources](imgs/raids/README.md#category-icons).
[Type: Null](https://www.pokemongo.com/news/type-null-and-silvally) is the announced five-star boss. All 18 Silvally forms are excluded from current and projected boss pools.

Each roster shows released and unreleased bosses together. Forms that have
yet to debut in raids appear at 60% opacity, like the neighboring Pokémon in
the Pokédex carousel. The preview places the form label above the species
name. English labels omit “Forme” in names like Incarnate and Therian.
Base Arceus and Genesect show just their names and type icons. Other
Arceus forms use the type name, such as Electric or Grass. Descriptive
labels like Shock Drive and Hero of Many Battles stay intact.
Mega and Primal stay in the name, as in Mega Latios and Primal Groudon.
A purple flame between the boss name
and its type icons means that exact form has been released as a Shadow
attacker. Preview settings and temporary Pokédex edits leave this marker
unchanged. The small flames on suggested counters identify Shadow attackers.
On desktop, hover over an egg or category to switch views.
Each grid follows National Pokédex order with forms together. All rosters use
the same sprite sizes at a given screen width, with four columns on phones
and six on wider screens. On phones, a picker appears as you scroll.
Hover over a boss to see its form, battle types, weaknesses, suggested counters and catch
XL booster. Move into the preview to inspect a party member, open the
Pokédex or choose **Movesets & filters** for the full list. Clicking the
sprite opens its Pokémon page.
With a keyboard, focus a sprite for its name, press Space to explore the
preview or Enter to follow the link. Escape closes the preview.
On touch, tap a sprite to open the preview, another to compare forms, or the
selected sprite again to open its Pokémon page. Back restores the selected
form and scroll position for a preview opened by touch or Space.
Links retain accessible names and normal new-tab behavior. The page uses the same
supported, usable boss pool as the rankings.
Dimming follows the current raid pool even when Data Preview projects a
future release. Incomplete learnsets and Max Battle-only forms remain excluded.
The roster includes both release states independently of the leaderboard's
Unreleased toggle.

The raid preview and **Top 6** on the Pokédex use the same six counters,
strongest first. Each form appears once with its best moveset. If both the
regular and Shadow builds qualify, the stronger one gets the spot.

**Lv. 4 now** reserves one spot for the best matching Candy XL booster with
Level 4 released. Without a confirmed match the team gets a sixth ordinary
or Shadow counter. **Unreleased** adds future counters and assumes every
Mega can reach Level 4. The raid preview and Pokédex share that setting.
Open `?bosses&unreleased` to start with it enabled.

The rainbow candy marks a boost for the Pokémon you catch. A clock on the
candy marks a projected booster or Level 4 unlock. A projected encounter
is labeled on the catch line. For example, a future Calyrex encounter
can use the current Mega Delphox boost without a clock.

The strongest non-transformed build, including Shadows, sets the 100%
benchmark. A Mega can exceed 100%. Only ratings of **95% or higher** get
an aura and mint percentage. A value just below the cutoff can round up
to 95% without earning an aura. The light under the sprite matches its
charged move. Regular counters get rays, Shadows get violet flames and
Megas get blue and pink rings. The flame, Mega symbol and qualifying XL
candy stay visible at any rating.

In a raid preview, hover over a counter or focus it to see the moves.
In the Pokédex, each animated card shows the fast move and charged move
with type icons. An asterisk marks limited availability. Hover or focus
to see the numeric rating. Click or press Enter to open the matching form.
On touchscreens, tap once to inspect a card and again to open it. Back
returns to the card in the list. Reduced motion uses still sprites.

Add `&compact` to a Pokédex link such as `?p=36&f=Mega&compact` for the
compact layout. The percentage sits at the upper left of each sprite.
The Shadow or Mega badge and matching XL candy occupy the lower corners.
Both moves appear in short, type-colored labels. Tap once, hover or focus
to see the name and rating. The layout follows links to other Pokédex
entries. Opening a regular link restores the standard view.

Choose **All** for the full ranking, starting with 12 cards. **Show 12
more** adds the next four rows. Several Megas can appear, including ones
that do not boost this catch. **Filters** includes Unreleased, Shadow,
Legendary, Elite Moves and Mixed Types. In All, the Mega, Super Max and
XL filters update the existing list without recalculating damage.
**Movesets & filters** and links ending in `#counters` open the filters
with the party visible.

Enamorus (Incarnate), Regidrago, and Regieleki use their later five-star raid
profile (15,000 HP). Narrow, sourced corrections replace stale Elite tags;
current upstream five-star tags and unrelated raid profiles remain intact.

Raid profiles follow verified raid appearances, independently of Super Max.
Raichu X/Y, Victreebel, Slowbro, Starmie, Dragonite, Skarmory, Malamar, Falinks, Beedrill,
Houndoom, Sableye, and Manectric use the regular Mega profile (9,000 HP) shown during
Mega Finale. Their separate `super_max_released` flag preserves current level-4
attacker boosts, plus moves and full XL eligibility even if the upstream raid
tag later changes to tier 4.

For released Mega bosses, feed tiers 8 and 9 can indicate a Super Max unlock.
The loader preserves that benefit unless explicitly disabled and defaults to
regular Mega or Legendary Mega raids. Each refresh checks the
English Pokémon GO news index for single-boss Super Mega Raid Day debuts.
The event date, title, debut text and exact roster form must agree. The
refresh keeps pending articles even after they leave the index. For local
events it waits for the start in UTC−12. It requires independent confirmation
of the raid after the start, a post-start Game Master matching the form
and special move, and a post-start roster with the matching tier. A preview
or level unlock alone cannot qualify.

The refresh also follows the official English Seasons link and records named
Mega Raid Day participants in Data Audit and the freshness report. A seasonal
mention supplies no date or tier. New forms stay in Unreleased until the
dedicated raid announcement and game data pass the checks above. A missing
season page keeps earlier candidates pending and raises a review warning.
An existing raid or separately reviewed release keeps its own availability.
For outages the browser saves only the pending new form keys in local storage.
The raw fallback also holds Mega Drampa on a first visit without a snapshot.

Confirmed appearances travel with the checked battle snapshot and apply
to the raid list, calculator and leaderboards. Unreadable news pauses new
confirmations. Conflicting dates, postponements and ambiguous announcements
appear in the freshness report and GitHub Actions warnings. To resolve a
held case, review the official history and add the exact verified form,
tier and source to `superMegaRaids` in `data/audit-overrides.json`.
That review takes precedence on the next refresh. During a raw feed fallback
the site relies on the local reviews until the verified snapshot returns.

For a scheduled raid such as Mega Froslass, the importer verifies the
official raid event and the matching Game Master special before enabling
the reviewed tier. A verified Super Max move by itself never raises a tier.
The freshness report flags new unconfirmed promotions for review. Unreleased
raid previews and research-only debuts stay separate.

Chesnaught, Delphox and Greninja remain released Mega attackers. Their Mega
Evolutions debuted through research/GO Pass rather than raids, so
`raid_released: false` keeps them out of current boss calculations and places
their hypothetical upstream boss profiles in the Unreleased group. Raid release
and Super Max availability appear separately in Data Audit and copied details.

The shared **Unreleased** option applies to both attackers and the
raid-boss pool throughout the rankings, Each type summaries, and leaderboard.
It is off by default and remembered for the browser tab. Current-only
calculations use the source data and exclude announced Data Preview changes.
With Unreleased on, unreleased attackers and raid-tagged bosses are
included; Data Preview additionally applies announced data when enabled.
Release status and raid eligibility remain separate: an attacker need not have
appeared in raids. The leaderboard URL records whether unreleased data is included.

For each boss, divide attacker eDPS by the best non-Mega eDPS in the selected
release pool. **Attacker** scoring awards **2 points at ≥100%, 1 point at
95–<100%, and 0 below 95%**. Only attackers with at least one qualifying matchup
are ranked. A win earns two points total; the ≥95% count already includes wins.
Old minimum-performance URL settings do not change these fixed tiers.

**Mega** scoring selects the highest-eDPS XL-boosting transformed build for each
boss form. That winner earns **10 points at ≥95%** of best non-Mega eDPS, or
**performance% ÷ 95 points below 95%**, increasing linearly toward one point.
For example, 50% earns about 0.526 points, 80% earns 0.842, and 94% earns 0.989.
The jump to 10 points at 95% is intentional. All other options earn zero. Exact ties select one build
by stable build key, so they cannot duplicate a boss's allocation. Candidates
below the former 70% calculation cutoff remain eligible for proportional credit.

Both views apply the same boss weights. Each raid group has total
weight one. Genesect, Deoxys, and Arceus share it across included forms;
other major forms have separate groups. A form's allocation is shared across
raid formats, so regular/Shadow or ordinary/Super versions cannot add weight.
Separate Shadow raid profiles and their availability audit are deferred.
Attacker Score is its weighted point total relative to the leading Attacker
total (100). Mega Score uses the same leading-total normalization within its
eligible transformed pool. Boss weights apply to the 10-point strong awards and
proportional weak awards before normalization.

Both views use fixed equal raid-group weights. Shadow and Legendary display
filters preserve the reference pool and score scale. Both views retain the same
per-boss eDPS benchmark. The list has no search bar or scoring-options menu;
the shared header retains calculation settings and species filters.
Each entry shows the contributing bosses grouped by moveset and weighted
point value. The main list displays only Score. Legacy coverage-sort URLs
also use Score order.
Winning margin uses the strongest other non-Mega build. A transformed
attacker compares with the best non-Mega build.
Hidden Power types are separate fixed builds. Attacker displays the best aggregate
build per form. Mega displays each winning fixed build separately, preserving
the highest XL option for every boss without combining incompatible types.
The score measures battle coverage; acquisition costs and roster-aware
upgrade recommendations remain a separate future step.

Mega/Primal/Ultra forms use their separately selected native team size and Mega
level. Unreleased also applies the existing forecast +moves and +2 level
rule, once; placeholder forms and boss-only Eternamax remain excluded.

### Battle data and fallback

Every day at **6 AM and 6 PM Pacific**, the leaderboard job resolves a
specific [Game Master revision](https://github.com/alexelgt/game_masters)
and imports base stats, types, ordinary PvE move definitions and verified
Mega +moves for matching Pokémon. It matches IDs, forms and move identities
before changing the data. Conflicting stats keep the last verified values
or the roster values on the first import. **Data Audit** shows the source,
revision and any retained stats.

The [DialgaDex resources](https://github.com/mgrann03/pokemon-resources)
still supply the roster, names, release flags, raid profiles, legacy moves
and announced records. Existing local reviews still apply. To add a
regular move manually, supply a matching Game Master entry and a reviewed
`permanentLearnsets` entry in `data/audit-overrides.json` with `id`, `form`
and `fm` or `cm`. A new template alone cannot release a Pokémon or grant a move.
The importer ignores event bonuses and PvP templates. Reviewed +move powers
stay capped at their permanent base on either source. The calculator applies
the selected Mega level once.

New ordinary PvE definitions appear automatically in **Unreleased**. A
definition without an owner is listed in Move Data only. The reviewed
assignments in `BattleReleasePlan()` in `scripts/dataload.js` pair each
Silvally form with its own Multi-Attack type, Armor Cannon with Armarouge,
and Bitter Blade with Ceruledge. The freshness report lists staged definitions
separately from records still missing.

### How new releases enter current rankings

**Discovery.** The importer reads recent English Pokémon GO news for
recognizable Pokémon and raid debuts, featured attacks and Super Max
moves. It matches the announcement to a specific form and checks the Game
Master. For attacks it also checks the move identity and permanent raid
power. Mega +moves require the matching special assignment and visual
effect. Unfamiliar wording and image-only announcements can be missed.

**Confirmation.** The event start is the earliest time to check availability.
The importer looks for a separate, later Pokémon GO post explicitly confirming
availability or a change between the DialgaDex main roster before the event
and a revision after the start. The change must match the form, raid tier or
move assignment under review. For supported forms, a change from unreleased
to released in [PvPoke's roster](https://github.com/pvpoke/pvpoke) can also
confirm the form. For a Mega, the importer also checks adjacent roster
revisions for the exact extra charged attack appearing after launch on the
released form. This can corroborate a matching announcement and Game Master
assignment even when the form was already available. A tag alone cannot
unlock a move. PvPoke supplies no battle values or raid access. Missing
corroboration leaves the attack pending and raises a refresh warning.

For example, [Mega Glalie’s December 22 unlock](https://www.pokemongo.com/en/news/winter-holiday-2026)
matches the [December 23 addition of Ice Beam+](https://github.com/pvpoke/pvpoke/commit/0af1aa7832c1ac5b26343037ade2a4fbe7194fbb).
Its Super Max bonus and Ice Beam+ apply to attackers. The boss retains
its ordinary Mega raid profile. The pinned backup includes this reviewed
correction during a battle data outage.

**Reviewed exceptions.** For cases such as typed attacks and ticketed debuts,
`BattleReleasePlan()` specifies the form and start time. The importer checks
the English article against its saved fingerprint in
`baseline-tools/game-releases.mjs`. A changed article or related delay notice
holds the event for review. Check the date, form, acquisition method and
permanent power before updating a rule. Previously confirmed debuts can
retain their evidence during a news outage.

The site requests one compressed file, `game-data.json.gz`, from the
`leaderboard-data` branch. It checks the source revisions, schema, coverage
and SHA-256 digest. A network error, timeout or server failure on this file
or a leaderboard triggers one short retry through the GitHub Contents API
on the same branch. An unavailable or invalid file, or missing
browser support, switches the whole load to the four DialgaDex inputs.
The browser uses the reviewed revision in `FALLBACK_REVISION` on both GitHub
and jsDelivr. It can lag current data during an outage. Advance the pin and
the fallback browser test together after checking the new roster for early
releases. The importer continues to check the latest DialgaDex revision.
During a DialgaDex outage, the next import can still use a newer Game Master
with the previous verified roster. A failed Game Master import leaves the
last verified files in place.

### Saved raid leaderboards

The default Attacker and Mega views each load one compressed file from the
public `leaderboard-data` branch. Each file includes both the released rankings
and the rankings with **Unreleased** enabled. Switching the filter uses the
matchups already downloaded for that view. A direct Unreleased link works
the same way.

On a return visit, the home page and direct leaderboard links can show
the last verified rankings while PalkiaDex checks for new battle data.
The date above the tabs identifies the saved results. You can switch tabs,
change filters and open Best Against while the check runs. Move editing
becomes available after verification. An unchanged list stays in place.
If the check fails, the saved rankings remain visible with their date.
The first visit, cleared storage or a change to the scoring rules can
require a fresh load.

Returning to an open tab, restoring it from browser history or reconnecting
while the page is visible checks the published battle data in the background.
Overlapping return events share a check. There is no polling timer. An
unchanged import requires no board downloads or calculations.

When the data changes, PalkiaDex verifies both boards and their applicable
release states before replacing the rankings. It keeps the previous set if
a file is missing, invalid or older. Matching rows stay open and keep the
selected boss when that matchup still exists. On a Pokémon page, in a
running search or during a custom calculation, the new data waits for
navigation. Local move and Shadow edits stay in effect for the session.

PalkiaDex shows the page you opened first. Once verified battle data is
available, it prepares both leaderboards, the shared layout and Pokémon icons
in the background. Your page, filters and history stay unchanged. If you
open a leaderboard directly, the selected tab gets priority and the other
tab can load at the same time. GO Battle League can open before raid data
arrives.

The first leaderboard visit and tab changes reuse any matching download in
progress. Once ready, the saved rankings need no additional download. If a
preload fails, PalkiaDex can retry when you select that tab. Background
loading never starts the battle calculator.

The browser checks each set of matchups against its own
calculation inputs, worker and scoring versions, settings and digest before
scoring. The live Web Worker handles custom inputs, missing or invalid data,
and browsers without gzip support. Turning off Data Preview while using
Unreleased also selects the live calculator.

The tab remembers four recent matrices. Where browser storage is available,
PalkiaDex keeps a verified compressed file per board in IndexedDB across reloads.
It also keeps four compact display copies in local storage. Each contains
scores, contributing matchups and move labels from a verified board. The
page checks the saved copy’s digest, settings and calculation versions
before displaying it. These copies never supply game data or calculator
inputs. When the game data changes, the browser checks both release states
even if only one is open.

PalkiaDex also accepts earlier downloads in Cache Storage. An older released-only
file can still serve released rankings until the first Unreleased request
fetches the combined file. A stalled storage operation
times out after 350 ms. A temporary download failure gets one retry through
GitHub's public API. If a downloaded board has matching settings but a
different input version, the browser checks the full Git branch reference
once in case the shorter URL still serves an older build. If no matching
file is available the browser can still calculate.
PalkiaDex rechecks current inputs and the digest before using a matrix.
A saved board never grants a release or overrides game data. Filters,
sorting and details still use the same scoring code.

**Refresh raid leaderboards** checks at 6 AM and 6 PM Pacific, including
daylight saving changes. A separate read-only job runs at minutes 7 and 37
of each hour. It requests an extra refresh from two hours before through
36 hours after a planned debut, a dated pending review or a matched Super
Mega Raid Day. GitHub may delay scheduled runs. The separate freshness
report runs weekly on Friday evenings.

Each refresh checks the inputs for all four views and rebuilds any that
changed. Changes to calculation scripts or data on
main and manual runs force regeneration. Use Actions → Refresh raid leaderboards → Run workflow
on main for a manual refresh. The browser must replay all four views against
the candidate battle data, preload both tabs from the FAQ and use exactly
two leaderboard downloads before a single commit publishes all three files. A failed check
leaves the previous files intact.
The workflow uses the standard hosted Linux runner and does not publish Pages.

To verify locally, install the baseline tools and Chromium as below. Serve
the repository root on port 8765 and run the following from the repository root.

```sh
npm --prefix baseline-tools run check:game-data
boards=baseline-tools/results/boards
node baseline-tools/game-data.mjs "$boards"
FORK_URL=http://127.0.0.1:8765/ GAME_DATA_FILE="$boards/game-data.json.gz" node baseline-tools/game-master-browser-check.mjs
node baseline-tools/refresh-leaderboards.mjs http://127.0.0.1:8765/ "$boards" --force
```

Repeat without `--force` to test reuse. Set `CHROME_CHANNEL=chrome` for installed
Chrome. Run `python3 tools/update-assets.py` after changing calculator sources.

## Catch XL compatibility

The Mega leaderboard awards only the highest-eDPS XL-boosting option for each
boss. Its quality threshold is fixed at 95%. There is no Strong + XL filter.
Species display filters preserve the winner pool and scores. Super Max
restricts the competing pool before winners are selected. Legacy `xl` URLs open
the Mega view; legacy sort parameters and `xl-min` no longer change its order or scoring.
Fixed Hidden Power builds are never combined to inflate XL coverage.

The caught form is resolved separately from the fought form. Mega/Primal raids
use the base encounter; Necrozma/Kyurem fusions revert, Crowned Zacian/Zamazenta
yield Hero forms, and Hoopa Unbound stays Unbound. Uncertain future encounters
remain unknown or explicitly projected. Catch-type matching never uses the
Candy family's base Pokémon. Matching two types still qualifies only once.

Catch bonus profiles use ordinary Mega typing, with dedicated three-type rules
for Primal Kyogre, Primal Groudon and Mega Rayquaza. Standard Mega/Primal profiles
require at least High Level (2). Ultra Necrozma assumes Dragon/Psychic as an
explicit user-approved projection, without inventing its level system or XL
rate. This does not enable its placeholder learnset. Projected booster
profiles require Unreleased. A projected catch can use current boosters.

In the Pokédex **All** view, **XL boosting options only** shows compatible
transformations at any rating. **Hide non-XL Megas / Primals / Ultras** also
keeps ordinary and Shadow counters. Both options start off. XL-only takes
precedence if both are selected. The optional **Super Max** filter limits
transformations to those with Level 4 unlocked and a known boost profile.
Unreleased assumes Level 4 for all transformations. These filters preserve
the chosen metric and the best non-transformed benchmark.
Catch-form rules, boost types, evidence, source links and unknown mappings are
inspectable in Data Audit and Copy details. An active transformation is required
at catch time; the feature predicts compatibility, not a guaranteed extra XL
count or an estimate of team attack boosts.

## Data audit and corrections

**Data Audit** (`?audit`), **Type Rankings** (`?strongest`), **Move Data**
(`?moves`), and **Type Chart** (`?typechart`) remain available by direct URL.
In Data Audit, search by
Pokémon, form, or number, and filter availability, raid tags, incomplete data,
projections, local corrections, or unsupported source forms. Expand an audit entry for details. **Copy details** includes source/effective
flags, moves, stats and provenance, ranking inclusion reasons, group, weight,
and a direct page link. Clipboard failures offer selectable text.

Released means ever available, not currently in rotation. Shadow availability
controls attacker eligibility independently of general raid eligibility. The
audit distinguishes verified/announced raids, unverified upstream tags, and
future projections. A tag on an unreleased form is not evidence of a real raid.

Data Audit links to the input revisions. Narrow corrections and source links
live in [`data/audit-overrides.json`](data/audit-overrides.json). The rules
add the missing tier-5 tags for Armored
Mewtwo, Solgaleo, and Lunala
and updates Minior's Meteor/Green release flags. Core forms are excluded from
raid calculations because their transformation is currently restricted to
non-raid battles. Future placeholder learnsets are excluded in both release
modes, while genuine released Splash/Struggle learnsets remain usable.

For forms with automatic reviews, expand **Data details** to see the
release status, move, event start in UTC and evidence source when available.
**Announced** means the event is known and game data is still pending.
**Discovered** marks an unassigned Game Master move in the freshness report.
**Live** means the importer accepted that specific release. **Scheduled**
means the Game Master matches and the importer awaits release evidence.
**Needs review** can indicate missing evidence, conflicting details or a
delay. The official article appears under Sources when available.

If a confirmed release still exists only in the announced feed,
an explicitly verified release review can admit that complete upstream record
to current calculations, independently of Data Preview. This currently covers
the Super Mega debuts of Chandelure on October 31 and Clefable on November 28,
2026. Released main-feed records take precedence. Other announcements and
preview release flags do not become current by date alone. The five-star
safeguards for Incarnate Enamorus, Regidrago and Regieleki stay quiet while
the feed agrees and flag a new tier change for review.

Eternamax Eternatus remains visible for inspection but is excluded from ordinary
raid calculations in both release modes: it is a Max Battle boss, not a
player-usable raid form. Regular Eternatus remains eligible. Data details and
Copy details explain this restriction and link the official event source.

Mega Zygarde **403/181/415** and Mega Baxcalibur **331/221/244** remain explicitly
unconfirmed projections, rather than game-data claims. Ultra Necrozma's stored
**337/196/200** matches the checked Game Master snapshot; the **359/209/213**
hypothesis is displayed separately and does not enable an incomplete form.
The manifest pins the checked Game Master and main-series sources and dates.

After editing assets, run `python tools/update-assets.py` to refresh entry,
template, worker, locale, and correction-manifest content versions.

## Check data freshness

[Check data freshness](https://github.com/contactingryan-debug/dialgadex/actions/workflows/data-freshness.yml)
is scheduled for **Fridays at 8:15 PM Pacific** and runs on relevant changes
to `main`. You can also choose **Run workflow** on `main`. Open a run for the
comparison summary or download its Markdown and JSON reports for 14 days.
The check reads the published battle data and compares both Mega XL pools
with the accepted baseline. It flags a missing snapshot, a different Game
Master revision or newer roster data. It checks the fallback separately and
labels a comparison based on the fallback when the snapshot is unavailable.
It never edits game data, saved rankings or the accepted baseline.

The job posts warnings in GitHub Actions and the report. It flags **14 full
days** without a change to any of the four resource files. An unrelated
commit cannot reset that clock. If file history is unavailable, the report
labels the repository date as a fallback and marks verification incomplete.
The same age threshold applies separately to the Game Master, game text mirror and news.

- The [game text mirror](https://github.com/sora10pls/holoholo-text) supplies
  app and remote text at one revision across 15 languages. The checker watches
  every unnamed assignment in the Plus move registry. It reports the game ID,
  form and a sample translation in the summary, with all matches and file
  fingerprints in JSON. It resolves references to ordinary move names within
  each language. Missing files leave the comparison incomplete.
- The initial watch covers Mega Kangaskhan (511), Mega Darkrai (557), Mega
  Floette (570), Mega Zygarde (576), Mega Magearna (581), Primal Kyogre (588),
  Primal Groudon (589) and Ultra Necrozma (596). New text and PvE definitions
  trigger review independently. Check the exact form, parent attack and
  battle data before updating the registry. Names alone cannot set power,
  release status or Level 4 eligibility.
- The [Game Master mirror](https://github.com/alexelgt/game_masters) is
  read at a single commit. The check compares PvE moves, matching normal and
  transformed forms, types, stats and assigned +moves. It lists new move
  definitions and conflicting stat records for review. Game Master entries
  alone do not establish release or raid access.
- The [official English news page](https://www.pokemongo.com/en/news)
  supplies up to 30 recent posts. The reader checks recognizable debuts,
  featured attacks, new Super Max moves and explicit raid powers against
  the Game Master and site. Publication dates are separate from release
  dates. Event bonuses, Trainer Battle powers and promotional boosts are
  excluded. Unfamiliar wording and image-only announcements may be missed.
- If an independent source fails, the other results remain available with
  an incomplete-check warning. The report contains references, fingerprints
  and findings. No full articles or Game Master dump are published.

Run the same comparison locally with Node 22.8 or later. It uses the site's
existing loader, release rules, +move projections and calculator.

```sh
cd baseline-tools
npm run check:freshness
npm run freshness
npm run freshness -- --independent --impact --preview
```

The first command runs synthetic tests without network access. The second
compares the four public resource files at one upstream commit with the
[December 2 review snapshot](baseline-tools/fixtures/freshness-baseline.json). The third
includes the independent sources and computes changes in Mega XL winners,
scores and tiers. Use `--impact`
for released Super Max or `--preview` for Unreleased with Data Preview.
Both use the checkout's current rules for both snapshots. The report
flags changes to the three local manifests since the reference was saved.

Read `baseline-tools/results/freshness/changes.md` for the summary and
`changes.json` for exact field differences, input hashes and ranking details.
Compare move **base power** with base power. The report shows the separate
Mega level 4 value calculated by the native engine. It flags an inactive
power correction for review if the upstream definition changes.
For a released Super Max form with a lower source power, `--impact` also simulates
substituting the published base for that move alone. This leaves the original
inputs intact. Hidden Power builds stay separate.

Each online run caches the four files and a manifest under
`results/freshness/<revision>/` in the tools directory. To replay a comparison
without network access, pass `--offline results/freshness/<revision>/manifest.json`
after `npm run freshness --`. Both snapshots must be cached. Use `--baseline`
with a manifest path to test another reference. Check the report timestamp
and command status. Core resource or fingerprint errors exit nonzero. Data changes
are review notices, so a live update cannot by itself fail the offline tests.

Check permanent powers, release history and raid debuts before accepting changes.
Omit `--independent` for offline replay. After review, update only the
reference manifest in `baseline-tools/fixtures/freshness-baseline.json` with
the chosen revision's manifest. Leave cached resources and reports untracked.

## Host this fork

The site works at a domain root or a repository subpath. The inherited
`CNAME` has been removed so this fork does not claim the original site's domain.

For this repository, open
[Settings → Pages](https://github.com/contactingryan-debug/dialgadex/settings/pages),
choose **Deploy from a branch**, select **main** and **/(root)**, and save.
GitHub will display the published URL after its deployment completes.
The expected address is `https://contactingryan-debug.github.io/dialgadex/`.
Keep the custom domain field empty.

For a local preview, run `python3 -m http.server 8000` from the repository,
then open `http://localhost:8000/?faq`.

## Verify the baseline

The **DialgaDex baseline parity** GitHub Actions workflow compares the official
site with the checked-out fork served under its repository subpath. It runs
on pushes to `main`, pull requests, or manual dispatch. On a new fork, GitHub
may require enabling workflows once in the Actions tab.

The workflow also checks all 18 Each type Counters rows against the individual
type rankings with Type Affinity on, Type Affinity off, and matching move types.
Mobile toggle, direct-link, reload, and navigation checks cover the new view.

Raid scoring checks cover point boundaries, form weighting, tied leaders,
duplicate movesets, and fixed Hidden Power builds. The leaderboard browser
check compares every boss benchmark and the leading entries' movesets with
the native calculator, then exercises mobile layout, score-only columns,
display filters, URLs, history, and cancellation. Mega checks independently
verify one XL winner per boss, proportional weak awards and the 95% bonus, fixed builds, Super Max
availability and projection behavior, and a leading score of 100.

The manual workflow also accepts a deployed URL. No repository variable or
secret is needed. Its `baseline-comparison` artifact records inputs, data
fingerprints, the top 15 counters, and every released Mega/Primal for:

- Enamorus (Incarnate)
- Mega Tyranitar
- Dawn Wings Necrozma

Settings: **eDPS, L50, Super Mega L4, six-Pokémon normal and Mega teams,
10-second relobby, Party Power off, Type Affinity on, mixed and off-type
moves on, elite moves and shadows on, released attackers only**. Announced
Data Preview is disabled on both sites for a like-for-like comparison of
current source data and is recorded in the report. Native
L4 level treatment is preserved; this is not the future normalized L52 scenario.

To run the same comparison locally:

```sh
cd baseline-tools
npm ci
npx playwright install chromium
FORK_URL=http://localhost:8000/ npm run compare
FORK_URL=http://localhost:8000/ npm run check:each-counters
FORK_URL=http://localhost:8000/ npm run check:search-string
FORK_URL=http://localhost:8000/ npm run check:gbl
npm run check:gbl-source
npm run check:raid-points
npm run check:raid-tiers
npm run check:release-filter
npm run check:data-audit
npm run check:boss-list
npm run check:transformation-levels
npm run check:plus-moves
npm run check:raid-megas
npm run check:catch-xl
FORK_URL=http://localhost:8000/ npm run check:transformation-browser
FORK_URL=http://localhost:8000/ npm run check:data-audit-browser
FORK_URL=http://localhost:8000/ npm run check:boss-list-browser
FORK_URL=http://localhost:8000/ npm run check:pokedex
FORK_URL=http://localhost:8000/ npm run check:raid-leaderboard
FORK_URL=http://localhost:8000/ npm run check:plus-browser
FORK_URL=http://localhost:8000/ npm run check:raid-megas-browser
FORK_URL=http://localhost:8000/ npm run check:catch-xl-browser
```

The local search check exercises keyboard navigation, narrow screens and
clipboard recovery in English, Spanish and French. It simulates clipboard
access, so it leaves the system clipboard untouched.

The GBL checks simulate the emitted search strings for all supported rank,
level and scan settings. Browser checks also cover history, mobile copying
and refresh failures. For WebKit, install it with `npx playwright install webkit`
and run `GBL_BROWSER=webkit FORK_URL=http://localhost:8000/ node --test gbl/browser.mjs`
from `baseline-tools`. The separate source check needs the public PvPoke files
and PvP IVs tables.

To check both leaderboard downloads and reloads in WebKit, run
`BOARD_BROWSER=webkit FORK_URL=http://localhost:8000/ node board-delivery-browser-check.mjs`
from the same directory.

Results are written to `baseline-tools/results/baseline-results.json`.
Matching settings and input-data hashes are required before numerical parity
can pass. The engine comparison selects the DialgaDex fallback and restores
identical upstream records on the fork. The refresh job tests the Game Master
path, recovery from invalid data and replay of both release states on each board.
Empty, missing, and nonfinite counter results fail the check.
The sites load live resource data, which can change independently of the code;
the report identifies the particular input version tested.

## Source and credits

See [MODIFICATIONS.md](MODIFICATIONS.md) for this fork's changes and validation
status. Original credits remain in the site's About page. The original
[GNU GPLv3 license](LICENSE) is retained.
