import type { VisualTheme } from '../contracts/tenfold.types.ts';

const VALID_THEMES = new Set<VisualTheme>([
  'default',
  'obsidian',
  'toybox',
  'fieldcraft',
  'maker',
]);

const DESK_MAT_COLORS: Record<VisualTheme, string> = {
  obsidian: '#0E1117',
  toybox: '#EEF6FF',
  fieldcraft: '#E8E2D5',
  maker: '#D8DCE3',
  default: '#143A2F',
};

function normalizeTheme(raw: string | null | undefined): VisualTheme {
  if (!raw) return 'default';
  const lowered = raw.trim().toLowerCase();
  if (VALID_THEMES.has(lowered as VisualTheme)) {
    return lowered as VisualTheme;
  }
  return 'default';
}

export function parseVisualTheme(searchString?: string): VisualTheme {
  const query =
    searchString !== undefined
      ? searchString
      : typeof window !== 'undefined' && window.location
        ? window.location.search
        : '';

  if (!query) return 'default';

  const params = new URLSearchParams(query.startsWith('?') ? query.slice(1) : query);
  return normalizeTheme(params.get('visualTheme'));
}

export function applyVisualTheme(
  theme: VisualTheme,
  rootEl?: HTMLElement | null
): VisualTheme {
  const normalized = normalizeTheme(theme);

  if (rootEl && typeof rootEl.setAttribute === 'function') {
    rootEl.setAttribute('data-theme', normalized);
  }

  if (
    typeof document !== 'undefined' &&
    document.documentElement &&
    typeof document.documentElement.setAttribute === 'function'
  ) {
    document.documentElement.setAttribute('data-theme', normalized);
  }

  return normalized;
}

export function getDeskMatColor(theme: VisualTheme): string {
  return DESK_MAT_COLORS[normalizeTheme(theme)];
}
