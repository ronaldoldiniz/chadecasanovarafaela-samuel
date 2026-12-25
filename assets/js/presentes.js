/**
 * Controlador da página Lista de Presentes (`presentes.html`):
 * - Listeners em tempo real no Firestore (presentes, categorias, configuracoes, presentes_livres_publicos);
 * - Pesquisa sem acentos, filtros combinados (categoria, disponibilidade, faixa de preço), ordenação;
 * - Modal de reserva com confirmação explícita, ID único de operação e transação atômica;
 * - Modal "Quero dar outro presente" com alerta de duplicidade em tempo real.
 */

import {
  collection,
  onSnapshot,
  orderBy,
  query,
} from 'https://www.gstatic.com/firebasejs/11.3.1/firebase-firestore.js';
import { observarCategorias } from './categorias.js';
import { CONFIGURACAO_FALLBACK, observarConfiguracoes } from './configuracoes.js';
import { db, isFirebaseConfigured } from './firebase-config.js';
import {
  observarPresentesLivresPublicos,
  registrarPresenteLivre,
} from './presentes-livres.js';
import { reservarPresenteTransacional } from './reservas.js';
import {
  atualizarIcones,
  buscarPossiveisDuplicidades,
  criarControladorModal,
  criarIconeLucide,
  el,
  exibirToast,
  formatarMoedaBRL,
  formatarTelefoneBR,
  gerarIdOperacao,
  inicializarMenuMobile,
  lerPreferenciaConvidado,
  normalizarTexto,
  registrarServiceWorker,
  resolverImagemPresente,
  TEXTOS_OFICIAIS,
  validarUrlSegura,
} from './utils.js';

const estado = {
  config: { ...CONFIGURACAO_FALLBACK },
  categorias: [],
  presentes: [],
  livresPublicos: [],
  modoPreviewCatalogo: false,
  carregando: true,
  categoriaSelecionada: 'todas',
  pesquisa: '',
  somenteDisponiveis: false,
  faixaPreco: 'todas',
  ordenacao: 'ordem',
  presenteEmModal: null,
  operacaoReservaId: null,
  operacaoLivreId: null,
  duplicidadeReconhecida: false,
  enviando: false,
};

let unsubscribers = [];
let modalReservaCtrl = null;
let modalLivreCtrl = null;

function obterCategoriaPorId(id) {
  return estado.categorias.find((c) => c.id === id) || null;
}

function filtrarEOrdenarPresentes() {
  const termo = normalizarTexto(estado.pesquisa);
  const categoriasAtivasIds = new Set(
    estado.categorias.filter((c) => c.ativo !== false).map((c) => c.id),
  );

  const filtrados = estado.presentes.filter((item) => {
    if (item.ativo === false) return false;
    if (categoriasAtivasIds.size > 0 && !categoriasAtivasIds.has(item.categoriaId)) return false;

    if (estado.categoriaSelecionada !== 'todas' && item.categoriaId !== estado.categoriaSelecionada) {
      return false;
    }

    if (estado.somenteDisponiveis && Number(item.quantidadeDisponivel) <= 0) {
      return false;
    }

    if (estado.faixaPreco !== 'todas' && estado.config.exibirPrecos) {
      const preco = item.precoEstimado;
      if (preco === null || preco === undefined) return false;
      const valor = Number(preco);
      if (estado.faixaPreco === 'ate-100' && valor > 100) return false;
      if (estado.faixaPreco === '100-300' && (valor < 100 || valor > 300)) return false;
      if (estado.faixaPreco === 'acima-300' && valor <= 300) return false;
    }

    if (termo) {
      const cat = obterCategoriaPorId(item.categoriaId);
      const alvo = normalizarTexto(`${item.nome} ${item.descricao || ''} ${cat?.nome || ''}`);
      if (!alvo.includes(termo)) return false;
    }

    return true;
  });

  filtrados.sort((a, b) => {
    if (estado.ordenacao === 'alfabetica') {
      return a.nome.localeCompare(b.nome, 'pt-BR');
    }
    if (estado.ordenacao === 'menor-preco') {
      const pa = a.precoEstimado ?? Number.POSITIVE_INFINITY;
      const pb = b.precoEstimado ?? Number.POSITIVE_INFINITY;
      return pa - pb || a.nome.localeCompare(b.nome, 'pt-BR');
    }
    if (estado.ordenacao === 'maior-preco') {
      const pa = a.precoEstimado ?? -1;
      const pb = b.precoEstimado ?? -1;
      return pb - pa || a.nome.localeCompare(b.nome, 'pt-BR');
    }
    // Padrão: disponíveis primeiro, depois ordem cadastrada e alfabética
    const dispA = Number(a.quantidadeDisponivel) > 0 ? 0 : 1;
    const dispB = Number(b.quantidadeDisponivel) > 0 ? 0 : 1;
    if (dispA !== dispB) return dispA - dispB;
    return (Number(a.ordem) || 0) - (Number(b.ordem) || 0) || a.nome.localeCompare(b.nome, 'pt-BR');
  });

  return filtrados;
}

