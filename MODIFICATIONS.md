# Modifications to upstream DialgaDex

Modified for Ryan's MEGA project on October 26, 2026 (America/Los_Angeles).

Base: `mgrann03/dialgadex` commit
`0f958e7b09375fd58f327e42e3c41b2a7d18f27f`.

## October 26, 2026 — hosting and baseline verification

- Removed the upstream custom-domain `CNAME` and added `.nojekyll` for static hosting.
- Made local resources, templates, locale loads, icons, fonts, and navigation
  work at both a domain root and a repository subpath.
- Added the browser comparison harness, pinned its dependency and lockfile,
  and added a GitHub Actions workflow to run it.
- Added setup and validation documentation.

At this baseline checkpoint, `scripts/calc.js` and `scripts/settings.js`
matched upstream. Edits to utility, ranking, move-display, translation,
and startup files only adjusted local URLs. Custom moves, stats, and
Mega-level rules were reserved for later work.

Baseline validation passed against the official production site with identical
loaded-data fingerprints and settings. For each of the three reference bosses,
the top 15 counters and all 63 released Mega/Primal counters matched exactly,
including movesets, eDPS, DPS, and TDO. The tested fork was served locally under
`/dialgadex/`; public hosting still requires enabling GitHub Pages.

See [the validation summary](baseline-tools/validation-summary.json) for the
timestamp, input fingerprint, source hashes, settings, and per-boss results.

## October 27, 2026 — project defaults

- Set the initial Pokémon level to 50 and Super Mega level to 4.
- Enabled Off Types in the initial checkbox, internal default search parameters,
  and the check used to recognize default filters for tier caching.
- Updated the selected level and Super Mega buttons to match the calculation
  defaults. The full preset is documented in the README.

The calculation formulas and upstream data sources are unchanged.

## October 27, 2026 — Best baseline and ranking navigation

- Set the initial comparison baseline to Best, including the selected control.
- Preserve the selected Attackers/Counters mode when changing a specific type.
- Build ranking URLs and type-selector links from the same resolved mode used
  for the calculation, including explicit requests to switch modes.
- Normalize All types and Each type to their supported Attackers view.

## October 27, 2026 — mode retention through aggregate views

- Remember the user's mode in the current tab instead of inferring it from
  the temporarily disabled aggregate-view toggle.
- Preserve that choice through All types, Each type, reloads, and returning
  through the main navigation, while direct type URLs retain their own mode.
- Synchronize the type selector with URL navigation so its current selection
  and change events match the displayed type.
- Version the changed scripts and the settings script in the entry page so
  browsers request fresh copies after this update.

## October 27, 2026 — Each type Counters

- Enable Counters for Each type, including mode-preserving links, reloads,
  and browser navigation.
- Select the best counter against each defending type using the same boss
  profiles and search settings as the corresponding individual Counters page.
- Preserve full counter ordering for tie consistency and avoid mutating the
  caller's search parameters while building the summary.
- Add mode-specific headings, page metadata, and an explanatory note in
  English, Spanish, and French.
- Version the changed calculation/controller scripts, ranking template,
  and translation resources so browsers load the complete feature together.
- Add automated 18-type parity and mobile navigation checks to the baseline
  validation workflow.
- Keep type labels readable on narrow phones and derive virtualized row
  sizing from the rendered CSS row height.

## October 27, 2026 — non-Mega raid points leaderboard

- Add a shareable leaderboard with continuous points based on relative eDPS,
  an 80% default floor, and boss-species weights shared across raid forms.
- Offer 70/80/90% floors, equal-form weighting, search, stable display filters,
  and sortable score, first-place, and within-5% columns.
- Calculate released non-Mega/Primal builds against released tier 4+ bosses
  using the existing battle functions in a Web Worker. Reconstruct released
  data from the preview's undo records without mutating the main page.
- Score fixed Hidden Power types separately, select the strongest aggregate
  build per attacker, and show contributing bosses and required movesets.
- Cancel background calculations on navigation; protect page visibility from
  stale template loads and reuse results when battle inputs have not changed.
- Add English, Spanish, and French text and content-versioned assets.
- Add mathematical scoring checks and native-engine/UI regression checks.

## October 27, 2026 — consistent release filtering

- Apply Include unreleased to both attacker availability and the tier 4+
  boss pool, including Type Affinity and Each type rankings.
- Use current source data throughout current-only calculations. Announced
  preview data is included only when both Include unreleased and Data Preview
  are on; reconstructing current data does not mutate the preview.
- Add the same release switch to the raid leaderboard, record it in its URL,
  and remember the shared preference within the browser tab.
- Preserve raid eligibility independently from release status and leave
  scoring formulas, grouping, and raid mechanics unchanged.
- Verify both modes, preview isolation, shared navigation, and native-engine
  parity. Compare current data with Data Preview disabled on both baseline sites.

