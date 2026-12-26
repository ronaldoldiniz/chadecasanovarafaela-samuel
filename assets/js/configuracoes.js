/**
 * Leitura em tempo real e gerenciamento administrativo das configurações do evento
 * e importação inicial idempotente de categorias e presentes (`data/presentes-iniciais.json`).
 */

import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'https://www.gstatic.com/firebasejs/11.3.1/firebase-firestore.js';
import { auth, db, isFirebaseConfigured } from './firebase-config.js';
import {
  IMAGEM_PIX_QR_PADRAO,
  normalizarTexto,
  PIX_PADRAO,
  TEXTOS_OFICIAIS,
  validarUrlSegura,
} from './utils.js';

export const CONFIGURACAO_FALLBACK = Object.freeze({
  nomeEvento: TEXTOS_OFICIAIS.tituloEvento,
  nomeCasal: TEXTOS_OFICIAIS.nomeCasal,
  slogan: TEXTOS_OFICIAIS.slogan,
  mensagemBoasVindas: TEXTOS_OFICIAIS.mensagemBoasVindas,
  dataEvento: '2027-01-16',
  horarioEvento: '',
  localEvento: '',
  enderecoEvento: 'Rua Olímpio Soares de Carvalho, 205 - Parque Grajaú',
  linkMaps:
    'https://www.google.com/maps/search/?api=1&query=Rua%20Ol%C3%ADmpio%20Soares%20de%20Carvalho%2C%20205%20-%20Parque%20Graja%C3%BA',
  fotoCasal: '',
  contatoEvento: '',
  reservasHabilitadas: true,
  exibirContagemRegressiva: true,
  exibirPrecos: false,
  exibirLinksCompra: true,
  pixHabilitado: PIX_PADRAO.pixHabilitado,
  pixBeneficiario: PIX_PADRAO.pixBeneficiario,
  pixBanco: PIX_PADRAO.pixBanco,
  pixTipoChave: PIX_PADRAO.pixTipoChave,
  pixChave: PIX_PADRAO.pixChave,
  pixQrCodeUrl: PIX_PADRAO.pixQrCodeUrl,
  pixMensagem: PIX_PADRAO.pixMensagem,
  pixAtualizadoPorUid: null,
  pixAtualizadoEm: null,
});

export function observarConfiguracoes(onData, onError) {
  if (!isFirebaseConfigured || !db) {
    onData({ ...CONFIGURACAO_FALLBACK });
    return () => {};
  }

  return onSnapshot(
    doc(db, 'configuracoes', 'evento'),
    (snap) => {
      if (!snap.exists()) {
        onData({ ...CONFIGURACAO_FALLBACK });
        return;
      }
      const dados = snap.data();
      const mesclado = { ...CONFIGURACAO_FALLBACK, ...dados };
      // Se o documento inicial ainda estava sem data/endereço configurados, aplica os dados oficiais do evento
      if (!String(dados.dataEvento || '').trim()) {
        mesclado.dataEvento = CONFIGURACAO_FALLBACK.dataEvento;
        if (dados.exibirContagemRegressiva === false) {
          mesclado.exibirContagemRegressiva = CONFIGURACAO_FALLBACK.exibirContagemRegressiva;
        }
      }
      if (!String(dados.enderecoEvento || '').trim()) {
        mesclado.enderecoEvento = CONFIGURACAO_FALLBACK.enderecoEvento;
      }
      if (!String(dados.linkMaps || '').trim()) {
        mesclado.linkMaps = CONFIGURACAO_FALLBACK.linkMaps;
      }
      onData(mesclado);
    },
    (err) => {
      if (onError) onError(err);
      onData({ ...CONFIGURACAO_FALLBACK });
    },
  );
}

export async function salvarConfiguracoesEvento(dados) {
  if (!isFirebaseConfigured || !db) {
    throw new Error('Firebase não configurado.');
  }

  const linkMaps = dados.linkMaps ? validarUrlSegura(dados.linkMaps, false) : '';
  if (dados.linkMaps && !linkMaps) {
    throw new Error('O link do Google Maps deve começar com https://.');
  }

  const fotoCasal = dados.fotoCasal ? validarUrlSegura(dados.fotoCasal, true) : '';
  if (dados.fotoCasal && !fotoCasal) {
    throw new Error('A foto do casal deve ser uma URL https:// ou caminho relativo ./assets/...');
  }

  const payload = {
    nomeEvento: String(dados.nomeEvento || TEXTOS_OFICIAIS.tituloEvento).trim().slice(0, 100),
    nomeCasal: String(dados.nomeCasal || TEXTOS_OFICIAIS.nomeCasal).trim().slice(0, 100),
    slogan: String(dados.slogan || TEXTOS_OFICIAIS.slogan).trim().slice(0, 200),
    mensagemBoasVindas: String(dados.mensagemBoasVindas || TEXTOS_OFICIAIS.mensagemBoasVindas)
      .trim()
      .slice(0, 2000),
    dataEvento: String(dados.dataEvento || '').trim().slice(0, 40),
    horarioEvento: String(dados.horarioEvento || '').trim().slice(0, 20),
    localEvento: String(dados.localEvento || '').trim().slice(0, 140),
    enderecoEvento: String(dados.enderecoEvento || '').trim().slice(0, 240),
    linkMaps,
    fotoCasal,
    contatoEvento: String(dados.contatoEvento || '').trim().slice(0, 140),
    reservasHabilitadas: Boolean(dados.reservasHabilitadas),
    exibirContagemRegressiva: Boolean(dados.exibirContagemRegressiva),
    exibirPrecos: Boolean(dados.exibirPrecos),
    exibirLinksCompra: Boolean(dados.exibirLinksCompra),
    atualizadoEm: serverTimestamp(),
  };

  await setDoc(doc(db, 'configuracoes', 'evento'), payload, { merge: true });
  return payload;
}

