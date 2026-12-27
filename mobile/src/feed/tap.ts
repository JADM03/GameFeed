interface TapDetectorOptions {
  onSingle(): void;
  onDouble(): void;
  /** How long a first tap waits for a second one. */
  delayMs?: number;
}

/** Tells a single tap from a double tap: the single fires only once the delay passes without a second tap. */
export function createTapDetector({ onSingle, onDouble, delayMs = 250 }: TapDetectorOptions): { tap(): void; cancel(): void } {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const cancel = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  return {
    tap() {
      if (timer !== null) {
        cancel();
        onDouble();
        return;
      }
      timer = setTimeout(() => { timer = null; onSingle(); }, delayMs);
    },
    cancel,
  };
}