## October 27, 2026 — raid groups and inspectable data audit

- Default to equal raid groups: Genesect, Deoxys, Arceus, and Silvally share one
  weight across forms; other major forms remain separate. Split a form's share
  across raid formats so adding regular/Shadow/Super profiles cannot inflate it.
  Retain equal-species and equal-form comparisons in scoring options.
- Defer separate Shadow raid history/profiles, retaining Shadow attacker
  availability and the general raid tag.
- Apply documented local corrections to Armored Mewtwo and Minior, retaining
  raw upstream records and their original flags for inspection.
- Exclude incomplete stats/move placeholders and explicitly restricted raid
  forms from calculation pools. Preserve genuine released zero-power learnsets.
  Validate alternate forms independently of the base form's release flag.
- Add searchable/filterable Data Audit and Pokémon Data details, including
  source/effective availability, raid provenance, HP/profile, move quality,
  displayed/ranking stats, projection sources, inclusion reasons, group, and
  weight. Copy details supports clipboard and a visible selection fallback.
- Keep the Mega Zygarde/Baxcalibur stat projections labeled unconfirmed, and
  distinguish Ultra Necrozma's Game Master record from the hypothetical forecast.
- Add mathematical/eligibility/clipboard/mobile checks and a reusable asset
  version updater. Engine parity still compares identical upstream records;
  audit corrections are verified separately.

## October 27, 2026 — projected levels for Mega, Primal, and Ultra forms

- With Include unreleased and Super Mega level 4, use base level +2 for all
  three transformation categories, including ordinary Megas and Ultra Necrozma.
  Preserve current-only native boosts and apply the offset once.
- Share level selection across attacker searches and default Pokédex levels;
  preserve explicit effective calculator levels. Avoid carrying a previous
  form's boosted level into another form or selected base-level profile.
- Apply native CPM to all three stats. Leave boss raid profiles unchanged and
  retain placeholder-move exclusions. Ultra Beasts, fusions, and Crowned forms
  do not receive the transformation projection.
- Align the transformation filter, team-size category, leaderboard exclusion,
  ranking note, and audit/copy metadata with Mega/Primal/Ultra terminology.
- Add unit and browser checks for conditional levels, no double boost,
  multi-level searches, real native eDPS, preview independence, and mobile UI.

## October 28, 2026 — optional predicted +moves

- Recover the saved per-move model and 96 canonical form references. Include
  unreleased adds 70 move assignments with the checked snapshot (69 estimated,
  plus published Night Shade+). Existing 18 source definitions remain unchanged.
- Prefer source/published power; predict unknown power from base GO Attack and
  parent duration, round to five, assume 100 energy and parent timing. Native
  Mega level scaling and level +2 each apply separately, once.
- Scope forecast definitions to the assigned form; remove them on returning to
  current-only mode. Pure future calculations also work with the UI filter off.
- Label projected moves P, expose their assumptions in the move editor and Data
  Audit, and include them in Copy details. Preserve the Aerodactyl Rock Slide+
  hypothesis label and do not invent assignments or enable placeholder learnsets.
- Correct the guarded unreleased Mega Baxcalibur projection to 331/221/244 by
  applying the assumed 3% stamina adjustment before rounding. Preserve raw source
  values and any future released or changed record.

## October 28, 2026 — exclude Eternamax from ordinary raids

- Treat Eternamax Eternatus as a Max Battle boss rather than an unreleased
  player-usable raid form. Use the existing raid-restriction mechanism to
  exclude it from attacker rankings, the investment leaderboard, and ordinary
  raid boss pools in both release modes. Preserve regular Eternatus.
- Keep its source data inspectable; label the restriction in Data Audit,
  Copy details and the Pokémon page, with official event and Serebii sources.

## October 28, 2026 — optional Mega-equivalent raid leaderboard

- Add Include Mega / Primal / Ultra, with a shareable megas URL flag and tab
  preference. Keep the best non-Mega benchmark for every boss and the overall
  non-Mega leader at 100. Ordinary scores remain unchanged when transformations
  are added; transformations may exceed 100. Preserve the five-point boss cap.
- Include eligible transformations in the worker using native form identity,
  effective levels, separately selected Mega team size, and +move power scaling.
  Pass every scoped forecast definition to the worker. Preserve placeholder and
  Eternamax exclusions. Cache recent selections for returning between views.
- Show the fixed non-Mega reference, Mega settings, effective attacker levels,
  projected-level notes and clickable +move details. Make Data Audit reflect
  the selected leaderboard pool. Shadow/Legendary filters remain display-only.

## October 28, 2026 — Strong + catch XL compatibility

- Add a reviewed encounter/boost manifest with base Mega/Primal encounters,
  Necrozma/Kyurem fusion and Crowned-to-Hero mappings, retained alternate forms,
  and explicit unknown future encounters. Use catch typing rather than boss or
  Candy-family typing. Support the Primal and Rayquaza weather-type exceptions.
