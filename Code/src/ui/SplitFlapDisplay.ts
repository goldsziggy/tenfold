/**
 * TENFOLD — Pre-allocated Mechanical Split-Flap Character Display
 * Zero DOM allocations and zero HTML string rebuilds after construction.
 */

export interface SplitFlapOptions {
  className?: string;
  align?: 'left' | 'right' | 'center';
  initialText?: string;
  ariaLabel?: string;
}

export class SplitFlapDisplay {
  public readonly element: HTMLDivElement;
  public readonly length: number;

  private readonly align: 'left' | 'right' | 'center';
  private readonly cells: HTMLSpanElement[];
  private readonly prevChars: string[];
  private readonly flipPhase: boolean[];
  private currentText = '';

  constructor(length: number, options: SplitFlapOptions = {}) {
    this.length = Math.max(1, Math.floor(length));
    this.align = options.align ?? 'left';

    this.element = document.createElement('div');
    this.element.className = options.className
      ? `tf-split-flap ${options.className}`
      : 'tf-split-flap';
    this.element.setAttribute('role', 'status');
    if (options.ariaLabel) {
      this.element.setAttribute('aria-label', options.ariaLabel);
    }

    this.cells = new Array<HTMLSpanElement>(this.length);
    this.prevChars = new Array<string>(this.length);
    this.flipPhase = new Array<boolean>(this.length);

    for (let i = 0; i < this.length; i += 1) {
      const cell = document.createElement('span');
      cell.className = 'tf-flap-cell is-blank';
      cell.setAttribute('aria-hidden', 'true');
      cell.textContent = '\u00A0';
      this.element.appendChild(cell);
      this.cells[i] = cell;
      this.prevChars[i] = ' ';
      this.flipPhase[i] = false;
    }

    if (options.initialText !== undefined) {
      this.setText(options.initialText, false);
    }
  }

  public getText(): string {
    return this.currentText;
  }

  public setText(rawText: string, animate = true): void {
    const upper = rawText.toUpperCase();
    const formatted = this.formatText(upper);
    if (formatted === this.currentText) {
      return;
    }
    this.currentText = formatted;
    this.element.setAttribute('aria-valuetext', upper.trim());

    for (let i = 0; i < this.length; i += 1) {
      const nextChar = formatted[i] ?? ' ';
      if (nextChar === this.prevChars[i]) {
        continue;
      }
      this.prevChars[i] = nextChar;
      const cell = this.cells[i];
      const isBlank = nextChar === ' ';
      cell.textContent = isBlank ? '\u00A0' : nextChar;
      cell.classList.toggle('is-blank', isBlank);

      if (animate) {
        const nextPhase = !this.flipPhase[i];
        this.flipPhase[i] = nextPhase;
        cell.classList.toggle('tf-flap-flip-a', nextPhase);
        cell.classList.toggle('tf-flap-flip-b', !nextPhase);
      }
    }
  }

  private formatText(text: string): string {
    if (text.length === this.length) {
      return text;
    }
    if (text.length > this.length) {
      return text.slice(0, this.length);
    }
    const pad = this.length - text.length;
    if (this.align === 'right') {
      return ' '.repeat(pad) + text;
    }
    if (this.align === 'center') {
      const leftPad = Math.floor(pad / 2);
      const rightPad = pad - leftPad;
      return ' '.repeat(leftPad) + text + ' '.repeat(rightPad);
    }
    return text + ' '.repeat(pad);
  }
}
