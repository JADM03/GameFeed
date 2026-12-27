/** The app's colours. Greys that only change in strength are white or black with an opacity: `white(0.6)`. */
export const colors = {
  white: '#fff',
  black: '#000',
  /** Steam's green: main buttons, prices on sale and anything switched on. */
  accent: '#a4d007',
  /** Likes, and a text that is over its limit. */
  heart: '#ff3b5c',
  /** Actions that delete or block, and messages that failed. */
  danger: '#ff5a5f',
  error: '#f87171',
  success: '#4ade80',
  warning: '#facc15',
  /** Sheets, dialogs and cards. */
  surface: '#1a1a1a',
  /** What shows where a picture has not loaded yet. */
  placeholder: '#111',
  thumbnail: '#222',
} as const;

export const white = (opacity: number) => `rgba(255,255,255,${opacity})`;
export const black = (opacity: number) => `rgba(0,0,0,${opacity})`;
