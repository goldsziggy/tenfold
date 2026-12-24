/**
 * TENFOLD — Unified Hardware Keyboard Controller
 * Single window keydown/keyup/blur listener with mode-aware semantic dispatch.
 */

import type { GameMode, RailOp } from '../contracts/tenfold.types.ts';

export interface KeyboardCallbacks {
  getMode: () => GameMode;
  onDigit: (digit: number) => void;
  onOp: (op: RailOp) => void;
  onSplit: () => void;
  onFuse: () => void;
  onConfirm: () => void;
  onInteract: () => void;
  onUndo: () => void;
  onToggleFolio: () => void;
  onEscape: () => void;
  onTapePatch: () => void;
  onToggleCozy: () => void;
  onCycleLeft: () => void;
  onCycleRight: () => void;
}

type MoveKey = 'up' | 'down' | 'left' | 'right';

export class KeyboardController {
  private readonly callbacks: KeyboardCallbacks;
  private readonly heldMove = new Set<MoveKey>();
  private readonly onKeyDownBound: (evt: KeyboardEvent) => void;
  private readonly onKeyUpBound: (evt: KeyboardEvent) => void;
  private readonly onBlurBound: () => void;

  constructor(callbacks: KeyboardCallbacks) {
    this.callbacks = callbacks;
    this.onKeyDownBound = (evt) => this.handleKeyDown(evt);
    this.onKeyUpBound = (evt) => this.handleKeyUp(evt);
    this.onBlurBound = () => this.clearHeldKeys();

    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('blur', this.onBlurBound);
  }

  public getMovementVector(): { dx: number; dy: number } {
    if (this.callbacks.getMode() !== 'overworld') {
      return { dx: 0, dy: 0 };
    }
    let dx = 0;
    let dy = 0;
    if (this.heldMove.has('left')) dx -= 1;
    if (this.heldMove.has('right')) dx += 1;
    if (this.heldMove.has('up')) dy -= 1;
    if (this.heldMove.has('down')) dy += 1;

    if (dx !== 0 && dy !== 0) {
      const inv = 0.70710678;
      dx *= inv;
      dy *= inv;
    }
    return { dx, dy };
  }

  public isMoving(): boolean {
    return this.callbacks.getMode() === 'overworld' && this.heldMove.size > 0;
  }

  public clearHeldKeys(): void {
    this.heldMove.clear();
  }

  public destroy(): void {
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('blur', this.onBlurBound);
    this.heldMove.clear();
  }

  private isEditableTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) {
      return false;
    }
    const tag = target.tagName;
    return (
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      target.isContentEditable
    );
  }

  private mapOverworldMoveKey(key: string): MoveKey | null {
    switch (key) {
      case 'w':
      case 'W':
      case 'ArrowUp':
        return 'up';
      case 's':
      case 'S':
      case 'ArrowDown':
        return 'down';
      case 'a':
      case 'A':
      case 'ArrowLeft':
        return 'left';
      case 'd':
      case 'D':
      case 'ArrowRight':
        return 'right';
      default:
        return null;
    }
  }

  private handleKeyDown(evt: KeyboardEvent): void {
    if (evt.ctrlKey || evt.metaKey || evt.altKey) {
      return;
    }

    const key = evt.key;
    if (this.isEditableTarget(evt.target)) {
      if (key === 'Escape' && evt.target instanceof HTMLElement) {
        evt.target.blur();
        evt.preventDefault();
        this.callbacks.onEscape();
      }
      return;
    }

    const mode = this.callbacks.getMode();

    // Global navigation keys
    if (key === 'Tab') {
      evt.preventDefault();
      if (mode === 'overworld' || mode === 'battle' || mode === 'folio') {
        this.clearHeldKeys();
        this.callbacks.onToggleFolio();
      }
      return;
    }

    if (key === 'Escape') {
      evt.preventDefault();
      this.clearHeldKeys();
      this.callbacks.onEscape();
      return;
    }

    // Overworld movement & interaction
    if (mode === 'overworld') {
      const moveDir = this.mapOverworldMoveKey(key);
      if (moveDir) {
        if (key.startsWith('Arrow')) {
          evt.preventDefault();
        }
        this.heldMove.add(moveDir);
        return;
      }
      if (key === ' ' || key === 'Enter') {
        evt.preventDefault();
        this.callbacks.onInteract();
        return;
      }
      if (key === 'h' || key === 'H') {
        evt.preventDefault();
        this.callbacks.onTapePatch();
        return;
      }
      if (key === 'c' || key === 'C') {
        evt.preventDefault();
        this.callbacks.onToggleCozy();
        return;
      }
      return;
    }

    // Title screen confirm
    if (mode === 'title') {
      if (key === 'Enter' || key === ' ') {
        evt.preventDefault();
        this.callbacks.onConfirm();
      }
      return;
    }

    // Cozy toggle across active modes
    if (key === 'c' || key === 'C') {
      evt.preventDefault();
      this.callbacks.onToggleCozy();
      return;
    }

    // Left / Right cycling for targets, binder cards, station or draft nodes
    if (key === 'ArrowLeft') {
      evt.preventDefault();
      this.callbacks.onCycleLeft();
      return;
    }
    if (key === 'ArrowRight') {
      evt.preventDefault();
      this.callbacks.onCycleRight();
      return;
    }

    // Digits 0..9
    if (key.length === 1 && key >= '0' && key <= '9') {
      evt.preventDefault();
      this.callbacks.onDigit(Number(key));
      return;
    }

    // Battle-specific and Folio-specific mechanical keycaps
    if (mode === 'battle') {
      if (key === '+' || key === '=') {
        evt.preventDefault();
        this.callbacks.onOp('+');
        return;
      }
      if (key === '-' || key === '_') {
        evt.preventDefault();
        this.callbacks.onOp('-');
        return;
      }
      if (key === 'x' || key === 'X' || key === '*') {
        evt.preventDefault();
        this.callbacks.onOp('x');
        return;
      }
      if (key === 's' || key === 'S') {
        evt.preventDefault();
        this.callbacks.onSplit();
        return;
      }
      if (key === 'f' || key === 'F') {
        evt.preventDefault();
        this.callbacks.onFuse();
        return;
      }
      if (key === 'h' || key === 'H') {
        evt.preventDefault();
        this.callbacks.onTapePatch();
        return;
      }
      if (key === 'Backspace') {
        evt.preventDefault();
        this.callbacks.onUndo();
        return;
      }
      if (key === 'Enter') {
        evt.preventDefault();
        this.callbacks.onConfirm();
        return;
      }
      if (key === ' ') {
        evt.preventDefault();
        this.callbacks.onInteract();
        return;
      }
      return;
    }

    if (mode === 'folio') {
      if (key === 'f' || key === 'F') {
        evt.preventDefault();
        this.callbacks.onFuse();
        return;
      }
      if (key === 'Enter' || key === ' ') {
        evt.preventDefault();
        this.callbacks.onConfirm();
      }
      return;
    }

    // Station / Drafts modals
    if (key === 'Enter' || key === ' ') {
      evt.preventDefault();
      this.callbacks.onConfirm();
    }
  }

  private handleKeyUp(evt: KeyboardEvent): void {
    const moveDir = this.mapOverworldMoveKey(evt.key);
    if (moveDir) {
      this.heldMove.delete(moveDir);
    }
  }
}
