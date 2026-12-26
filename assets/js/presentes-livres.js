/**
 * Gerenciamento de presentes livres ("Quero dar outro presente").
 *
 * Mantém consistência atômica entre:
 * - `presentes_livres/{id}` (privado: dados do convidado, visível apenas ao autor e admins)
 * - `presentes_livres_publicos/{id}` (público: somente nome/quantidade/status, sem PII,
 *   usado para alertar possíveis duplicidades).
 */

import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'https://www.gstatic.com/firebasejs/11.3.1/firebase-firestore.js';
import { garantirConvidadoAutenticado } from './auth.js';
import { db, isFirebaseConfigured } from './firebase-config.js';
import {
  gerarIdOperacao,
  normalizarTexto,
  salvarPreferenciaConvidado,
  validarTelefoneOpcional,
} from './utils.js';

function garantirOnline() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('Sem conexão com a internet. Reconecte-se para concluir esta ação.');
  }
  if (!isFirebaseConfigured || !db) {
    throw new Error('A conexão com o Firebase ainda não foi configurada.');
  }
}

export function observarPresentesLivresPublicos(onData, onError) {
  if (!isFirebaseConfigured || !db) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, 'presentes_livres_publicos'));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    },
    (err) => {
      if (onError) onError(err);
    },
  );
}

export function observarMeusPresentesLivres(uid, onData, onError) {
  if (!isFirebaseConfigured || !db || !uid) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, 'presentes_livres'), where('convidadoUid', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const lista = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.criadoEm?.seconds || 0) - (a.criadoEm?.seconds || 0));
      onData(lista);
    },
    (err) => {
      if (onError) onError(err);
    },
  );
}

/**
 * Registra um presente livre de forma atômica nas coleções privada e pública.
 */
export async function registrarPresenteLivre({
  nomeConvidado,
  nomePresente,
  quantidade = 1,
  descricao = '',
  whatsapp = '',
  mensagem = '',
  operacaoId = gerarIdOperacao(),
}) {
  garantirOnline();

  const nomeLimpo = String(nomeConvidado || '').trim();
  const presenteLimpo = String(nomePresente || '').trim();
  const presenteNorm = normalizarTexto(presenteLimpo);
  const descricaoLimpa = String(descricao || '').trim();
  const whatsappLimpo = String(whatsapp || '').trim() || null;
  const mensagemLimpa = String(mensagem || '').trim() || null;
  const qtd = Number.parseInt(String(quantidade), 10);

  if (nomeLimpo.length < 3 || nomeLimpo.length > 120) {
    throw new Error('Informe seu nome completo (entre 3 e 120 caracteres).');
  }
  if (presenteLimpo.length < 2 || presenteLimpo.length > 140) {
    throw new Error('Informe o nome do presente (entre 2 e 140 caracteres).');
  }
  if (!Number.isInteger(qtd) || qtd < 1 || qtd > 50) {
    throw new Error('Informe uma quantidade válida (entre 1 e 50).');
  }
  if (!validarTelefoneOpcional(whatsappLimpo)) {
    throw new Error('Informe um WhatsApp válido com DDD ou deixe em branco.');
  }
  if (descricaoLimpa.length > 400) {
    throw new Error('A descrição pode ter no máximo 400 caracteres.');
  }
  if (mensagemLimpa && mensagemLimpa.length > 500) {
    throw new Error('A mensagem pode ter no máximo 500 caracteres.');
  }

  const usuario = await garantirConvidadoAutenticado();
  const livreId = operacaoId;
  const privadoRef = doc(db, 'presentes_livres', livreId);
  const publicoRef = doc(db, 'presentes_livres_publicos', livreId);
  const configRef = doc(db, 'configuracoes', 'evento');

  try {
    await runTransaction(db, async (tx) => {
      const configSnap = await tx.get(configRef);

      if (configSnap.exists() && configSnap.data().reservasHabilitadas === false) {
        throw new Error('O período de registro de presentes está encerrado no momento.');
      }

      const agora = serverTimestamp();

      tx.set(privadoRef, {
        id: livreId,
        convidadoUid: usuario.uid,
        nomeConvidado: nomeLimpo,
        whatsapp: whatsappLimpo,
        nomePresente: presenteLimpo,
        nomeNormalizado: presenteNorm,
        descricao: descricaoLimpa,
        quantidade: qtd,
        mensagem: mensagemLimpa,
        status: 'reservado',
        criadoEm: agora,
        atualizadoEm: agora,
      });

      tx.set(publicoRef, {
        id: livreId,
        nomePresente: presenteLimpo,
        nomeNormalizado: presenteNorm,
        quantidade: qtd,
        status: 'reservado',
      });
    });
  } catch (err) {
    if (err?.code === 'permission-denied') {
      try {
        const jaExiste = await getDoc(privadoRef);
        if (jaExiste.exists() && jaExiste.data().convidadoUid === usuario.uid) {
          salvarPreferenciaConvidado(nomeLimpo, whatsappLimpo || '');
          return { id: livreId, nomePresente: presenteLimpo, quantidade: qtd };
        }
      } catch {
        // Propaga o erro tratado abaixo
      }
      throw new Error(
        'Permissão negada pelo Firestore ao registrar o presente livre. Publique o arquivo firestore.rules atualizado no Firebase Console e verifique se a autenticação anônima está ativada.',
      );
    }
    throw err;
  }

  salvarPreferenciaConvidado(nomeLimpo, whatsappLimpo || '');
  return { id: livreId, nomePresente: presenteLimpo, quantidade: qtd };
}

