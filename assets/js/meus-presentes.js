/**
 * Controlador da página "Meus presentes" (`meus-presentes.html`) — Redesign Editorial:
 * - Cards com fotografia do presente, nome, quantidade, data, status e ação de cancelamento;
 * - Vinculação exclusiva ao UID autenticado no Firebase Auth (anônimo).
 */

import {
  collection,
  onSnapshot,
} from 'https://www.gstatic.com/firebasejs/11.3.1/firebase-firestore.js';
import { garantirConvidadoAutenticado } from './auth.js';
import { observarConfiguracoes } from './configuracoes.js';
import { db, isFirebaseConfigured } from './firebase-config.js';
import { atualizarConfiguracoesPix, inicializarModalPix } from './pix.js';
import {
  cancelarPresenteLivreConvidado,
  observarMeusPresentesLivres,
} from './presentes-livres.js';
import {
  cancelarReservaConvidado,
  observarReservasDoConvidado,
} from './reservas.js';
import {
  atualizarIcones,
  criarControladorModal,
  criarIconeLucide,
  el,
  exibirToast,
  formatarDataHoraBR,
  inicializarCompartilhamentoModal,
  registrarServiceWorker,
  resolverImagemPresente,
  TEXTOS_OFICIAIS,
} from './utils.js';

const estado = {
  reservas: [],
  livres: [],
  mapaPresentes: new Map(),
  carregandoReservas: true,
  carregandoLivres: true,
  alvoCancelamento: null,
  processando: false,
};

let unsubscribers = [];
let modalCancelarCtrl = null;

function traduzirStatus(status) {
  if (status === 'recebido') return { texto: 'Recebido pelo casal', classe: 'badge-recebido' };
  if (status === 'cancelado') return { texto: 'Cancelado', classe: 'badge-cancelado' };
  return { texto: 'Reservado', classe: 'badge-disponivel' };
}

function solicitarConfirmacaoCancelamento(tipo, id, nomePresente) {
  estado.alvoCancelamento = { tipo, id, nomePresente };
  const msgEl = document.getElementById('cancel-modal-msg');
  const itemEl = document.getElementById('cancel-modal-item');
  if (msgEl) msgEl.textContent = TEXTOS_OFICIAIS.confirmacaoCancelamento;
  if (itemEl) itemEl.textContent = nomePresente;
  modalCancelarCtrl.abrir();
}

async function confirmarCancelamento() {
  if (estado.processando || !estado.alvoCancelamento) return;
  const { tipo, id } = estado.alvoCancelamento;
  const btn = document.getElementById('btn-confirmar-cancelamento');

  estado.processando = true;
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Cancelando...';
  }

  try {
    if (tipo === 'reserva') {
      await cancelarReservaConvidado(id);
      exibirToast('Reserva cancelada! O presente voltou a ficar disponível.', 'success');
    } else {
      await cancelarPresenteLivreConvidado(id);
      exibirToast('Presente livre cancelado com sucesso.', 'success');
    }
    modalCancelarCtrl.fechar();
  } catch (err) {
    exibirToast(err instanceof Error ? err.message : 'Não foi possível cancelar.', 'error');
  } finally {
    estado.processando = false;
    estado.alvoCancelamento = null;
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Confirmar cancelamento';
    }
  }
}

