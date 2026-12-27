export const FEED_CONFIG = {
  batchSize: 20,
  mix: { new: 0.4, sale: 0.4, upcoming: 0.2 },
  /** Share of a For you batch that games whose only group is 'popular' may take. */
  popularShare: 0.2,
  exploreShare: 0.2,
  /** Hidden gems: good games few people know. Every For you batch keeps this share for them. */
  gemShare: 0.15,
  gemMinReviews: 50,
  gemMaxReviews: 2000,
  gemMinPositive: 90,
  unreviewedShare: 0.1,
  coldStartSignals: 8,
  /** Genres picked by hand: how many, and what each one is worth (the same as a like). */
  maxPickedGenres: 3,
  pickedGenreWeight: 3,
  exploitTopK: 40,
  skipMs: 2000,
  completeRatio: 0.9,
  /** Watching this long, or this share of a trailer, counts as a light sign of interest. */
  interestMs: 8000,
  interestRatio: 0.5,
  deltas: {
    complete: 1, replay: 1.5, interest: 0.5, cart: 3, like: 3, filter: 0.5, skip: -0.5, save: 3, interested: 3,
    notInterested: -2, comment: 3, share: 3,
  },
  /** For you nudge from a game's like count: min(likeBoostMax, likeBoostScale * log10(1 + likes)). */
  likeBoostMax: 1.5,
  likeBoostScale: 0.5,
  weightMin: -5,
  weightMax: 10,
  seenLimit: 300,
  hiddenLimit: 2000,
  loadMoreThreshold: 5,
} as const;

export type FeedConfig = typeof FEED_CONFIG;
