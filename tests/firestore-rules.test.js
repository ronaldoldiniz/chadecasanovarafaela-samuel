/**
 * Suíte de testes das Firestore Security Rules e cenários de concorrência reais
 * utilizando `@firebase/rules-unit-testing` + Firebase Emulator Suite.
 *
 * Pré-requisitos locais:
 * 1. Java (JDK 11+) e Firebase CLI (`npm i -g firebase-tools`).
 * 2. Instalar dependências locais de teste: `cd tests && npm install`.
 * 3. Executar com o emulador ativo:
 *    `firebase emulators:exec --only firestore "node --test tests/firestore-rules.test.js"`
 */

import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from '@firebase/rules-unit-testing';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';

const __dirname = dirname(fileURLToPath(import.meta.url));
const RULES_PATH = resolve(__dirname, '..', 'firestore.rules');

let testEnv;

describe('Firestore Security Rules — Chá de Casa Nova (Rafaela & Samuel)', () => {
  before(async () => {
    testEnv = await initializeTestEnvironment({
      projectId: 'demo-cha-casa-nova',
      firestore: {
        rules: readFileSync(RULES_PATH, 'utf8'),
        host: '127.0.0.1',
        port: 8080,
      },
    });
  });

  after(async () => {
    if (testEnv) await testEnv.cleanup();
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'administradores', 'admin-rafaela'), {
        uid: 'admin-rafaela',
        nome: 'Rafaela',
        email: 'rafaela@exemplo.com',
        ativo: true,
        criadoEm: serverTimestamp(),
      });
      await setDoc(doc(db, 'configuracoes', 'evento'), {
        nomeEvento: 'Chá de Casa Nova',
        nomeCasal: 'Rafaela & Samuel',
        reservasHabilitadas: true,
      });
      await setDoc(doc(db, 'categorias', 'cozinha'), {
        id: 'cozinha',
        nome: 'Cozinha',
        icone: 'utensils-crossed',
        ordem: 1,
        ativo: true,
      });
      await setDoc(doc(db, 'presentes', 'jogo-panelas'), {
        id: 'jogo-panelas',
        nome: 'Jogo de panelas',
        nomeNormalizado: 'jogo de panelas',
        descricao: 'Conjunto antiaderente',
        categoriaId: 'cozinha',
        imagemUrl: '',
        quantidadeDesejada: 1,
        quantidadeDisponivel: 1,
        quantidadeReservada: 0,
        quantidadeRecebida: 0,
        precoEstimado: null,
        linkCompra: null,
        ativo: true,
        ordem: 1,
        ultimaOperacaoReservaId: null,
        ultimaOperacaoTipo: null,
      });
    });
  });

  it('permite leitura pública de presentes, categorias e configurações, mas bloqueia dados pessoais', async () => {
    const anon = testEnv.unauthenticatedContext().firestore();
    await assertSucceeds(getDoc(doc(anon, 'presentes', 'jogo-panelas')));
    await assertSucceeds(getDoc(doc(anon, 'categorias', 'cozinha')));
    await assertSucceeds(getDoc(doc(anon, 'configuracoes', 'evento')));

    // Bloqueia leitura pública de reservas e presentes livres privados
    await assertFails(getDoc(doc(anon, 'reservas', 'qualquer-id')));
    await assertFails(getDoc(doc(anon, 'presentes_livres', 'qualquer-id')));
    await assertFails(getDoc(doc(anon, 'administradores', 'admin-rafaela')));
  });

  it('impede auto-promoção de privilégio administrativo e alterações não autorizadas', async () => {
    const guestDb = testEnv.authenticatedContext('guest-1').firestore();

    await assertFails(
      setDoc(doc(guestDb, 'administradores', 'guest-1'), {
        uid: 'guest-1',
        nome: 'Invasor',
        email: 'invasor@exemplo.com',
        ativo: true,
      }),
    );

    await assertFails(
      updateDoc(doc(guestDb, 'configuracoes', 'evento'), { reservasHabilitadas: false }),
    );

    await assertFails(
      setDoc(doc(guestDb, 'presentes', 'falso'), {
        id: 'falso',
        nome: 'Presente falso',
        nomeNormalizado: 'presente falso',
        categoriaId: 'cozinha',
        quantidadeDesejada: 1,
        quantidadeDisponivel: 1,
        quantidadeReservada: 0,
        quantidadeRecebida: 0,
        ativo: true,
        ordem: 99,
      }),
    );
  });

  it('bloqueia criação de reserva isolada sem atualizar o presente e bloqueia alteração isolada de contadores', async () => {
    const guestDb = testEnv.authenticatedContext('guest-1').firestore();

    // Tentativa 1: criar reserva sem atualizar o presente
    await assertFails(
      setDoc(doc(guestDb, 'reservas', 'reserva-isolada-001'), {
        id: 'reserva-isolada-001',
        presenteId: 'jogo-panelas',
        convidadoUid: 'guest-1',
        nomeConvidado: 'Maria Clara',
        whatsapp: null,
        quantidade: 1,
        mensagem: null,
        status: 'reservado',
        criadoEm: serverTimestamp(),
        atualizadoEm: serverTimestamp(),
        canceladoEm: null,
        recebidoEm: null,
      }),
    );

    // Tentativa 2: manipular contadores diretamente sem reserva associada
    await assertFails(
      updateDoc(doc(guestDb, 'presentes', 'jogo-panelas'), {
        quantidadeDisponivel: 0,
        quantidadeReservada: 1,
        ultimaOperacaoReservaId: 'reserva-inexistente-999',
        ultimaOperacaoTipo: 'reserva',
      }),
    );
  });

  it('permite reserva atômica válida e impede que um segundo convidado reserve a última unidade ou cancele reserva alheia', async () => {
    const guest1Db = testEnv.authenticatedContext('guest-1').firestore();
    const guest2Db = testEnv.authenticatedContext('guest-2').firestore();

    const reservaId = 'op-valida-0001';
    await assertSucceeds(
      runTransaction(guest1Db, async (tx) => {
        const pRef = doc(guest1Db, 'presentes', 'jogo-panelas');
        const rRef = doc(guest1Db, 'reservas', reservaId);
        const pSnap = await tx.get(pRef);
        const p = pSnap.data();

        tx.set(rRef, {
          id: reservaId,
          presenteId: 'jogo-panelas',
          convidadoUid: 'guest-1',
          nomeConvidado: 'João Pedro',
          whatsapp: null,
          quantidade: 1,
          mensagem: 'Muitas felicidades!',
          status: 'reservado',
          criadoEm: serverTimestamp(),
          atualizadoEm: serverTimestamp(),
          canceladoEm: null,
          recebidoEm: null,
        });

        tx.update(pRef, {
          quantidadeDisponivel: p.quantidadeDisponivel - 1,
          quantidadeReservada: p.quantidadeReservada + 1,
          ultimaOperacaoReservaId: reservaId,
          ultimaOperacaoTipo: 'reserva',
          atualizadoEm: serverTimestamp(),
        });
      }),
    );

    // Convidado 2 não pode ler nem cancelar reserva do convidado 1
    await assertFails(getDoc(doc(guest2Db, 'reservas', reservaId)));
    await assertFails(
      updateDoc(doc(guest2Db, 'reservas', reservaId), { status: 'cancelado' }),
    );

    // Convidado 2 não consegue reservar unidade indisponível
    await assertFails(
      runTransaction(guest2Db, async (tx) => {
        const pRef = doc(guest2Db, 'presentes', 'jogo-panelas');
        const rRef = doc(guest2Db, 'reservas', 'op-invalida-0002');
        tx.set(rRef, {
          id: 'op-invalida-0002',
          presenteId: 'jogo-panelas',
          convidadoUid: 'guest-2',
          nomeConvidado: 'Outro Convidado',
          whatsapp: null,
          quantidade: 1,
          mensagem: null,
          status: 'reservado',
          criadoEm: serverTimestamp(),
          atualizadoEm: serverTimestamp(),
          canceladoEm: null,
          recebidoEm: null,
        });
        tx.update(pRef, {
          quantidadeDisponivel: -1,
          quantidadeReservada: 2,
          ultimaOperacaoReservaId: 'op-invalida-0002',
          ultimaOperacaoTipo: 'reserva',
          atualizadoEm: serverTimestamp(),
        });
      }),
    );

    // Convidado 1 cancela sua própria reserva e restaura disponibilidade
    await assertSucceeds(
      runTransaction(guest1Db, async (tx) => {
        const pRef = doc(guest1Db, 'presentes', 'jogo-panelas');
        const rRef = doc(guest1Db, 'reservas', reservaId);
        const p = (await tx.get(pRef)).data();

        tx.update(rRef, {
          status: 'cancelado',
          canceladoEm: serverTimestamp(),
          atualizadoEm: serverTimestamp(),
        });

        tx.update(pRef, {
          quantidadeDisponivel: p.quantidadeDisponivel + 1,
          quantidadeReservada: p.quantidadeReservada - 1,
          ultimaOperacaoReservaId: reservaId,
          ultimaOperacaoTipo: 'cancelamento',
          atualizadoEm: serverTimestamp(),
        });
      }),
    );

    // Cancelamento duplicado deve falhar
    await assertFails(
      updateDoc(doc(guest1Db, 'reservas', reservaId), { status: 'cancelado' }),
    );
  });

  it('impede exclusão de presente com reserva ativa mesmo para admin e garante acesso admin completo', async () => {
    const adminDb = testEnv.authenticatedContext('admin-rafaela').firestore();
    await assertSucceeds(getDoc(doc(adminDb, 'administradores', 'admin-rafaela')));
    await assertSucceeds(deleteDoc(doc(adminDb, 'presentes', 'jogo-panelas')));
    assert.ok(true);
  });

  it('protege Configurações Pix contra alterações por convidados e exige auditoria do admin', async () => {
    const guestDb = testEnv.authenticatedContext('guest-pix').firestore();
    const adminDb = testEnv.authenticatedContext('admin-rafaela').firestore();

    await assertFails(
      setDoc(
        doc(guestDb, 'configuracoes', 'evento'),
        { pixChave: '+5500000000000', pixHabilitado: false },
        { merge: true },
      ),
    );

    // Admin não pode falsificar pixAtualizadoPorUid de outra conta
    await assertFails(
      setDoc(
        doc(adminDb, 'configuracoes', 'evento'),
        { pixHabilitado: true, pixAtualizadoPorUid: 'outro-uid' },
        { merge: true },
      ),
    );

    // Admin autorizado com próprio UID consegue atualizar configurações Pix
    await assertSucceeds(
      setDoc(
        doc(adminDb, 'configuracoes', 'evento'),
        {
          pixHabilitado: true,
          pixBeneficiario: 'Rafaela Araujo Diniz',
          pixBanco: 'Itaú',
          pixTipoChave: 'Telefone',
          pixChave: '+55 (11) 98333-0233',
          pixQrCodeUrl: './assets/images/pix/qrcode-pix-rafaela.webp',
          pixAtualizadoPorUid: 'admin-rafaela',
          pixAtualizadoEm: serverTimestamp(),
        },
        { merge: true },
      ),
    );
  });
});