- Record Ultra Necrozma's user-approved Dragon/Psychic profile as projected,
  without inventing a level system or XL rate or enabling placeholder moves.
- Add weighted XL coverage and a Strong + XL filter with 90/95/100 thresholds,
  default 95. Preserve combat scores and the fixed non-Mega reference. Respect
  existing group/format weights and fixed Hidden Power builds.
- Show per-matchup catch details, eligibility and projection labels, counter
  badges and filters, and auditable/copyable rule provenance. Use a per-call
  eDPS reference for counter filtering without changing the selected metric.

## October 29, 2026 — XL-only counters and non-Mega comparison

- Make individual Raid Counters filter by catch XL eligibility without a
  strength threshold. Keep the selected metric, normal species limit and
  comparison baseline from before XL filtering. Keep Strong + XL and its
  adjustable threshold on the Raid Leaderboard.
- Change the Best baseline to Best non-Mega across rankings and raid counters.
  Exclude Mega, Primal and Ultra transformations from the reference while
  allowing Shadow, fusion and Crowned forms. Transformations may exceed 100%.

- Add an optional Raid Counters filter that hides non-XL Mega, Primal and Ultra
  transformations while retaining regular counters. Apply it before the species
  limit without changing the selected metric or baseline. XL-only takes
  precedence when both filters are selected.
- Enable Hide non-XL Megas / Primals / Ultras by default on new Raid Counters
  page loads; users can turn it off to restore all transformations.
- Shorten the species filter label to Unreleased and the comparison baseline
  label to Best. Keep the existing non-Mega reference and filtering behavior.
- Remove the Data Audit shortcut from the Raid Attacker Leaderboard page and
  capitalize its Type Rankings link. Data Audit remains in the navigation menu.
- Split the Raid Leaderboard into non-Mega Attacker and Mega/Primal/Ultra views,
  selected with the title toggle. Keep the non-Mega benchmark and score scale,
  remember the view in navigation and URLs, retain search when toggling, and
  show XL controls only for transformations. Audit inclusion follows the view.
- Replace Attacker scoring with two weighted tiers: 2 points at ≥100%, 1 point
  at 95–<100%, and zero below 95%. Omit attackers with no qualifying matchups,
  retain one fixed Hidden Power build, and scale the leader to 100. Remove the
  floor selector from this view; keep Mega scoring and its floor settings.
- Move Unreleased, Shadow and Legendary controls into a species-only funnel
  drawer at the top right of the raid leaderboard header. Keep existing filter
  behavior and support touch, keyboard and outside-click dismissal. Shorten
  the shared Type Rankings transformation filter label to Mega.
- Show all scoring attackers in both leaderboard views, with Jenks S/A/B/C/D/F
  tiers, native tier colors and mini sprites, bold species names, and gray
  parenthesized forms. Keep tier assignments stable through search and display
  filters. Move introductory settings and calculation notes below the list.
- Make Raid Leaderboard the default page and logo destination, place it first
  in navigation, and rename Attacker Rankings to Type Rankings below it. Remove
  the extra leaderboard shortcut from Type Rankings and add a right-aligned
  Boss List placeholder that returns to the home leaderboard.
- Match the species funnel's font and desktop hover behavior to Type Rankings
  while retaining touch and keyboard operation. Remove list search, scoring
  controls, duplicate calculation/release summaries and the result count.
  Fix equal raid-group weighting and retain the Mega Strong + XL filter.
- Shorten gray form labels by removing Form/Forme and repeated species names.
  Show a fixed Hidden Power type only when a contributing moveset uses it, as
  a compact parenthesized type. Replace repeated tier cells with continuous
  bands and one letter centered in the visible portion, including expanded
  entries and filtered or sorted lists. Preserve scoring and tier assignments.

## October 30, 2026 — Weighted XL winners and cleaner leaderboard rows

- Remove dividers between Pokémon on both Raid Leaderboards.
- Score only the highest-eDPS XL-boosting Mega/Primal/Ultra build per boss form:
  10 points at ≥95% of best non-Mega eDPS, 1 point below 95% with positive eDPS,
  and zero for other options. Resolve exact ties to one stable build. Retain
  positive transformed matchups below the former 70% matrix cutoff.
- Show Mega columns in the order ≥95%, >0%, Score. Sum boss weights for both
  coverage columns, with >0% including ≥95% winners. Show raw weighted points
  as Mega Score; preserve the Attacker leaderboard's existing 2/1 scoring and
  leading score of 100. Weight its ≥100% and ≥95% columns as well.
- Remove Strong + XL only and its threshold controls. Preserve species display
  filters without promoting runner-ups, and migrate legacy XL links to Mega.
- Keep winning fixed Hidden Power builds separate on Mega so each boss retains
  its actual best XL option. Ordinary Attacker still shows the best aggregate
  fixed build per form.
