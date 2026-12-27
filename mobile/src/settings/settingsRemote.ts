import { SUPPORTED_REGIONS, type RegionCode } from '@shared/regions';
import { getFirebase } from '../firebase/app';
import { firestore } from '../firebase/firestore';
import type { Language } from '../i18n/strings';
import type { RemoteSettings } from './settings';

export interface SettingsRemote {
  /** Null when the user document does not exist. */
  load(uid: string): Promise<RemoteSettings | null>;
  save(uid: string, s: Required<RemoteSettings>): Promise<void>;
}

/** Keeps only the well-formed fields of a pulled user document. */
function remoteSettingsFromDoc(data: unknown): RemoteSettings {
  const d = (typeof data === 'object' && data !== null ? data : {}) as Record<string, unknown>;
  const out: RemoteSettings = {};
  if ((SUPPORTED_REGIONS as readonly unknown[]).includes(d.region)) out.region = d.region as RegionCode;
  if (d.language === 'en' || d.language === 'es') out.language = d.language as Language;
  if (typeof d.regionChosen === 'boolean') out.regionChosen = d.regionChosen;
  if (typeof d.languageChosen === 'boolean') out.languageChosen = d.languageChosen;
  return out;
}

/** Firestore adapter; Firebase is only loaded when one of its methods runs. */
export function firestoreSettingsRemote(): SettingsRemote {
  return {
    async load(uid) {
      const { doc, getDoc } = firestore();
      const snap = await getDoc(doc(getFirebase().db, 'users', uid));
      return snap.exists() ? remoteSettingsFromDoc(snap.data()) : null;
    },
    async save(uid, s) {
      const { doc, serverTimestamp, setDoc } = firestore();
      await setDoc(
        doc(getFirebase().db, 'users', uid),
        {
          region: s.region, language: s.language, regionChosen: s.regionChosen, languageChosen: s.languageChosen,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
    },
  };
}