function atualizarVisibilidadeFiltrosPreco() {
  const temPrecos =
    estado.config.exibirPrecos &&
    estado.presentes.some((p) => p.ativo !== false && p.precoEstimado !== null && p.precoEstimado !== undefined);

  const faixaSelect = document.getElementById('filter-price');
  if (faixaSelect) {
    faixaSelect.classList.toggle('hidden', !temPrecos);
  }
  const sortSelect = document.getElementById('filter-sort');
  if (sortSelect) {
    sortSelect.querySelectorAll('option[data-price-sort]').forEach((opt) => {
      opt.hidden = !temPrecos;
    });
  }
}

function renderizarChipsCategorias() {
  const container = document.getElementById('category-chips');
  if (!container) return;
  container.textContent = '';

  const ativos = estado.presentes.filter((p) => p.ativo !== false);
  const categoriasAtivas = estado.categorias.filter((c) => c.ativo !== false);

  const btnTodas = el(
    'button',
    {
      type: 'button',
      className: `category-chip${estado.categoriaSelecionada === 'todas' ? ' is-active' : ''}`,
      onClick: () => {
        estado.categoriaSelecionada = 'todas';
        renderizarChipsCategorias();
        renderizarGradePresentes();
      },
    },
    [criarIconeLucide('layout-grid'), `Todas (${ativos.length})`],
  );
  container.appendChild(btnTodas);

  for (const cat of categoriasAtivas) {
    const count = ativos.filter((p) => p.categoriaId === cat.id).length;
    const btn = el(
      'button',
      {
        type: 'button',
        className: `category-chip${estado.categoriaSelecionada === cat.id ? ' is-active' : ''}`,
        onClick: () => {
          estado.categoriaSelecionada = cat.id;
          renderizarChipsCategorias();
          renderizarGradePresentes();
        },
      },
      [criarIconeLucide(cat.icone || 'gift'), `${cat.nome} (${count})`],
    );
    container.appendChild(btn);
  }

  atualizarIcones();
}