- Omit generic Mega brackets in Mega summaries; retain compact X/Y/Z, Primal,
  Ultra and relevant Hidden Power labels. Keep full boss form labels in
  expanded matchups.
- Fit fractional coverage and raw scores within mobile columns, including
  Unreleased results with three decimal places.

## October 30, 2026 — Score-only lists and larger sprites through C tier

- Remove the coverage columns from both Raid Leaderboard summaries, retaining
  Score and a fixed score order. Ignore legacy coverage-sort parameters.
  Keep scoring, boss weights and expanded matchup details unchanged.
- Enlarge S/A/B/C sprites and allow a little more row height on desktop and
  mobile. Keep D/F sprites compact and preserve the continuous tier bands.
  This visual emphasis follows existing relative Jenks tiers.

## October 30, 2026 — Super Max pool and Mega leader at 100

- Add a Mega-only Super Max switch to the funnel. Current-only calculations
  restrict the competing pool to released tier 8/9 transformations with a known
  non-projected XL profile. Select each boss's best XL option from that pool.
  Reuse the existing native matrix and preserve the non-Mega eDPS benchmark.
- With Unreleased enabled, assume Super Max for every transformation; toggling
  the filter leaves results identical. Remember the selection across tab
  navigation and reloads with a `super-max` URL parameter.
- Normalize Mega Score to its eligible pool's leading weighted total (100),
  matching the Attacker leaderboard's scale. Retain raw weighted 10/1 points,
  boss allocations and per-boss percentages in the expanded breakdown.

- Increase S/A/B/C sprites again, to 64px on desktop and 52px on mobile, with
  enough sprite-column space and row height to keep names and scores clear.
- Refine that increase to the midpoint: 59px on desktop and 48px on mobile,
  with proportionate sprite columns and row spacing.

## October 30, 2026 — Proportional Mega credit below 95%

- Award each winning XL option below 95% its relative eDPS divided by 0.95,
  replacing the flat one point. Keep 10 points at ≥95%, the single best XL
  option per boss, shared boss weights, Super Max pool behavior, and a leading
  normalized score of 100. Explain the formula in all supported languages.

## October 30, 2026 — Boss List and current five-star profiles

- Add the Boss List page at `?bosses`, linked from both Raid Leaderboards and
  the navigation menu. Show Released and Unreleased columns across Super Mega
  (25,000 HP), Legendary Mega (22,500), Legendary (15,000), and Mega (9,000).
  Use the rankings' eligible boss forms, preserve current release flags when
  preview data is enabled, and link every entry to its Pokémon page.
- Keep both columns visible on small screens. Use the established sprites,
  bold species names, and compact gray form labels.
- Correct stale Elite raid tags for Incarnate Enamorus, Regidrago, and Regieleki
  to their current five-star profile, with 15,000 HP. Preserve raw source tags
  and source links in Data Audit. Current upstream active forms already use
  tier 5; the correction also covers Enamorus's unsupported Normal alias.

## October 30, 2026 — Raid graphic options

- Add a collapsible, initially open A–H gallery above the Boss List: four egg
  images, regular/Mega/Primal emblems, and an Ultra Wormhole. Open each image
  at its original size and keep the gallery compact on mobile.
- Bundle the unmodified PNGs from a pinned PokeMiners asset revision and
  record their source filenames and attribution.

## October 30, 2026 — Boss counts and compact form labels

- Show the number of listed boss forms in each HP section, with Released and
  Unreleased counts above the respective columns.
- Omit the generic Mega form label in Boss List entries. Retain X/Y/Z, Primal,
  Ultra, and other distinguishing forms using the existing compact name style.

## October 30, 2026 — Legendary, Sub-Legendary, and Mythical bosses

- Split the 15,000 HP roster using the user's species classifications. All
  alternate forms inherit the base species' category, including Ultra Beasts
  under Sub-Legendary. Keep Mega/Primal/Super profiles in their HP sections.
- Reserve a separate section for eligible Paradox raid species and hide it
  when empty. The six current tagged records have placeholder learnsets and
  remain excluded. Expose any unclassified future five-star boss as Other.
- Preserve the complete current/future boss pools, section totals, release
  columns, raid-group weights, and scoring. Non-raid Mythicals do not become
  bosses merely because their species has a display category.

## October 30, 2026 — Solgaleo and Lunala raid tags

- Correct missing upstream raid tags for released Solgaleo and Lunala using
  their verified five-star raid history. Both appear in Legendary / Released
  with 15,000 HP and enter the shared raid-boss pool for rankings and affinity.
- Preserve raw upstream records and source links in Data Audit. Only fill
  absent tags; leave an explicit upstream raid profile intact.

## October 30, 2026 — Shorter Boss List form names

- Hide Altered on Giratina, No Drive on Genesect, Hero of Many Battles on
  Zacian/Zamazenta, and Normal on Deoxys in Boss List entries.
