import { useRouter, type Href } from 'expo-router';

/** Leaves the screen: back to the previous one, or to `fallback` when the app was opened straight here by a link. */
export function useGoBack(fallback: Href = '/'): () => void {
  const router = useRouter();
  return () => { if (router.canGoBack()) router.back(); else router.replace(fallback); };
}