function criarCardPresente(item) {
  const categoria = obterCategoriaPorId(item.categoriaId);
  const desejada = Number(item.quantidadeDesejada) || 1;
  const disponivel = Number(item.quantidadeDisponivel) || 0;
  const reservada = Number(item.quantidadeReservada) || 0;
  const recebida = Number(item.quantidadeRecebida) || 0;
  const indisponivel = disponivel <= 0;
  const parcialmenteReservado = !indisponivel && (reservada > 0 || recebida > 0);
  const reservasAbertas = estado.config.reservasHabilitadas !== false;

  let badgeClass = 'badge badge-disponivel';
  let badgeTexto = 'Disponível';
  if (indisponivel) {
    badgeClass = 'badge badge-indisponivel';
    badgeTexto = 'Já escolhido';
  } else if (parcialmenteReservado) {
    badgeClass = 'badge badge-parcial';
    badgeTexto = `Restam ${disponivel} de ${desejada}`;
  }

  const img = el('img', {
    src: resolverImagemPresente(item.imagemUrl),
    alt: item.nome,
    loading: 'lazy',
  });
  img.addEventListener('error', () => {
    if (!img.dataset.fallback) {
      img.dataset.fallback = '1';
      img.src = './assets/images/presentes/presente-padrao.svg';
    }
  });

  const linkSeguro =
    estado.config.exibirLinksCompra !== false ? validarUrlSegura(item.linkCompra, false) : '';

  const precoFormatado =
    estado.config.exibirPrecos && item.precoEstimado !== null && item.precoEstimado !== undefined
      ? formatarMoedaBRL(item.precoEstimado)
      : '';

  const footerChildren = [];

  if (linkSeguro) {
    footerChildren.push(
      el(
        'a',
        {
          href: linkSeguro,
          target: '_blank',
          rel: 'noopener noreferrer',
          className: 'btn btn-secondary btn-sm btn-block',
        },
        [criarIconeLucide('external-link'), 'Ver referência de compra'],
      ),
    );
  }

  if (indisponivel) {
    footerChildren.push(
      el('p', { className: 'gift-chosen-note', text: 'Este presente já foi escolhido' }),
    );
    footerChildren.push(
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-secondary btn-sm btn-block',
          disabled: true,
        },
        [criarIconeLucide('check'), 'Já escolhido'],
      ),
    );
  } else if (estado.modoPreviewCatalogo) {
    footerChildren.push(
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-secondary btn-block',
          onClick: () =>
            exibirToast(
              'Importe a lista inicial no painel administrativo (admin.html -> Presentes) para habilitar reservas reais no Firestore.',
              'info',
            ),
        },
        [criarIconeLucide('gift'), 'Escolher presente'],
      ),
    );
  } else if (!reservasAbertas) {
    footerChildren.push(
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-secondary btn-sm btn-block',
          disabled: true,
        },
        'Reservas encerradas',
      ),
    );
  } else {
    footerChildren.push(
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-primary btn-block',
          onClick: () => abrirModalReserva(item),
        },
        [criarIconeLucide('gift'), 'Escolher presente'],
      ),
    );
  }

  return el('article', { className: `gift-card${indisponivel ? ' is-unavailable' : ''}` }, [
    el('div', { className: 'gift-card-media' }, [
      img,
      categoria
        ? el('span', { className: 'gift-card-category' }, [
            criarIconeLucide(categoria.icone || 'gift'),
            categoria.nome,
          ])
        : null,
      el('span', { className: `gift-card-status ${badgeClass}`, text: badgeTexto }),
    ]),
    el('div', { className: 'gift-card-body' }, [
      el('h3', { className: 'gift-card-title', text: item.nome }),
      item.descricao ? el('p', { className: 'gift-card-desc', text: item.descricao }) : null,
      el('div', { className: 'gift-card-meta' }, [
        el('span', {}, ['Desejadas: ', el('strong', { text: desejada })]),
        el('span', {}, ['Disponíveis: ', el('strong', { text: disponivel })]),
      ]),
      precoFormatado
        ? el('p', { className: 'gift-card-price', text: `Estimativa: ${precoFormatado}` })
        : null,
      el('div', { className: 'gift-card-footer' }, footerChildren),
    ]),
  ]);
}

function renderizarSkeleton() {
  const grid = document.getElementById('gifts-grid');
  if (!grid) return;
  grid.textContent = '';
  for (let i = 0; i < 8; i += 1) {
    grid.appendChild(
      el('div', { className: 'gift-card' }, [
        el('div', { className: 'skeleton', style: 'aspect-ratio: 4 / 3; border-radius: 0;' }),
        el('div', { className: 'gift-card-body' }, [
          el('div', { className: 'skeleton', style: 'height: 1.4rem; width: 75%;' }),
          el('div', { className: 'skeleton', style: 'height: 2.5rem; margin-top: 0.7rem;' }),
          el('div', { className: 'skeleton', style: 'height: 2.6rem; margin-top: 1.1rem; border-radius: 999px;' }),
        ]),
      ]),
    );
  }
}

function renderizarGradePresentes() {
  const grid = document.getElementById('gifts-grid');
  const emptyEl = document.getElementById('gifts-empty');
  const countEl = document.getElementById('results-count');
  if (!grid) return;

  if (estado.carregando) {
    renderizarSkeleton();
    return;
  }

  atualizarVisibilidadeFiltrosPreco();
  const itens = filtrarEOrdenarPresentes();

  if (countEl) {
    countEl.textContent = `Exibindo ${itens.length} ${itens.length === 1 ? 'presente' : 'presentes'}`;
  }

  grid.textContent = '';

  if (itens.length === 0) {
    if (emptyEl) emptyEl.classList.remove('hidden');
    return;
  }

  if (emptyEl) emptyEl.classList.add('hidden');
  const frag = document.createDocumentFragment();
  for (const item of itens) {
    frag.appendChild(criarCardPresente(item));
  }
  grid.appendChild(frag);
  atualizarIcones();
}

