# **TENFOLD — Game Design, Risograph & OP-TEN Aesthetic, 150-Figura Blueprint & Asset Pipeline Specification**

The Pop-Up Math Construct Adventure

* **Studio Title:** TENFOLD (Subtitle: *The Pop-Up Math Construct Adventure*)  
* **Distribution Model:** 100% Standalone HTML5/TypeScript Game (`dist/tenfold.zip`, portable Vite \+ Phaser 3 / Canvas 2D hinged-cutout runtime for desktop browsers and sideloading into XploreOS)  
* **Target Hardware Baseline:** Locked 60fps (`<= 16.7ms` frame budget, `< 3.0 MB` cold boot, `< 115 MB` active RAM) on 2015 Retina MacBook Pro (`Intel i915`) and modern browsers  
* **Target Pedagogical Scope:** Kindergarten through Grade 3 Tactile Mathematics (Subitizing, Number Bonds to 10, Base-10 Place Value, Regrouping/Unbundling, Rectangular Arrays & Multiplication, Time/Coins/Measurement, and Unit Fractions)  
* **Locked Construct Roster:** 150 "Figuras" across 5 physical mathematical toy families (*Origami*, *Tangram*, *Domino*, *Metrolog*, *Ten-Block*)  
* **Distinctive Visual Identity:** Zero pixel art and zero dark-fantasy RPG chrome — 2.5D pop-up corrugated cardboard & beechwood diorama worlds paired with bold risograph-inked 2D hinged paper-cutout constructs and a light-putty Braun / Teenage Engineering (`OP-TEN`) hardware synthesizer HUD

# **Section 1: Executive Pitch & Studio Differentiation**

# **1.1 High Concept**

*TENFOLD* turns K-3 arithmetic, geometry, and place value into the literal physical mechanics of a pop-up toy diorama. Rather than interrupting an RPG with multiple-choice flashcard tollbooths (8 \+ 7 \= ?), players explore an unfolding architectural pop-up book on a sunlit drafting mat, snap and split proportional colored integer blocks along a magnetic synthesizer rail, measure spatial tile gaps across a numbered cardboard battle board, and fold wild mathematical toy constructs ("Figuras") into a 3-ring graph-paper binder by balancing their Stability to Exact Zero or Exact Ten.

# **1.2 Complete Separation From Glyphkin**

To ensure *TENFOLD* stands on its own as an unmistakable original game rather than a reskin of Glyphkin, every visual, mechanical, creature, and acoustic layer diverges intentionally:

| Design Pillar | Glyphkin (Reading & Touch Typing) | TENFOLD (Tactile K-3 Mathematics) |
| :---- | :---- | :---- |
| Visual Medium | 16-bit pixel art (`64x64` sprite grids, `48x48` tiles) | Crisp vector ink linework, risograph print grain & layered pop-up papercraft (zero pixel art) |
| Character Rigging | 4-frame discrete sprite-sheet swaps | Hinged 2D paper-cutout rigging (`3-5` layered WebP parts rotating on brass eyelet pivots) |
| UI Industrial Design | Matte dark-slate & riveted brass fantasy frames | Putty-white (`#F0F1F4`) Teenage Engineering / Braun synth deck, split-flap digits & 3-ring dot-grid binder |
| Creature Taxonomy | 360 elemental wildlife hybrids (*Ember, Tide, Terra, Volt, Gloom*) | 150 mathematical toy constructs ("Figuras") across *Origami, Tangram, Domino, Metrolog & Ten-Block* families |
| Combat Topology | Fixed side-by-side 3v3 real-time typing lanes | Numbered `1-10` Pop-Up Diorama Grid (*Into the Breach* \+ *Paper Mario* spatial number-line tactics) |
| Primary Input Loop | Full QWERTY word/phonics touch typing | Keyboard number row (`0-9`), `+` Snap, `-` Slice, `S` Split, `F` Fuse-10, `Arrows/WASD` & `Enter` Fire |
| Acoustic Identity | 16-bit chiptune & elemental blasts | Acoustic toy-box & OP-1 pocket-synth foley (cardstock creases, bakelite domino clacks, split-flap ticks, marimba/kalimba) |

# **Section 2: Visual & Industrial Design System ("Bauhaus Pop-Up x OP-TEN Console")**

# **2.1 Color System & Material Palette**

