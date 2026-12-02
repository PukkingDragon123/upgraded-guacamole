# FISHTOP

FISHTOP is a zoomed-in, skill-based Frutiger Aero fishing game built entirely from voxels. You play as a bubble
person in a little boat on a glossy, sunlit sea:
- Cast with the mouse.
- Spin a big glossy reel to keep the fish in the middle of the meter.
- Hit the big SHOCK button at the right moment for a critical zap.

Then fill your side-scrolling voxel tank with fish that earn Aero Bucks, and research better rods, boats, tanks and
seven oceans in The Lab.

All art (voxel world, fish, characters and rooms) is generated in code. The Alagard pixel font by Hewett Tsoi
(`assets/fonts/alagard.ttf`, embedded in the build) is used for titles, dialogue and 3D text. Every sound effect,
loop, ambience bed and music track is recorded audio embedded in the build (only the characters' dialogue voices are
synthesised: retro 8-bit chiptune voices, see below): sound effects, jingles and ambience from CC0 packs on OpenGameArt.org (Kenney, rubberduck
and many others) plus public-domain US National Park Service field recordings (whales, otters, geese, thunder), and
music by Memoraphile, Peachtea, cynicmusic, joth, TAD, umplix and Zane Little Music, all CC0; full list in
`assets/sfx/CREDITS.md`. Multiplayer is opt-in, and the game is fully playable offline.

## Play

| How | Command |
| --- | --- |
| In a browser | open `dist/index.html`, or `npm run serve` and visit http://localhost:5173 |
| As a desktop game window (Electron) | `npm install` then `npm run desktop` (window or fullscreen; see [docs/DESKTOP.md](docs/DESKTOP.md)) |

To build from source, run `npm install && npm run build`, which bundles `src/` into `dist/fishtop.js` with esbuild.

### Controls

- **Menu**: the big glossy hotbar at the bottom opens:
  - The Lab
  - Quests
  - Aquarium
  - FishDex
  - Satchel
  - Wardrobe
  - Map
  - Bait Shop
  - Bait
  - Multiplayer
  - Settings

  Settings has a Normal / Big / Huge UI size.

  A new game starts with only three buttons unlocked: **Bait Shop**, **Quests** and **Aquarium** (Settings is always
  there). The other buttons are locked slots with a padlock. To unlock one, **build** its little voxel prop in your tank:

  | Button | Build in the tank | Aero |
  | --- | --- | --- |
  | The Lab | Research Bench (the tutorial walks you through it) | 5 |
  | Satchel | Treasure Chest | 10 |
  | FishDex | Bookshelf | 15 |
  | Bait | Tackle Box | 15 |
  | Wardrobe | Mirror | 20 |
  | My Fish | Net Rack | 20 |
  | Map | Treasure Map Table | 40 |
  | Multiplayer | Phone Booth | 50 |
  | Workshop | Workbench | 60 |

  Hover a locked slot to see what to build. Click it to open the tank's build mode with that prop picked; the
  **Unlocks** tab of the build tray lists them all. When you place the prop, the button pops into the hotbar with a
  "NEW BUTTON!" moment, and it stays unlocked even if you move or store the prop later. Until then its keyboard
  shortcut does nothing. Bubbles' quests guide the first builds (Research Bench, Treasure Chest, Bookshelf, Map Table,
  Workbench), and side stories cover the rest. Saves from before this change keep every button they had already used.
