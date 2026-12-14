import type { KeyValueStore } from '../data/catalogClient';
import { emptyLikes, type LikesState } from './likes';

const keyFor = (uid: string) => `likes:v1:${uid}`;

function times(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (/^\d+$/.test(k) && typeof v === 'number' && Number.isFinite(v)) out[k] = v;
  }
  return out;
}

export async function loadLikes(store: KeyValueStore, uid: string): Promise<LikesState> {
  const raw = await store.getItem(keyFor(uid));
  if (raw === null) return emptyLikes();
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (typeof parsed !== 'object' || parsed === null) return emptyLikes();
    return { liked: times(parsed.liked), unliked: times(parsed.unliked) };
  } catch {
    return emptyLikes();
  }
}

export async function saveLikes(store: KeyValueStore, uid: string, s: LikesState): Promise<void> {
  await store.setItem(keyFor(uid), JSON.stringify(s));
}