function renderizarLista() {
  const container = document.getElementById('my-gifts-list');
  const emptyEl = document.getElementById('my-gifts-empty');
  const loadingEl = document.getElementById('my-gifts-loading');
  if (!container) return;

  if (estado.carregandoReservas || estado.carregandoLivres) {
    loadingEl?.classList.remove('hidden');
    return;
  }
  loadingEl?.classList.add('hidden');

  const combinados = [
    ...estado.reservas.map((r) => {
      const pres = estado.mapaPresentes.get(r.presenteId);
      return {
        tipo: 'reserva',
        id: r.id,
        nomePresente: pres?.nome || 'Presente da lista',
        imagemUrl: resolverImagemPresente(pres?.imagemUrl, pres?.categoriaId, r.presenteId),
        quantidade: r.quantidade,
        status: r.status,
        mensagem: r.mensagem,
        criadoEm: r.criadoEm,
        origemLabel: 'Lista oficial',
      };
    }),
    ...estado.livres.map((l) => ({
      tipo: 'livre',
      id: l.id,
      nomePresente: l.nomePresente,
      imagemUrl: './assets/images/categorias/decoracao.jpg',
      quantidade: l.quantidade,
      status: l.status,
      mensagem: l.mensagem,
      descricao: l.descricao,
      criadoEm: l.criadoEm,
      origemLabel: 'Presente livre',
    })),
  ].sort((a, b) => (b.criadoEm?.seconds || 0) - (a.criadoEm?.seconds || 0));

  container.textContent = '';

  if (combinados.length === 0) {
    emptyEl?.classList.remove('hidden');
    return;
  }
  emptyEl?.classList.add('hidden');

  for (const item of combinados) {
    const st = traduzirStatus(item.status);
    const podeCancelar = item.status === 'reservado';

    const card = el('article', { className: 'choice-card' }, [
      el('div', { className: 'choice-card-media' }, [
        el('img', { src: item.imagemUrl, alt: item.nomePresente, loading: 'lazy' }),
      ]),
      el('div', { className: 'choice-card-body' }, [
        el('div', { className: 'choice-card-top' }, [
          el('div', {}, [
            el('span', { className: 'product-category', text: item.origemLabel }),
            el('h2', { className: 'choice-card-title', text: item.nomePresente }),
          ]),
          el('span', { className: `badge ${st.classe}`, text: st.texto }),
        ]),
        el('div', { className: 'choice-meta-row' }, [
          el('span', {
            text: `Quantidade: ${item.quantidade} ${Number(item.quantidade) === 1 ? 'unidade' : 'unidades'}`,
          }),
          el('span', { text: `Escolhido em ${formatarDataHoraBR(item.criadoEm)}` }),
        ]),
        item.descricao ? el('p', { className: 'form-hint', text: item.descricao }) : null,
        item.mensagem ? el('p', { className: 'choice-message', text: `“${item.mensagem}”` }) : null,
        el('div', { className: 'choice-card-footer' }, [
          podeCancelar
            ? el(
                'button',
                {
                  type: 'button',
                  className: 'btn btn-danger-outline btn-sm',
                  onClick: () =>
                    solicitarConfirmacaoCancelamento(item.tipo, item.id, item.nomePresente),
                },
                [criarIconeLucide('x-circle'), 'Cancelar reserva'],
              )
            : item.status === 'recebido'
              ? el('span', { className: 'form-hint', text: 'Presente já recebido pelo casal.' })
              : null,
        ]),
      ]),
    ]);

    container.appendChild(card);
  }

  atualizarIcones();
}

async function iniciar() {
  registrarServiceWorker();
  inicializarCompartilhamentoModal();
  inicializarModalPix();
  atualizarIcones();

  modalCancelarCtrl = criarControladorModal(document.getElementById('modal-cancelar'));
  document
    .getElementById('btn-confirmar-cancelamento')
    ?.addEventListener('click', confirmarCancelamento);

  if (!isFirebaseConfigured || !db) {
    estado.carregandoReservas = false;
    estado.carregandoLivres = false;
    renderizarLista();
    return;
  }

  const uConfig = observarConfiguracoes((cfg) => {
    atualizarConfiguracoesPix(cfg);
    const contatoEl = document.getElementById('contato-suporte-texto');
    if (contatoEl && cfg.contatoEvento) {
      contatoEl.textContent = `fale com Rafaela & Samuel (${cfg.contatoEvento}) para apoio no cancelamento ou consulta.`;
    }
  });
  unsubscribers.push(uConfig);

  try {
    const usuario = await garantirConvidadoAutenticado();

    const uPresentes = onSnapshot(collection(db, 'presentes'), (snap) => {
      estado.mapaPresentes.clear();
      snap.docs.forEach((d) => estado.mapaPresentes.set(d.id, d.data()));
      renderizarLista();
    });

    const uRes = observarReservasDoConvidado(
      usuario.uid,
      (lista) => {
        estado.reservas = lista;
        estado.carregandoReservas = false;
        renderizarLista();
      },
      () => {
        estado.carregandoReservas = false;
        renderizarLista();
      },
    );

    const uLivres = observarMeusPresentesLivres(
      usuario.uid,
      (lista) => {
        estado.livres = lista;
        estado.carregandoLivres = false;
        renderizarLista();
      },
      () => {
        estado.carregandoLivres = false;
        renderizarLista();
      },
    );

    unsubscribers.push(uPresentes, uRes, uLivres);
  } catch {
    estado.carregandoReservas = false;
    estado.carregandoLivres = false;
    renderizarLista();
  }

  window.addEventListener('beforeunload', () => {
    unsubscribers.forEach((fn) => fn());
  });
}

document.addEventListener('DOMContentLoaded', iniciar);
