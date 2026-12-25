/**
 * Configuração oficial centralizada do Firebase Web SDK Modular (v11.3.1 via CDN).
 *
 * Projeto oficial: cha-casa-nova-e8106
 * Serviços inicializados exclusivamente:
 * - Firebase App (`app` / `firebaseApp`)
 * - Firebase Authentication (`auth`)
 * - Firebase Cloud Firestore (`db`)
 *
 * Firebase Analytics e Firebase Storage NÃO são inicializados neste escopo.
 * A proteção de dados é garantida por Firebase Authentication + Firestore Security Rules (`firestore.rules`).
 */

import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.3.1/firebase-app.js';
import {
  getAuth,
  connectAuthEmulator,
} from 'https://www.gstatic.com/firebasejs/11.3.1/firebase-auth.js';
import {
  getFirestore,
  connectFirestoreEmulator,
} from 'https://www.gstatic.com/firebasejs/11.3.1/firebase-firestore.js';

export const FIREBASE_SDK_VERSION = '11.3.1';

export const firebaseConfig = Object.freeze({
  apiKey: 'AIzaSyAY00BnF52SJHCH2VruIeeUr1KigNNvXK8',
  authDomain: 'cha-casa-nova-e8106.firebaseapp.com',
  projectId: 'cha-casa-nova-e8106',
  storageBucket: 'cha-casa-nova-e8106.firebasestorage.app',
  messagingSenderId: '734403311326',
  appId: '1:734403311326:web:247cea7dfc7e24f39ef44f',
  measurementId: 'G-4LTENS96V5',
});

export const FIREBASE_CONFIG = firebaseConfig;

/**
 * Chave opcional do reCAPTCHA v3 para Firebase App Check (deixe vazia se não habilitado).
 */
export const APP_CHECK_SITE_KEY = '';

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId,
);

export const app = initializeApp(firebaseConfig);
export const firebaseApp = app;
export const auth = getAuth(app);
export const db = getFirestore(app);

// Conecta ao Firebase Emulator Suite somente em desenvolvimento local explícito (?emulator=1)
const usarEmuladorLocal =
  typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
  new URLSearchParams(window.location.search).get('emulator') === '1';

if (usarEmuladorLocal) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
}
