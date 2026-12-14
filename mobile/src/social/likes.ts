/** A like removed on this device: the original like date and when it was removed (ms). */
export interface Tombstone { likedAt: number; unlikedAt: number }

/** `liked` is appid -> likedAt (ms). `unliked` keeps the removed likes the catalog may still be counting. */
export interface LikesState {
  liked: Record<string, number>;
  unliked: Record<string, Tombstone>;
}

export const emptyLikes = (): LikesState => ({ liked: {}, unliked: {} });

/**
 * The count to show: the catalog's, adjusted with this device's own like. `likesAt` is the instant the catalog's
 * counts were read. +1 for a like made after it (the counts cannot include it); -1 for a like made before it and
 * removed after it (the counts still include it). Never below 0.
 */
export function displayedLikes(catalogLikes: number, appid: number, state: LikesState, likesAtMs: number): number {
  const key = String(appid);
  let n = catalogLikes;
  const likedAt = state.liked[key];
  if (likedAt !== undefined && likedAt > likesAtMs) n += 1;
  const tomb = state.unliked[key];
  if (tomb !== undefined && tomb.likedAt <= likesAtMs && likesAtMs < tomb.unlikedAt) n -= 1;
  return Math.max(0, n);
}
