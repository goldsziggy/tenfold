# TENFOLD — Third-Party & Original Asset Licenses

TENFOLD ships 100% standalone and offline-capable with **zero external CDN assets**, **zero unlicensed third-party media**, and **zero pixel art**. All runtime visual and audio assets in `public/assets/` are generated deterministically by project-owned build scripts or licensed under CC0-1.0 / MIT.

## 1. Runtime Visual & Audio Assets (`public/assets/`)

| Asset Group | Path | License | Origin / Pipeline |
| :--- | :--- | :--- | :--- |
| 15 Hinged 2D Figura Cutout Sheets & Rig Manifests | `public/assets/figuras/*.webp`, `*.json` | MIT (Project Original) | Procedural Bauhaus Pop-Up x Risograph vector-ink SVG sources (`Assets/raw-svg/*.svg`) compiled via `scripts/build-fallback-cutouts.mjs` and `sharp`. |
| Front Cover Art (`480x720`) | `public/assets/cover_2x3.webp` | MIT (Project Original) | Procedural Bauhaus Pop-Up vector SVG (`Assets/raw-svg/cover_2x3.svg`) compiled via `scripts/build-fallback-cutouts.mjs`. |
| Tactile Paper, Cardboard, Wood & Cutting Mat Micro-Textures | `public/assets/textures/*.webp` | CC0-1.0 (Public Domain) | Seamless 256×256 procedural tileable micro-textures (`risograph_grain`, `kraft_cardboard`, `beechwood_grain`, `viridian_mat`) baked locally via `scripts/fetch-bake-open-assets.mjs`. |
| Acoustic Toy-Box SFX & Zone 1 Felt-Marimba Loop | `public/assets/audio/*.ogg` | MIT (Project Original) | Procedural 48 kHz PCM synthesis encoded with `libopus` via `ffmpeg` in `scripts/build-fallback-cutouts.mjs`; mastered checksums recorded in `Assets/audio-ledger/opus-ledger.json`. |

## 2. Optional Milestone 2 ElevenLabs Generation Pipelines

The repository includes opt-in Milestone 2 CLI scripts (`scripts/gen-figuras-elevenai.mjs` and `scripts/gen-audio-elevenai.mjs`) for upgrading cutouts and acoustic foley using a developer-supplied `ELEVENLABS_API_KEY`. No API keys or proprietary third-party downloads are bundled in this repository; both scripts support `--dry-run` validation offline.

## 3. Build & Runtime Toolchain Dependencies

| Package / Tool | License | Purpose |
| :--- | :--- | :--- |
| `sharp` (and bundled `libvips`) | Apache-2.0 / LGPL-3.0 | Offline build-time SVG rasterization, WebP compression, and chroma-key atlas packing (`devDependency` only; not bundled in runtime output). |
| `ffmpeg` / `libopus` | LGPL-2.1+ / BSD-3-Clause | Offline build-time audio loudness normalization (`loudnorm`) and Opus `.ogg` encoding (`dev` toolchain only). |
| `vite` | MIT | Development server and standalone ES module production bundler. |
| `typescript` | Apache-2.0 | Static type checking (`tsc --noEmit`). |
| `vitest` | MIT | Unit and contract test runner. |
| `archiver` | MIT | Standalone `dist/tenfold.zip` packager. |
| `fake-indexeddb` | Apache-2.0 | Deterministic IndexedDB test shim for save persistence tests. |
| `playwright-core` | Apache-2.0 | End-to-end headless verification harness. |
