/**
 * Controlador da página Lista de Presentes (`presentes.html`) — Redesign Editorial:
 * - Suporta query params `?categoria=<id>`, `?escolher=<presenteId>` e `?presente-livre=1`;
 * - Listeners em tempo real no Firestore (preservando todas as regras e transações atômicas);
 * - Validação em tempo real no formulário de reserva + feedback claro de carregamento;
 * - Pré-visualização automática do catálogo inicial quando o Firestore ainda está vazio.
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
import { atualizarConfiguracoesPix, inicializarModalPix } from './pix.js';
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
  inicializarCompartilhamentoModal,
  lerPreferenciaConvidado,
  normalizarTexto,
  registrarServiceWorker,
  resolverImagemPresente,
  TEXTOS_OFICIAIS,
  validarTelefoneOpcional,
  validarUrlSegura,
} from './utils.js';

const paramsIniciais = new URLSearchParams(window.location.search);

const estado = {
  config: { ...CONFIGURACAO_FALLBACK },
  categorias: [],
  presentes: [],
  livresPublicos: [],
  modoPreviewCatalogo: false,
  carregando: true,
  categoriaSelecionada: paramsIniciais.get('categoria') || 'todas',
  escolherPendenteId: paramsIniciais.get('escolher') || '',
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
    estado.presentes.some(
      (p) => p.ativo !== false && p.precoEstimado !== null && p.precoEstimado !== undefined,
    );

  const faixaSelect = document.getElementById('filter-price');
  if (faixaSelect) faixaSelect.classList.toggle('hidden', !temPrecos);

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

  container.appendChild(
    el(
      'button',
      {
        type: 'button',
        className: `category-pill${estado.categoriaSelecionada === 'todas' ? ' is-active' : ''}`,
        onClick: () => {
          estado.categoriaSelecionada = 'todas';
          renderizarChipsCategorias();
          renderizarGradePresentes();
        },
      },
      `Todas (${ativos.length})`,
    ),
  );

  for (const cat of categoriasAtivas) {
    const count = ativos.filter((p) => p.categoriaId === cat.id).length;
    container.appendChild(
      el(
        'button',
        {
          type: 'button',
          className: `category-pill${estado.categoriaSelecionada === cat.id ? ' is-active' : ''}`,
          onClick: () => {
            estado.categoriaSelecionada = cat.id;
            renderizarChipsCategorias();
            renderizarGradePresentes();
          },
        },
        `${cat.nome} (${count})`,
      ),
    );
  }
}

function criarCardProduto(item) {
  const categoria = obterCategoriaPorId(item.categoriaId);
  const desejada = Number(item.quantidadeDesejada) || 1;
  const disponivel = Number(item.quantidadeDisponivel) || 0;
  const reservada = Number(item.quantidadeReservada) || 0;
  const recebida = Number(item.quantidadeRecebida) || 0;
  const indisponivel = disponivel <= 0;
  const parcial = !indisponivel && (reservada > 0 || recebida > 0);
  const reservasAbertas = estado.config.reservasHabilitadas !== false;

  let badgeClass = 'badge badge-disponivel';
  let badgeTexto = 'Disponível';
  if (indisponivel) {
    badgeClass = 'badge badge-indisponivel';
    badgeTexto = 'Já escolhido';
  } else if (parcial) {
    badgeClass = 'badge badge-parcial';
    badgeTexto = `Restam ${disponivel} de ${desejada}`;
  }

  const img = el('img', {
    src: resolverImagemPresente(item.imagemUrl, item.categoriaId, item.id),
    alt: item.nome,
    loading: 'lazy',
  });
  img.addEventListener('error', () => {
    if (!img.dataset.fallback) {
      img.dataset.fallback = '1';
      img.src = resolverImagemPresente('', item.categoriaId);
    }
  });

  const linkSeguro =
    estado.config.exibirLinksCompra !== false ? validarUrlSegura(item.linkCompra, false) : '';

  const precoFormatado =
    estado.config.exibirPrecos && item.precoEstimado !== null && item.precoEstimado !== undefined
      ? formatarMoedaBRL(item.precoEstimado)
      : '';

  const botoes = [];

  if (indisponivel) {
    botoes.push(
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-sm btn-block product-chosen-btn',
          disabled: true,
        },
        'Já escolhido',
      ),
    );
  } else if (estado.modoPreviewCatalogo) {
    botoes.push(
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-primary btn-sm btn-block',
          onClick: () =>
            exibirToast(
              'Importe a lista inicial na Área Administrativa (admin.html) para ativar reservas reais no Firestore.',
              'info',
            ),
        },
        'Escolher presente',
      ),
    );
  } else if (!reservasAbertas) {
    botoes.push(
      el(
        'button',
        { type: 'button', className: 'btn btn-secondary btn-sm btn-block', disabled: true },
        'Reservas encerradas',
      ),
    );
  } else {
    botoes.push(
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-primary btn-sm btn-block',
          onClick: () => abrirModalReserva(item),
        },
        'Escolher presente',
      ),
    );
  }

  if (linkSeguro) {
    botoes.push(
      el(
        'a',
        {
          href: linkSeguro,
          target: '_blank',
          rel: 'noopener noreferrer',
          className: 'product-ref-link',
        },
        ['Referência de compra', criarIconeLucide('external-link')],
      ),
    );
  }

  return el('article', { className: `product-card${indisponivel ? ' is-unavailable' : ''}` }, [
    el('div', { className: 'product-media' }, [
      img,
      el('span', { className: `product-status-badge ${badgeClass}`, text: badgeTexto }),
    ]),
    el('div', { className: 'product-body' }, [
      el('span', { className: 'product-category', text: categoria?.nome || 'Nosso lar' }),
      el('h2', { className: 'product-title', text: item.nome }),
      el('p', {
        className: 'product-availability',
        text: indisponivel
          ? 'Este presente já foi escolhido'
          : `${disponivel} ${disponivel === 1 ? 'unidade disponível' : 'unidades disponíveis'}`,
      }),
      precoFormatado ? el('p', { className: 'product-price', text: precoFormatado }) : null,
      el('div', { className: 'product-actions' }, botoes),
    ]),
  ]);
}

function renderizarSkeleton() {
  const grid = document.getElementById('gifts-grid');
  if (!grid) return;
  grid.textContent = '';
  for (let i = 0; i < 8; i += 1) {
    grid.appendChild(
      el('div', { className: 'product-card' }, [
        el('div', { className: 'skeleton', style: 'aspect-ratio: 4 / 3; border-radius: 0;' }),
        el('div', { className: 'product-body' }, [
          el('div', { className: 'skeleton', style: 'height: 12px; width: 45%;' }),
          el('div', { className: 'skeleton', style: 'height: 18px; width: 82%; margin-top: 6px;' }),
          el('div', { className: 'skeleton', style: 'height: 40px; margin-top: 16px; border-radius: 999px;' }),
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
    countEl.textContent = `${itens.length} ${itens.length === 1 ? 'presente encontrado' : 'presentes encontrados'}`;
  }

  grid.textContent = '';
  if (itens.length === 0) {
    if (emptyEl) emptyEl.classList.remove('hidden');
    return;
  }

  if (emptyEl) emptyEl.classList.add('hidden');
  const frag = document.createDocumentFragment();
  for (const item of itens) {
    frag.appendChild(criarCardProduto(item));
  }
  grid.appendChild(frag);
  atualizarIcones();

  // Se veio da Home clicando em um presente em destaque (?escolher=<id>)
  if (estado.escolherPendenteId && !estado.modoPreviewCatalogo) {
    const alvo = estado.presentes.find((p) => p.id === estado.escolherPendenteId);
    estado.escolherPendenteId = '';
    if (alvo && Number(alvo.quantidadeDisponivel) > 0 && estado.config.reservasHabilitadas !== false) {
      abrirModalReserva(alvo);
    }
  }
}

/* ============================================================================
   Modal de Reserva + Validação em Tempo Real
   ============================================================================ */