/* ============================================================================
   Modal de Reserva de Presente
   ============================================================================ */
function abrirModalReserva(item) {
  estado.presenteEmModal = item;
  estado.operacaoReservaId = gerarIdOperacao();
  estado.enviando = false;

  const etapaForm = document.getElementById('reserva-etapa-form');
  const etapaSucesso = document.getElementById('reserva-etapa-sucesso');
  const erroBox = document.getElementById('reserva-erro');

  if (etapaForm) etapaForm.classList.remove('hidden');
  if (etapaSucesso) etapaSucesso.classList.add('hidden');
  if (erroBox) erroBox.classList.add('hidden');

  const imgEl = document.getElementById('reserva-item-img');
  const nomeEl = document.getElementById('reserva-item-nome');
  const descEl = document.getElementById('reserva-item-desc');
  const dispEl = document.getElementById('reserva-item-disp');
  const avisoEl = document.getElementById('reserva-aviso-texto');

  if (imgEl) {
    imgEl.src = resolverImagemPresente(item.imagemUrl);
    imgEl.alt = item.nome;
  }
  if (nomeEl) nomeEl.textContent = item.nome;
  if (descEl) descEl.textContent = item.descricao || '';
  if (dispEl) {
    const d = Number(item.quantidadeDisponivel);
    dispEl.textContent = `${d} ${d === 1 ? 'unidade disponível' : 'unidades disponíveis'}`;
  }
  if (avisoEl) avisoEl.textContent = TEXTOS_OFICIAIS.avisoPreReserva;

  const prefs = lerPreferenciaConvidado();
  const nomeInput = document.getElementById('reserva-nome');
  const wppInput = document.getElementById('reserva-whatsapp');
  const msgInput = document.getElementById('reserva-mensagem');
  const qtdWrap = document.getElementById('reserva-qtd-group');
  const qtdSelect = document.getElementById('reserva-quantidade');

  if (nomeInput && !nomeInput.value && prefs.nome) nomeInput.value = prefs.nome;
  if (wppInput && !wppInput.value && prefs.whatsapp) wppInput.value = prefs.whatsapp;
  if (msgInput) msgInput.value = '';

  const disp = Math.max(Number(item.quantidadeDisponivel) || 1, 1);
  if (qtdSelect) {
    qtdSelect.textContent = '';
    for (let i = 1; i <= disp; i += 1) {
      qtdSelect.appendChild(
        el('option', { value: i, text: `${i} ${i === 1 ? 'unidade' : 'unidades'}` }),
      );
    }
  }
  if (qtdWrap) {
    qtdWrap.classList.toggle('hidden', disp <= 1);
  }

  modalReservaCtrl.abrir();
}

async function handleSubmitReserva(e) {
  e.preventDefault();
  if (estado.enviando || !estado.presenteEmModal) return;

  const erroBox = document.getElementById('reserva-erro');
  const btnConfirmar = document.getElementById('btn-confirmar-reserva');

  const nome = document.getElementById('reserva-nome')?.value || '';
  const whatsapp = document.getElementById('reserva-whatsapp')?.value || '';
  const quantidade = Number(document.getElementById('reserva-quantidade')?.value || 1);
  const mensagem = document.getElementById('reserva-mensagem')?.value || '';

  if (erroBox) erroBox.classList.add('hidden');
  estado.enviando = true;
  if (btnConfirmar) {
    btnConfirmar.disabled = true;
    btnConfirmar.textContent = 'Confirmando reserva...';
  }

  try {
    await reservarPresenteTransacional({
      presenteId: estado.presenteEmModal.id,
      nomeConvidado: nome,
      whatsapp,
      quantidade,
      mensagem,
      operacaoId: estado.operacaoReservaId,
    });

    const etapaForm = document.getElementById('reserva-etapa-form');
    const etapaSucesso = document.getElementById('reserva-etapa-sucesso');
    const textoSucesso = document.getElementById('reserva-sucesso-texto');

    if (textoSucesso) textoSucesso.textContent = TEXTOS_OFICIAIS.mensagemPosReserva;
    if (etapaForm) etapaForm.classList.add('hidden');
    if (etapaSucesso) etapaSucesso.classList.remove('hidden');

    exibirToast('Presente reservado com sucesso!', 'success');
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Não foi possível concluir a reserva.';
    if (erroBox) {
      erroBox.textContent = msg;
      erroBox.classList.remove('hidden');
    }
    exibirToast(msg, 'error');
    // Gera novo ID de operação caso a tentativa tenha falhado por validação ou indisponibilidade
    estado.operacaoReservaId = gerarIdOperacao();
  } finally {
    estado.enviando = false;
    if (btnConfirmar) {
      btnConfirmar.disabled = false;
      btnConfirmar.textContent = 'Confirmar escolha';
    }
  }
}

