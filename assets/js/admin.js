/**
 * Controlador da Área Administrativa (`admin.html`):
 * - Autenticação exclusiva via Firebase Auth (e-mail/senha) + verificação em `administradores/{uid}`;
 * - Dashboard com Chart.js, gestão completa de presentes, categorias, reservas, presentes livres,
 *   mensagens, configurações do evento, importação idempotente inicial e exportação CSV segura.
 */

import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'https://www.gstatic.com/firebasejs/11.3.1/firebase-firestore.js';
import {
  encerrarSessao,
  loginAdministrador,
  observarSessao,
  solicitarRecuperacaoSenha,
  verificarAdministradorAtivo,
} from './auth.js';
import {
  alternarStatusCategoriaAdmin,
  excluirCategoriaAdmin,
  ICONES_CATEGORIAS,
  observarCategorias,
  salvarCategoriaAdmin,
} from './categorias.js';
import {
  CONFIGURACAO_FALLBACK,
  importarDadosIniciaisIdempotente,
  observarConfiguracoes,
  salvarConfiguracoesEvento,
  salvarConfiguracoesPix,
} from './configuracoes.js';
import { destruirGraficosDashboard, renderizarDashboard } from './dashboard.js';
import { db, isFirebaseConfigured } from './firebase-config.js';
import { atualizarStatusPresenteLivreAdmin } from './presentes-livres.js';
import { cancelarReservaAdmin, marcarReservaRecebidaAdmin } from './reservas.js';
import {
  atualizarIcones,
  baixarCsv,
  criarControladorModal,
  criarIconeLucide,
  el,
  exibirToast,
  formatarChavePixParaCopia,
  formatarDataHoraBR,
  formatarMoedaBRL,
  gerarCsvSeguro,
  gerarSlug,
  montarLinkWhatsAppContato,
  normalizarTexto,
  otimizarImagemArquivo,
  PIX_PADRAO,
  resolverImagemPresente,
  resolverImagemQrPix,
  validarImagemSegura,
  validarInvarianteContadores,
  validarUrlSegura,
} from './utils.js';

const estado = {
  admin: null,
  abaAtiva: 'dashboard',
  presentes: [],
  categorias: [],
  reservas: [],
  presentesLivres: [],
  config: { ...CONFIGURACAO_FALLBACK },
  editandoPresente: null,
  editandoImagemPresente: null,
  imagemPickerDataUrl: '',
  formPresenteDataUrl: '',
  editandoCategoria: null,
};

let unsubscribers = [];
let modalPresenteCtrl = null;
let modalImagemPresenteCtrl = null;
let modalCategoriaCtrl = null;
let modalResponsaveisCtrl = null;

function desconectarListenersAdmin() {
  unsubscribers.forEach((fn) => fn());
  unsubscribers = [];
  destruirGraficosDashboard();
}

function alternarTelas(autenticado) {
  const loginEl = document.getElementById('admin-login-view');
  const appEl = document.getElementById('admin-app-view');
  if (loginEl) loginEl.classList.toggle('hidden', autenticado);
  if (appEl) appEl.classList.toggle('hidden', !autenticado);

  const nomeEl = document.getElementById('admin-user-name');
  if (nomeEl && estado.admin) {
    nomeEl.textContent = estado.admin.nome || estado.admin.email || 'Administrador';
  }
}

function fecharSidebarMobile() {
  document.getElementById('admin-sidebar')?.classList.remove('is-open');
  document.getElementById('admin-sidebar-backdrop')?.classList.remove('is-open');
}

function selecionarAba(abaId) {
  estado.abaAtiva = abaId;
  let rotuloAtivo = 'Dashboard';
  document.querySelectorAll('[data-admin-tab]').forEach((btn) => {
    const ativo = btn.dataset.adminTab === abaId;
    btn.classList.toggle('is-active', ativo);
    if (ativo && btn.dataset.tabLabel) rotuloAtivo = btn.dataset.tabLabel;
  });
  document.querySelectorAll('[data-admin-panel]').forEach((panel) => {
    panel.classList.toggle('hidden', panel.dataset.adminPanel !== abaId);
  });

  const topbarTitle = document.getElementById('admin-topbar-title');
  if (topbarTitle) topbarTitle.textContent = rotuloAtivo;

  fecharSidebarMobile();

  if (abaId === 'dashboard') {
    renderizarDashboard(estado);
  }
  atualizarIcones();
}

/* ============================================================================
   Carregamento em Tempo Real do Painel
   ============================================================================ */
function iniciarListenersAdmin() {
  desconectarListenersAdmin();

  const uConfig = observarConfiguracoes((cfg) => {
    estado.config = cfg;
    preencherFormularioConfiguracoes(cfg);
  });

  const uCats = observarCategorias((cats) => {
    estado.categorias = cats;
    preencherSelectsCategorias();
    renderizarAbaCategorias();
    renderizarAbaPresentes();
    if (estado.abaAtiva === 'dashboard') renderizarDashboard(estado);
  });

  const uPresentes = onSnapshot(
    query(collection(db, 'presentes'), orderBy('ordem', 'asc')),
    (snap) => {
      estado.presentes = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderizarAbaPresentes();
      renderizarAbaReservas();
      if (estado.abaAtiva === 'dashboard') renderizarDashboard(estado);
    },
    (err) => {
      exibirToast(`Erro ao carregar presentes: ${err.message}`, 'error');
    },
  );

  const uReservas = onSnapshot(
    collection(db, 'reservas'),
    (snap) => {
      estado.reservas = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.criadoEm?.seconds || Date.now() / 1000) - (a.criadoEm?.seconds || Date.now() / 1000));
      renderizarAbaPresentes();
      renderizarAbaReservas();
      renderizarAbaMensagens();
      if (estado.abaAtiva === 'dashboard') renderizarDashboard(estado);
    },
    (err) => {
      exibirToast(`Erro ao carregar reservas: ${err.message}`, 'error');
    },
  );

  const uLivres = onSnapshot(
    collection(db, 'presentes_livres'),
    (snap) => {
      estado.presentesLivres = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.criadoEm?.seconds || Date.now() / 1000) - (a.criadoEm?.seconds || Date.now() / 1000));
      renderizarAbaLivres();
      renderizarAbaMensagens();
      if (estado.abaAtiva === 'dashboard') renderizarDashboard(estado);
    },
    (err) => {
      exibirToast(`Erro ao carregar presentes livres: ${err.message}`, 'error');
    },
  );

  unsubscribers = [uConfig, uCats, uPresentes, uReservas, uLivres];
}

function preencherSelectsCategorias() {
  const selects = [
    { id: 'admin-presentes-cat-filter', incluirTodas: true },
    { id: 'admin-reservas-cat-filter', incluirTodas: true },
    { id: 'form-presente-categoria', incluirTodas: false },
  ];

  for (const cfg of selects) {
    const sel = document.getElementById(cfg.id);
    if (!sel) continue;
    const valorAnterior = sel.value;
    sel.textContent = '';
    if (cfg.incluirTodas) {
      sel.appendChild(el('option', { value: 'todas', text: 'Todas as categorias' }));
    }
    for (const cat of estado.categorias) {
      sel.appendChild(el('option', { value: cat.id, text: cat.nome }));
    }
    if (valorAnterior && Array.from(sel.options).some((o) => o.value === valorAnterior)) {
      sel.value = valorAnterior;
    }
  }
}

/* ============================================================================
   Aba Presentes (CRUD completo + responsáveis + importação inicial)
   ============================================================================ */