All surfaces avoid heavy GPU `backdrop-filter` blur, relying instead on crisp vector borders, tactile micro-textures, and opaque matte hardware panels:

* **Console Putty Enclosure (`#F0F1F4` / `#DCD8CE`):** Molded Braun / Teenage Engineering anodized light-putty instrument deck with `1px` machined seam borders (`#B8B5AC`) and recessed magnetic rail grooves (`#2B2E34`).  
* **Archival Graph Ivory (`#FAF7F0`):** 3-ring binder pages and risograph Figura blueprint cards printed with faint `16px` cyan-gray dot/quad grids.  
* **Drafting Mat Viridian (`#1B4D3E`):** Self-healing architectural cutting mat framing the pop-up storybook board with crisp white centimeter/inch edge markings.  
* **Corrugated Kraft & Beechwood (`#C89F72` / `#E3C598`):** Warm layered cardboard cliffs, balsa buildings, and laser-etched wooden number tiles.  
* **Bauhaus Accent & Block Tokens:**  
  * Signal Orange (`#FF5A1F`) — Primary `[ENTER · FIRE]` trigger cap, Exact-Bind locks, and active focus rings  
  * Cobalt Blueprint (`#2563EB`) — Spatial distance measurement arcs (`7 - 2 = GAP 5!`) and geometry angle callouts  
  * Mustard Ochre (`#E5A93C`) — Base-10 fused Ten-Rods and Gachapon capsule highlights  
  * Scarlet Fold (`#D14124`) — Enemy telegraph arcs and fraction crease lines  
  * Carbon Ink (`#1B1B1B`) — Bold `2px` technical pen outlines and split-flap display housings  
* **Proportional Integer Block Ramp (`1-10` Consistent Bar Colors):** Every integer block `1` through `10` renders at exact proportional pixel width (`N x 24px`) with consistent tactile color coding and high-contrast embossed numerals so learners subitize length and value simultaneously.

# **2.2 Hinged 2D Cutout Rigging & 60fps Intel i915 Discipline**

* **3-to-5 Layer Brass-Eyelet Rigs:** Instead of multi-megabyte frame-by-frame sheets, each Figura compiles into a compact `512x512` trimmed lossless WebP part sheet (`base_torso`, `head_dial`, `fore_limb`, `wing_flap`, `brass_eyelet`) animated at 60fps via GPU-accelerated 2D rotation/scale transforms and a grounded contact drop-shadow.  
* **Paper-Fold Squash & Flip:** Turning left/right performs a `140ms` *Paper Mario*\-style `scaleX(1 -> 0.08 -> -1)` cardstock flip accompanied by a crisp paper-flick audio cue.  
* **XploreOS 4-Theme Perimeter Compatibility:** When sideloaded into XploreOS with `?visualTheme=obsidian|toybox|fieldcraft|maker`, the outer studio backdrop mat subtly harmonizes with the child's OS theme (`#0E1117` obsidian desk mat, `#EEF6FF` toybox mat, `#E8E2D5` fieldcraft linen mat, `#D8DCE3` maker aluminum mat) while keeping the OP-TEN hardware deck and graph-paper binder crisp and high-contrast.

# **2.3 The "OP-TEN // Fold Engine" HUD & 3-Ring Figura Folio**

* **Top Split-Flap Telemetry Modules:** Compact putty-white hardware readouts mounted at top-left (`SQUAD HP` in `10`\-pip rows \+ active Figura tag) and top-right (`TARGET STABILITY` flip-tag \+ Exact Fold-Capture requirement), ticking mechanically like vintage airport split-flap boards.  
* **Bottom OP-TEN Synthesizer Deck:**  
  * **Left — Magnetic Snap-Block Rail:** Holds the player's dealt proportional integer blocks (e.g., `[3]`, `[2]`, `[5]`).  
  * **Center-Left — Sculpted PBT Operation Keycaps:** Physical-key prompts for `[+ SNAP]`, `[- SLICE]`, `[S SPLIT]` (slices any block like `[5]` into `[2] + [3]` or `[1] + [4]`), and `[x ARRAY]` (unlocked in Zone 4).  
  * **Center-Right — Split-Flap Equation Readout:** Real-time mechanical preview (`03 + 02 = 05 -> BULLSEYE!`) updating immediately as blocks snap onto the rail.  
  * **Far-Right — Signal-Orange `[ENTER · FIRE]` Trigger Key.**  
