/**
 * Transações atômicas de reserva, cancelamento e recebimento de presentes no Cloud Firestore.
 *
 * Mantém obrigatoriamente a invariante:
 * quantidadeDesejada = quantidadeDisponivel + quantidadeReservada + quantidadeRecebida
 *
 * Acoplamento transacional:
 * Toda escrita em `reservas/{reservaId}` atualiza `presentes/{presenteId}` na mesma
 * `runTransaction()` com `ultimaOperacaoReservaId` e `ultimaOperacaoTipo`, validados
 * pelas Firestore Security Rules via `getAfter()`.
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
  salvarPreferenciaConvidado,
  validarInvarianteContadores,
  validarTelefoneOpcional,
} from './utils.js';

function garantirConexaoOnline() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('Você está sem conexão com a internet. Reconecte-se para confirmar esta operação.');
  }
  if (!isFirebaseConfigured || !db) {
    throw new Error('A conexão com o Firebase ainda não foi configurada.');
  }
}

/**
 * Executa a reserva atômica de um presente da lista oficial.
 * Utiliza `operacaoId` único para impedir registros duplicados em cliques repetidos.
 */
export async function reservarPresenteTransacional({
  presenteId,
  nomeConvidado,
  whatsapp = '',
  quantidade = 1,
  mensagem = '',
  operacaoId = gerarIdOperacao(),
}) {
  garantirConexaoOnline();

  const nomeLimpo = String(nomeConvidado || '').trim();
  const whatsappLimpo = String(whatsapp || '').trim() || null;
  const mensagemLimpa = String(mensagem || '').trim() || null;
  const qtd = Number.parseInt(String(quantidade), 10);

  if (nomeLimpo.length < 3 || nomeLimpo.length > 120) {
    throw new Error('Informe seu nome completo (entre 3 e 120 caracteres).');
  }
  if (!validarTelefoneOpcional(whatsappLimpo)) {
    throw new Error('Informe um WhatsApp válido com DDD ou deixe o campo em branco.');
  }
  if (!Number.isInteger(qtd) || qtd < 1 || qtd > 50) {
    throw new Error('A quantidade escolhida deve ser um número inteiro positivo.');
  }
  if (mensagemLimpa && mensagemLimpa.length > 500) {
    throw new Error('A mensagem para o casal pode ter no máximo 500 caracteres.');
  }

  const usuario = await garantirConvidadoAutenticado();
  const reservaId = operacaoId;
  const presenteRef = doc(db, 'presentes', presenteId);
  const reservaRef = doc(db, 'reservas', reservaId);
  const configRef = doc(db, 'configuracoes', 'evento');

  let resultado;
  try {
    resultado = await runTransaction(db, async (tx) => {
      const [configSnap, presenteSnap] = await Promise.all([
        tx.get(configRef),
        tx.get(presenteRef),
      ]);

      if (configSnap.exists() && configSnap.data().reservasHabilitadas === false) {
        throw new Error('O período de reservas está encerrado no momento.');
      }

      if (!presenteSnap.exists()) {
        throw new Error('Este presente não foi encontrado na lista.');
      }

      const presente = presenteSnap.data();
      if (presente.ativo !== true) {
        throw new Error('Este presente não está mais disponível para seleção.');
      }

      const desejada = Number(presente.quantidadeDesejada);
      const disponivel = Number(presente.quantidadeDisponivel);
      const reservada = Number(presente.quantidadeReservada);
      const recebida = Number(presente.quantidadeRecebida);

      if (disponivel <= 0) {
        throw new Error('Que pena! Este presente acabou de ser escolhido por outra pessoa.');
      }

      if (qtd > disponivel) {
        throw new Error(
          `Restam apenas ${disponivel} unidade(s) disponível(is) deste presente no momento.`,
        );
      }

      const novaDisponivel = disponivel - qtd;
      const novaReservada = reservada + qtd;

      if (!validarInvarianteContadores(desejada, novaDisponivel, novaReservada, recebida)) {
        throw new Error('Inconsistência detectada nos contadores do presente. Tente novamente.');
      }

      const agora = serverTimestamp();

      tx.set(reservaRef, {
        id: reservaId,
        presenteId,
        convidadoUid: usuario.uid,
        nomeConvidado: nomeLimpo,
        whatsapp: whatsappLimpo,
        quantidade: qtd,
        mensagem: mensagemLimpa,
        status: 'reservado',
        criadoEm: agora,
        atualizadoEm: agora,
        canceladoEm: null,
        recebidoEm: null,
      });

      tx.update(presenteRef, {
        quantidadeDisponivel: novaDisponivel,
        quantidadeReservada: novaReservada,
        ultimaOperacaoReservaId: reservaId,
        ultimaOperacaoTipo: 'reserva',
        atualizadoEm: agora,
      });

      return {
        reservaId,
        jaProcessada: false,
        presenteNome: presente.nome,
        quantidade: qtd,
      };
    });
  } catch (err) {
    // Idempotência: se o mesmo operacaoId já tiver sido gravado numa tentativa anterior
    if (err?.code === 'permission-denied') {
      try {
        const jaExiste = await getDoc(reservaRef);
        if (jaExiste.exists() && jaExiste.data().convidadoUid === usuario.uid) {
          salvarPreferenciaConvidado(nomeLimpo, whatsappLimpo || '');
          return { reservaId, jaProcessada: true, presenteNome: '', quantidade: qtd };
        }
      } catch {
        // Propaga o erro tratado abaixo
      }
      throw new Error(
        'Permissão negada pelo Firestore ao registrar a reserva. Publique o arquivo firestore.rules atualizado no Firebase Console e verifique se a autenticação anônima está ativada.',
      );
    }
    throw err;
  }

  salvarPreferenciaConvidado(nomeLimpo, whatsappLimpo || '');
  return resultado;
}