function validarCamposReservaAoVivo() {
  const nomeInput = document.getElementById('reserva-nome');
  const nomeHint = document.getElementById('reserva-nome-hint');
  const wppInput = document.getElementById('reserva-whatsapp');
  const wppHint = document.getElementById('reserva-wpp-hint');

  let valido = true;

  if (nomeInput && nomeHint) {
    const v = nomeInput.value.trim();
    if (v.length > 0 && v.length < 3) {
      nomeInput.classList.add('is-invalid');
      nomeHint.textContent = 'Informe pelo menos 3 caracteres.';
      nomeHint.classList.remove('hidden');
      valido = false;
    } else {
      nomeInput.classList.remove('is-invalid');
      nomeHint.classList.add('hidden');
    }
  }

  if (wppInput && wppHint) {
    const ok = validarTelefoneOpcional(wppInput.value);
    if (!ok) {
      wppInput.classList.add('is-invalid');
      wppHint.textContent = 'Informe DDD + número (ex.: (11) 99999-9999).';
      wppHint.classList.remove('hidden');
      valido = false;
    } else {
      wppInput.classList.remove('is-invalid');
      wppHint.classList.add('hidden');
    }
  }

  return valido;
}

function abrirModalReserva(item) {
  estado.presenteEmModal = item;
  estado.operacaoReservaId = gerarIdOperacao();
  estado.enviando = false;

  document.getElementById('reserva-etapa-form')?.classList.remove('hidden');
  document.getElementById('reserva-etapa-sucesso')?.classList.add('hidden');
  document.getElementById('reserva-erro')?.classList.add('hidden');

  const imgEl = document.getElementById('reserva-item-img');
  const nomeEl = document.getElementById('reserva-item-nome');
  const descEl = document.getElementById('reserva-item-desc');
  const dispEl = document.getElementById('reserva-item-disp');
  const avisoEl = document.getElementById('reserva-aviso-texto');

  if (imgEl) {
    imgEl.src = resolverImagemPresente(item.imagemUrl, item.categoriaId, item.id);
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
  if (qtdWrap) qtdWrap.classList.toggle('hidden', disp <= 1);

  validarCamposReservaAoVivo();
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
    btnConfirmar.textContent = '';
    btnConfirmar.appendChild(el('span', { className: 'spinner', 'aria-hidden': 'true' }));
    btnConfirmar.appendChild(document.createTextNode('Confirmando...'));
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

    const textoSucesso = document.getElementById('reserva-sucesso-texto');
    if (textoSucesso) textoSucesso.textContent = TEXTOS_OFICIAIS.mensagemPosReserva;
    document.getElementById('reserva-etapa-form')?.classList.add('hidden');
    document.getElementById('reserva-etapa-sucesso')?.classList.remove('hidden');
    atualizarIcones();
    exibirToast('Presente reservado com sucesso!', 'success');
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Não foi possível concluir a reserva.';
    if (erroBox) {
      erroBox.textContent = msg;
      erroBox.classList.remove('hidden');
    }
    exibirToast(msg, 'error');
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
   Modal: Oferecer Outro Presente (Presente Livre)
   ============================================================================ */
function abrirModalPresenteLivre() {
  if (estado.config.reservasHabilitadas === false) {
    exibirToast('O período de registro de presentes está encerrado no momento.', 'info');
    return;
  }

  estado.operacaoLivreId = gerarIdOperacao();
  estado.duplicidadeReconhecida = false;

  document.getElementById('livre-etapa-form')?.classList.remove('hidden');
  document.getElementById('livre-etapa-sucesso')?.classList.add('hidden');
  document.getElementById('livre-erro')?.classList.add('hidden');
  document.getElementById('livre-duplicidade-box')?.classList.add('hidden');

  const prefs = lerPreferenciaConvidado();
  const nomeInput = document.getElementById('livre-convidado');
  const wppInput = document.getElementById('livre-whatsapp');
  if (nomeInput && !nomeInput.value && prefs.nome) nomeInput.value = prefs.nome;
  if (wppInput && !wppInput.value && prefs.whatsapp) wppInput.value = prefs.whatsapp;

  const limpar = ['livre-presente', 'livre-descricao', 'livre-mensagem'];
  limpar.forEach((id) => {
    const n = document.getElementById(id);
    if (n) n.value = '';
  });
  const qtdInput = document.getElementById('livre-quantidade');
  if (qtdInput) qtdInput.value = '1';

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
        'Encontramos itens parecidos acima. Confira para evitar presentes repetidos ou clique em "Confirmar mesmo assim" para prosseguir.';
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

    document.getElementById('livre-etapa-form')?.classList.add('hidden');
    document.getElementById('livre-etapa-sucesso')?.classList.remove('hidden');
    atualizarIcones();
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
   Carregamento e Eventos
   ============================================================================ */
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

    document.getElementById('catalogo-preview-banner')?.classList.remove('hidden');
    renderizarChipsCategorias();
    renderizarGradePresentes();
  } catch {
    // silencioso
  }
}

function vincularEventos() {
  const searchInput = document.getElementById('filter-search');
  searchInput?.addEventListener('input', (e) => {
    estado.pesquisa = e.target.value;
    renderizarGradePresentes();
  });

  const availCheck = document.getElementById('filter-available-only');
  availCheck?.addEventListener('change', (e) => {
    estado.somenteDisponiveis = e.target.checked;
    renderizarGradePresentes();
  });

  const priceSelect = document.getElementById('filter-price');
  priceSelect?.addEventListener('change', (e) => {
    estado.faixaPreco = e.target.value;
    renderizarGradePresentes();
  });

  const sortSelect = document.getElementById('filter-sort');
  sortSelect?.addEventListener('change', (e) => {
    estado.ordenacao = e.target.value;
    renderizarGradePresentes();
  });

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

  document.getElementById('form-reserva')?.addEventListener('submit', handleSubmitReserva);
  document.getElementById('form-presente-livre')?.addEventListener('submit', handleSubmitPresenteLivre);

  document.getElementById('reserva-nome')?.addEventListener('input', validarCamposReservaAoVivo);
  document.getElementById('reserva-whatsapp')?.addEventListener('input', (e) => {
    e.target.value = formatarTelefoneBR(e.target.value);
    validarCamposReservaAoVivo();
  });
  document.getElementById('livre-whatsapp')?.addEventListener('input', (e) => {
    e.target.value = formatarTelefoneBR(e.target.value);
  });

  document.getElementById('livre-presente')?.addEventListener('input', (e) => {
    estado.duplicidadeReconhecida = false;
    const btn = document.getElementById('btn-confirmar-livre');
    if (btn) btn.textContent = 'Confirmar presente';
    atualizarAlertaDuplicidade(e.target.value);
  });
}

function iniciar() {
  registrarServiceWorker();
  inicializarCompartilhamentoModal();
  inicializarModalPix();
  atualizarIcones();

  modalReservaCtrl = criarControladorModal(document.getElementById('modal-reserva'));
  modalLivreCtrl = criarControladorModal(document.getElementById('modal-presente-livre'));
  vincularEventos();

  if (!isFirebaseConfigured || !db) {
    estado.carregando = false;
    void carregarPreviewCatalogoLocal();
    return;
  }

  renderizarSkeleton();

  const uConfig = observarConfiguracoes((cfg) => {
    estado.config = cfg;
    atualizarConfiguracoesPix(cfg);
    document
      .getElementById('reservas-encerradas-banner')
      ?.classList.toggle('hidden', cfg.reservasHabilitadas !== false);
    renderizarGradePresentes();
  });

  const uCats = observarCategorias((cats) => {
    if (cats.length > 0) {
      estado.categorias = cats;
      renderizarChipsCategorias();
      renderizarGradePresentes();
    }
  });

  const uPresentes = onSnapshot(
    query(collection(db, 'presentes'), orderBy('ordem', 'asc')),
    (snap) => {
      const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      estado.carregando = false;
      if (docs.length === 0) {
        void carregarPreviewCatalogoLocal();
        return;
      }
      estado.modoPreviewCatalogo = false;
      document.getElementById('catalogo-preview-banner')?.classList.add('hidden');
      estado.presentes = docs;
      renderizarChipsCategorias();
      renderizarGradePresentes();
    },
    () => {
      estado.carregando = false;
      void carregarPreviewCatalogoLocal();
    },
  );

  const uLivres = observarPresentesLivresPublicos((lista) => {
    estado.livresPublicos = lista;
  });

  unsubscribers = [uConfig, uCats, uPresentes, uLivres];

  if (paramsIniciais.get('presente-livre') === '1') {
    window.setTimeout(abrirModalPresenteLivre, 220);
  }

  window.addEventListener('beforeunload', () => {
    unsubscribers.forEach((fn) => fn());
  });
}

document.addEventListener('DOMContentLoaded', iniciar);