- **Bait**: buy bait packs from Bubbles the toy grouper at the **Bait Shop** with Aero Bucks. Each bait is used up when a fish bites.
- **Fishing**: click the water to cast. Then:
  - **Hook**: wait for the big "!" and click (or press Space). If you click while the fish is only nibbling,
    you scare it off.
  - **Spin**: the fish pulls its marker to the left of the meter. To push it back to the right, spin the reel:
    circle the mouse, roll the wheel, or hold or tap `W`, `Up` or `R`. Keep the marker in the green middle zone
    to fill the catch bar. The longer you stay steady and the closer you stay to the centre, the faster the bar
    fills. Outside the zone the bar drains slowly. If you spin too slowly, the fish runs off to the left; if you
    spin too fast, the line goes tight on the right. Rare fish jitter and lunge, and arrows warn you first.
  - **Shock**: the big SHOCK button recharges by itself. When it's ready, the fish freezes and a spark sweeps
    across the meter, so you can stop spinning. Press `Space` (or click) as the spark crosses the gold notch for
    a CRITICAL hit: a big chunk of progress and a long stun. A press in the green zone is a weaker zap, and a
    press in the red ends backfires. Rod and Lab Reel & Shock upgrades give more power, more charges, faster
    recharge and a wider gold notch. At high tiers your shock also arcs as chain lightning.
  - **Bosses**: you fight bosses the same way, in three phases. In phase 2 the boss raises shields that only a
    shock can break. In phase 3 it enrages and critical hits do extra damage.
  - **Crates**: floating crates fight on the same meter. Hover the hook over one (corner brackets show) and click
    to snag it, then spin and shock as with a fish. Light wooden crates and bottles wobble, iron crates pull hard
    but steadily, and orbs dart about. Some crates are surprises. About 1 in 7 (15 %) **grows crab legs**: the meter goes
    jittery, sideways lunges come often and the bar drains twice as fast. If you lose one, it runs off across the
    seabed. About 1 in 12 (8 %) is a **MIMIC**: its lid flies open (teeth, tongue, eyes) and it fights like a mini-boss.
    It snaps CHOMP! to knock your marker aside, and at half way it clamps shut behind a shield that only a GOOD or
    CRITICAL shock cracks. Beating a mimic upgrades its loot one tier. Surprises are more common in later oceans and
    deep water. Watchful anglers can spot them first: a twitching, hopping crate has legs, and an eye peeking out
    from under the lid means a mimic. Landed crates go to your Satchel or the chest-cracking minigame as before.
  - **Line length**: your line only reaches so deep. Your first rod reaches the Sunlit Zone. At the limit the line
    goes taut, the hook stops and a MAX LINE sign shows. Better rods spool a little more line. In The Lab's Tackle
    row, **Longer Line** reaches the Twilight Zone, **Deep Spool** reaches the Midnight Zone and the top of the Abyss
    (where the bosses wait), and **Abyss Spool** reaches the floor. The Workshop's line spools add more (Braided,
    Glow, Titan). The rod card's LINE stat names the deepest zone you can reach.
- **Depth**: each ocean drops through sunlit, twilight, midnight and abyss zones. Use `Home`/`End`,
  `PageUp`/`PageDown` or the wheel to dive; a depth meter shows your zone. The camera follows your hook and
  catch; Ctrl/Alt + wheel or `+`/`-` changes the zoom.