* **3-Ring Archival Binder (`TAB` / `ESC`):** Opens a crisp 3-ring graph-paper binder featuring tabbed family dividers (`ORIGAMI`, `TANGRAM`, `DOMINO`, `METROLOG`, `TEN-BLOCK`), risograph blueprint cards with Ten-Frame stat bars (`7/10`), holographic `EXACT-ZERO // VERIFIED` stamps, and the **Magnetic Block-Fusion Workbench** on the facing page.

# **Section 3: Core Gameplay Loop & Spatial Number-Line Combat**

# **3.1 The Numbered Diorama Grid (Into the Breach Meets Paper Mario)**

Combat unfolds on an unfolded corrugated-cardboard pop-up board (`10` numbered columns `1..10` across `3-4` tactical lanes, scaling from a single 1..10 number-line lane in Zone 1 up to multi-lane array grids in Zone 4):

* **Visible Gap Arithmetic:** If your lead Figura (**Tapelash**) stands on **Tile `2`** and wild **Clackstack** stands on **Tile `7`**, a glowing Cobalt Blueprint arc displays `7 - 2 = GAP 5` (or `2 + [ ? ] = 7` in scaffolded mode).  
* **Bullseye vs. Knockback Physics:**  
  * Forging an equation equal to the exact spatial gap (`[3] + [2] = 5`) lands a **Bullseye Strike** (`+2 Bonus Precision` \+ `+1 Ten-Charge`).  
  * Forging a larger sum (`[8] - [2]` gap overshoot of `+1` or `+2`) physically **knocks the target backward** by the remainder tiles—slamming foes into cardboard cliffs or lining up domino chain-collisions\!  
* **Transparent Small-Integer Health & Armor:** All HP (`6` to `40`), Stability (`5` to `30`), and Cardboard/Wood Armor (`1` to `9`) stay in transparent, countable `10`\-pip rows—never inflated `1,482` RPG stats.

# **3.2 Snap, Slice, Split & Base-10 Ten-Forge**

* **Pure Keyboard Manipulation:** Press `0-9` (or `1-4` slot hotkeys) to slide matching blocks onto the active equation rail, `+` to add/snap, `-` to subtract/slice, and `S` followed by a digit (`1..N-1`) to cleanly **Split** a block into two smaller complementary parts (e.g., splitting `[7]` into `[3] + [4]` so you can pair `[7_part:3]` with `[7]` to forge `10`\!).  
* **Ten-Forge Bonus:** Whenever two or more blocks on the rail sum to an **Exact `10`** (or multiple of `10` in Zone 2+), the blocks weld into a golden **`[10]` Base-10 Rod**, charging the squad's **Abacus Multiplier** and triggering dual-Figura combo traits.

# **3.3 Center-Stage "Balance Latch" Parry & Deterministic Fold-Capture**

* **Make-10 / Balance Latch Counter:** When an enemy telegraphs an incoming strike (e.g., `INCOMING 7-STRIKE!`), a central mechanical latch drops down displaying `7` red pips and `3` empty ghost sockets (`MAKE 10 TO LATCH: [ 7 + _ ]`). Pressing `3` snaps the missing block into the latch, negates the strike, and rebounds `3` force back. (**Cozy Studio Mode** pauses the latch timer completely for zero-pressure counting; later zones introduce `MAKE 20`, `15 - _ = 10`, and `3 x _ = 12` latches.)  
* **Exact-Zero / Exact-Ten Fold-Capture (Zero RNG Frustration):**  
  * Wild Figuras carry hanging paper Stability tags (e.g., `STABILITY: 10` or `8 HP + 2 ARMOR = 10`).  
  * Executing an equation that brings a wild Figura to **Exact `0` Remainder** (or matches its **Exact-10 Balance Tag**) triggers a tactile origami fold animation, stamps `EXACT-ZERO // VERIFIED`, and binds its blueprint card into your 3-ring Folio\!  
  * **Foil Stamp Variant (Pristine Equivalent):** Capturing a Figura in a single clean equation with zero wasted splits or backspaces awards a **Holographic Foil Blueprint** (`+1` starting Snap-Block speed and iridescent risograph foil trim).  
  * **Mercy Remainder Rule:** Overshooting a wild target leaves it wobbling at `1 Stability` ("1-Unit Remainder") rather than accidentally destroying it, letting young learners solve the final `[1]` tap cleanly.

