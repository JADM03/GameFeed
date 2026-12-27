const MIN_ZOOM = 1;
const MAX_ZOOM = 3;
/** Above this the video counts as zoomed: the panel hides and the list stops scrolling. */
export const ZOOM_ON = 1.01;

export function clampScale(scale: number): number {
  'worklet';
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale));
}

/** Trailers are 16:9 and shown whole (letterboxed) in their box. */
const VIDEO_ASPECT = 16 / 9;

/**
 * Offset limit along one axis: the zoomed video (not its letterbox bars) may move until its edge meets the
 * edge of the box. `axis` picks the horizontal or vertical limit of a `boxW` x `boxH` box.
 */
export function clampPan(offset: number, scale: number, axis: 'x' | 'y', boxW: number, boxH: number): number {
  'worklet';
  const contentW = Math.min(boxW, boxH * VIDEO_ASPECT);
  const contentH = contentW / VIDEO_ASPECT;
  const content = axis === 'x' ? contentW : contentH;
  const box = axis === 'x' ? boxW : boxH;
  const limit = Math.max(0, (scale * content - box) / 2);
  return Math.min(limit, Math.max(-limit, offset));
}

/** Duration of the animated return to 1x. */
export const SNAP_MS = 160;
