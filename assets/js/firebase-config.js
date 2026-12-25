/**
 * Configuração pública do Firebase Web SDK Modular (v11).
 *
 * IMPORTANTE:
 * 1. Substitua os placeholders abaixo pelos dados públicos do seu projeto Firebase
 *    (Console do Firebase -> Configurações do projeto -> Seus aplicativos -> Web).
 * 2. A segurança da aplicação NÃO depende do sigilo desta configuração pública, mas
 *    sim de Firebase Authentication + Firestore Security Rules (`firestore.rules`).
 * 3. NUNCA coloque chaves privadas, senhas ou JSON de conta de serviço neste repositório.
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

export const FIREBASE_CONFIG = {
  apiKey: 'SUBSTITUA_PELA_SUA_API_KEY',
  authDomain: 'SUBSTITUA_PELO_SEU_PROJETO.firebaseapp.com',
  projectId: 'SUBSTITUA_PELO_SEU_PROJECT_ID',
  storageBucket: 'SUBSTITUA_PELO_SEU_PROJETO.firebasestorage.app',
  messagingSenderId: 'SUBSTITUA_PELO_MESSAGING_SENDER_ID',
  appId: 'SUBSTITUA_PELO_APP_ID',
};

/**
 * Chave opcional do reCAPTCHA v3 para Firebase App Check (deixe vazia se não habilitado).
 */
export const APP_CHECK_SITE_KEY = '';

function possuiPlaceholders(cfg) {
  return Object.values(cfg).some(
    (v) => !v || String(v).includes('SUBSTITUA_PEL'),
  );
}

const usarEmuladorLocal =
  typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
  new URLSearchParams(window.location.search).get('emulator') === '1';

export const isFirebaseConfigured = !possuiPlaceholders(FIREBASE_CONFIG) || usarEmuladorLocal;

const configEfetiva = usarEmuladorLocal
  ? {
      apiKey: 'demo-api-key',
      authDomain: 'demo-cha-casa-nova.firebaseapp.com',
      projectId: 'demo-cha-casa-nova',
      appId: '1:000000000000:web:demo',
    }
  : FIREBASE_CONFIG;

export const firebaseApp = isFirebaseConfigured ? initializeApp(configEfetiva) : null;
export const auth = firebaseApp ? getAuth(firebaseApp) : null;
export const db = firebaseApp ? getFirestore(firebaseApp) : null;

if (usarEmuladorLocal && auth && db) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
}