# **Section 4: Dual Game Modes, Pop-Up Cities & Studio Economy**

# **4.1 Mode 1 — The 6-Zone Pop-Up Storybook Campaign**

Each region opens like a giant hardcover pop-up spread divided into a **Safe Architectural Model Plaza (City)** on the left page and **3 Unfolding Wild Diorama Zones** across ruler-bridges on the right page:

* **Proportional Math Architecture in Every City:** Buildings model real mathematical quantities visually (e.g., in *Decimal Boulevard*, the **Ones Kiosk** is a 1-window booth, the **Tens Rowhouse** stacks 10 windows high, and the **Hundreds Clockhall** displays a `10x10` window facade).  
* **The 3 Anchor Stations in Every Plaza:**  
  * **Origami Press Station (Free Healing & Re-Creasing):** Always 100% free—flattens crumpled Figuras back to full HP/Stability with a warm wooden press crank chime so players can never softlock at `0 Stamps`.  
  * **Gachapon Capsule & Drafting Shop (Currency Sink):** Spends earned **Folio Stamps** (earned from wild solutions, `+25%` Exact-Zero precision bonuses, and Boss Architect trials) on clear capsules dispensing **Snap-Block Stickers** (`Doubler`, `Even-Polish`, `Ten-Magnet`), field **Tape-Patches** (mid-zone HP mend), **Foil Calibration Compasses** (widens Counter-Latch windows), and **Toymaker Kid Outfits** (aprons, drafting visors, wooden set-squares).  
  * **Grand Architect Studio (Zone Gym):** Features 2 Apprentice Model-Makers and the Zone's human **Grand Architect** commanding a 3-Figura diorama squad.  
* **Unfolding World Shortcuts:** Solving bridge locks unfolds `1-10` yellow wooden carpenter-ruler bridges, rotating tangram turntables, and sliding base-10 elevators across layered cut-paper rivers.

# **4.2 Mode 2 — "The Looseleaf Drafts" (8-Node Roguelite Blueprint Runs)**

Accessible from the **Drafting Tube** on the Title Screen or inside any City's Clockhall:

* Pick **1 Toymaker Kit Class** (*Origami Folder*, *Tangram Geometer*, *Base-10 Engineer*, *Chrono Watchmaker*) \+ **1 Starting Figura** from your unlocked Folio blueprints.  
* Navigate a procedural **8-column architectural blueprint map** (*Wild Diorama*, *Magnetic Fusion Anvil*, *Balance Scale Trial*, *Gachapon Kiosk*, *Origami Press*, *Alpha Construct*, *Grand Architect Boss*), Fold-Capturing up to **2 additional squad Figuras** mid-run and collecting passive **Brass Protractor / Abacus Relics**.

# **Section 5: 6-Zone K-3 Mathematics Curriculum Spine**

| Pop-Up Zone & Safe Plaza | Grade / Math Spine Focus | Diorama Battlefield Mechanic | Grand Architect & Boss Ace |
| :---- | :---- | :---- | :---- |
| **Zone 1: Ten-Frame Table** (*Unitville Plaza*) | Subitizing `1-10`, Number Bonds to 10 (`7+3`, `6+4`), Even/Odd & Gap Counting | Single-lane & 2-lane `1-10` boards; Make-10 latches crack balsa Ten-Frame shields | **Architect Una** · Ace: *Decastag* (`10`\-antler wooden tangram stag) |
| **Zone 2: Decimal Boulevard** (*Placeport Square*) | Base-10 Place Value (`1s / 10s / 100s`), Teen Numbers & Bridging-10 (`8+7 = 10+5`) | Overflowing `10` Ones welds into heavy `[10]` Rod boulders that roll down lanes | **Architect Decima** · Ace: *Centuriox* (`10x10` mosaic hundred-flat bull) |
| **Zone 3: Unbundle Canyon** (*Regroup Gorge*) | Subtraction as Distance/Difference, Missing Subtrahends & Borrowing (`23 - 8`) | Recessed lock-shields require **Unbundling** a `[10]` Rod into ten `[1]` cubes | **Architect Minus** · Ace: *Subtramoth* (origami canyon moth with tear-away wings) |
| **Zone 4: Array Workshop** (*Gridiron Yard*) | Skip-Counting (`2s, 5s, 10s`), Equal Groups, Perimeter/Area & `x` Multiplication Arrays | `[x ARRAY]` keycap unlocks—slotting `[3] x [4]` stamps a `3x4` (`12`\-tile) area press\! | **Architect Tess** · Ace: *Polygridon* (interlocking Cuisenaire matrix golem) |
| **Zone 5: Pendulum Plaza** (*Chronos Exchange*) | Analog Clocks (`5-min` intervals), Coin Combinations (`1c, 5c, 10c, 25c`), Inches/cm & Weight | Rotating 12-hour dial platforms & twin-pan balance bridges requiring exact coin/weight parity | **Architect Horatio** · Ace: *Chronowl* (grand brass pendulum & protractor owl) |
| **Zone 6: Prism Conservatory** (*Euclid Atrium*) | Unit Fractions (`1/2, 1/3, 1/4, 1/8`), Symmetry, Angles (`45/90/180`) & Mystery `[ x ]` Equations | Origami prism beams split whole blocks into halves/quarters that recombine into whole bursts | **Master Geometer Euclid** · Ace: *Mobiuswyrm* (infinite folded ribbon dragon) |

