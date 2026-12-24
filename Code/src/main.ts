import './styles/tokens.css';
import './styles/opten.css';
import './styles/folio.css';
import { GameCoordinator } from './app/GameCoordinator.ts';

function ensureInlineFavicon(): void {
  if (typeof document === 'undefined' || document.querySelector('link[rel~="icon"]')) {
    return;
  }
  const link = document.createElement('link');
  link.rel = 'icon';
  link.type = 'image/svg+xml';
  link.href =
    'data:image/svg+xml,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#1B4D3E"/><rect x="4" y="4" width="24" height="24" rx="4" fill="#E5A93C" stroke="#1B1B1B" stroke-width="2"/><text x="16" y="21" text-anchor="middle" font-family="monospace" font-weight="900" font-size="13" fill="#1B1B1B">10</text></svg>'
    );
  document.head.appendChild(link);
}

function boot(): void {
  ensureInlineFavicon();
  const coordinator = new GameCoordinator();
  void coordinator.start();
}

ensureInlineFavicon();

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
