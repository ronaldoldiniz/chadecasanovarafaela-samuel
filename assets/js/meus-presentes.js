/**
 * Controlador da página "Meus presentes" (`meus-presentes.html`):
 * - Exibe exclusivamente as reservas e presentes livres vinculados ao UID autenticado;
 * - Permite cancelamento com confirmação explícita e transação atômica;
 * - Orienta sobre a sessão anônima e contato assistido com Rafaela & Samuel.
 */

import {
  collection,
  onSnapshot,
} from 'https://www.gstatic.com/firebasejs/11.3.1/firebase-firestore.js';
import { garantirConvidadoAutenticado } from './auth.js';
import { observarConfiguracoes } from './configuracoes.js';
import { db, isFirebaseConfigured } from './firebase-config.js';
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
  inicializarMenuMobile,
  registrarServiceWorker,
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
    const msg = err instanceof Error ? err.message : 'Não foi possível cancelar.';
    exibirToast(msg, 'error');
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
    if (loadingEl) loadingEl.classList.remove('hidden');
    return;
  }
  if (loadingEl) loadingEl.classList.add('hidden');

  const combinados = [
    ...estado.reservas.map((r) => ({
      tipo: 'reserva',
      id: r.id,
      nomePresente: estado.mapaPresentes.get(r.presenteId) || 'Presente da lista',
      quantidade: r.quantidade,
      status: r.status,
      mensagem: r.mensagem,
      criadoEm: r.criadoEm,
      canceladoEm: r.canceladoEm,
      origemLabel: 'Lista oficial',
    })),
    ...estado.livres.map((l) => ({
      tipo: 'livre',
      id: l.id,
      nomePresente: l.nomePresente,
      quantidade: l.quantidade,
      status: l.status,
      mensagem: l.mensagem,
      descricao: l.descricao,
      criadoEm: l.criadoEm,
      origemLabel: 'Presente livre',
    })),
  ].sort((a, b) => {
    const ta = a.criadoEm?.seconds || 0;
    const tb = b.criadoEm?.seconds || 0;
    return tb - ta;
  });

  container.textContent = '';

  if (combinados.length === 0) {
    if (emptyEl) emptyEl.classList.remove('hidden');
    return;
  }
  if (emptyEl) emptyEl.classList.add('hidden');

  for (const item of combinados) {
    const st = traduzirStatus(item.status);
    const podeCancelar = item.status === 'reservado';

    const card = el('article', { className: 'reservation-item-card' }, [
      el('div', { className: 'reservation-item-top' }, [
        el('div', {}, [
          el('span', { className: 'form-hint', text: item.origemLabel }),
          el('h3', { text: item.nomePresente, style: 'font-size: 1.3rem; margin-top: 0.15rem;' }),
        ]),
        el('span', { className: `badge ${st.classe}`, text: st.texto }),
      ]),
      item.descricao ? el('p', { className: 'form-hint', text: item.descricao }) : null,
      el('div', { className: 'reservation-meta-grid' }, [
        el('div', {}, [
          el('span', { text: 'Quantidade' }),
          el('strong', {
            text: `${item.quantidade} ${Number(item.quantidade) === 1 ? 'unidade' : 'unidades'}`,
          }),
        ]),
        el('div', {}, [
          el('span', { text: 'Data da escolha' }),
          el('strong', { text: formatarDataHoraBR(item.criadoEm) }),
        ]),
      ]),
      item.mensagem
        ? el('p', { className: 'reservation-message', text: `“${item.mensagem}”` })
        : null,
      podeCancelar
        ? el(
            'button',
            {
              type: 'button',
              className: 'btn btn-danger-outline btn-sm',
              onClick: () => solicitarConfirmacaoCancelamento(item.tipo, item.id, item.nomePresente),
            },
            [criarIconeLucide('x-circle'), 'Cancelar reserva'],
          )
        : item.status === 'recebido'
          ? el('p', {
              className: 'form-hint',
              text: 'Este presente já foi marcado como recebido por Rafaela & Samuel.',
            })
          : null,
    ]);

    container.appendChild(card);
  }

  atualizarIcones();
}

async function iniciar() {
  inicializarMenuMobile();
  registrarServiceWorker();
  atualizarIcones();

  modalCancelarCtrl = criarControladorModal(document.getElementById('modal-cancelar'));
  const btnConfirmar = document.getElementById('btn-confirmar-cancelamento');
  if (btnConfirmar) btnConfirmar.addEventListener('click', confirmarCancelamento);

  if (!isFirebaseConfigured || !db) {
    estado.carregandoReservas = false;
    estado.carregandoLivres = false;
    const banner = document.getElementById('firebase-config-banner');
    if (banner) banner.classList.remove('hidden');
    renderizarLista();
    return;
  }

  const unsubConfig = observarConfiguracoes((cfg) => {
    const contatoEl = document.getElementById('contato-suporte-texto');
    if (contatoEl && cfg.contatoEvento) {
      contatoEl.textContent = `Precisa de ajuda com alguma reserva? Entre em contato com Rafaela & Samuel: ${cfg.contatoEvento}.`;
    }
  });
  unsubscribers.push(unsubConfig);

  try {
    const usuario = await garantirConvidadoAutenticado();

    const unsubPresentes = onSnapshot(collection(db, 'presentes'), (snap) => {
      estado.mapaPresentes.clear();
      snap.docs.forEach((d) => estado.mapaPresentes.set(d.id, d.data().nome));
      renderizarLista();
    });

    const unsubRes = observarReservasDoConvidado(
      usuario.uid,
      (lista) => {
        estado.reservas = lista;
        estado.carregandoReservas = false;
        renderizarLista();
      },
      () => {
        estado.carregandoReservas = false;
        exibirToast('Não foi possível carregar suas reservas agora.', 'error');
        renderizarLista();
      },
    );

    const unsubLivres = observarMeusPresentesLivres(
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

    unsubscribers.push(unsubPresentes, unsubRes, unsubLivres);
  } catch (err) {
    estado.carregandoReservas = false;
    estado.carregandoLivres = false;
    exibirToast(err instanceof Error ? err.message : 'Erro ao iniciar sessão.', 'error');
    renderizarLista();
  }

  window.addEventListener('beforeunload', () => {
    unsubscribers.forEach((fn) => fn());
  });
}

document.addEventListener('DOMContentLoaded', iniciar);