# **Section 6: The 150-Figura Blueprint Taxonomy & Base-10 Fusion Evolution**

# **6.1 The 5 Physical Toy Families (5 x 30 \= 150 Figuras)**

Every Figura obeys the **Visible Quantity & Material Law**: zero generic elemental animals—every construct is built from a real mathematical manipulative whose value, sides, ticks, or fractions are directly countable on its body:

## **Origami Family (FG-001..030 · Folded Cardstock · Halving, Doubling & Fractions)**

* *Starter Line:* `Flapkit` (`2`\-fold paper fox) \-\> `Creasewing` (`4`\-panel kite hawk) \-\> `Cranefold` (`1/2` & `1/4` creased scarlet origami dragon).  
* *Representative Wilds:* `Boatlet` (folded newspaper skiff), `Pinwheelix` (`4`\-blade symmetry spinner), `Lotusfold` (`8`\-petal fraction bloom), `Boxfrog` (origami jumping cube).

## **Tangram Family (FG-031..060 · Stained Beechwood Polygons · Shapes, Angles & Area)**

* *Starter Line:* `Triling` (`3`\-sided wooden right-triangle sprinter) \-\> `Rhombuck` (`4`\-piece parallelogram runner) \-\> `Trigonix` (`7`\-piece stained-wood tangram stag displaying `45`, `90`, and `135` degree joints).  
* *Representative Wilds:* `Pentaturtle` (`5`\-sided parquetry tortoise), `Hexahive` (`6`\-sided tessellated bee construct), `Octoshield` (`8`\-sided stop-sign sentinel), `Kitehawk` (symmetric quadrilateral glider).

## **Domino Family (FG-061..090 · Cream-and-Ebony Bakelite Tiles · Subitizing, Doubles & Chains)**

* *Starter Line:* `Pipcub` (`[2|3]` 5-pip tumbling domino pup) \-\> `Doublesix` (`[6|6]` twin-shield boar) \-\> `Clackstack` (articulated bakelite domino-tile golem with live rearranging chest pips).  
* *Representative Wilds:* `Snakeeyes` (`[1|1]` twin-pip viper), `Tumbletrain` (`3`\-tile chain centipede), `Oddhopper` (asymmetric `[1|2]` cricket), `Spinnerox` (brass center-rivet domino rhino).

## **Metrolog Family (FG-091..120 · Brass, Steel Tape & Clear Acrylic · Length, Time, Weight & Money)**

* *Representative Star/Wilds:* `Tapelash` \-\> `Yardwyrm` (yellow steel tape-measure chameleon uncoiling a `1-10` inch numbered tongue), `Metrowl` (protractor-wing & pendulum owl), `Calipinch` (vernier-caliper crab), `Panbalance` (twin-brass-scale ankylosaur), `Quarterback` (`25c` embossed silver-coin beetle), `Minutemite` (`5`\-minute gear tick mouse).

## **Ten-Block Family (FG-121..150 · Snap-Together Base-10 / Cuisenaire Cubes · Place Value & Arrays)**

