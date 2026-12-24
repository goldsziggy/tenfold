/**
 * TENFOLD — Balance-Latch Counter Overlay
 * Pre-allocates 20 countable pip sockets and 0..9 tactile keypad once on mount.
 * Zero HTML string rebuilds and zero per-frame DOM allocations.
 */

import type { BalanceLatchState } from '../contracts/tenfold.types.ts';

export interface BalanceLatchCallbacks {
  onDigitInput: (digit: number) => void;
}

const MAX_LATCH_PIPS = 20;

export class BalanceLatchOverlay {
  private readonly container: HTMLElement;
  private readonly callbacks: BalanceLatchCallbacks;

  private readonly damageBadgeEl: HTMLSpanElement;
  private readonly promptEl: HTMLDivElement;
  private readonly pipRows: HTMLDivElement[] = [];
  private readonly pips: HTMLSpanElement[] = [];
  private readonly timerTrackWrapEl: HTMLDivElement;
  private readonly timerFillEl: HTMLDivElement;
  private readonly timerSecEl: HTMLSpanElement;
  private readonly cozyBadgeEl: HTMLDivElement;
  private readonly resultBannerEl: HTMLDivElement;
  private readonly keypadBtns: HTMLButtonElement[] = [];

  constructor(container: HTMLElement, callbacks: BalanceLatchCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.container.textContent = '';
    this.container.hidden = true;

    const card = document.createElement('div');
    card.className = 'tf-latch-card';

    const screwPositions = ['tl', 'tr', 'bl', 'br'] as const;
    for (let i = 0; i < screwPositions.length; i += 1) {
      const screw = document.createElement('span');
      screw.className = `tf-screw tf-screw-${screwPositions[i]}`;
      screw.setAttribute('aria-hidden', 'true');
      card.appendChild(screw);
    }

    // Hardware bezel header
    const header = document.createElement('div');
    header.className = 'tf-latch-header';

    const titleGroup = document.createElement('div');
    titleGroup.className = 'tf-latch-title-group';
    const warnLed = document.createElement('span');
    warnLed.className = 'tf-micro-led is-orange';
    warnLed.setAttribute('aria-hidden', 'true');
    const title = document.createElement('span');
    title.className = 'tf-latch-title';
    title.textContent = 'INCOMING STRIKE // BALANCE LATCH';
    titleGroup.append(warnLed, title);

    this.damageBadgeEl = document.createElement('span');
    this.damageBadgeEl.className = 'tf-latch-dmg-badge';
    this.damageBadgeEl.textContent = '-03 HP';

    header.append(titleGroup, this.damageBadgeEl);

    // Mechanical prompt readout inside recessed dark bezel
    const promptBezel = document.createElement('div');
    promptBezel.className = 'tf-latch-prompt-bezel';
    this.promptEl = document.createElement('div');
    this.promptEl.className = 'tf-latch-prompt';
    this.promptEl.textContent = 'MAKE 10 TO LATCH: [ 7 + _ ]';
    promptBezel.appendChild(this.promptEl);

    // 20 pre-allocated countable pip sockets (2 rows of 10 with 5-pip subitizing gap)
    const pipStage = document.createElement('div');
    pipStage.className = 'tf-latch-pip-stage';

    for (let r = 0; r < MAX_LATCH_PIPS / 10; r += 1) {
      const row = document.createElement('div');
      row.className = 'tf-latch-pip-row';
      for (let c = 0; c < 10; c += 1) {
        const pip = document.createElement('span');
        pip.className = 'tf-latch-pip';
        row.appendChild(pip);
        this.pips.push(pip);
      }
      pipStage.appendChild(row);
      this.pipRows.push(row);
    }

    // Mechanical tension progress bar + Cozy paused badge
    const timerZone = document.createElement('div');
    timerZone.className = 'tf-latch-timer-zone';

    this.timerTrackWrapEl = document.createElement('div');
    this.timerTrackWrapEl.className = 'tf-latch-timer-wrap';

    const track = document.createElement('div');
    track.className = 'tf-latch-timer-track';
    this.timerFillEl = document.createElement('div');
    this.timerFillEl.className = 'tf-latch-timer-fill';
    track.appendChild(this.timerFillEl);

    this.timerSecEl = document.createElement('span');
    this.timerSecEl.className = 'tf-latch-timer-sec';
    this.timerSecEl.textContent = '5.0s';

    this.timerTrackWrapEl.append(track, this.timerSecEl);

    this.cozyBadgeEl = document.createElement('div');
    this.cozyBadgeEl.className = 'tf-latch-cozy-badge';
    this.cozyBadgeEl.textContent = 'COZY STUDIO MODE — TIMER PAUSED';
    this.cozyBadgeEl.hidden = true;

    timerZone.append(this.timerTrackWrapEl, this.cozyBadgeEl);

    // Resolution feedback banner
    this.resultBannerEl = document.createElement('div');
    this.resultBannerEl.className = 'tf-latch-result';
    this.resultBannerEl.hidden = true;

    // Pre-allocated sculpted concave PBT keypad buttons 0..9
    const keypad = document.createElement('div');
    keypad.className = 'tf-latch-keypad';
    keypad.setAttribute('role', 'group');
    keypad.setAttribute('aria-label', 'Balance Latch Numeric Keypad');

    for (let d = 0; d <= 9; d += 1) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tf-keycap tf-latch-key';
      btn.textContent = String(d);
      const digitVal = d;
      btn.addEventListener('click', () => this.callbacks.onDigitInput(digitVal));
      keypad.appendChild(btn);
      this.keypadBtns.push(btn);
    }