- Shorten Genesect's other forms to Shock, Burn, Chill, and Douse. Restore
  Defense on Defense Deoxys despite the source translation-key mismatch.
- Keep Origin, Attack, Speed, Crowned, Primal, Ultra, and X/Y/Z labels intact.
  These changes affect Boss List display text only.

## October 30, 2026 — Compact type forms and Incarnate defaults

- Show Arceus and Silvally variants using only the localized type name, such
  as Fire or Psychic. Hide the label entirely for their Normal forms.
- Hide Incarnate on all Boss List entries while keeping Therian and other
  distinguishing forms intact.

## October 31, 2026 — Confirmed Mega Chandelure release

- Admit Mega Chandelure's complete released upstream announced record to
  current calculations, including its Super Mega raid profile, Super Max
  eligibility and published Ominous Wind+. Keep this independent of Data Preview.
- Require an explicitly verified release review for this bridge. Preserve raw
  source records and audit provenance, and prefer released main-feed records
  automatically when they arrive. Other previews remain isolated from current
  calculations.

## October 31, 2026 — Super Max enabled by default

- Start the Raid Mega Leaderboard with Super Max enabled, including sessions
  that retained the previous automatic off setting. Remember subsequent user
  choices and encode an explicit off choice as `no-super-max` in shared URLs.
- Preserve the existing Unreleased behavior: all transformations are assumed
  Super Max in that mode, so the filter does not change its results.

## October 31, 2026 — Separate raid profiles, raid debuts and Super Max

- Move Raichu X/Y, Victreebel, Starmie, Dragonite, Skarmory, Malamar, Falinks,
  Beedrill, Houndoom and Manectric to their verified regular Mega raid profiles
  (tier 4, 9,000 HP), using the official GO Fest: Mega Finale schedule.
- Track Super Max availability separately from raid tier. Preserve those
  forms' current +2 attacker levels, published plus moves and full XL profile,
  including Super Max filter eligibility after upstream adopts tier 4.
- Keep Mega Chesnaught, Delphox and Greninja released as attackers while their
  unverified raid debuts stay in the Unreleased boss pool and Boss List column.
  Preserve their upstream hypothetical future raid profiles.
- Expose raid release and Super Max availability separately in Data Audit and
  copied details, with sourced corrections and regression coverage for both
  calculation scopes, preview toggles and real browser data.

## October 31, 2026 — All raid egg graphic options

- Expand the Boss List gallery to all eight distinct raid egg designs from
  the pinned PokeMiners asset set, retaining the Ultra Wormhole as option I.
- Remove the three emblem options and their unused assets. Keep original-image
  links, translated captions and the responsive gallery for choosing artwork.

## October 31, 2026 — Floette and Enamorus form labels

- Label Mega Floette as Floette (Eternal Flower) on the Boss List, using the
  existing translated form name.
- Omit Incarnate from Enamorus in Raid Leaderboard names, matching the Boss
  List. Retain Therian and preserve the underlying form identities and scores.

## November 1, 2026 — Super Mega and Shadow egg graphics

- Extend the Boss List gallery beyond the original PokeMiners subset with
  Super Mega, Super Legendary Mega, and Normal/Rare/Legendary Shadow eggs.
  Bundle the unmodified game graphics from Serebii and GO Hub with attribution.
- Correct the former Dark Mega label to Legendary Mega, and identify the blue
  and red designs as Event and Elite eggs. Retain the Ultra Wormhole and omit
  emblems. Keep desktop and mobile layouts compact with translated captions.

## November 1, 2026 — Compact Boss List sprites and name popups

- Arrange boss sprites together in wrapping rows within the Released and
  Unreleased columns, with full names and form labels shown on hover or focus.
- Match the raid-counter popup styling and keep popups inside the viewport.
  Add touch name previews, keyboard access, and accessible sprite-link labels.

## December 19, 2026 — Type Rankings search and verification

- Make the search dialog keyboard accessible, keep controls visible on small
  screens and select the result for manual copying if clipboard access fails.
- Check current levels against each transformation’s release flags and
  describe the existing Attacker and Mega XL awards in the FAQ.

## December 19, 2026 — saved raid leaderboards

- Check default Attacker and Mega results twice daily using Pacific time.
- Verify both compressed matchup files against the live calculator before
  publication. Reuse matching files with a localized timestamp and fall back
  to the original worker for missing or mismatched results.

## December 19, 2026 — data freshness report

- Compare versioned resource inputs, local corrections, release flags, catch
  forms and move projections. Show base and effective power separately.
- Add offline tests, snapshot replay and optional native Mega XL comparisons
  for released and projected rankings.

## December 19, 2026 — Moonblast+ and automatic checks

- Correct the reviewed 192-power Moonblast+ record to 160 before native Mega
  scaling. Show the source value and reason in Data Audit.