function renderizarAbaPresentes() {
  const tbody = document.getElementById('admin-presentes-body');
  if (!tbody) return;

  const busca = normalizarTexto(document.getElementById('admin-presentes-search')?.value || '');
  const catFiltro = document.getElementById('admin-presentes-cat-filter')?.value || 'todas';
  const mapaCats = new Map(estado.categorias.map((c) => [c.id, c.nome]));

  const lista = estado.presentes.filter((p) => {
    if (catFiltro !== 'todas' && p.categoriaId !== catFiltro) return false;
    if (busca && !normalizarTexto(`${p.nome} ${p.descricao || ''}`).includes(busca)) return false;
    return true;
  });

  tbody.textContent = '';

  if (lista.length === 0) {
    tbody.appendChild(
      el('tr', {}, [
        el('td', {
          colspan: '8',
          text: 'Nenhum presente encontrado. Use "Importar lista inicial" ou cadastre um novo item.',
          style: 'text-align: center; color: var(--cor-marrom-suave); padding: 1.5rem;',
        }),
      ]),
    );
    return;
  }

  for (const p of lista) {
    const reservasDoItem = estado.reservas.filter(
      (r) => r.presenteId === p.id && r.status !== 'cancelado',
    );
    const temHistorico =
      estado.reservas.some((r) => r.presenteId === p.id) ||
      Number(p.quantidadeReservada || 0) > 0 ||
      Number(p.quantidadeRecebida || 0) > 0;
    const nomesResponsaveis = reservasDoItem.map((r) => r.nomeConvidado).filter(Boolean);

    const img = el('img', {
      src: resolverImagemPresente(p.imagemUrl, p.categoriaId, p.id),
      alt: p.nome,
      className: 'table-thumb',
      loading: 'lazy',
    });
    img.addEventListener('error', () => {
      if (!img.dataset.fallback) {
        img.dataset.fallback = '1';
        img.src = resolverImagemPresente('', p.categoriaId);
      }
    });

    const thumbBtn = el(
      'button',
      {
        type: 'button',
        className: 'table-thumb-btn',
        title: 'Clique para alterar a imagem deste presente',
        'aria-label': `Alterar imagem de ${p.nome}`,
        onClick: () => abrirModalImagemPresente(p),
      },
      [
        img,
        el('span', { className: 'table-thumb-overlay', 'aria-hidden': 'true' }, [
          criarIconeLucide('camera'),
        ]),
        el('span', { className: 'table-thumb-badge', 'aria-hidden': 'true' }, [
          criarIconeLucide('camera'),
        ]),
      ],
    );

    const acoes = el('div', { className: 'cell-actions' }, [
      el(
        'button',
        {
          type: 'button',
          className: 'icon-btn',
          title: 'Ver quem escolheu',
          onClick: () => abrirModalResponsaveis(p),
        },
        [criarIconeLucide('users')],
      ),
      el(
        'button',
        {
          type: 'button',
          className: 'icon-btn',
          title: 'Editar presente',
          onClick: () => abrirModalPresente(p),
        },
        [criarIconeLucide('pencil')],
      ),
      el(
        'button',
        {
          type: 'button',
          className: 'icon-btn',
          title: p.ativo ? 'Desativar presente' : 'Reativar presente',
          onClick: () => alternarAtivoPresente(p),
        },
        [criarIconeLucide(p.ativo ? 'eye-off' : 'eye')],
      ),
      !temHistorico
        ? el(
            'button',
            {
              type: 'button',
              className: 'icon-btn danger',
              title: 'Excluir presente (sem histórico de reservas)',
              onClick: () => excluirPresenteSemHistorico(p),
            },
            [criarIconeLucide('trash-2')],
          )
        : null,
    ]);

    tbody.appendChild(
      el('tr', {}, [
        el('td', {}, [
          el('div', { className: 'cell-flex' }, [
            thumbBtn,
            el('div', {}, [
              el('strong', { text: p.nome }),
              nomesResponsaveis.length > 0
                ? el('div', {
                    className: 'form-hint',
                    style: 'color: var(--color-forest); font-weight: 500;',
                    text: `Escolhido por: ${nomesResponsaveis.join(', ')}`,
                  })
                : null,
              p.precoEstimado !== null && p.precoEstimado !== undefined
                ? el('div', { className: 'form-hint', text: formatarMoedaBRL(p.precoEstimado) })
                : null,
            ]),
          ]),
        ]),
        el('td', { text: mapaCats.get(p.categoriaId) || p.categoriaId }),
        el('td', { text: String(p.quantidadeDesejada) }),
        el('td', { text: String(p.quantidadeDisponivel) }),
        el('td', { text: String(p.quantidadeReservada) }),
        el('td', { text: String(p.quantidadeRecebida) }),
        el('td', {}, [
          el('span', {
            className: `badge ${p.ativo ? 'badge-disponivel' : 'badge-indisponivel'}`,
            text: p.ativo ? 'Ativo' : 'Desativado',
          }),
        ]),
        el('td', {}, [acoes]),
      ]),
    );
  }

  atualizarIcones();
}

function abrirModalResponsaveis(presente) {
  const titulo = document.getElementById('modal-resp-title');
  const lista = document.getElementById('modal-resp-lista');
  const reservasAtivas = estado.reservas.filter(
    (r) => r.presenteId === presente.id && r.status !== 'cancelado',
  );
  if (titulo) titulo.textContent = `Reservas de: ${presente.nome}`;
  if (lista) {
    lista.textContent = '';
    if (reservasAtivas.length === 0) {
      lista.appendChild(
        el('p', {
          className: 'form-hint',
          text: 'Nenhuma reserva ativa ou recebida para este presente até o momento.',
        }),
      );
    } else {
      for (const r of reservasAtivas) {
        const statusTexto = r.status === 'recebido' ? 'Recebido' : 'Reservado';
        const linkWpp = montarLinkWhatsAppContato(
          r.whatsapp,
          `Olá ${String(r.nomeConvidado || '').split(' ')[0]}! Muito obrigado pelo carinho no Chá de Casa Nova da Rafaela & Samuel!`,
        );
        lista.appendChild(
          el('div', { className: 'reservation-item-card', style: 'margin-bottom: 0.75rem;' }, [
            el('strong', { text: `${r.nomeConvidado} (${r.quantidade} un.)` }),
            el('div', {
              className: 'form-hint',
              text: `Status: ${statusTexto} • ${formatarDataHoraBR(r.criadoEm)}`,
            }),
            r.whatsapp
              ? el('div', { className: 'form-hint' }, [
                  'WhatsApp: ',
                  linkWpp
                    ? el('a', {
                        href: linkWpp,
                        target: '_blank',
                        rel: 'noopener noreferrer',
                        style: 'color: var(--color-forest); font-weight: 600; text-decoration: underline;',
                        text: r.whatsapp,
                      })
                    : r.whatsapp,
                ])
              : null,
            r.mensagem ? el('p', { className: 'reservation-message', text: `“${r.mensagem}”` }) : null,
            el('div', { className: 'cell-actions', style: 'margin-top: 0.75rem;' }, [
              r.status === 'reservado'
                ? el(
                    'button',
                    {
                      type: 'button',
                      className: 'btn btn-primary btn-sm',
                      onClick: async (ev) => {
                        const btn = ev.currentTarget;
                        btn.disabled = true;
                        try {
                          await marcarReservaRecebidaAdmin(r.id);
                          exibirToast('Presente marcado como recebido!', 'success');
                          modalResponsaveisCtrl.fechar();
                        } catch (err) {
                          btn.disabled = false;
                          exibirToast(err instanceof Error ? err.message : 'Erro ao atualizar.', 'error');
                        }
                      },
                    },
                    [criarIconeLucide('check-circle'), 'Marcar recebido'],
                  )
                : null,
              el(
                'button',
                {
                  type: 'button',
                  className: 'btn btn-danger-outline btn-sm',
                  onClick: async (ev) => {
                    if (
                      !window.confirm(
                        `Cancelar a reserva de ${r.nomeConvidado}?\n\nO presente "${presente.nome}" voltará a ficar disponível para seleção.`,
                      )
                    ) {
                      return;
                    }
                    const btn = ev.currentTarget;
                    btn.disabled = true;
                    try {
                      await cancelarReservaAdmin(r.id);
                      exibirToast('Reserva cancelada! O presente voltou a ficar disponível.', 'success');
                      modalResponsaveisCtrl.fechar();
                    } catch (err) {
                      btn.disabled = false;
                      exibirToast(err instanceof Error ? err.message : 'Erro ao cancelar reserva.', 'error');
                    }
                  },
                },
                [criarIconeLucide('x-circle'), 'Cancelar reserva'],
              ),
            ]),
          ]),
        );
      }
    }
  }
  modalResponsaveisCtrl.abrir();
  atualizarIcones();
}