/**
 * Salva as configurações de contribuição via Pix registrando data e UID do administrador.
 */
export async function salvarConfiguracoesPix(dados) {
  if (!isFirebaseConfigured || !db) {
    throw new Error('Firebase não configurado.');
  }

  const adminUid = auth?.currentUser?.uid || null;
  if (!adminUid) {
    throw new Error('Sessão administrativa expirada. Faça login novamente.');
  }

  const pixBeneficiario = String(dados.pixBeneficiario || '').trim().slice(0, 120);
  const pixBanco = String(dados.pixBanco || '').trim().slice(0, 80);
  const pixTipoChave = String(dados.pixTipoChave || 'Telefone').trim().slice(0, 40);
  const pixChave = String(dados.pixChave || '').trim().slice(0, 140);
  const pixMensagem = String(dados.pixMensagem || PIX_PADRAO.pixMensagem).trim().slice(0, 1000);
  const qrRaw = String(dados.pixQrCodeUrl || '').trim();
  const pixQrCodeUrl = qrRaw ? validarUrlSegura(qrRaw, true) : IMAGEM_PIX_QR_PADRAO;

  if (qrRaw && !pixQrCodeUrl) {
    throw new Error('O caminho do QR Code Pix deve ser uma URL https:// ou caminho relativo ./assets/...');
  }

  const pixHabilitado = Boolean(dados.pixHabilitado);
  if (pixHabilitado && (!pixBeneficiario || !pixChave)) {
    throw new Error('Informe o nome da beneficiária e a chave Pix para manter o Pix habilitado.');
  }

  const payload = {
    pixHabilitado,
    pixBeneficiario,
    pixBanco,
    pixTipoChave,
    pixChave,
    pixQrCodeUrl,
    pixMensagem,
    pixAtualizadoPorUid: adminUid,
    pixAtualizadoEm: serverTimestamp(),
    atualizadoEm: serverTimestamp(),
  };

  await setDoc(doc(db, 'configuracoes', 'evento'), payload, { merge: true });
  return payload;
}

/**
 * Importa de forma autorizada e 100% idempotente as categorias, configurações padrão
 * e os 85 presentes iniciais a partir de `data/presentes-iniciais.json`.
 * Documentos já existentes NÃO são sobrescritos, preservando reservas e edições.
 */
export async function importarDadosIniciaisIdempotente() {
  if (!isFirebaseConfigured || !db) {
    throw new Error('Firebase não configurado.');
  }

  const resposta = await fetch('./data/presentes-iniciais.json', { cache: 'no-store' });
  if (!resposta.ok) {
    throw new Error('Não foi possível ler o arquivo data/presentes-iniciais.json.');
  }
  const seed = await resposta.json();

  let categoriasCriadas = 0;
  let presentesCriados = 0;
  let presentesIgnorados = 0;

  // 1) Configurações iniciais (somente se ainda não existir)
  const cfgRef = doc(db, 'configuracoes', 'evento');
  const cfgSnap = await getDoc(cfgRef);
  if (!cfgSnap.exists() && seed.configuracaoPadrao) {
    await setDoc(cfgRef, {
      ...seed.configuracaoPadrao,
      atualizadoEm: serverTimestamp(),
    });
  }

  // 2) Categorias (idempotente por ID estável)
  const catBatch = writeBatch(db);
  let catOps = 0;
  for (const cat of seed.categorias || []) {
    const ref = doc(db, 'categorias', cat.id);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      catBatch.set(ref, {
        id: cat.id,
        nome: cat.nome,
        icone: cat.icone,
        ordem: Number(cat.ordem),
        ativo: cat.ativo !== false,
      });
      catOps += 1;
      categoriasCriadas += 1;
    }
  }
  if (catOps > 0) {
    await catBatch.commit();
  }

  // 3) Presentes (idempotente por ID estável; lotes de até 400 operações)
  const itens = seed.presentes || [];
  let batch = writeBatch(db);
  let opsNoLote = 0;

  for (const item of itens) {
    const ref = doc(db, 'presentes', item.id);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      presentesIgnorados += 1;
      continue;
    }

    const desejada = Number(item.quantidadeDesejada) || 1;
    const agora = serverTimestamp();

    batch.set(ref, {
      id: item.id,
      nome: item.nome,
      nomeNormalizado: normalizarTexto(item.nome),
      descricao: item.descricao || '',
      categoriaId: item.categoriaId,
      imagemUrl: item.imagemUrl || '',
      quantidadeDesejada: desejada,
      quantidadeDisponivel: desejada,
      quantidadeReservada: 0,
      quantidadeRecebida: 0,
      precoEstimado: null,
      linkCompra: null,
      ativo: true,
      ordem: Number(item.ordem) || 0,
      ultimaOperacaoReservaId: null,
      ultimaOperacaoTipo: null,
      criadoEm: agora,
      atualizadoEm: agora,
    });

    opsNoLote += 1;
    presentesCriados += 1;

    if (opsNoLote >= 400) {
      await batch.commit();
      batch = writeBatch(db);
      opsNoLote = 0;
    }
  }

  if (opsNoLote > 0) {
    await batch.commit();
  }

  return {
    categoriasCriadas,
    presentesCriados,
    presentesIgnorados,
  };
}

