/**
 * Módulo de autenticação:
 * - Convidados: autenticação anônima transparente do Firebase Auth.
 * - Administradores: e-mail e senha + validação obrigatória na coleção `administradores/{uid}`.
 */

import {
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInAnonymously,
  signInWithEmailAndPassword,
  signOut,
} from 'https://www.gstatic.com/firebasejs/11.3.1/firebase-auth.js';
import {
  doc,
  getDoc,
} from 'https://www.gstatic.com/firebasejs/11.3.1/firebase-firestore.js';
import { auth, db, isFirebaseConfigured } from './firebase-config.js';

let authInitPromise = null;

/**
 * Aguarda o estado inicial de autenticação do Firebase Auth.
 */
export function aguardarEstadoAuth() {
  if (!isFirebaseConfigured || !auth) return Promise.resolve(null);
  if (auth.currentUser) return Promise.resolve(auth.currentUser);

  if (!authInitPromise) {
    authInitPromise = new Promise((resolve) => {
      const unsubscribe = onAuthStateChanged(auth, (user) => {
        unsubscribe();
        authInitPromise = null;
        resolve(user);
      });
    });
  }
  return authInitPromise;
}

/**
 * Garante que o convidado tenha uma sessão anônima ativa antes de reservar ou consultar seus presentes.
 */
export async function garantirConvidadoAutenticado() {
  if (!isFirebaseConfigured || !auth) {
    throw new Error('O Firebase ainda não foi configurado neste ambiente.');
  }

  const atual = await aguardarEstadoAuth();
  if (atual) return atual;

  const credencial = await signInAnonymously(auth);
  return credencial.user;
}

export function observarSessao(callback) {
  if (!isFirebaseConfigured || !auth) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(auth, callback);
}

/**
 * Verifica no Firestore se o UID autenticado pertence a um administrador ativo.
 */
export async function verificarAdministradorAtivo(uid) {
  if (!isFirebaseConfigured || !db || !uid) return null;
  try {
    const snap = await getDoc(doc(db, 'administradores', uid));
    if (!snap.exists()) return null;
    const dados = snap.data();
    if (dados.ativo !== true) return null;
    return { uid: snap.id, ...dados };
  } catch {
    return null;
  }
}

/**
 * Login exclusivo da área administrativa (sem credenciais fixas no código).
 */
export async function loginAdministrador(email, senha) {
  if (!isFirebaseConfigured || !auth) {
    throw new Error('Configure o arquivo assets/js/firebase-config.js antes de acessar o painel.');
  }

  let cred;
  try {
    cred = await signInWithEmailAndPassword(auth, email.trim(), senha);
  } catch (err) {
    const code = err?.code || '';
    if (
      code === 'auth/invalid-credential' ||
      code === 'auth/wrong-password' ||
      code === 'auth/user-not-found' ||
      code === 'auth/invalid-email'
    ) {
      throw new Error('E-mail ou senha incorretos. Verifique seus dados e tente novamente.');
    }
    if (code === 'auth/too-many-requests') {
      throw new Error('Muitas tentativas de acesso. Aguarde alguns minutos e tente novamente.');
    }
    throw new Error('Não foi possível autenticar agora. Verifique sua conexão.');
  }

  const admin = await verificarAdministradorAtivo(cred.user.uid);
  if (!admin) {
    await signOut(auth);
    throw new Error('Esta conta não possui autorização administrativa ativa para este evento.');
  }

  return admin;
}

export async function solicitarRecuperacaoSenha(email) {
  if (!isFirebaseConfigured || !auth) {
    throw new Error('Firebase não configurado.');
  }
  const limpo = String(email || '').trim();
  if (!limpo || !limpo.includes('@')) {
    throw new Error('Informe um e-mail válido para receber o link de redefinição.');
  }
  await sendPasswordResetEmail(auth, limpo);
}

export async function encerrarSessao() {
  if (auth) {
    await signOut(auth);
  }
}
