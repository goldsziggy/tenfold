# TENFOLD — The Pop-Up Math Construct Adventure

> **Bauhaus Pop-Up x OP-TEN Console** · Standalone HTML5/TypeScript K-3 Tactile Mathematics Tactics & Construct-Catcher RPG

![TENFOLD OP-TEN Battle Concept](Artifacts/reference/02_opten_battle.jpg)

## Overview

**TENFOLD** turns K-3 arithmetic, geometry, and Base-10 place value into the physical mechanics of an unfolding corrugated-cardboard and beechwood pop-up diorama paired with a molded putty-white Braun / Teenage Engineering **OP-TEN** hardware synthesizer deck.

- **Zero pixel art, zero dark-fantasy chrome:** Crisp `2px #1B1B1B` technical-pen vector linework, risograph paper grain, self-healing viridian cutting mat (`#1B4D3E`), and hinged 2D paper-cutout constructs ("Figuras") animated on brass eyelet pivots.
- **Spatial Number-Line Combat:** Measure glowing Cobalt Blueprint gaps (`7 - 2 = GAP 5!`), snap/slice/split proportional `N × 24px` integer blocks, weld Base-10 Ten-Rods, parry via center-stage **Make-10 Balance Latches** (with zero-pressure **Cozy Studio Mode**), and deterministically **Exact-Zero / Exact-Ten Fold-Capture** wild Figuras into your 3-ring graph-paper **Figura Folio**.
- **Two Modes:**
  1. **Pop-Up Storybook Campaign (Zone 1: Ten-Frame Table / Unitville Plaza):** Explore the open hardcover spread, unfold `1–10` yellow carpenter-ruler bridges, heal free at the **Origami Press**, spin the **Gachapon Part Shop**, fuse `10 × [1] Unit-Mite → [10] Rodtower-10`, and challenge **Grand Architect Una & Decastag**.
  2. **The Looseleaf Drafts:** 8-node procedural roguelite blueprint runs with 4 Toymaker Kit classes and brass studio relics.
- **Intel i915 60fps Discipline & Standalone Bundle:** `< 3.0 MB` cold-boot payload, `<= 20` Figura atlases in LRU cache, 0 mid-battle `innerHTML` rebuilds, 0 CSS `backdrop-filter` blurs, IndexedDB (`tenfold_save_v1`) persistence with 1-click JSON Export/Import, `?visualTheme=obsidian|toybox|fieldcraft|maker` harmonization, and `window.TenfoldAPI` (JSON-RPC 2.0) + `window.TenfoldHost` neutral milestone bus.

## Workspace Layout

- [`Artifacts/`](Artifacts/) — Reference design boards, Playwright QA screenshots, and frame-budget reports
- [`Assets/`](Assets/) — Raw vector cutout sources, hinge rig specs, and audio mastering ledgers
- [`Code/`](Code/) — Vite + TypeScript repository producing `dist/tenfold.zip`
- [`docs/GDD.md`](docs/GDD.md) — Full Game Design, Risograph & OP-TEN Aesthetic, and 150-Figura Blueprint Specification

## Quick Start

```bash
cd Code
pnpm install
pnpm run build:assets
pnpm run dev
```

## Build, Test & Package

```bash
cd Code
pnpm run typecheck
pnpm run test
pnpm run build:zip   # Produces Code/dist/tenfold.zip (offline-audited)
pnpm run test:e2e    # Runs Playwright 1280x800 visual & frame-budget QA
```