/* ============================================================================
   Modal "Quero dar outro presente" (Presente Livre)
   ============================================================================ */
function abrirModalPresenteLivre() {
  if (estado.config.reservasHabilitadas === false) {
    exibirToast('O período de registro de presentes está encerrado no momento.', 'info');
    return;
  }

  estado.operacaoLivreId = gerarIdOperacao();
  estado.duplicidadeReconhecida = false;

  const formEl = document.getElementById('livre-etapa-form');
  const sucessoEl = document.getElementById('livre-etapa-sucesso');
  const erroEl = document.getElementById('livre-erro');
  const dupBox = document.getElementById('livre-duplicidade-box');

  if (formEl) formEl.classList.remove('hidden');
  if (sucessoEl) sucessoEl.classList.add('hidden');
  if (erroEl) erroEl.classList.add('hidden');
  if (dupBox) dupBox.classList.add('hidden');

  const prefs = lerPreferenciaConvidado();
  const nomeInput = document.getElementById('livre-convidado');
  const wppInput = document.getElementById('livre-whatsapp');
  const presenteInput = document.getElementById('livre-presente');
  const qtdInput = document.getElementById('livre-quantidade');
  const descInput = document.getElementById('livre-descricao');
  const msgInput = document.getElementById('livre-mensagem');

  if (nomeInput && !nomeInput.value && prefs.nome) nomeInput.value = prefs.nome;
  if (wppInput && !wppInput.value && prefs.whatsapp) wppInput.value = prefs.whatsapp;
  if (presenteInput) presenteInput.value = '';
  if (qtdInput) qtdInput.value = '1';
  if (descInput) descInput.value = '';
  if (msgInput) msgInput.value = '';

  const btnSubmit = document.getElementById('btn-confirmar-livre');
  if (btnSubmit) btnSubmit.textContent = 'Confirmar presente';

  modalLivreCtrl.abrir();
}

function atualizarAlertaDuplicidade(nomeDigitado) {
  const dupBox = document.getElementById('livre-duplicidade-box');
  const dupList = document.getElementById('livre-duplicidade-lista');
  if (!dupBox || !dupList) return [];

  const encontrados = buscarPossiveisDuplicidades(
    nomeDigitado,
    estado.presentes,
    estado.livresPublicos,
  );

  dupList.textContent = '';
  if (encontrados.length === 0) {
    dupBox.classList.add('hidden');
    return [];
  }

  for (const match of encontrados) {
    dupList.appendChild(
      el('li', {}, [
        el('strong', { text: match.nome }),
        el('span', { className: 'badge badge-parcial', text: match.situacao }),
      ]),
    );
  }
  dupBox.classList.remove('hidden');
  return encontrados;
}

