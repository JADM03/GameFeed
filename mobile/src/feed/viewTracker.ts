import type { ViewStats } from './signals';

interface ActiveView {
  appid: number; accumulatedMs: number; segmentStart: number | null; maxProgress: number; endedCount: number;
  errored: boolean;
}

/** Measures one trailer view at a time. Time spent paused (app in background, screen unfocused) is not dwell time. */
export class ViewTracker {
  private view: ActiveView | null = null;
  private paused = false;

  constructor(private readonly now: () => number = Date.now) {}

  /** The appid being measured, or null. Players check it so late events never reach another game's view. */
  get currentAppid(): number | null {
    return this.view?.appid ?? null;
  }

  /** Starts measuring `appid`; an unfinished previous view is discarded (call `finish` first). */
  start(appid: number): void {
    this.view = {
      appid, accumulatedMs: 0, segmentStart: this.paused ? null : this.now(),
      maxProgress: 0, endedCount: 0, errored: false,
    };
  }

  progress(ratio: number): void {
    if (this.view && Number.isFinite(ratio)) this.view.maxProgress = Math.max(this.view.maxProgress, Math.min(1, ratio));
  }

  ended(): void { if (this.view) this.view.endedCount += 1; }

  errored(): void { if (this.view) this.view.errored = true; }

  pause(): void {
    if (this.paused) return;
    this.paused = true;
    const v = this.view;
    if (v && v.segmentStart !== null) {
      v.accumulatedMs += this.now() - v.segmentStart;
      v.segmentStart = null;
    }
  }

  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    if (this.view) this.view.segmentStart = this.now();
  }

  finish(): { appid: number; stats: ViewStats } | null {
    const v = this.view;
    if (!v) return null;
    this.view = null;
    const open = v.segmentStart === null ? 0 : this.now() - v.segmentStart;
    return {
      appid: v.appid,
      stats: { dwellMs: v.accumulatedMs + open, maxProgress: v.maxProgress, endedCount: v.endedCount, errored: v.errored },
    };
  }
}