- **Aquarium**: a 2D side-scrolling voxel tank, like the ocean. Drag, use the wheel, `A`/`D` or the arrow keys,
  or push the mouse to the edge to scroll. Press **Build** to place decor and buildings: building happens only
  inside the tank (`Q`/`E` rotate, `F` flips, `Delete` removes, `Esc` leaves build mode). Your first tank starts
  empty (clean sand, the back glass, water and the filter's bubbles), so every rock, plant and building in it is
  one you placed.
- **Keys**:
  - **Panels**: `L` The Lab, `Q` quests, `J` FishDex, `I` Satchel, `W` Wardrobe, `T` map, `B` bait,
    `S` Bait Shop, `O` multiplayer, `A` aquarium, `C` Workshop, `F` My Fish. A key works once its button is unlocked.
  - **Game**: `P` pause, `Esc` settings/close.

### The loop

Catch fish and keep them in your side-scrolling tank, where they earn **Aero Bucks** (even while you're away). Follow the
**quest lines**: 7 story chapters told by Bubbles the toy grouper, Professor Fizz, Marina and Captain Bloat.
Each chapter's boss charts the next ocean, and you fund the expedition in The Lab. The Quest Log (`Q`) has three tabs:
- **Story**: each chapter's main quests, plus about 15 optional side stories per chapter. Side stories cover species,
  weather, night fishing, depth zones, bait, flawless fights, the tank, the Workshop and the Lab.
- **Orders**: three new requests from the NPCs every day, with a bonus chest for filling all three. You can swap one
  order a day.
- **Milestones**: lifetime goals in tiers, such as fish caught, FishDex pages, perfect zaps and bosses beaten.

Side stories, orders and milestones are claimed with a **Claim** button. Pin one to the HUD tracker with **Track**.
The tracker hides off the right edge of the screen and slides in when a quest moves forward, when you pin
one, or when a chapter story is waiting. Hover it to keep it open; `Q` opens the full Quest Log.

### Currencies

The wallet in the top-right corner is a glossy 3D aqua glass slab with two counters:
- **Aero Bucks** (the water droplet) are the everyday money. Fish, your tank, crates and quests pay them. You spend
  them on bait, Lab research, crafting, tank gear and most cosmetics.
- **Byte Gems** (the faceted violet crystal) come **only from quests**:

  | Source | Byte Gems |
  | --- | --- |
  | Story quest | 2 |
  | Boss quest | 10 |
  | Side story | 3 |
  | Daily order | 1 |
  | Board Cleared bonus | 5 |
  | Milestone tier n | 3 x n (up to 15) |
  | Chapter finished | 10 + 5 x chapter |

  Spend Byte Gems to **skip timers** or on some cosmetics in the Wardrobe. You can skip Lab research ("Skip now" on a
  brewing node's card), Workshop crafting (the violet button on a bench) and egg clutches in the tank (the egg timer
  chip under the tank's top plate). The price follows the time left: about 1 gem per 30 seconds, and cheaper per
  minute for long timers. Older saves get a one-time welcome gift of 30 Byte Gems. Nothing costs real money.

Research in **The Lab**, a zoomed-in tree that grows out from the middle. Nodes you can't reach yet stay
black. Some key nodes are **sealed by a quest**: they show a padlock, chains and a quest scroll, and their card names the
quest, who gives it and a **Track quest** button. Finishing the quest breaks the seal. Sail to the **Workshop** to craft rods, tackle, bait, decor, boat parts and tank gear, and crack open chests
with a minigame.

### Progression

- **Prices climb steeply.** Lab research costs about 2.5-4 times more per tier:
  - The first upgrades take a catch or two.
  - A mid-game rod, boat or tank takes 10-25 minutes of fishing.
  - The top tier takes about an hour and a Golden Scale.
  - New rods, boats and tanks cost 1.5 times a tier's price. Workshop rods, tackle, rod tuning, boat parts, tank gear
    and buildings climb the same way.
- **New oceans are big, expensive expeditions.** Beating an ocean's boss charts the next ocean. Then you fund the trip in
  The Lab with a lot of Aero Bucks, rare materials from the ocean you're leaving and a few of its fish:

  | Ocean | Aero Bucks | Also needs |
  | --- | --- | --- |
  | Sunny Shallows | 600 | Turbine Shark beaten, driftwood, shells |
  | Frosty Fjord | 2,000 | Dragon-Karp beaten, sea glass, coral, a pearl, 2 Shallows fish |
  | Junkyard Reef | 5,000 | Ok Boomer Shark beaten, ice shards, pearls, sea glass, 2 Fjord fish |
  | Sunken Metropolis | 12,000 | Blue Screen Ray beaten, spring coils, gears, circuit boards, 3 fish |
  | Lava Rift | 28,000 | Main Character Marlin beaten, magnet stones, circuit boards, pearls, 3 fish |
  | The Deep Ocean | 65,000 | The Final Boss beaten, lava glass, ancient stones, an abyss crystal, 3 fish |

  The chapter's reward pays a big part of it (250 to 24,000 Aero Bucks). Fishing the rest takes about 5 minutes for the first
  trip and up to about an hour for The Deep Ocean.
- **Quests unlock research.** 39 Lab nodes need a quest finished as well as Aero Bucks and materials. For example:
  - The Glass Rod needs the Dragon-Karp beaten.
  - The Chrome Caster needs Marina's "Rust Bucket" job.
  - The Capacitor needs Fizz's "Spark Joy" zap study.
  - The Skiff needs Marina's Workshop fixed.
  - The Big Tank needs a filter ("Crystal Clear").

  Every sealed node's quest opens before or alongside that node's tier, and `node tools/progcheck.mjs` checks that
  nothing is a dead end.
- **Later oceans pay more.** Fish from each new ocean are worth more Aero Bucks: from 1x in the (OS)cean up to 4.2x in
  The Deep Ocean. This covers the catch bonus, the release value and tank income.
- **Bosses gate the top tiers.** Lab research from tier 6 up needs a boss trophy:
  - Tier 6: the Frosty Fjord boss.
  - Tier 7: the Junkyard Reef boss.
  - Tier 8: the Sunken Metropolis boss.
  - Tier 9: the Lava Rift boss.
  Finishing that boss's chapter also counts.
- **Every upgrade is noticeable.**
  - Each tank tier adds room, a bigger Aero Bucks rate and a longer offline cap.
  - Each boat adds bait slots, reel speed, Aero Bucks magnet range and rare-fish luck, up to the Submarine.
  - Each ocean pays more.
- **A next goal is always shown.** It is the next rod, tank or boat. Once the next ocean is charted, its expedition is the goal:
  - Each chapter has a quest for the next rod.
  - The Lab marks the goal with a green tag.
  - The Lab's centre card names the goal and what it still needs, including the quest that seals it (with Track quest).
  - Bubbles' tips name it too.
  - A toast pops up when you can afford it.
- **Fish food is unlocked as you go.** Reef Flakes are free. The other foods each have their own effect for about
  10 minutes after a fish eats them:

  | Food | How to unlock | Effect |
  | --- | --- | --- |
  | Reef Flakes | You start with them | Everyday food |
  | Pop Pellets | Research Pellet Press (Lab, Tank Life, tier 2) | Fills 35% more, hunger grows a third slower |
  | Bloodworms | Marina's side story "Worm Wrangler" (chapter 2) | Much happier fish, evolve 1.5x faster |
  | Brine Shrimp | Research Brine Hatchery (Lab, Tank Life, tier 4) | +10% AB/min, romance at lower happiness, shorter rest between clutches |
  | Golden Krill | Professor Fizz's side story "Golden Krill" (chapter 5) | +15% AB/min, eggs from a krill-fed parent mutate 2x (shiny 1.5x) |

  Locked foods are sealed in the Feed tray. Hover one to see how to unlock it; click it to open the Lab on its node or
  to track its quest. Feed all and the auto-feeder use your chosen food if you have it, else Reef Flakes. Feeding by
  hand counts for feeding quests too.
- **Old saves keep everything.** Anything already researched, crafted or bought stays yours. The new prices only
  apply to what is still ahead. Saves from before food unlocks keep the food they had picked, get Pop Pellets and
  Brine Shrimp if they researched past those nodes, and get Bloodworms once past chapter 2.

## What's inside

- **The title menu** greets you on every launch: a cinematic shot from directly behind your bubble person standing on
  their boat, rod up and out toward the horizon and the line out to the bobber, looking across the (OS)cean to the turbine hills (Bubbles bobbing alongside, gulls, leaping
  fish, glittering water), under the title **FISHTOP spelled with fish**: a clownfish F, seahorse I, an eel's S, koi H,
  tang T, a ring of pufferfish for the O and a parrotfish P that swim in, settle and now and then break formation.
  Continue / New Game / Settings / Credits with mouse or keys; the camera swoops into the game (or the opening).
  `?nomenu` (or `?skipintro`) skips it.
- **The opening** is a fully 3D, interactive voxel cinematic with real camera moves, bloom, depth of field,
  lens flares and splashes on the lens.
  - The camera crash-zooms in at key moments, and floating 3D voxel text appears in the Alagard font.
  - You answer with reply bubbles (click or press 1/2/3): pick your name, your boat paint and your first bait.
  - **Bubbles**, a chunky wind-up talking toy grouper in voxel art (big pouty lips, bulging eyes, a spiny dorsal fin, a
    silver wind-up key and a battery hatch), floats around the screen, flaps its hinged jaw in time with every
    line, points with a fin, puffs up when surprised, spins when happy, droops when sad and now and then swivels its toy
    head round to stare at you. It guides the opening and the tutorial and afterwards stays on as a hint helper.
- **Living water**: a wave simulation where casting, bites, jumps, fights, the boat's wake, rain and your mouse all
  make ripples. The boat and boxes float on the waves. A custom water surface and underwater shading add glints,
  foam, light rays and splashes.
- **Seven voxel oceans**, each with a glossy water shader, day and night following your real clock, weather,
  secrets and its own music:
  - **(OS)cean**: a flooded green-hill landscape with wind turbines, a green glass globe and a glass city in a
    water bubble.
  - **Sunny Shallows**
  - **Frosty Fjord**
  - **Junkyard Reef**
  - **Sunken Metropolis**
  - **Lava Rift**
  - **The Deep Ocean**
- **144 realistic voxel fish** plus dolphins, whales, orcas, seals and turtles in high-resolution voxel art, with
  natural eyes, glossy shine and see-through fins. Their names are internet and meme
  puns:
  - Wi-Fish
  - Stonks Salmon
  - Rickroll Rockfish
  - 404 Fish Not Found
  - Touch Grass Grouper
  - Squid Gamer
  - The Algorithm

  Gimmick fish:
  - the Turbine Shark has a spinning rotor
  - the Bubble Pufferfish has a soap-bubble body
  - the Sneakerhead walks in white high-tops
  - the Wakka Fish is a retro chomper that runs a grid eating pellets
  - the Flopikarp evolves in your tank

  The deep zones (twilight, midnight, abyss) under every ocean hold 33 creepier deep-sea species based on
  real animals, such as the Needle Drop Viperfish, Sleep Paralysis Seadevil, Goblin Mode Shark, Lore Accurate
  Frilled Shark, the Release-the-Kraken Giant Squid, the Hooked On You Colossal Squid, the Slime Season Hagfish,
  the Uno Reverse Anglerfish (it fishes with a line and hooks) and the trophy Backrooms Bigfin Squid. Their lures
  and eyes glow, and they snap at your hook. The deeper you go, the more of the scary ones turn up. At the very
  bottom of the abyss, only a maxed-out line reaches the Hadal Zone, home of the Rock Bottom Cusk Eel and the
  Mother of All Anglers. Deep fish fight with their own twist: hagfish slime makes your grip slippery, firefly
  squid blink the zone dark, Humboldt squid lunge again and again, and giant squid wrap your zone tight.
  Down there you may meet glowing schools, a passing giant tentacle, a bobbit worm striking from the floor, a
  Humboldt pack flashing past, or a huge eye opening right behind your hook (Settings > Deep scares turns the
  jump scares off).

  Fish also come with mutations, shinies and giants.
- **You are a bubble person**, with 140 cosmetics and a glossy wardrobe.
- **Boats**: seven eco boats with swappable hull, sail, flag, engine and decal.
- **NPCs**: Bubbles the toy grouper, Professor Fizz, Goldie, Pinch, Marina and Captain Bloat.
- **The aquarium**:
  - Six tank tiers, from the Nano Tank to the Mega Tank. Each Lab upgrade makes the tank wider and taller, holds
    more fish and earns more Aero Bucks.
  - The tank has front, middle and back voxel layers. A new tank starts empty: you add the plants, rocks, decor and buildings.
  - You can feed fish, breed them, decorate the tank and build in it. Five voxel foods (four of them unlocked as you
    progress) each have their own effect.
- **Multiplayer fishing** (opt-in): when the game is opened from its shared claude.ai link, you see other
  players' bubble people and boats in your ocean, their catches and their emotes. Fishing with other people in
  the same ocean gives up to +30% luck. Windows on one computer can also see each other.
- **Recorded audio** in WebAudio: CC0 / public-domain clips for every sound effect (variants, pitch jitter, no
  machine-gunning), seamless looping ambience beds per ocean and weather, and a looping CC0 track per ocean
  with crossfades (a procedural synth remains only as a fallback).
- **8-bit voices**: everyone talks in a synthesised retro chiptune voice (pulse waves with duty cycles, triangle,
  LFSR noise for consonants, little arpeggios on punctuation), one voice per character: the goofy, wobbly low guide,
  Professor Fizz's fast high bleeps, Marina's warm mid pulse, Captain Bloat's gruff growl, Dot's bit-crushed robot
  square, the player's bright chirp, the bosses' deep distorted rumble. Settings: Voices 8-bit / Off.

## Safety and privacy

- FISHTOP never reads, modifies or uploads your files. Saves stay in your browser's local storage.
- Multiplayer is off until you turn it on. It shares only the display name you choose and your in-game state
  (look, boat, ocean, catches, emotes). Everything received from other players is validated and treated as
  untrusted.
- The optional browser extension in `extension/` reads only element positions, never page text, and sends
  nothing anywhere.

## Development

```
src/core      math, colour, input, audio               src/gfx      fonts, voxel renderer, fish rig, props, particles, character, NPCs
src/world     ocean manager, camera follow, voxel biomes, floating boxes   src/fish     species, AI, spawner, traits
src/fishing   controller, reel, shock, events, catch flow  src/desktop  icon art library only
src/aquarium  tanks, Aero room, drops, decor             src/ui       Aero kit, HUD, panels, Lab
src/game      game loop, camera, save, Lab, rods, tutorial, intro   src/net      opt-in multiplayer
src/store     Bait Shop, bait, custom bait               src/build    buildings, crafting, crates, inventory
```

- `npm test` builds and plays the whole game headlessly in Chromium (Playwright). It covers:
  - the title menu (it clicks New Game)
  - skipping the opening
  - buying bait
  - fighting and landing the first fish, then the catch card
  - the jar and collecting Aero Bucks
  - starting the first Lab research
  - opening every panel
  - travelling to all seven oceans
  The test fails on any console error.
- `node tools/build.mjs --dev <name>` + `node tools/shot.mjs "dev/<name>.html" out.png` render the art preview
  pages in `src/dev/` (`menuscene` = the title menu scene + fish title, `fishtitle` = the fish title alone).
- URL flags: `?fresh` (new save), `?nomenu` (skip the title menu), `?skipintro` (skip the menu and the opening),
  `?menuhq` (full-quality menu scene even on a software GL rasteriser).
- Audio: after changing `assets/sfx` or `assets/music`, run `node tools/gen-samples.mjs` (embeds the OGGs) and
  then `node tests/audio-samples.mjs`, which checks that every sound name used in `src/` has a recording and plays
  them all, plus every loop, music track and ambience scene, headlessly without touching the synth fallback.
  `node tests/voices.mjs` makes every 8-bit character voice talk headlessly (lines, typed letters, arpeggios, the
  Voices: Off switch, channel reuse and release).
- Module contracts live in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
