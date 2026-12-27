import { Platform as RNPlatform } from 'react-native';
import type { Platform } from './eligibility';

/** Which trailers this device can play: phones take HLS, browsers only mp4. */
export const currentPlatform = (): Platform => (RNPlatform.OS === 'web' ? 'web' : 'native');