function atualizarPreviaFormPresente() {
  const preview = document.getElementById('form-presente-img-preview');
  const urlInput = document.getElementById('form-presente-imagem');
  const catId = document.getElementById('form-presente-categoria')?.value || '';
  const itemId = estado.editandoPresente?.id || '';
  if (!preview) return;

  const fonte = estado.formPresenteDataUrl || urlInput?.value || '';
  preview.dataset.fallback = '';
  preview.src = resolverImagemPresente(fonte, catId, itemId);
}

function abrirModalImagemPresente(presente) {
  estado.editandoImagemPresente = presente;
  const imgAtual = String(presente.imagemUrl || '').trim();
  const isData = imgAtual.startsWith('data:');
  estado.imagemPickerDataUrl = isData ? imgAtual : '';

  const titulo = document.getElementById('modal-img-titulo');
  const erroEl = document.getElementById('img-picker-erro');
  const preview = document.getElementById('img-picker-preview');
  const info = document.getElementById('img-picker-info');
  const urlInput = document.getElementById('img-picker-url');
  const fileInput = document.getElementById('img-picker-file');

  if (titulo) titulo.textContent = `Imagem — ${presente.nome}`;
  if (erroEl) erroEl.classList.add('hidden');
  if (fileInput) fileInput.value = '';
  if (urlInput) urlInput.value = isData ? '' : imgAtual;
  if (preview) {
    preview.dataset.fallback = '';
    preview.src = resolverImagemPresente(imgAtual, presente.categoriaId, presente.id);
  }
  if (info) {
    info.textContent = isData
      ? 'Foto personalizada enviada pelo administrador.'
      : imgAtual
        ? `Imagem atual: ${imgAtual}`
        : 'Usando imagem padrão da categoria.';
  }

  modalImagemPresenteCtrl.abrir();
  atualizarIcones();
}

async function processarArquivoPickerRapido(file) {
  const erroEl = document.getElementById('img-picker-erro');
  const preview = document.getElementById('img-picker-preview');
  const info = document.getElementById('img-picker-info');
  const urlInput = document.getElementById('img-picker-url');
  if (erroEl) erroEl.classList.add('hidden');

  try {
    const res = await otimizarImagemArquivo(file);
    estado.imagemPickerDataUrl = res.dataUrl;
    if (urlInput) urlInput.value = '';
    if (preview) preview.src = res.dataUrl;
    if (info) {
      info.textContent = `Foto pronta para salvar (${res.largura}×${res.altura}px, ~${res.tamanhoKB} KB).`;
    }
  } catch (err) {
    if (erroEl) {
      erroEl.textContent = err instanceof Error ? err.message : 'Erro ao processar a imagem.';
      erroEl.classList.remove('hidden');
    }
  }
}

async function handleSalvarImagemPresente(e) {
  e.preventDefault();
  const presente = estado.editandoImagemPresente;
  if (!presente) return;

  const erroEl = document.getElementById('img-picker-erro');
  const btn = document.getElementById('btn-img-picker-salvar');
  const urlRaw = String(document.getElementById('img-picker-url')?.value || '').trim();
  if (erroEl) erroEl.classList.add('hidden');

  try {
    let imagemFinal = '';
    if (estado.imagemPickerDataUrl) {
      imagemFinal = validarImagemSegura(estado.imagemPickerDataUrl);
      if (!imagemFinal) throw new Error('A imagem selecionada excede o formato ou tamanho seguro.');
    } else if (urlRaw) {
      imagemFinal = validarImagemSegura(urlRaw);
      if (!imagemFinal) {
        throw new Error('Link inválido. Use uma URL começando com https:// ou caminho ./assets/...');
      }
    }

    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Salvando...';
    }

    await updateDoc(doc(db, 'presentes', presente.id), {
      imagemUrl: imagemFinal,
      atualizadoEm: serverTimestamp(),
    });

    modalImagemPresenteCtrl.fechar();
    exibirToast(`Imagem de "${presente.nome}" atualizada!`, 'success');
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Não foi possível salvar a imagem.';
    if (erroEl) {
      erroEl.textContent = msg;
      erroEl.classList.remove('hidden');
    }
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Salvar imagem';
    }
  }
}

function abrirModalPresente(presente = null) {
  estado.editandoPresente = presente;
  const imgAtual = String(presente?.imagemUrl || '').trim();
  const isData = imgAtual.startsWith('data:');
  estado.formPresenteDataUrl = isData ? imgAtual : '';

  const titulo = document.getElementById('modal-presente-titulo');
  const erroEl = document.getElementById('form-presente-erro');
  const fileEl = document.getElementById('form-presente-file');
  const hintEl = document.getElementById('form-presente-img-hint');
  if (titulo) titulo.textContent = presente ? 'Editar presente' : 'Cadastrar presente';
  if (erroEl) erroEl.classList.add('hidden');
  if (fileEl) fileEl.value = '';
  if (hintEl) {
    hintEl.textContent = isData
      ? 'Foto personalizada enviada pelo computador/celular.'
      : 'Envie uma foto do seu dispositivo ou cole um link de imagem.';
  }

  const setVal = (id, val) => {
    const node = document.getElementById(id);
    if (node) node.value = val ?? '';
  };

  setVal('form-presente-nome', presente?.nome || '');
  setVal('form-presente-categoria', presente?.categoriaId || estado.categorias[0]?.id || '');
  setVal('form-presente-descricao', presente?.descricao || '');
  setVal('form-presente-imagem', isData ? '' : imgAtual);
  setVal('form-presente-qtd', presente?.quantidadeDesejada ?? 1);
  setVal(
    'form-presente-preco',
    presente?.precoEstimado !== null && presente?.precoEstimado !== undefined
      ? presente.precoEstimado
      : '',
  );
  setVal('form-presente-link', presente?.linkCompra || '');
  setVal('form-presente-ordem', presente?.ordem ?? estado.presentes.length + 1);

  const ativoCheck = document.getElementById('form-presente-ativo');
  if (ativoCheck) ativoCheck.checked = presente ? presente.ativo !== false : true;

  atualizarPreviaFormPresente();
  modalPresenteCtrl.abrir();
  atualizarIcones();
}