- Check released and preview Mega XL rankings twice daily against the
  December 2 resource snapshot. Report changes and inactive corrections in
  GitHub Actions for review without modifying the site or reference data.

## December 19, 2026 — independent data checks and permanent raid powers

- Verify Mega Clefable's raid debut and retain the three reviewed five-star
  safeguards with warnings for new tier changes.
- Check file ages, Game Master templates and recent Pokémon GO announcements
  twice daily. Flag stale or unavailable sources and conflicting data.
- Protect reviewed +move bases from higher event values before Mega scaling.
  Record official raid powers for Slowbro, Glalie and Froslass without
  changing release flags or the native scoring formulas.

## December 19, 2026 — Game Master battle data

- Import verified Game Master stats, types and PvE moves twice daily. Keep
  DialgaDex roster and availability rules, reviewed base powers and the
  existing Mega level calculation. Flag ambiguous matches for review.
- Publish one verified battle dataset with the two replayed leaderboards.
  Retain the previous files on failure and load DialgaDex in the browser
  if the battle file is unavailable or invalid.
- Show provenance in Data Audit and compare published data, the upstream
  Game Master, the DialgaDex fallback and official news in the freshness report.

## December 19, 2026 — Unreleased move previews

- Stage new PvE definitions and add reviewed previews for the 18 types of
  Multi-Attack, Armor Cannon and Bitter Blade. Keep current rankings isolated.
- Verify scheduled releases against the main roster and Game Master on
  each refresh. Keep temporary bonuses out of the reviewed base powers.
- Report staged definitions and test both data sources and ranking scopes.

## December 19, 2026 — Official release checks

- Verify reviewed scheduled debuts from official news and the Game Master
  without waiting for a roster update. Keep DialgaDex as a fallback.
- Hold changed announcements and postponements for review, report the
  evidence in freshness checks, and keep raid tiers separate from moves.

## December 19, 2026 — Automatic Super Mega raid reviews

- Discover individual Super Mega Raid Day debuts from official English news.
- Require matching post-event roster and Game Master evidence before promotion.
- Retain pending events in the battle snapshot and surface conflicts in freshness checks.

## December 19, 2026 — Seasonal raid announcements

- Track named Mega Raid Day participants from the current official season page.
- Link pending forms to the source in Data Audit and keep seasonal evidence separate from verified releases.

## December 19, 2026 — Discovery and confirmation of new releases

- Scan English Pokémon GO news for form and raid debuts, featured attacks
  and Super Max moves. Match each release to the Game Master and exclude
  temporary bonuses.
- Require separate confirmation after the scheduled start through a later
  official statement or a matching DialgaDex roster change. Accept a
  PvPoke release flag change for supported forms only.
- Show release status, timing and evidence in Data Audit and copied details.
- Keep the 6 AM and 6 PM Pacific refreshes. Check every 30 minutes for extra
  refreshes from two hours before through 36 hours after a debut.

## December 19, 2026 — Pokémon sprites

- Share form-specific Black & White artwork across the Pokédex, counter
  results and raid previews. Support keyboard shiny toggles and reduced motion.
- Keep exact costume artwork for three GO forms. Correct the icons for
  Mega Meowstic, Poké Ball Vivillon, female Basculegion, Eternamax Eternatus
  and Roaming Gimmighoul.
- Check every supported form and test missing images, shiny colors and
  motion changes in the browser.

## December 27, 2026 — Great League storage searches

- Enable the GO Battle League tab with a searchable Open and Mega Great League
  roster, evolution family searches, IV ranks and numbered transfer reviews.
- Load the IV calculator on demand. Keep raid data, preferences and projections
  independent of Great League searches.
- Check the source data and IV tables, simulate search membership for shared
  stages, and exercise copying and refresh recovery at mobile and desktop sizes.

## December 29, 2026 — Raid Bosses previews

- Show the existing party, weaknesses and navigation links beside a hovered
  boss. Keep focus and the roster in place as the mouse moves between forms.
- Support Space to open the full preview from a focused boss. Preserve touch
  previews when the browser reports a mouse click after a tap. Keep the
  selected row in view after a quick trip into the Pokédex and back.
- Keep the five-star tier active when crossing an adjacent egg diagonally
  on the way to a category in WebKit.
- Use the available roster width to keep the four-column phone layout and
  six-column desktop layout in sync when resizing the browser.

## December 29, 2026 — Compact raid tiers

- Show the selected tier name beside its egg in a 46 px row. Keep every
  tab at least 44 px tall and reuse the mobile picker's short labels.
- Extend the selected tab color across the roster in both themes.
- Enlarge boss sprites by up to 10% while preserving the grid spacing,
  preview controls and dimming for bosses that have yet to debut.

## December 29, 2026 — Saved Unreleased rankings

- Include Unreleased matchups in each Attacker and Mega download. Verify the
  selected rankings against the current settings and data before showing them.