/**
 * Cancela uma reserva ativa pertencente ao convidado autenticado, restaurando a disponibilidade.
 */
export async function cancelarReservaConvidado(reservaId) {
  garantirConexaoOnline();
  const usuario = await garantirConvidadoAutenticado();
  const reservaRef = doc(db, 'reservas', reservaId);

  return runTransaction(db, async (tx) => {
    const reservaSnap = await tx.get(reservaRef);
    if (!reservaSnap.exists()) {
      throw new Error('Reserva não encontrada.');
    }

    const reserva = reservaSnap.data();
    if (reserva.convidadoUid !== usuario.uid) {
      throw new Error('Você só pode cancelar suas próprias reservas.');
    }
    if (reserva.status === 'cancelado') {
      throw new Error('Esta reserva já foi cancelada anteriormente.');
    }
    if (reserva.status === 'recebido') {
      throw new Error('Presentes já recebidos por Rafaela & Samuel não podem ser cancelados.');
    }

    const presenteRef = doc(db, 'presentes', reserva.presenteId);
    const presenteSnap = await tx.get(presenteRef);
    if (!presenteSnap.exists()) {
      throw new Error('Presente associado não encontrado.');
    }

    const presente = presenteSnap.data();
    const qtd = Number(reserva.quantidade);
    const novaDisponivel = Number(presente.quantidadeDisponivel) + qtd;
    const novaReservada = Number(presente.quantidadeReservada) - qtd;

    if (
      !validarInvarianteContadores(
        Number(presente.quantidadeDesejada),
        novaDisponivel,
        novaReservada,
        Number(presente.quantidadeRecebida),
      )
    ) {
      throw new Error('Não foi possível restaurar a disponibilidade com segurança.');
    }

    const agora = serverTimestamp();

    tx.update(reservaRef, {
      status: 'cancelado',
      canceladoEm: agora,
      atualizadoEm: agora,
    });

    tx.update(presenteRef, {
      quantidadeDisponivel: novaDisponivel,
      quantidadeReservada: novaReservada,
      ultimaOperacaoReservaId: reservaId,
      ultimaOperacaoTipo: 'cancelamento',
      atualizadoEm: agora,
    });

    return { reservaId, presenteNome: presente.nome };
  });
}

/**
 * Marca uma reserva como efetivamente recebida pelo casal (área administrativa).
 * Move unidades de `quantidadeReservada` para `quantidadeRecebida` sem aumentar `quantidadeDisponivel`.
 */
