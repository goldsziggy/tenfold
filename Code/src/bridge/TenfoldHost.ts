import type {
  HostMilestoneEvent,
  HostMilestoneType,
} from '../contracts/tenfold.types.ts';

export type HostMilestoneListener = (evt: HostMilestoneEvent) => void;

const DEFAULT_MAX_HISTORY = 100;

export class TenfoldHostBus {
  private readonly maxHistory: number;
  private readonly history: HostMilestoneEvent[] = [];
  private readonly listeners = new Set<HostMilestoneListener>();

  constructor(maxHistory: number = DEFAULT_MAX_HISTORY) {
    this.maxHistory = Math.max(1, Math.floor(maxHistory));
  }

  emit(type: HostMilestoneType, payload: Record<string, unknown> = {}): HostMilestoneEvent {
    const evt: HostMilestoneEvent = {
      event: 'tenfold:milestone',
      type,
      timestamp: Date.now(),
      payload: { ...payload },
    };

    this.history.push(evt);
    if (this.history.length > this.maxHistory) {
      this.history.splice(0, this.history.length - this.maxHistory);
    }

    for (const listener of this.listeners) {
      try {
        listener(evt);
      } catch {
        // Keep bus resilient if an external subscriber throws.
      }
    }

    if (
      typeof window !== 'undefined' &&
      window !== null &&
      window.parent &&
      window.parent !== window &&
      typeof window.parent.postMessage === 'function'
    ) {
      try {
        window.parent.postMessage(evt, '*');
      } catch {
        // Ignore cross-origin or sandboxed parent postMessage errors.
      }
    }

    return evt;
  }

  subscribe(listener: HostMilestoneListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getHistory(): HostMilestoneEvent[] {
    return this.history.map((entry) => ({
      ...entry,
      payload: { ...entry.payload },
    }));
  }

  installOnWindow(): this {
    if (typeof window !== 'undefined' && window !== null) {
      window.TenfoldHost = {
        emit: (type, payload) => this.emit(type, payload),
        subscribe: (listener) => this.subscribe(listener),
        getHistory: () => this.getHistory(),
      };
    }
    return this;
  }
}
