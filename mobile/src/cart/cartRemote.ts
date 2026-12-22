import { getFirebase } from '../firebase/app';
import type { CartItem, CartState } from './cart';
import { isCartItem } from './cartStore';
import { readFingerprint, skippedIn } from '../sync/fingerprint';
import type { LwwRemote } from '../sync/lww';

/** users/{uid}/cart/{appid}; a push is one batch. */
export type CartRemote = LwwRemote<CartItem>;

/** Builds a cart from pulled documents, dropping any that are malformed or whose appid does not match the id. */
export function cartFromDocs(docs: Array<{ id: string; data: unknown }>): CartState {
  const cart: CartState = {};
  for (const { id, data } of docs) {
    if (isCartItem(data) && String(data.appid) === id) cart[id] = toDoc(data);
  }
  return cart;
}

/** Exactly the CartItem fields, nothing else. */
function toDoc(i: CartItem): CartItem {
  return {
    appid: i.appid, name: i.name, headerImage: i.headerImage, addedAt: i.addedAt,
    priceAtAdd: i.priceAtAdd === null ? null : { final: i.priceAtAdd.final, currency: i.priceAtAdd.currency, formatted: i.priceAtAdd.formatted },
    carriedAt: i.carriedAt, updatedAt: i.updatedAt, deleted: i.deleted,
  };
}

/** Firestore adapter; Firebase is only loaded when one of its methods runs. */
export function firestoreCartRemote(): CartRemote {
  const fs = () => require('firebase/firestore') as typeof import('firebase/firestore');
  return {
    check: (uid) => readFingerprint(uid, 'cart', 'updatedAt'),
    async pull(uid) {
      const { collection, getDocs } = fs();
      const snap = await getDocs(collection(getFirebase().db, 'users', uid, 'cart'));
      const raw = snap.docs.map((d) => ({ id: d.id, data: d.data() as unknown }));
      const docs = cartFromDocs(raw);
      return { docs, skipped: skippedIn(raw, docs, 'updatedAt') };
    },
    async push(uid, items) {
      const { doc, writeBatch } = fs();
      const { db } = getFirebase();
      const batch = writeBatch(db);
      for (const i of items) batch.set(doc(db, 'users', uid, 'cart', String(i.appid)), toDoc(i));
      await batch.commit();
    },
  };
}
