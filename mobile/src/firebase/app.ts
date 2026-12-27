import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { FirebaseApp } from 'firebase/app';
import type { Auth, Persistence } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import { firebaseConfig } from './config';
import { firestore } from './firestore';

export interface Firebase { app: FirebaseApp; auth: Auth; db: Firestore }

// The React Native build of firebase/auth exports getReactNativePersistence, but its types are not
// visible from the default entry point, so it is declared narrowly here.
type RnAuthModule = typeof import('firebase/auth') & {
  getReactNativePersistence(storage: typeof AsyncStorage): Persistence;
};

let instance: Firebase | null = null;

/** Initializes Firebase on first use (never at import time) and memoizes the result. */
export function getFirebase(): Firebase {
  if (instance) return instance;
  const { initializeApp } = require('firebase/app') as typeof import('firebase/app');
  const authMod = require('firebase/auth') as RnAuthModule;
  const app = initializeApp(firebaseConfig);
  const auth = Platform.OS === 'web'
    ? authMod.getAuth(app)
    : authMod.initializeAuth(app, { persistence: authMod.getReactNativePersistence(AsyncStorage) });
  instance = { app, auth, db: firestore().getFirestore(app) };
  return instance;
}