/**
 * Cancela um presente livre ativo do próprio convidado, atualizando a coleção pública em conjunto.
 */
export async function cancelarPresenteLivreConvidado(livreId) {
  garantirOnline();
  const usuario = await garantirConvidadoAutenticado();
  const privadoRef = doc(db, 'presentes_livres', livreId);
  const publicoRef = doc(db, 'presentes_livres_publicos', livreId);

  return runTransaction(db, async (tx) => {
    const snap = await tx.get(privadoRef);
    if (!snap.exists()) throw new Error('Registro de presente livre não encontrado.');

    const dados = snap.data();
    if (dados.convidadoUid !== usuario.uid) {
      throw new Error('Você só pode cancelar presentes livres registrados por você.');
    }
    if (dados.status === 'cancelado') {
      throw new Error('Este presente livre já foi cancelado.');
    }
    if (dados.status === 'recebido') {
      throw new Error('Presentes já recebidos pelo casal não podem ser cancelados.');
    }

    tx.update(privadoRef, {
      status: 'cancelado',
      atualizadoEm: serverTimestamp(),
    });

    tx.update(publicoRef, {
      status: 'cancelado',
    });
  });
}

/**
 * Atualiza o status de um presente livre no painel administrativo (recebido ou cancelado).
 */
export async function atualizarStatusPresenteLivreAdmin(livreId, novoStatus) {
  garantirOnline();
  if (!['reservado', 'recebido', 'cancelado'].includes(novoStatus)) {
    throw new Error('Status inválido.');
  }

  const privadoRef = doc(db, 'presentes_livres', livreId);
  const publicoRef = doc(db, 'presentes_livres_publicos', livreId);

  return runTransaction(db, async (tx) => {
    const [privSnap, pubSnap] = await Promise.all([tx.get(privadoRef), tx.get(publicoRef)]);
    if (!privSnap.exists()) throw new Error('Presente livre não encontrado.');
    const dados = privSnap.data();

    tx.update(privadoRef, {
      status: novoStatus,
      atualizadoEm: serverTimestamp(),
    });

    if (pubSnap.exists()) {
      tx.update(publicoRef, {
        id: livreId,
        nomePresente: dados.nomePresente,
        nomeNormalizado: dados.nomeNormalizado,
        quantidade: dados.quantidade,
        status: novoStatus,
      });
    }
  });
}