    card.append(
      header,
      promptBezel,
      pipStage,
      timerZone,
      this.resultBannerEl,
      keypad
    );
    this.container.appendChild(card);
  }

  public update(latch: BalanceLatchState | null): void {
    if (!latch || !latch.active) {
      this.container.hidden = true;
      return;
    }

    this.container.hidden = false;
    this.damageBadgeEl.textContent = `-${latch.incomingDamage} HP`;

    // Prompt readout
    const blankSlot =
      latch.enteredValue !== null ? String(latch.enteredValue) : '_';
    if (latch.promptLabel && latch.promptLabel.trim().length > 0) {
      this.promptEl.textContent = latch.resolved
        ? `${latch.promptLabel} → [${blankSlot}]`
        : latch.promptLabel;
    } else if (latch.mode === 'sub_to_10') {
      this.promptEl.textContent = `SLICE TO ${latch.targetTotal}: [ ${latch.leftValue} - ${blankSlot} ]`;
    } else if (latch.mode === 'mul_array') {
      this.promptEl.textContent = `COMPLETE ARRAY ${latch.targetTotal}: [ ${latch.leftValue} × ${blankSlot} ]`;
    } else {
      this.promptEl.textContent = `MAKE ${latch.targetTotal} TO LATCH: [ ${latch.leftValue} + ${blankSlot} ]`;
    }

    // Countable pip sockets (up to 20)
    const isSub = latch.mode === 'sub_to_10';
    const isMul = latch.mode === 'mul_array';
    const maxVisible = isMul
      ? Math.max(10, Math.min(MAX_LATCH_PIPS, latch.leftValue + latch.missingAnswer))
      : Math.max(
          10,
          Math.min(
            MAX_LATCH_PIPS,
            isSub ? Math.max(latch.leftValue, latch.targetTotal) : latch.targetTotal
          )
        );
    const filledCount = isSub ? latch.targetTotal : latch.leftValue;
    const ghostStart = filledCount;
    const ghostEnd = Math.min(maxVisible, filledCount + latch.missingAnswer);

    for (let r = 0; r < this.pipRows.length; r += 1) {
      const rowStart = r * 10;
      this.pipRows[r].hidden = rowStart >= maxVisible;
      for (let c = 0; c < 10; c += 1) {
        const idx = rowStart + c;
        const pip = this.pips[idx];
        pip.hidden = idx >= maxVisible;
        const isFilled = idx < filledCount;
        const isGhost = idx >= ghostStart && idx < ghostEnd;

        pip.classList.toggle('is-filled-red', isFilled);
        pip.classList.toggle('is-ghost-orange', isGhost && !(latch.resolved && latch.success));
        pip.classList.toggle('is-latched', isGhost && latch.resolved && latch.success);
        pip.classList.toggle('is-empty', !isFilled && !isGhost);
      }
    }

    // Tension progress bar vs Cozy Mode badge
    this.timerTrackWrapEl.hidden = latch.cozyPaused;
    this.cozyBadgeEl.hidden = !latch.cozyPaused;
    if (!latch.cozyPaused) {
      const safeDur = Math.max(1, latch.durationMs);
      const pct = Math.max(0, Math.min(100, (latch.timeRemainingMs / safeDur) * 100));
      this.timerFillEl.style.width = `${pct.toFixed(1)}%`;
      this.timerFillEl.classList.toggle('is-urgent', pct < 30);
      this.timerSecEl.textContent = `${(Math.max(0, latch.timeRemainingMs) / 1000).toFixed(1)}s`;
    }

    // Result banner
    this.resultBannerEl.hidden = !latch.resolved;
    if (latch.resolved) {
      this.resultBannerEl.textContent = latch.success
        ? `EXACT LATCH! PARRIED STRIKE · COUNTER REBOUND`
        : `MISSED LATCH (NEEDED ${latch.missingAnswer}) · -${latch.incomingDamage} HP`;
      this.resultBannerEl.className = latch.success
        ? 'tf-latch-result is-success'
        : 'tf-latch-result is-miss';
    }

    // Keypad buttons 0..9
    for (let d = 0; d <= 9; d += 1) {
      const btn = this.keypadBtns[d];
      btn.disabled = latch.resolved;
      btn.classList.toggle('is-selected', latch.enteredValue === d);
      btn.classList.toggle(
        'is-correct',
        latch.resolved && latch.success && latch.missingAnswer === d
      );
    }
  }
}