async function handleSubmitPresenteLivre(e) {
  e.preventDefault();
  if (estado.enviando) return;

  const erroEl = document.getElementById('livre-erro');
  const btnSubmit = document.getElementById('btn-confirmar-livre');

  const nomeConvidado = document.getElementById('livre-convidado')?.value || '';
  const nomePresente = document.getElementById('livre-presente')?.value || '';
  const quantidade = Number(document.getElementById('livre-quantidade')?.value || 1);
  const descricao = document.getElementById('livre-descricao')?.value || '';
  const whatsapp = document.getElementById('livre-whatsapp')?.value || '';
  const mensagem = document.getElementById('livre-mensagem')?.value || '';

  if (erroEl) erroEl.classList.add('hidden');

  const similares = atualizarAlertaDuplicidade(nomePresente);
  if (similares.length > 0 && !estado.duplicidadeReconhecida) {
    estado.duplicidadeReconhecida = true;
    if (btnSubmit) btnSubmit.textContent = 'Confirmar mesmo assim';
    if (erroEl) {
      erroEl.textContent =
        'Encontramos itens parecidos acima. Confira para evitar presentes repetidos ou clique novamente em "Confirmar mesmo assim" se desejar prosseguir.';
      erroEl.classList.remove('hidden');
    }
    return;
  }

  estado.enviando = true;
  if (btnSubmit) {
    btnSubmit.disabled = true;
    btnSubmit.textContent = 'Registrando...';
  }

  try {
    await registrarPresenteLivre({
      nomeConvidado,
      nomePresente,
      quantidade,
      descricao,
      whatsapp,
      mensagem,
      operacaoId: estado.operacaoLivreId,
    });

    const formEl = document.getElementById('livre-etapa-form');
    const sucessoEl = document.getElementById('livre-etapa-sucesso');
    if (formEl) formEl.classList.add('hidden');
    if (sucessoEl) sucessoEl.classList.remove('hidden');

    exibirToast('Presente livre registrado com sucesso!', 'success');
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Não foi possível registrar o presente livre.';
    if (erroEl) {
      erroEl.textContent = msg;
      erroEl.classList.remove('hidden');
    }
    exibirToast(msg, 'error');
    estado.operacaoLivreId = gerarIdOperacao();
  } finally {
    estado.enviando = false;
    if (btnSubmit) {
      btnSubmit.disabled = false;
      btnSubmit.textContent = estado.duplicidadeReconhecida
        ? 'Confirmar mesmo assim'
        : 'Confirmar presente';
    }
  }
}

/* ============================================================================
   Inicialização
   ============================================================================ */
function vincularEventos() {
  const searchInput = document.getElementById('filter-search');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      estado.pesquisa = e.target.value;
      renderizarGradePresentes();
    });
  }

  const availCheck = document.getElementById('filter-available-only');
  if (availCheck) {
    availCheck.addEventListener('change', (e) => {
      estado.somenteDisponiveis = e.target.checked;
      renderizarGradePresentes();
    });
  }

  const priceSelect = document.getElementById('filter-price');
  if (priceSelect) {
    priceSelect.addEventListener('change', (e) => {
      estado.faixaPreco = e.target.value;
      renderizarGradePresentes();
    });
  }

  const sortSelect = document.getElementById('filter-sort');
  if (sortSelect) {
    sortSelect.addEventListener('change', (e) => {
      estado.ordenacao = e.target.value;
      renderizarGradePresentes();
    });
  }

  document.querySelectorAll('[data-clear-filters]').forEach((btn) => {
    btn.addEventListener('click', () => {
      estado.categoriaSelecionada = 'todas';
      estado.pesquisa = '';
      estado.somenteDisponiveis = false;
      estado.faixaPreco = 'todas';
      estado.ordenacao = 'ordem';
      if (searchInput) searchInput.value = '';
      if (availCheck) availCheck.checked = false;
      if (priceSelect) priceSelect.value = 'todas';
      if (sortSelect) sortSelect.value = 'ordem';
      renderizarChipsCategorias();
      renderizarGradePresentes();
    });
  });

  document.querySelectorAll('[data-open-custom-gift]').forEach((btn) => {
    btn.addEventListener('click', abrirModalPresenteLivre);
  });

  const formReserva = document.getElementById('form-reserva');
  if (formReserva) formReserva.addEventListener('submit', handleSubmitReserva);

  const formLivre = document.getElementById('form-presente-livre');
  if (formLivre) formLivre.addEventListener('submit', handleSubmitPresenteLivre);

  const livreNomeInput = document.getElementById('livre-presente');
  if (livreNomeInput) {
    livreNomeInput.addEventListener('input', (e) => {
      estado.duplicidadeReconhecida = false;
      const btn = document.getElementById('btn-confirmar-livre');
      if (btn) btn.textContent = 'Confirmar presente';
      atualizarAlertaDuplicidade(e.target.value);
    });
  }

  ['reserva-whatsapp', 'livre-whatsapp'].forEach((id) => {
    const input = document.getElementById(id);
    if (input) {
      input.addEventListener('input', (e) => {
        e.target.value = formatarTelefoneBR(e.target.value);
      });
    }
  });
}