export async function marcarReservaRecebidaAdmin(reservaId) {
  garantirConexaoOnline();
  const reservaRef = doc(db, 'reservas', reservaId);

  return runTransaction(db, async (tx) => {
    const reservaSnap = await tx.get(reservaRef);
    if (!reservaSnap.exists()) throw new Error('Reserva não encontrada.');

    const reserva = reservaSnap.data();
    if (reserva.status !== 'reservado') {
      throw new Error('Somente reservas com status "Reservado" podem ser marcadas como recebidas.');
    }

    const presenteRef = doc(db, 'presentes', reserva.presenteId);
    const presenteSnap = await tx.get(presenteRef);
    if (!presenteSnap.exists()) throw new Error('Presente vinculado não encontrado.');

    const presente = presenteSnap.data();
    const qtd = Number(reserva.quantidade);
    const novaReservada = Number(presente.quantidadeReservada) - qtd;
    const novaRecebida = Number(presente.quantidadeRecebida) + qtd;

    if (
      !validarInvarianteContadores(
        Number(presente.quantidadeDesejada),
        Number(presente.quantidadeDisponivel),
        novaReservada,
        novaRecebida,
      )
    ) {
      throw new Error('Contadores inconsistentes ao registrar recebimento.');
    }

    const agora = serverTimestamp();

    tx.update(reservaRef, {
      status: 'recebido',
      recebidoEm: agora,
      atualizadoEm: agora,
    });

    tx.update(presenteRef, {
      quantidadeReservada: novaReservada,
      quantidadeRecebida: novaRecebida,
      ultimaOperacaoReservaId: reservaId,
      ultimaOperacaoTipo: 'admin',
      atualizadoEm: agora,
    });
  });
}

/**
 * Cancela uma reserva pelo painel administrativo (restaurando disponibilidade mesmo se estava recebida).
 */
export async function cancelarReservaAdmin(reservaId) {
  garantirConexaoOnline();
  const reservaRef = doc(db, 'reservas', reservaId);

  return runTransaction(db, async (tx) => {
    const reservaSnap = await tx.get(reservaRef);
    if (!reservaSnap.exists()) throw new Error('Reserva não encontrada.');

    const reserva = reservaSnap.data();
    if (reserva.status === 'cancelado') {
      throw new Error('Esta reserva já foi cancelada.');
    }

    const presenteRef = doc(db, 'presentes', reserva.presenteId);
    const presenteSnap = await tx.get(presenteRef);
    if (!presenteSnap.exists()) throw new Error('Presente vinculado não encontrado.');

    const presente = presenteSnap.data();
    const qtd = Number(reserva.quantidade);
    const estavaRecebida = reserva.status === 'recebido';

    const novaDisponivel = Number(presente.quantidadeDisponivel) + qtd;
    const novaReservada = estavaRecebida
      ? Number(presente.quantidadeReservada)
      : Number(presente.quantidadeReservada) - qtd;
    const novaRecebida = estavaRecebida
      ? Number(presente.quantidadeRecebida) - qtd
      : Number(presente.quantidadeRecebida);

    if (
      !validarInvarianteContadores(
        Number(presente.quantidadeDesejada),
        novaDisponivel,
        novaReservada,
        novaRecebida,
      )
    ) {
      throw new Error('Contadores inconsistentes ao cancelar reserva.');
    }

    const agora = serverTimestamp();

    tx.update(reservaRef, {
      status: 'cancelado',
      canceladoEm: agora,
      atualizadoEm: agora,
    });

    tx.update(presenteRef, {
      quantidadeDisponivel: novaDisponivel,
      quantidadeReservada: novaReservada,
      quantidadeRecebida: novaRecebida,
      ultimaOperacaoReservaId: reservaId,
      ultimaOperacaoTipo: 'admin',
      atualizadoEm: agora,
    });
  });
}

/**
 * Listener em tempo real exclusivamente das reservas do UID autenticado.
 */
export function observarReservasDoConvidado(uid, onData, onError) {
  if (!isFirebaseConfigured || !db || !uid) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, 'reservas'), where('convidadoUid', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const lista = snapshot.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.criadoEm?.seconds || 0) - (a.criadoEm?.seconds || 0));
      onData(lista);
    },
    (err) => {
      if (onError) onError(err);
    },
  );
}