* *Magnetic Base-10 Evolution Line:* `Unit-Mite` (`[1]` single cube critter) \-\> fuse `10 x [1]` on the Magnetic Workbench \-\> `Rodtower-10` (`[10]` segmented ten-rod sentinel) \-\> fuse `10 x [10]` \-\> `Flatbastion-100` (`10x10` hundred-flat fortress turtle) \-\> `Kiloblock-1000` (endgame `10x10x10` golden cube titan).  
* *Representative Wilds:* `Fivebar` (mint `5`\-rod caterpillar), `Ninebridge` (`9`\-unit arch hound missing `1` cube to complete `10`), `Arraybot-3x4` (`12`\-cube rectangular crab).

# **Section 7: Standalone Architecture, Open MCP Tutor API & ElevenLabs Pipeline**

# **7.1 Standalone Runtime & window.TenfoldAPI (Open MCP Bridge)**

* **Decoupled Portable Bundle (`dist/tenfold.zip`):** Zero hard-coded XploreOS coins, timers, or Parent PINs. Saves, Folio blueprints, Gachapon unlocks, and missed-fact history persist locally in **IndexedDB** (`tenfold_save_v1`) with 1-click JSON Export/Import.  
* **Neutral Host Milestones (`window.TenfoldHost` / `postMessage`):** Emits generic events (`tenfold:milestone` for `zone_cleared`, `exact_zero_streak`, `base10_fusion`, `session_summary`) that XploreOS can listen to externally for `+15 Coin` Learn rewards without coupling core game code.  
* **Compass / GrokBot Missed-Fact Coaching (`window.TenfoldAPI` JSON-RPC 2.0):**  
  * When a child finishes a *Math-U-See* worksheet in `XplorePreview` or a *Wrap-Ups* drill and misses specific facts (e.g., `8 + 7 = 15` or `14 - 6 = 8`), `Compass` calls `window.TenfoldAPI.blocks.queueTargetFacts([{ op: 'add', a: 8, b: 7 }, { op: 'sub', a: 14, b: 6 }])`.  
  * *TENFOLD*'s block dealer seamlessly weights upcoming hands and Counter-Latches so the learner organically splits `[7]` into `[2] + [5]` to bridge `[8] + [2] = [10] + [5] = 15` in battle\!  
  * Also exposes `state.getSnapshot()`, `board.getTacticalGap()`, `folio.queryBlueprints({ family, mathSkill })`, and `run.startCustomDraft({ zone, targetSkill, cozyMode })`.

# **7.2 ElevenLabs (ElevenAI) Vector-Cutout & Acoustic Foley Pipeline**

* **Risograph & Vector-Cutout Art Generation (`scripts/gen-figuras-elevenai.mjs` \+ `sharp`):**  
  * Generate `1:1` `1K` (`Variations = 1`) bold-inked cel-shaded vector/risograph construct sheets on flat `#00FF00` or `#FF00FF` chroma backgrounds (strictly prompting *"zero pixel art, clean bold `#1B1B1B` technical pen ink outlines, flat risograph paper & beechwood texture, isolated construct"*), anchored to `Cranefold` / `Tapelash` style references.  
  * Compile via `sharp` into crisp trimmed WebP cutout atlases (`public/assets/figuras/<id>.webp` \+ hinge pivot JSON `<id>.json`), keeping each construct under `35 KB` and lazy-streaming per Zone (`<= 20` Figuras resident in VRAM).  
* **Acoustic Toy-Box & OP-1 Synth Audio (`scripts/gen-audio-elevenai.mjs` \+ `ffmpeg`):**  
  * **Mono `1ch 48 kHz` Opus `.ogg` (`-18 LUFS`, `< 4ms` head silence, `<= 8 KB`):** Crisp cardstock fold snaps, wooden block magnetic clicks, bakelite domino clacks, vintage split-flap digit ticks, carpenter tape-measure zip/retract, Gachapon crank turns, and 150 short toy-construct mechanical/origami vocalizations (`duration_seconds: 0.8-1.0`).  
  * **Stereo `2ch 48 kHz 72 kbps` Opus `.ogg` (`-19 LUFS`):** Tactile acoustic-electronic instrumental loops (`eleven_music_v2_5`, `120s`, `loop: true`) blending felt marimba, thumb kalimba, wooden percussion, and warm Teenage Engineering OP-1 pocket-synth arpeggios across all 6 Pop-Up Zones.