- Check all four views on the existing refresh schedule and replay them
  before publication. Keep the live calculator for custom settings and fallback.

## December 29, 2026 — Background leaderboard loading

- Load the other raid leaderboard after the selected tab displays verified
  rankings. Reuse an in-progress download if the player switches early.
- Verify both directions with Released and Unreleased rankings and keep
  background loading independent of the visible tab and the live calculator.

## December 29, 2026 — Special raid categories

- Label the five-star egg Special and show the selected category name
  beside its icon. Hide Paradox until its roster has an eligible form.
- Mark released Shadow forms on the grid and show battle types in each
  boss preview. Keep the original boss links, raid pools and scoring.
- Keep long navigation labels beside their icons to preserve the selected
  row on narrow screens when returning from the Pokédex.

## December 29, 2026 — Pokédex and raid types

- Show the selected form’s battle types in tinted Pokédex badges with GO icons.
- Place the icons beside the raid boss name and keep weaknesses directly below.
  Preserve localized type names for assistive technology.

## December 29, 2026 — Shadow availability in boss previews

- Move the released Shadow flame from the raid grid to the boss name in
  touch, mouse and keyboard previews. Keep the Shadow markers on counters.

## December 29, 2026 — Leaderboards on startup

- Prepare both raid leaderboards, their shared template and Pokémon icons
  when opening any page. Keep the visible page and direct links responsive.
- Reuse downloads already in progress. If a board matches the settings but
  has a different input version, check the full branch reference once and
  verify the replacement before using it.
- Check startup from the FAQ and replay all four views with the saved files
  before publishing a refresh.

## December 29, 2026 — Raid weaknesses

- Use smaller GO icons for weaknesses below the boss’s own type icons.
  Keep localized type names available on hover and to screen readers.

## December 29, 2026 — Raid weakness order

- Show weakness icons with the counters, ordered by the best matching
  charged moves in the existing results. Reserve the row while loading
  so the raid card stays in place.

## December 29, 2026 — Returning to the leaderboard

- Show the last verified Attacker or Mega rankings, including Unreleased,
  while checking for changes. Keep saved rows and Best Against details
  separate from battle data and the live calculator.
- Test all four views with the battle download on hold and confirm that
  unchanged results preserve open rows after verification.

## December 29, 2026 — Resuming an open tab

- Check for updated raid rankings when the tab becomes visible, the window
  regains focus, the browser restores the page or the connection returns.
- Verify changed data in the background while keeping the current rankings,
  filters and open matchups available. Preserve local calculator edits.
- Test overlapping return events and a late startup download arriving after
  a newer set of rankings.

## December 29, 2026 — Special raid selection

- Replace the category divider and underline with a rounded highlight
  around the selected icon and name. Keep the keyboard focus outline.

## December 29, 2026 — Raid boss names

- Place full form labels above the boss name, keeping its type icons and
  any released Shadow flame together. Preserve Mega and Primal names.
- Use the same form labels for mouse, touch, keyboard and sprite fallbacks.

## December 29, 2026 — Special category transitions

- Slide and resize the highlight as the selection changes. A second tap
  redirects the slide from its current position. Keep the switch instant
  with reduced motion or forced colors.

## December 29, 2026 — Raid tier transitions

- Slide the raised tab between raid eggs as the new roster appears.
  Keep the eggs tappable during the slide and switch instantly with
  reduced motion or forced colors.

## December 29, 2026 — Raid preview counters

- Show six counters in two rows of three. Rank the best matching XL
  booster by damage and fill the team even when no booster qualifies.
- Limit current Megas to released Level 4 forms. Share the Unreleased
  setting with Raid Counters and mark projected XL boosts.
- Show a Mega aura and symbol independently of the 95% damage highlight.
  Display the selected counter’s name and relative rating.

## December 29, 2026 — Shorter raid labels

- Omit the English “Forme” suffix on raid bosses while keeping descriptive
  labels such as Hero of Many Battles and Shock Drive.
- Show base Arceus with its Normal icon and keep No Drive on Genesect.

## December 29, 2026 — Raid counter percentages

- Show all six percentages in the preview. Use regular text below 95%
  and keep mint text and the underline for counters at or above 95%.
- Show an extra decimal place when rounding would suggest a counter
  reached 95% or tied the leader.

## December 29, 2026 — Arceus and Genesect raid labels

- Show base Genesect without a form label and keep all four named Drives.
- Use just the type name above alternate Arceus forms. Base Arceus
  keeps its Normal icon and no form label.

## December 29, 2026 — Pokédex and raid party layout

- Center the ranked weakness icons immediately above the six suggested
  attackers on both pages. Reveal the icons and party together.
- Share the party controls, strength highlights and XL markers. Keep the
  Pokédex’s full ratings, movesets and filters available on demand and
  through existing `#counters` links.
