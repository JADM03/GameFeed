import { forwardRef, useImperativeHandle, useState, type RefObject } from 'react';
import { Timeline } from './Timeline';
import type { TrailerPlayerHandle } from './TrailerPlayer';

export interface ProgressTimelineHandle {
  report(current: number, duration: number): void;
  reset(): void;
}

interface Props {
  playerRef: RefObject<TrailerPlayerHandle | null>;
  /** Kept mounted (and counting) while hidden, so it comes back where the trailer is. */
  hidden?: boolean;
  onScrubbingChange?(scrubbing: boolean): void;
}

/**
 * Owns the playback progress: the player reports into it through the ref, so the four updates per second
 * re-render only the bar and not the item or page that contains it.
 */
export const ProgressTimeline = forwardRef<ProgressTimelineHandle, Props>(function ProgressTimeline({
  playerRef, hidden = false, onScrubbingChange,
}, ref) {
  const [progress, setProgress] = useState({ current: 0, duration: 0 });
  useImperativeHandle(ref, () => ({
    report: (current, duration) => setProgress((p) => (p.current === current && p.duration === duration ? p : { current, duration })),
    reset: () => setProgress((p) => (p.current === 0 && p.duration === 0 ? p : { current: 0, duration: 0 })),
  }), []);
  if (hidden) return null;
  return (
    <Timeline
      current={progress.current}
      duration={progress.duration}
      onSeek={(s) => playerRef.current?.seek(s)}
      onScrubbingChange={onScrubbingChange}
    />
  );
});
