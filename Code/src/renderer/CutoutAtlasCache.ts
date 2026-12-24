import type { CutoutRigManifest, FiguraFamily } from '../contracts/tenfold.types.ts';
import { FIGURA_BY_ID } from '../data/zone1.manifest.ts';

export const MAX_RESIDENT = 20;

export interface CutoutAtlasEntry {
  assetId: string;
  manifest: CutoutRigManifest;
  image: HTMLImageElement | null;
  loaded: boolean;
  lastUsed: number;
}

interface InternalAtlasRecord extends CutoutAtlasEntry {
  status: 'loading' | 'loaded' | 'fallback';
}

function buildFallbackManifest(assetId: string): CutoutRigManifest {
  const bp = FIGURA_BY_ID[assetId];
  const family: FiguraFamily = bp ? bp.family : 'ORIGAMI';
  const name = bp ? bp.name : assetId;

  return {
    id: assetId,
    name,
    family,
    sheetUrl: `./assets/figuras/${assetId}.webp`,
    sheetWidth: 256,
    sheetHeight: 256,
    logicalWidth: 120,
    logicalHeight: 132,
    groundY: 118,
    parts: [],
  };
}

/**
 * Per-zone lazy LRU cache for hinged 2D paper-cutout Figura atlases.
 * Strictly capped at MAX_RESIDENT (20) entries to keep 2015 Intel i915 VRAM flat.
 */
export class CutoutAtlasCache {
  private readonly maxEntries: number;
  private readonly cache = new Map<string, InternalAtlasRecord>();
  private readonly failedIds = new Set<string>();
  private tickCounter = 0;

  constructor(maxEntries: number = MAX_RESIDENT) {
    this.maxEntries = Math.max(1, maxEntries);
  }

  public getResidentCount(): number {
    return this.cache.size;
  }

  public getMaxEntries(): number {
    return this.maxEntries;
  }

  public preloadZone(assetIds: string[]): void {
    const limit = Math.min(assetIds.length, this.maxEntries);
    for (let i = 0; i < limit; i += 1) {
      const id = assetIds[i];
      if (id) {
        this.get(id);
      }
    }
  }

  public get(assetId: string): CutoutAtlasEntry | null {
    if (!assetId) {
      return null;
    }

    const existing = this.cache.get(assetId);
    if (existing) {
      this.touch(assetId, existing);
      return existing;
    }

    const record: InternalAtlasRecord = {
      assetId,
      manifest: buildFallbackManifest(assetId),
      image: null,
      loaded: false,
      lastUsed: ++this.tickCounter,
      status: this.failedIds.has(assetId) ? 'fallback' : 'loading',
    };

    this.evictIfFull();
    this.cache.set(assetId, record);

    if (record.status === 'loading') {
      this.startLoad(assetId, record);
    }

    return record;
  }

  public clear(): void {
    this.cache.clear();
  }

  private touch(assetId: string, record: InternalAtlasRecord): void {
    record.lastUsed = ++this.tickCounter;
    // Re-insert so Map iteration order matches LRU (oldest first)
    this.cache.delete(assetId);
    this.cache.set(assetId, record);
  }

  private evictIfFull(): void {
    while (this.cache.size >= this.maxEntries) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      const evicted = this.cache.get(oldestKey);
      if (evicted && evicted.image) {
        evicted.image.onload = null;
        evicted.image.onerror = null;
        evicted.image = null;
      }
      this.cache.delete(oldestKey);
    }
  }

  private startLoad(assetId: string, record: InternalAtlasRecord): void {
    if (typeof fetch !== 'function' || typeof Image === 'undefined') {
      record.status = 'fallback';
      return;
    }

    const jsonUrl = `./assets/figuras/${assetId}.json`;
    fetch(jsonUrl)
      .then((res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        return res.json() as Promise<CutoutRigManifest>;
      })
      .then((manifest) => {
        if (this.cache.get(assetId) !== record) {
          return;
        }
        if (!manifest || !Array.isArray(manifest.parts)) {
          record.status = 'fallback';
          this.failedIds.add(assetId);
          return;
        }

        record.manifest = manifest;
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => {
          if (this.cache.get(assetId) !== record) {
            return;
          }
          if (img.naturalWidth > 0 && img.naturalHeight > 0) {
            record.image = img;
            record.loaded = true;
            record.status = 'loaded';
          } else {
            record.status = 'fallback';
            this.failedIds.add(assetId);
          }
        };
        img.onerror = () => {
          if (this.cache.get(assetId) !== record) {
            return;
          }
          record.image = null;
          record.loaded = false;
          record.status = 'fallback';
          this.failedIds.add(assetId);
        };
        img.src = manifest.sheetUrl || `./assets/figuras/${assetId}.webp`;
      })
      .catch(() => {
        record.status = 'fallback';
        record.loaded = false;
        this.failedIds.add(assetId);
      });
  }
}