async function carregarPreviewCatalogoLocal() {
  try {
    const resp = await fetch('./data/presentes-iniciais.json', { cache: 'no-store' });
    if (!resp.ok) return;
    const seed = await resp.json();

    estado.modoPreviewCatalogo = true;
    estado.categorias = (seed.categorias || []).map((c) => ({ ...c }));
    estado.presentes = (seed.presentes || []).map((p) => {
      const desejada = Number(p.quantidadeDesejada) || 1;
      return {
        ...p,
        nomeNormalizado: normalizarTexto(p.nome),
        imagemUrl: p.imagemUrl || '',
        quantidadeDesejada: desejada,
        quantidadeDisponivel: desejada,
        quantidadeReservada: 0,
        quantidadeRecebida: 0,
        precoEstimado: null,
        linkCompra: null,
        ativo: true,
      };
    });

    const previewBanner = document.getElementById('catalogo-preview-banner');
    if (previewBanner) previewBanner.classList.remove('hidden');

    renderizarChipsCategorias();
    renderizarGradePresentes();
  } catch {
    // Falha silenciosa se arquivo JSON não puder ser lido
  }
}

function iniciar() {
  inicializarMenuMobile();
  registrarServiceWorker();
  atualizarIcones();

  modalReservaCtrl = criarControladorModal(document.getElementById('modal-reserva'));
  modalLivreCtrl = criarControladorModal(document.getElementById('modal-presente-livre'));
  vincularEventos();

  if (!isFirebaseConfigured || !db) {
    estado.carregando = false;
    const banner = document.getElementById('firebase-config-banner');
    if (banner) banner.classList.remove('hidden');
    void carregarPreviewCatalogoLocal();
    return;
  }

  renderizarSkeleton();

  const unsubConfig = observarConfiguracoes((cfg) => {
    estado.config = cfg;
    const avisoEncerrado = document.getElementById('reservas-encerradas-banner');
    if (avisoEncerrado) {
      avisoEncerrado.classList.toggle('hidden', cfg.reservasHabilitadas !== false);
    }
    renderizarGradePresentes();
  });

  const unsubCats = observarCategorias((cats) => {
    if (cats.length > 0) {
      estado.categorias = cats;
      renderizarChipsCategorias();
      renderizarGradePresentes();
    }
  });

  const unsubPresentes = onSnapshot(
    query(collection(db, 'presentes'), orderBy('ordem', 'asc')),
    (snap) => {
      const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      estado.carregando = false;

      if (docs.length === 0) {
        void carregarPreviewCatalogoLocal();
        return;
      }

      estado.modoPreviewCatalogo = false;
      const previewBanner = document.getElementById('catalogo-preview-banner');
      if (previewBanner) previewBanner.classList.add('hidden');

      estado.presentes = docs;
      renderizarChipsCategorias();
      renderizarGradePresentes();
    },
    () => {
      estado.carregando = false;
      exibirToast(
        'Não foi possível ler o Firestore agora. Exibindo pré-visualização local do catálogo.',
        'info',
      );
      void carregarPreviewCatalogoLocal();
    },
  );

  const unsubLivresPub = observarPresentesLivresPublicos((lista) => {
    estado.livresPublicos = lista;
  });

  unsubscribers = [unsubConfig, unsubCats, unsubPresentes, unsubLivresPub];

  // Se veio da home com ?presente-livre=1, abre o modal automaticamente
  if (new URLSearchParams(window.location.search).get('presente-livre') === '1') {
    window.setTimeout(abrirModalPresenteLivre, 250);
  }

  window.addEventListener('beforeunload', () => {
    unsubscribers.forEach((fn) => fn());
  });
}

document.addEventListener('DOMContentLoaded', iniciar);