async function handleSalvarPresente(e) {
  e.preventDefault();
  const erroEl = document.getElementById('form-presente-erro');
  if (erroEl) erroEl.classList.add('hidden');

  const nome = String(document.getElementById('form-presente-nome')?.value || '').trim();
  const categoriaId = String(document.getElementById('form-presente-categoria')?.value || '').trim();
  const descricao = String(document.getElementById('form-presente-descricao')?.value || '').trim();
  const imagemRaw = String(document.getElementById('form-presente-imagem')?.value || '').trim();
  const qtdDesejada = Number.parseInt(
    String(document.getElementById('form-presente-qtd')?.value || '1'),
    10,
  );
  const precoRaw = String(document.getElementById('form-presente-preco')?.value || '').trim();
  const linkRaw = String(document.getElementById('form-presente-link')?.value || '').trim();
  const ordem = Number.parseInt(
    String(document.getElementById('form-presente-ordem')?.value || '0'),
    10,
  );
  const ativo = Boolean(document.getElementById('form-presente-ativo')?.checked);

  try {
    if (nome.length < 2 || nome.length > 140) {
      throw new Error('Informe o nome do presente (entre 2 e 140 caracteres).');
    }
    if (!categoriaId) throw new Error('Selecione uma categoria.');
    if (!Number.isInteger(qtdDesejada) || qtdDesejada < 1 || qtdDesejada > 500) {
      throw new Error('A quantidade desejada deve ser um inteiro entre 1 e 500.');
    }

    const imagemEntrada = estado.formPresenteDataUrl || imagemRaw;
    const imagemUrl = imagemEntrada ? validarImagemSegura(imagemEntrada) : '';
    if (imagemEntrada && !imagemUrl) {
      throw new Error('Imagem inválida. Envie uma foto JPG/PNG/WebP ou use URL https:// ou ./assets/...');
    }

    const linkCompra = linkRaw ? validarUrlSegura(linkRaw, false) : null;
    if (linkRaw && !linkCompra) {
      throw new Error('O link de compra deve ser uma URL válida começando com https://.');
    }

    let precoEstimado = null;
    if (precoRaw !== '') {
      const parsedPrice = Number(precoRaw.replace(',', '.'));
      if (Number.isNaN(parsedPrice) || parsedPrice < 0) {
        throw new Error('Informe um preço estimado válido ou deixe em branco.');
      }
      precoEstimado = parsedPrice;
    }

    const reservada = Number(estado.editandoPresente?.quantidadeReservada || 0);
    const recebida = Number(estado.editandoPresente?.quantidadeRecebida || 0);
    const minimoPermitido = reservada + recebida;

    if (qtdDesejada < minimoPermitido) {
      throw new Error(
        `A quantidade desejada (${qtdDesejada}) não pode ser menor que a soma das unidades reservadas e recebidas (${minimoPermitido}).`,
      );
    }

    const novaDisponivel = qtdDesejada - reservada - recebida;
    if (!validarInvarianteContadores(qtdDesejada, novaDisponivel, reservada, recebida)) {
      throw new Error('Erro na validação dos contadores do presente.');
    }

    const docId =
      estado.editandoPresente?.id || `${categoriaId}-${gerarSlug(nome)}-${Date.now().toString(36)}`;

    const payload = {
      id: docId,
      nome,
      nomeNormalizado: normalizarTexto(nome),
      descricao,
      categoriaId,
      imagemUrl,
      quantidadeDesejada: qtdDesejada,
      quantidadeDisponivel: novaDisponivel,
      quantidadeReservada: reservada,
      quantidadeRecebida: recebida,
      precoEstimado,
      linkCompra,
      ativo,
      ordem: Number.isNaN(ordem) ? 0 : ordem,
      atualizadoEm: serverTimestamp(),
    };

    if (!estado.editandoPresente) {
      payload.criadoEm = serverTimestamp();
      payload.ultimaOperacaoReservaId = null;
      payload.ultimaOperacaoTipo = null;
    }

    const docRef = doc(db, 'presentes', docId);
    if (!estado.editandoPresente && imagemUrl.length > 500) {
      await setDoc(docRef, { ...payload, imagemUrl: '' }, { merge: true });
      await updateDoc(docRef, { imagemUrl, atualizadoEm: serverTimestamp() });
    } else {
      await setDoc(docRef, payload, { merge: true });
    }
    modalPresenteCtrl.fechar();
    exibirToast(
      estado.editandoPresente ? 'Presente atualizado com sucesso!' : 'Presente cadastrado!',
      'success',
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao salvar presente.';
    if (erroEl) {
      erroEl.textContent = msg;
      erroEl.classList.remove('hidden');
    }
  }
}

async function alternarAtivoPresente(presente) {
  try {
    await updateDoc(doc(db, 'presentes', presente.id), {
      ativo: !presente.ativo,
      atualizadoEm: serverTimestamp(),
    });
    exibirToast(presente.ativo ? 'Presente desativado.' : 'Presente reativado.', 'info');
  } catch (err) {
    exibirToast(err instanceof Error ? err.message : 'Erro ao alterar status.', 'error');
  }
}

async function excluirPresenteSemHistorico(presente) {
  const temHistorico = estado.reservas.some((r) => r.presenteId === presente.id);
  if (temHistorico) {
    exibirToast('Presentes com histórico de reservas não podem ser excluídos.', 'error');
    return;
  }
  if (!window.confirm(`Deseja excluir permanentemente "${presente.nome}"?`)) return;
  try {
    await deleteDoc(doc(db, 'presentes', presente.id));
    exibirToast('Presente excluído com sucesso.', 'success');
  } catch (err) {
    exibirToast(err instanceof Error ? err.message : 'Erro ao excluir presente.', 'error');
  }
}

/* ============================================================================
   Aba Categorias
   ============================================================================ */
function renderizarAbaCategorias() {
  const grid = document.getElementById('admin-categorias-grid');
  if (!grid) return;
  grid.textContent = '';

  for (const cat of estado.categorias) {
    const qtd = estado.presentes.filter((p) => p.categoriaId === cat.id).length;
    grid.appendChild(
      el('div', { className: 'category-admin-card' }, [
        el('div', { className: 'reservation-item-top' }, [
          el('div', { className: 'cell-flex' }, [
            criarIconeLucide(cat.icone || 'gift'),
            el('div', {}, [
              el('strong', { text: cat.nome }),
              el('div', { className: 'form-hint', text: `${qtd} itens • Ordem #${cat.ordem}` }),
            ]),
          ]),
          el('span', {
            className: `badge ${cat.ativo ? 'badge-disponivel' : 'badge-indisponivel'}`,
            text: cat.ativo ? 'Ativa' : 'Inativa',
          }),
        ]),
        el('div', { className: 'cell-actions', style: 'margin-top: 1rem; justify-content: flex-end; width: 100%;' }, [
          el(
            'button',
            {
              type: 'button',
              className: 'btn btn-secondary btn-sm',
              onClick: () => abrirModalCategoria(cat),
            },
            'Editar',
          ),
          el(
            'button',
            {
              type: 'button',
              className: 'btn btn-ghost btn-sm',
              onClick: async () => {
                try {
                  await alternarStatusCategoriaAdmin(cat.id, !cat.ativo);
                  exibirToast('Status da categoria atualizado.', 'info');
                } catch (err) {
                  exibirToast(err.message, 'error');
                }
              },
            },
            cat.ativo ? 'Desativar' : 'Ativar',
          ),
          qtd === 0
            ? el(
                'button',
                {
                  type: 'button',
                  className: 'icon-btn danger',
                  title: 'Excluir categoria',
                  onClick: async () => {
                    if (!window.confirm(`Excluir a categoria "${cat.nome}"?`)) return;
                    try {
                      await excluirCategoriaAdmin(cat.id, qtd);
                      exibirToast('Categoria excluída.', 'success');
                    } catch (err) {
                      exibirToast(err.message, 'error');
                    }
                  },
                },
                [criarIconeLucide('trash-2')],
              )
            : null,
        ]),
      ]),
    );
  }
  atualizarIcones();
}

function abrirModalCategoria(cat = null) {
  estado.editandoCategoria = cat;
  const titulo = document.getElementById('modal-cat-titulo');
  if (titulo) titulo.textContent = cat ? 'Editar categoria' : 'Nova categoria';

  const nomeEl = document.getElementById('form-cat-nome');
  const iconeEl = document.getElementById('form-cat-icone');
  const ordemEl = document.getElementById('form-cat-ordem');
  const ativoEl = document.getElementById('form-cat-ativo');

  if (iconeEl && iconeEl.options.length === 0) {
    for (const opt of ICONES_CATEGORIAS) {
      iconeEl.appendChild(el('option', { value: opt.valor, text: opt.rotulo }));
    }
  }

  if (nomeEl) nomeEl.value = cat?.nome || '';
  if (iconeEl) iconeEl.value = cat?.icone || 'gift';
  if (ordemEl) ordemEl.value = String(cat?.ordem ?? estado.categorias.length + 1);
  if (ativoEl) ativoEl.checked = cat ? cat.ativo !== false : true;

  modalCategoriaCtrl.abrir();
}

async function handleSalvarCategoria(e) {
  e.preventDefault();
  try {
    await salvarCategoriaAdmin({
      id: estado.editandoCategoria?.id,
      nome: document.getElementById('form-cat-nome')?.value || '',
      icone: document.getElementById('form-cat-icone')?.value || 'gift',
      ordem: document.getElementById('form-cat-ordem')?.value || 1,
      ativo: Boolean(document.getElementById('form-cat-ativo')?.checked),
    });
    modalCategoriaCtrl.fechar();
    exibirToast('Categoria salva com sucesso!', 'success');
  } catch (err) {
    exibirToast(err instanceof Error ? err.message : 'Erro ao salvar categoria.', 'error');
  }
}

/* ============================================================================
   Aba Reservas (Tabela completa + CSV seguro)
   ============================================================================ */
function renderizarAbaReservas() {
  const tbody = document.getElementById('admin-reservas-body');
  if (!tbody) return;

  const busca = normalizarTexto(document.getElementById('admin-reservas-search')?.value || '');
  const catFiltro = document.getElementById('admin-reservas-cat-filter')?.value || 'todas';
  const statusFiltro = document.getElementById('admin-reservas-status-filter')?.value || 'todos';
  const ordemData = document.getElementById('admin-reservas-sort')?.value || 'desc';

  const mapaPresentes = new Map(estado.presentes.map((p) => [p.id, p]));

  const lista = estado.reservas
    .filter((r) => {
      const pres = mapaPresentes.get(r.presenteId);
      if (catFiltro !== 'todas' && pres?.categoriaId !== catFiltro) return false;
      if (statusFiltro !== 'todos' && r.status !== statusFiltro) return false;
      if (busca) {
        const alvo = normalizarTexto(`${r.nomeConvidado} ${pres?.nome || ''} ${r.id}`);
        if (!alvo.includes(busca)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const ta = a.criadoEm?.seconds || 0;
      const tb = b.criadoEm?.seconds || 0;
      return ordemData === 'asc' ? ta - tb : tb - ta;
    });

  tbody.textContent = '';

  if (lista.length === 0) {
    tbody.appendChild(
      el('tr', {}, [
        el('td', {
          colspan: '8',
          text: 'Nenhuma reserva encontrada para os filtros selecionados.',
          style: 'text-align: center; color: var(--cor-marrom-suave); padding: 1.5rem;',
        }),
      ]),
    );
    return;
  }

  for (const r of lista) {
    const pres = mapaPresentes.get(r.presenteId);
    const linkWpp = montarLinkWhatsAppContato(
      r.whatsapp,
      `Olá ${String(r.nomeConvidado || '').split(' ')[0]}! Muito obrigado pelo carinho no Chá de Casa Nova da Rafaela & Samuel!`,
    );

    const badgeClass =
      r.status === 'recebido'
        ? 'badge-recebido'
        : r.status === 'cancelado'
          ? 'badge-cancelado'
          : 'badge-disponivel';
    const labelStatus =
      r.status === 'recebido' ? 'Recebido' : r.status === 'cancelado' ? 'Cancelado' : 'Reservado';

    const acoes = el('div', { className: 'cell-actions' }, [
      r.status === 'reservado'
        ? el(
            'button',
            {
              type: 'button',
              className: 'btn btn-primary btn-sm',
              onClick: async () => {
                try {
                  await marcarReservaRecebidaAdmin(r.id);
                  exibirToast('Presente marcado como recebido!', 'success');
                } catch (err) {
                  exibirToast(err.message, 'error');
                }
              },
            },
            'Recebido',
          )
        : null,
      r.status !== 'cancelado'
        ? el(
            'button',
            {
              type: 'button',
              className: 'btn btn-danger-outline btn-sm',
              title: 'Cancelar reserva e devolver item para seleção',
              onClick: async () => {
                if (
                  !window.confirm(
                    `Cancelar a reserva de ${r.nomeConvidado}?\n\nO presente voltará a ficar disponível para seleção.`,
                  )
                ) {
                  return;
                }
                try {
                  await cancelarReservaAdmin(r.id);
                  exibirToast('Reserva cancelada e disponibilidade restaurada.', 'success');
                } catch (err) {
                  exibirToast(err.message, 'error');
                }
              },
            },
            [criarIconeLucide('x-circle'), 'Cancelar'],
          )
        : null,
    ]);

    tbody.appendChild(
      el('tr', {}, [
        el('td', { text: r.id.slice(0, 8), style: 'font-family: monospace; font-size: 0.78rem;' }),
        el('td', { text: r.nomeConvidado || '—' }),
        el('td', {}, [
          linkWpp
            ? el(
                'a',
                {
                  href: linkWpp,
                  target: '_blank',
                  rel: 'noopener noreferrer',
                  style: 'color: var(--cor-salvia-escuro); font-weight: 500;',
                  text: r.whatsapp,
                },
              )
            : el('span', { className: 'form-hint', text: '—' }),
        ]),
        el('td', { text: pres?.nome || r.presenteId }),
        el('td', { text: String(r.quantidade) }),
        el('td', { text: formatarDataHoraBR(r.criadoEm) }),
        el('td', {}, [
          el('span', { className: `badge ${badgeClass}`, text: labelStatus }),
          r.mensagem
            ? el('div', {
                className: 'form-hint',
                text: r.mensagem.slice(0, 60) + (r.mensagem.length > 60 ? '...' : ''),
              })
            : null,
        ]),
        el('td', {}, [acoes]),
      ]),
    );
  }
  atualizarIcones();
}

function exportarReservasCsv() {
  const mapaPresentes = new Map(estado.presentes.map((p) => [p.id, p]));
  const mapaCats = new Map(estado.categorias.map((c) => [c.id, c.nome]));

  const csv = gerarCsvSeguro(
    [
      'ID Reserva',
      'Convidado',
      'WhatsApp',
      'Presente',
      'Categoria',
      'Quantidade',
      'Status',
      'Mensagem',
      'Data da Reserva',
      'Data de Recebimento',
      'Data de Cancelamento',
    ],
    estado.reservas.map((r) => {
      const pres = mapaPresentes.get(r.presenteId);
      return [
        r.id,
        r.nomeConvidado,
        r.whatsapp || '',
        pres?.nome || r.presenteId,
        pres ? mapaCats.get(pres.categoriaId) || pres.categoriaId : '',
        r.quantidade,
        r.status,
        r.mensagem || '',
        formatarDataHoraBR(r.criadoEm),
        formatarDataHoraBR(r.recebidoEm),
        formatarDataHoraBR(r.canceladoEm),
      ];
    }),
  );
  baixarCsv('reservas-cha-casa-nova-rafaela-samuel.csv', csv);
  exibirToast('Arquivo CSV de reservas exportado com sucesso!', 'success');
}

/* ============================================================================
   Aba Presentes Livres + CSV seguro
   ============================================================================ */
function renderizarAbaLivres() {
  const tbody = document.getElementById('admin-livres-body');
  if (!tbody) return;

  const busca = normalizarTexto(document.getElementById('admin-livres-search')?.value || '');
  const statusFiltro = document.getElementById('admin-livres-status-filter')?.value || 'todos';

  const lista = estado.presentesLivres.filter((l) => {
    if (statusFiltro !== 'todos' && l.status !== statusFiltro) return false;
    if (busca) {
      const alvo = normalizarTexto(`${l.nomeConvidado} ${l.nomePresente} ${l.descricao || ''}`);
      if (!alvo.includes(busca)) return false;
    }
    return true;
  });

  tbody.textContent = '';

  if (lista.length === 0) {
    tbody.appendChild(
      el('tr', {}, [
        el('td', {
          colspan: '7',
          text: 'Nenhum presente livre registrado.',
          style: 'text-align: center; color: var(--cor-marrom-suave); padding: 1.5rem;',
        }),
      ]),
    );
    return;
  }

  for (const l of lista) {
    const badgeClass =
      l.status === 'recebido'
        ? 'badge-recebido'
        : l.status === 'cancelado'
          ? 'badge-cancelado'
          : 'badge-disponivel';

    const acoes = el('div', { className: 'cell-actions' }, [
      l.status === 'reservado'
        ? el(
            'button',
            {
              type: 'button',
              className: 'btn btn-primary btn-sm',
              onClick: async () => {
                try {
                  await atualizarStatusPresenteLivreAdmin(l.id, 'recebido');
                  exibirToast('Presente livre marcado como recebido!', 'success');
                } catch (err) {
                  exibirToast(err.message, 'error');
                }
              },
            },
            'Recebido',
          )
        : null,
      l.status !== 'cancelado'
        ? el(
            'button',
            {
              type: 'button',
              className: 'btn btn-danger-outline btn-sm',
              title: 'Cancelar presente livre',
              onClick: async () => {
                if (!window.confirm(`Cancelar o presente livre "${l.nomePresente}"?`)) return;
                try {
                  await atualizarStatusPresenteLivreAdmin(l.id, 'cancelado');
                  exibirToast('Presente livre cancelado.', 'info');
                } catch (err) {
                  exibirToast(err.message, 'error');
                }
              },
            },
            [criarIconeLucide('x-circle'), 'Cancelar'],
          )
        : null,
    ]);

    tbody.appendChild(
      el('tr', {}, [
        el('td', { text: l.nomeConvidado }),
        el('td', {}, [
          el('strong', { text: l.nomePresente }),
          l.descricao ? el('div', { className: 'form-hint', text: l.descricao }) : null,
        ]),
        el('td', { text: String(l.quantidade) }),
        el('td', { text: l.whatsapp || '—' }),
        el('td', { text: formatarDataHoraBR(l.criadoEm) }),
        el('td', {}, [el('span', { className: `badge ${badgeClass}`, text: l.status })]),
        el('td', {}, [acoes]),
      ]),
    );
  }
  atualizarIcones();
}

function exportarLivresCsv() {
  const csv = gerarCsvSeguro(
    ['Convidado', 'Presente Livre', 'Quantidade', 'Descrição', 'WhatsApp', 'Mensagem', 'Status', 'Data'],
    estado.presentesLivres.map((l) => [
      l.nomeConvidado,
      l.nomePresente,
      l.quantidade,
      l.descricao || '',
      l.whatsapp || '',
      l.mensagem || '',
      l.status,
      formatarDataHoraBR(l.criadoEm),
    ]),
  );
  baixarCsv('presentes-livres-rafaela-samuel.csv', csv);
  exibirToast('Arquivo CSV de presentes livres exportado!', 'success');
}

/* ============================================================================
   Aba Mensagens
   ============================================================================ */
function renderizarAbaMensagens() {
  const grid = document.getElementById('admin-mensagens-grid');
  if (!grid) return;

  const mapaPresentes = new Map(estado.presentes.map((p) => [p.id, p.nome]));
  const mensagens = [
    ...estado.reservas
      .filter((r) => Boolean(r.mensagem && r.mensagem.trim()))
      .map((r) => ({
        autor: r.nomeConvidado,
        item: mapaPresentes.get(r.presenteId) || 'Presente da lista',
        origem: 'Lista oficial',
        texto: r.mensagem.trim(),
        criadoEm: r.criadoEm,
      })),
    ...estado.presentesLivres
      .filter((l) => Boolean(l.mensagem && l.mensagem.trim()))
      .map((l) => ({
        autor: l.nomeConvidado,
        item: l.nomePresente,
        origem: 'Presente livre',
        texto: l.mensagem.trim(),
        criadoEm: l.criadoEm,
      })),
  ].sort((a, b) => (b.criadoEm?.seconds || 0) - (a.criadoEm?.seconds || 0));

  grid.textContent = '';
  if (mensagens.length === 0) {
    grid.appendChild(
      el('div', { className: 'message-card' }, [
        el('p', {
          className: 'form-hint',
          text: 'As mensagens deixadas pelos convidados aparecerão aqui com carinho.',
        }),
      ]),
    );
    return;
  }

  for (const m of mensagens) {
    grid.appendChild(
      el('article', { className: 'message-card' }, [
        el('p', { className: 'message-quote', text: `“${m.texto}”` }),
        el('strong', { text: m.autor }),
        el('div', {
          className: 'form-hint',
          text: `${m.item} (${m.origem}) • ${formatarDataHoraBR(m.criadoEm)}`,
        }),
      ]),
    );
  }
}

/* ============================================================================
   Aba Configurações do Evento
   ============================================================================ */
function preencherFormularioConfiguracoes(cfg) {
  const setVal = (id, val) => {
    const node = document.getElementById(id);
    if (node) node.value = val ?? '';
  };
  const setCheck = (id, val) => {
    const node = document.getElementById(id);
    if (node) node.checked = Boolean(val);
  };

  setVal('cfg-nome-evento', cfg.nomeEvento);
  setVal('cfg-nome-casal', cfg.nomeCasal);
  setVal('cfg-slogan', cfg.slogan);
  setVal('cfg-mensagem', cfg.mensagemBoasVindas);
  setVal('cfg-data', cfg.dataEvento);
  setVal('cfg-horario', cfg.horarioEvento);
  setVal('cfg-local', cfg.localEvento);
  setVal('cfg-endereco', cfg.enderecoEvento);
  setVal('cfg-maps', cfg.linkMaps);
  setVal('cfg-foto', cfg.fotoCasal);
  setVal('cfg-contato', cfg.contatoEvento);

  setCheck('cfg-reservas-habilitadas', cfg.reservasHabilitadas);
  setCheck('cfg-contagem-regressiva', cfg.exibirContagemRegressiva);
  setCheck('cfg-exibir-precos', cfg.exibirPrecos);
  setCheck('cfg-exibir-links', cfg.exibirLinksCompra);

  // Configurações Pix
  setCheck('cfg-pix-habilitado', cfg.pixHabilitado !== false);
  setVal('cfg-pix-beneficiario', cfg.pixBeneficiario || PIX_PADRAO.pixBeneficiario);
  setVal('cfg-pix-banco', cfg.pixBanco || PIX_PADRAO.pixBanco);
  setVal('cfg-pix-tipo-chave', cfg.pixTipoChave || PIX_PADRAO.pixTipoChave);
  setVal('cfg-pix-chave', cfg.pixChave || PIX_PADRAO.pixChave);
  setVal('cfg-pix-qrcode', cfg.pixQrCodeUrl || PIX_PADRAO.pixQrCodeUrl);
  setVal('cfg-pix-mensagem', cfg.pixMensagem || PIX_PADRAO.pixMensagem);

  atualizarPreviaConfigPix();

  const auditEl = document.getElementById('cfg-pix-auditoria');
  if (auditEl) {
    if (cfg.pixAtualizadoEm || cfg.pixAtualizadoPorUid) {
      const dataFmt = cfg.pixAtualizadoEm ? formatarDataHoraBR(cfg.pixAtualizadoEm) : '—';
      const uidCurto = cfg.pixAtualizadoPorUid ? String(cfg.pixAtualizadoPorUid).slice(0, 10) : '—';
      auditEl.textContent = `Última alteração Pix registrada em ${dataFmt} (UID admin: ${uidCurto}…).`;
    } else {
      auditEl.textContent = 'Configuração Pix padrão ativa. Salve para registrar a auditoria no Firestore.';
    }
  }
}

function atualizarPreviaConfigPix() {
  const chave = document.getElementById('cfg-pix-chave')?.value || '';
  const tipo = document.getElementById('cfg-pix-tipo-chave')?.value || 'Telefone';
  const qr = document.getElementById('cfg-pix-qrcode')?.value || '';

  const previewChave = document.getElementById('cfg-pix-chave-copia-preview');
  if (previewChave) {
    const copia = formatarChavePixParaCopia(chave, tipo);
    previewChave.textContent = copia ? `Formato copiado no botão: ${copia}` : '';
  }

  const previewImg = document.getElementById('cfg-pix-qrcode-preview');
  if (previewImg) {
    previewImg.src = resolverImagemQrPix(qr);
  }
}

async function handleSalvarConfiguracoesPix(e) {
  e.preventDefault();
  const btn = document.getElementById('btn-salvar-pix');
  if (btn) btn.disabled = true;

  try {
    await salvarConfiguracoesPix({
      pixHabilitado: document.getElementById('cfg-pix-habilitado')?.checked,
      pixBeneficiario: document.getElementById('cfg-pix-beneficiario')?.value,
      pixBanco: document.getElementById('cfg-pix-banco')?.value,
      pixTipoChave: document.getElementById('cfg-pix-tipo-chave')?.value,
      pixChave: document.getElementById('cfg-pix-chave')?.value,
      pixQrCodeUrl: document.getElementById('cfg-pix-qrcode')?.value,
      pixMensagem: document.getElementById('cfg-pix-mensagem')?.value,
    });
    exibirToast('Configurações Pix salvas com sucesso!', 'success');
  } catch (err) {
    exibirToast(err instanceof Error ? err.message : 'Erro ao salvar configurações Pix.', 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function handleSalvarConfiguracoes(e) {
  e.preventDefault();
  const btn = document.getElementById('btn-salvar-config');
  if (btn) btn.disabled = true;

  try {
    await salvarConfiguracoesEvento({
      nomeEvento: document.getElementById('cfg-nome-evento')?.value,
      nomeCasal: document.getElementById('cfg-nome-casal')?.value,
      slogan: document.getElementById('cfg-slogan')?.value,
      mensagemBoasVindas: document.getElementById('cfg-mensagem')?.value,
      dataEvento: document.getElementById('cfg-data')?.value,
      horarioEvento: document.getElementById('cfg-horario')?.value,
      localEvento: document.getElementById('cfg-local')?.value,
      enderecoEvento: document.getElementById('cfg-endereco')?.value,
      linkMaps: document.getElementById('cfg-maps')?.value,
      fotoCasal: document.getElementById('cfg-foto')?.value,
      contatoEvento: document.getElementById('cfg-contato')?.value,
      reservasHabilitadas: document.getElementById('cfg-reservas-habilitadas')?.checked,
      exibirContagemRegressiva: document.getElementById('cfg-contagem-regressiva')?.checked,
      exibirPrecos: document.getElementById('cfg-exibir-precos')?.checked,
      exibirLinksCompra: document.getElementById('cfg-exibir-links')?.checked,
    });
    exibirToast('Configurações do evento salvas com sucesso!', 'success');
  } catch (err) {
    exibirToast(err instanceof Error ? err.message : 'Erro ao salvar configurações.', 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}

/* ============================================================================
   Login, Recuperação de Senha e Inicialização
   ============================================================================ */
function vincularEventosAdmin() {
  const loginForm = document.getElementById('admin-login-form');
  if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const erroEl = document.getElementById('admin-login-error');
      const btn = document.getElementById('btn-admin-login');
      const email = document.getElementById('admin-email')?.value || '';
      const senha = document.getElementById('admin-password')?.value || '';

      if (erroEl) erroEl.classList.add('hidden');
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Entrando...';
      }

      try {
        const admin = await loginAdministrador(email, senha);
        estado.admin = admin;
        alternarTelas(true);
        iniciarListenersAdmin();
        selecionarAba('dashboard');
        exibirToast(`Bem-vindo(a), ${admin.nome || 'Administrador'}!`, 'success');
      } catch (err) {
        if (erroEl) {
          erroEl.textContent = err instanceof Error ? err.message : 'Falha no login.';
          erroEl.classList.remove('hidden');
        }
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Entrar na área administrativa';
        }
      }
    });
  }

  // Exibir/ocultar senha
  const togglePass = document.getElementById('btn-toggle-password');
  const passInput = document.getElementById('admin-password');
  if (togglePass && passInput) {
    togglePass.addEventListener('click', () => {
      const mostrando = passInput.type === 'text';
      passInput.type = mostrando ? 'password' : 'text';
      togglePass.setAttribute('aria-label', mostrando ? 'Mostrar senha' : 'Ocultar senha');
    });
  }

  // Recuperação de senha
  const btnReset = document.getElementById('btn-forgot-password');
  if (btnReset) {
    btnReset.addEventListener('click', async () => {
      const email = document.getElementById('admin-email')?.value || '';
      try {
        await solicitarRecuperacaoSenha(email);
        exibirToast('Link de recuperação enviado para o seu e-mail!', 'success');
      } catch (err) {
        exibirToast(err instanceof Error ? err.message : 'Informe seu e-mail acima.', 'error');
      }
    });
  }

  // Logout
  const btnLogout = document.getElementById('btn-admin-logout');
  if (btnLogout) {
    btnLogout.addEventListener('click', async () => {
      desconectarListenersAdmin();
      await encerrarSessao();
      estado.admin = null;
      alternarTelas(false);
      exibirToast('Sessão encerrada com segurança.', 'info');
    });
  }

  // Navegação por abas + drawer lateral mobile
  document.querySelectorAll('[data-admin-tab]').forEach((btn) => {
    btn.addEventListener('click', () => selecionarAba(btn.dataset.adminTab));
  });

  document.getElementById('admin-menu-btn')?.addEventListener('click', () => {
    document.getElementById('admin-sidebar')?.classList.add('is-open');
    document.getElementById('admin-sidebar-backdrop')?.classList.add('is-open');
  });
  document.getElementById('admin-sidebar-close')?.addEventListener('click', fecharSidebarMobile);
  document.getElementById('admin-sidebar-backdrop')?.addEventListener('click', fecharSidebarMobile);

  // Botões de criação e importação inicial
  document.getElementById('btn-novo-presente')?.addEventListener('click', () => abrirModalPresente());
  document.getElementById('btn-nova-categoria')?.addEventListener('click', () => abrirModalCategoria());
  document.getElementById('btn-export-reservas')?.addEventListener('click', exportarReservasCsv);
  document.getElementById('btn-export-livres')?.addEventListener('click', exportarLivresCsv);

  document.getElementById('btn-importar-seed')?.addEventListener('click', async () => {
    if (
      !window.confirm(
        'Deseja importar as 9 categorias e os 120 presentes iniciais? Itens já cadastrados serão mantidos sem duplicação.',
      )
    ) {
      return;
    }
    try {
      const res = await importarDadosIniciaisIdempotente();
      exibirToast(
        `Importação concluída: ${res.categoriasCriadas} categoria(s) e ${res.presentesCriados} presente(s) adicionados (${res.presentesIgnorados} já existentes preservados).`,
        'success',
      );
    } catch (err) {
      exibirToast(err instanceof Error ? err.message : 'Erro na importação inicial.', 'error');
    }
  });

  // Formulários
  document.getElementById('form-presente')?.addEventListener('submit', handleSalvarPresente);
  document.getElementById('form-imagem-presente')?.addEventListener('submit', handleSalvarImagemPresente);
  document.getElementById('form-categoria')?.addEventListener('submit', handleSalvarCategoria);
  document.getElementById('form-configuracoes')?.addEventListener('submit', handleSalvarConfiguracoes);
  document.getElementById('form-configuracoes-pix')?.addEventListener('submit', handleSalvarConfiguracoesPix);

  ['cfg-pix-chave', 'cfg-pix-tipo-chave', 'cfg-pix-qrcode'].forEach((id) => {
    document.getElementById(id)?.addEventListener('input', atualizarPreviaConfigPix);
    document.getElementById(id)?.addEventListener('change', atualizarPreviaConfigPix);
  });

  // Seletor rápido de imagem na tabela de presentes
  const imgPickerFile = document.getElementById('img-picker-file');
  const imgPickerUrl = document.getElementById('img-picker-url');
  const imgPickerDrop = document.getElementById('img-picker-dropzone');
  const imgPickerPreview = document.getElementById('img-picker-preview');
  const imgPickerInfo = document.getElementById('img-picker-info');

  imgPickerFile?.addEventListener('change', (ev) => {
    const file = ev.target.files?.[0];
    if (file) processarArquivoPickerRapido(file);
  });

  if (imgPickerDrop) {
    ['dragenter', 'dragover'].forEach((evt) => {
      imgPickerDrop.addEventListener(evt, (ev) => {
        ev.preventDefault();
        imgPickerDrop.classList.add('is-dragover');
      });
    });
    ['dragleave', 'drop'].forEach((evt) => {
      imgPickerDrop.addEventListener(evt, (ev) => {
        ev.preventDefault();
        imgPickerDrop.classList.remove('is-dragover');
      });
    });
    imgPickerDrop.addEventListener('drop', (ev) => {
      const file = ev.dataTransfer?.files?.[0];
      if (file) processarArquivoPickerRapido(file);
    });
  }

  imgPickerUrl?.addEventListener('input', () => {
    const val = imgPickerUrl.value.trim();
    estado.imagemPickerDataUrl = '';
    if (imgPickerPreview && estado.editandoImagemPresente) {
      const p = estado.editandoImagemPresente;
      imgPickerPreview.dataset.fallback = '';
      imgPickerPreview.src = resolverImagemPresente(val, p.categoriaId, p.id);
    }
    if (imgPickerInfo) {
      imgPickerInfo.textContent = val ? 'Prévia do link informado.' : 'Usando imagem padrão.';
    }
  });

  imgPickerPreview?.addEventListener('error', () => {
    if (!imgPickerPreview.dataset.fallback && estado.editandoImagemPresente) {
      imgPickerPreview.dataset.fallback = '1';
      imgPickerPreview.src = resolverImagemPresente('', estado.editandoImagemPresente.categoriaId);
    }
  });

  document.getElementById('form-presente-img-preview')?.addEventListener('error', (ev) => {
    const imgEl = ev.currentTarget;
    if (!imgEl.dataset.fallback) {
      imgEl.dataset.fallback = '1';
      const catId = document.getElementById('form-presente-categoria')?.value || '';
      imgEl.src = resolverImagemPresente('', catId);
    }
  });

  document.getElementById('btn-img-picker-reset')?.addEventListener('click', () => {
    const p = estado.editandoImagemPresente;
    if (!p) return;
    estado.imagemPickerDataUrl = '';
    if (imgPickerFile) imgPickerFile.value = '';
    const padrao = resolverImagemPresente('', p.categoriaId, p.id);
    if (imgPickerUrl) imgPickerUrl.value = '';
    if (imgPickerPreview) imgPickerPreview.src = padrao;
    if (imgPickerInfo) imgPickerInfo.textContent = 'Imagem padrão restaurada (clique em Salvar imagem).';
  });

  // Upload e prévia dentro do modal de cadastro/edição de presente
  const formPresenteFile = document.getElementById('form-presente-file');
  const formPresenteUrl = document.getElementById('form-presente-imagem');
  const formPresenteHint = document.getElementById('form-presente-img-hint');

  formPresenteFile?.addEventListener('change', async (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const erroEl = document.getElementById('form-presente-erro');
    if (erroEl) erroEl.classList.add('hidden');
    try {
      const res = await otimizarImagemArquivo(file);
      estado.formPresenteDataUrl = res.dataUrl;
      if (formPresenteUrl) formPresenteUrl.value = '';
      atualizarPreviaFormPresente();
      if (formPresenteHint) {
        formPresenteHint.textContent = `Foto selecionada (${res.largura}×${res.altura}px, ~${res.tamanhoKB} KB).`;
      }
    } catch (err) {
      if (erroEl) {
        erroEl.textContent = err instanceof Error ? err.message : 'Erro ao processar a foto.';
        erroEl.classList.remove('hidden');
      }
    }
  });

  formPresenteUrl?.addEventListener('input', () => {
    estado.formPresenteDataUrl = '';
    atualizarPreviaFormPresente();
    if (formPresenteHint) {
      formPresenteHint.textContent = 'Usando link/caminho informado.';
    }
  });

  document.getElementById('form-presente-categoria')?.addEventListener('change', atualizarPreviaFormPresente);

  document.getElementById('btn-form-presente-limpar-img')?.addEventListener('click', () => {
    estado.formPresenteDataUrl = '';
    if (formPresenteFile) formPresenteFile.value = '';
    if (formPresenteUrl) formPresenteUrl.value = '';
    atualizarPreviaFormPresente();
    if (formPresenteHint) {
      formPresenteHint.textContent = 'Imagem padrão restaurada.';
    }
  });

  // Filtros das tabelas
  ['admin-presentes-search', 'admin-presentes-cat-filter'].forEach((id) => {
    document.getElementById(id)?.addEventListener('input', renderizarAbaPresentes);
    document.getElementById(id)?.addEventListener('change', renderizarAbaPresentes);
  });

  ['admin-reservas-search', 'admin-reservas-cat-filter', 'admin-reservas-status-filter', 'admin-reservas-sort'].forEach(
    (id) => {
      document.getElementById(id)?.addEventListener('input', renderizarAbaReservas);
      document.getElementById(id)?.addEventListener('change', renderizarAbaReservas);
    },
  );

  ['admin-livres-search', 'admin-livres-status-filter'].forEach((id) => {
    document.getElementById(id)?.addEventListener('input', renderizarAbaLivres);
    document.getElementById(id)?.addEventListener('change', renderizarAbaLivres);
  });
}

function iniciar() {
  atualizarIcones();
  modalPresenteCtrl = criarControladorModal(document.getElementById('modal-presente'));
  modalImagemPresenteCtrl = criarControladorModal(document.getElementById('modal-imagem-presente'));
  modalCategoriaCtrl = criarControladorModal(document.getElementById('modal-categoria'));
  modalResponsaveisCtrl = criarControladorModal(document.getElementById('modal-responsaveis'));
  vincularEventosAdmin();

  if (!isFirebaseConfigured) {
    document.getElementById('firebase-config-banner')?.classList.remove('hidden');
    return;
  }

  observarSessao(async (user) => {
    if (!user || user.isAnonymous) {
      desconectarListenersAdmin();
      estado.admin = null;
      alternarTelas(false);
      return;
    }

    const admin = await verificarAdministradorAtivo(user.uid);
    if (!admin) {
      desconectarListenersAdmin();
      estado.admin = null;
      alternarTelas(false);
      return;
    }

    estado.admin = admin;
    alternarTelas(true);
    iniciarListenersAdmin();
    selecionarAba(estado.abaAtiva);
  });

  window.addEventListener('beforeunload', desconectarListenersAdmin);
}

document.addEventListener('DOMContentLoaded', iniciar);

