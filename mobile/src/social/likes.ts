/** appid -> likedAt (ms). `unliked` holds the likedAt of a like removed on this device. */
export interface LikesState {
  liked: Record<string, number>;
  unliked: Record<string, number>;
}

export const emptyLikes = (): LikesState => ({ liked: {}, unliked: {} });

/**
 * The count to show: the catalog's, adjusted with this device's own like. +1 when liked after the catalog was
 * generated (the catalog cannot include it yet); -1 when a like that the catalog already included was removed.
 */
export function displayedLikes(catalogLikes: number, appid: number, state: LikesState, generatedAtMs: number): number {
  const key = String(appid);
  let n = catalogLikes;
  const likedAt = state.liked[key];
  if (likedAt !== undefined && likedAt > generatedAtMs) n += 1;
  const removedAt = state.unliked[key];
  if (removedAt !== undefined && removedAt <= generatedAtMs) n -= 1;
  return Math.max(0, n);
}