- Reuse one ranking for the party, expanded grid and XL filter changes.
- Keep both moves and the catch note inside the viewport at either end
  of the ratings grid. Use the raid filter drawer’s keyboard and touch
  behavior for the expanded list.

## December 29, 2026 — Raid boss transitions

- Crossfade the bosses when switching eggs or Special categories. Ease the
  card to its new height and let another selection redirect the fade.
- Keep only the new roster interactive. Skip the animation with reduced
  motion or forced colors.

## December 29, 2026 — Raid party highlights

- Replace the 95% underline with a mint burst and double chevron in raid
  previews and the Pokédex. Strong Megas keep their blue and pink aura.
- Mark the XL booster with a rainbow candy. Keep the projection marker,
  the XL text in the selected counter’s details and a text fallback if
  the candy fails to load.

## December 29, 2026 — Returning to raid bosses

- Preserve the selected tier when Back brings the raid list under a
  stationary mouse. Open a hover preview only after the mouse moves.

## December 29, 2026 — Projected Candy XL boosts

- Replace the P on projected Candy XL boosts with a clock in raid previews
  and the Pokédex party. Spell out “Projected” in the selected counter’s
  details and screen reader label. Keep the clock if the candy fails to load.

## December 29, 2026 — Raid party percentages

- Round all six damage percentages to whole numbers in raid previews and
  the Pokédex party, including selected counter details. Keep the original
  ratings for sorting and the 95% highlight.

## December 29, 2026 — Raid counter moves

- Show the selected counter’s fast and charged moves below its name in
  raid previews and the Pokédex. Use the ranked moveset, localized names,
  move type icons and the existing asterisk for limited moves.
- Keep damage percentages and Candy XL indicators on the tiles and in
  their accessible labels.
- Open the selected counter’s Pokédex form on a second tap. Back returns
  to the original boss preview on touch devices.

## December 30, 2026 — Mega Glalie

- Include Super Max and Ice Beam+ in current rankings and the backup roster.
  Keep Mega Glalie’s regular Mega raid profile.
- Check the exact extra attack added to a released Mega after the official
  start against the Game Master and announcement. Warn when proof is missing.

## December 30, 2026 — Unreleased +move estimates

- Refit the October model with 23 verified base raid powers. At the reference
  inputs, 30 estimates drop by five, one rises by five and 34 stay the same.
- Keep published powers, source values, availability and native eDPS rules
  unchanged. Reproduce the fit and check the forecasts in the projection tests.

## December 30, 2026 — Raid party auras

- Reserve auras for counters at or above 95% before rounding in raid previews
  and the Pokédex. Remove the upper-right chevrons and keep the form and XL
  markers at every rating.
- Color the glow under each highlighted counter by its charged move type.
  Use rays for regular counters, violet wisps for Shadows and the existing
  blue and pink rings for Megas.

## December 30, 2026 — Pokédex links

- Open the exact form from raid previews, counter tiles, leaderboard sprites,
  Best Against matchups, Great League sprites and search warnings.
- Preview party moves on hover or keyboard focus. Click or press Enter to
  open the profile. On touchscreens, tap for moves and tap again to open.
- In short desktop windows, place the preview beside the boss when it
  fits there. Keep the tiles in place as counter names wrap.
- Link the whole tile for nearby species and alternate forms. Keep the
  shiny toggle on the current profile and preserve links to ranked levels
  and the selected language.

## December 30, 2026 — Transformation move evidence

- Record 96 game move IDs and show them in Data Audit and Copy details.
  Classify Rock Slide+ for Mega Aerodactyl and Dragon Pulse+ for Mega
  Tatsugiri as datamined assignments. Preserve their estimated powers.
- Check unnamed moves across 15 languages in app and remote text. Flag
  new names and Game Master definitions for review, including Primal and
  Ultra forms. Keep the checks separate from battle and release decisions.
- Schedule the freshness report for Fridays at 8:15 PM Pacific. Keep raid
  leaderboard refreshes, release checks and on-demand runs unchanged.

## December 30, 2026 — Automatic +move calibration

- Refit unknown powers on each battle data refresh using distinct verified
  permanent raid powers. Include confirmed pre-release moves and keep the
  existing checks for current availability.
- Preserve the original fit inputs during temporary boosts and show the
  number of verified powers alongside estimates.

## December 30, 2026 — Pokédex raid counters

- Combine the party and moveset list in a three-column grid with animated
  sprites, move type icons and the raid preview's 95% highlights.
- Keep one best build per form. Start with six counters and at most one
  compatible Level 4 booster. Expand to all forms in groups of 12 with
  optional Super Max and XL filters.
- Show the projection clock on future boosters and label projected catches
  separately. Use the short raid form names in profiles and counter links.
- Preserve the expanded list and counter position on Back, including
  matchups where a Pokémon counters itself.
- Use unframed sprites, corner badges and fitted move labels on all
  Pokédex entries. Show the name and rating on tap, hover or focus.
