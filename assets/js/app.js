/**
 * Controlador da Página Inicial Editorial (`index.html`):
 * - Carrega configurações do evento em tempo real (ocultando campos ainda não configurados);
 * - Renderiza categorias em destaque ("Presentes para nosso lar");
 * - Carrega dinamicamente presentes disponíveis reais do Cloud Firestore em "Presentes em destaque";
 * - Gerencia contagem regressiva condicional e compartilhamento (WhatsApp + QR Code).
 */

import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
} from 'https://www.gstatic.com/firebasejs/11.3.1/firebase-firestore.js';
import { observarCategorias } from './categorias.js';
import { CONFIGURACAO_FALLBACK, observarConfiguracoes } from './configuracoes.js';
import { db, isFirebaseConfigured } from './firebase-config.js';
import { atualizarConfiguracoesPix, inicializarModalPix } from './pix.js';
import {
  atualizarIcones,
  criarIconeLucide,
  el,
  formatarDataBR,
  formatarMoedaBRL,
  IMAGENS_CATEGORIAS,
  inicializarCompartilhamentoModal,
  registrarServiceWorker,
  resolverImagemCasal,
  resolverImagemPresente,
  TEXTOS_OFICIAIS,
  validarUrlSegura,
} from './utils.js';

const CATEGORIAS_DESTAQUE_PADRAO = [
  { id: 'cozinha', nome: 'Cozinha' },
  { id: 'quarto', nome: 'Quarto' },
  { id: 'banheiro', nome: 'Banheiro' },
  { id: 'sala', nome: 'Sala' },
  { id: 'lavanderia', nome: 'Lavanderia' },
  { id: 'organizacao', nome: 'Organização' },
  { id: 'decoracao', nome: 'Decoração' },
  { id: 'eletrodomesticos', nome: 'Eletrodomésticos' },
];

let countdownTimer = null;
let unsubscribers = [];
let mapaCategorias = new Map(CATEGORIAS_DESTAQUE_PADRAO.map((c) => [c.id, c.nome]));
let configAtual = { exibirPrecos: false, reservasHabilitadas: true };

function construirDataAlvoEvento(dataEvento, horarioEvento) {
  const dataStr = String(dataEvento || '').trim();
  if (!dataStr) return null;
  const horaStr = /^\d{2}:\d{2}$/.test(String(horarioEvento || '').trim())
    ? String(horarioEvento).trim()
    : '15:00';

  if (/^\d{4}-\d{2}-\d{2}$/.test(dataStr)) {
    const dt = new Date(`${dataStr}T${horaStr}:00-03:00`);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }

  const brMatch = dataStr.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (brMatch) {
    const dt = new Date(`${brMatch[3]}-${brMatch[2]}-${brMatch[1]}T${horaStr}:00-03:00`);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  return null;
}

function atualizarContagemRegressiva(cfg) {
  const box = document.getElementById('countdown-box');
  if (!box) return;

  if (countdownTimer) {
    window.clearInterval(countdownTimer);
    countdownTimer = null;
  }

  const alvo = construirDataAlvoEvento(cfg.dataEvento, cfg.horarioEvento);
  if (!cfg.exibirContagemRegressiva || !alvo) {
    box.classList.add('hidden');
    return;
  }

  const diasEl = document.getElementById('cd-dias');
  const horasEl = document.getElementById('cd-horas');
  const minEl = document.getElementById('cd-minutos');
  const segEl = document.getElementById('cd-segundos');
  const labelEl = document.getElementById('countdown-label');

  function tick() {
    const diff = alvo.getTime() - Date.now();
    if (diff <= 0) {
      if (labelEl) labelEl.textContent = 'Chegou o dia de celebrar nosso novo lar!';
      if (diasEl) diasEl.textContent = '00';
      if (horasEl) horasEl.textContent = '00';
      if (minEl) minEl.textContent = '00';
      if (segEl) segEl.textContent = '00';
      window.clearInterval(countdownTimer);
      countdownTimer = null;
      return;
    }

    const total = Math.floor(diff / 1000);
    if (diasEl) diasEl.textContent = String(Math.floor(total / 86400)).padStart(2, '0');
    if (horasEl) horasEl.textContent = String(Math.floor((total % 86400) / 3600)).padStart(2, '0');
    if (minEl) minEl.textContent = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
    if (segEl) segEl.textContent = String(total % 60).padStart(2, '0');
  }

  box.classList.remove('hidden');
  tick();
  countdownTimer = window.setInterval(tick, 1000);
}

function aplicarConfiguracoesNaHome(cfg) {
  configAtual = cfg;
  atualizarConfiguracoesPix(cfg);

  const eyebrowEl = document.getElementById('hero-eyebrow-text');
  const heroImgEl = document.getElementById('hero-bg-photo');
  const letterBodyEl = document.getElementById('couple-letter-body');
  const letterSigEl = document.getElementById('couple-letter-signature');

  const nomeEvento = cfg.nomeEvento || TEXTOS_OFICIAIS.tituloEvento;
  const nomeCasal = cfg.nomeCasal || TEXTOS_OFICIAIS.nomeCasal;

  if (eyebrowEl) eyebrowEl.textContent = `${nomeEvento} — ${nomeCasal}`;
  if (heroImgEl) {
    heroImgEl.src = resolverImagemCasal(cfg.fotoCasal);
    heroImgEl.alt = cfg.fotoCasal
      ? `Fotografia de ${nomeCasal}`
      : 'Sala de estar contemporânea acolhedora iluminada com luz natural';
  }
  if (letterBodyEl) {
    const rawMsg = (cfg.mensagemBoasVindas || TEXTOS_OFICIAIS.mensagemBoasVindas)
      .replace(/Com carinho,[\s\S]*$/i, '')
      .trim();
    letterBodyEl.textContent = rawMsg;
  }
  if (letterSigEl) {
    letterSigEl.textContent = `Com carinho, ${nomeCasal}.`;
  }

  // Informações do evento: somente exibe o que estiver efetivamente cadastrado (sem placeholders!)
  const eventSection = document.getElementById('informacoes-evento');
  const factData = document.getElementById('fact-data');
  const valData = document.getElementById('event-date-value');
  const factHora = document.getElementById('fact-horario');
  const valHora = document.getElementById('event-time-value');
  const factLocal = document.getElementById('fact-local');
  const valLocal = document.getElementById('event-location-value');
  const valEnd = document.getElementById('event-address-value');
  const mapBtn = document.getElementById('event-map-link');

  const temData = Boolean(cfg.dataEvento && cfg.dataEvento.trim());
  const temHora = Boolean(cfg.horarioEvento && cfg.horarioEvento.trim());
  const temLocal = Boolean(cfg.localEvento && cfg.localEvento.trim());
  const temEnd = Boolean(cfg.enderecoEvento && cfg.enderecoEvento.trim());
  const mapsSeguro = validarUrlSegura(cfg.linkMaps, false);

  const heroMetaEl = document.getElementById('hero-event-meta');
  const heroDateEl = document.getElementById('hero-event-date');
  const heroPlaceEl = document.getElementById('hero-event-place');
  if (heroMetaEl) {
    heroMetaEl.classList.toggle('hidden', !temData && !temLocal && !temEnd);
    if (heroDateEl) {
      const textoData = temData ? formatarDataBR(cfg.dataEvento) : '';
      heroDateEl.textContent = temHora && textoData ? `${textoData} às ${cfg.horarioEvento}` : textoData;
    }
    if (heroPlaceEl) {
      heroPlaceEl.textContent = temEnd ? cfg.enderecoEvento : temLocal ? cfg.localEvento : '';
    }
  }

  if (factData && valData) {
    factData.classList.toggle('hidden', !temData);
    valData.textContent = temData ? formatarDataBR(cfg.dataEvento) : '';
  }
  if (factHora && valHora) {
    factHora.classList.toggle('hidden', !temHora);
    valHora.textContent = temHora ? cfg.horarioEvento : '';
  }
  if (factLocal && valLocal) {
    factLocal.classList.toggle('hidden', !temLocal && !temEnd);
    if (temLocal) {
      valLocal.textContent = cfg.localEvento;
      if (valEnd) {
        valEnd.textContent = temEnd ? cfg.enderecoEvento : '';
        valEnd.classList.toggle('hidden', !temEnd);
      }
    } else if (temEnd) {
      valLocal.textContent = cfg.enderecoEvento;
      if (valEnd) {
        valEnd.textContent = '';
        valEnd.classList.add('hidden');
      }
    }
  }
  if (mapBtn) {
    mapBtn.classList.toggle('hidden', !mapsSeguro);
    if (mapsSeguro) mapBtn.href = mapsSeguro;
  }

  atualizarContagemRegressiva(cfg);

  const countdownVisible = !document.getElementById('countdown-box')?.classList.contains('hidden');
  const temAlgo = temData || temHora || temLocal || temEnd || Boolean(mapsSeguro) || countdownVisible;
  if (eventSection) {
    eventSection.classList.toggle('hidden', !temAlgo);
  }
}

function renderizarCategoriasDestaque() {
  const grid = document.getElementById('categories-showcase-grid');
  if (!grid) return;
  grid.textContent = '';

  for (const cat of CATEGORIAS_DESTAQUE_PADRAO) {
    const nomeAtual = mapaCategorias.get(cat.id) || cat.nome;
    const imgSrc = IMAGENS_CATEGORIAS[cat.id] || './assets/images/categorias/decoracao.jpg';

    const card = el(
      'a',
      {
        href: `./presentes.html?categoria=${encodeURIComponent(cat.id)}`,
        className: 'category-photo-card',
        'aria-label': `Ver presentes da categoria ${nomeAtual}`,
      },
      [
        el('img', {
          src: imgSrc,
          alt: `Ambiente residencial representando a categoria ${nomeAtual}`,
          loading: 'lazy',
        }),
        el('div', { className: 'category-photo-caption' }, [
          el('span', { className: 'category-photo-name', text: nomeAtual }),
          el('span', { className: 'category-photo-arrow', 'aria-hidden': 'true' }, [
            criarIconeLucide('arrow-right'),
          ]),
        ]),
      ],
    );
    grid.appendChild(card);
  }
  atualizarIcones();
}

function renderizarPresentesDestaque(presentes) {
  const section = document.getElementById('featured-gifts-section');
  const grid = document.getElementById('featured-gifts-grid');
  if (!section || !grid) return;

  const disponiveis = presentes
    .filter((p) => p.ativo !== false && Number(p.quantidadeDisponivel) > 0)
    .slice(0, 8);

  if (disponiveis.length === 0) {
    section.classList.add('hidden');
    return;
  }

  section.classList.remove('hidden');
  grid.textContent = '';

  const frag = document.createDocumentFragment();
  for (const item of disponiveis) {
    const catNome = mapaCategorias.get(item.categoriaId) || 'Nosso lar';
    const disp = Number(item.quantidadeDisponivel) || 1;
    const desejada = Number(item.quantidadeDesejada) || 1;
    const preco =
      configAtual.exibirPrecos && item.precoEstimado !== null && item.precoEstimado !== undefined
        ? formatarMoedaBRL(item.precoEstimado)
        : '';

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

    const card = el('article', { className: 'product-card' }, [
      el('div', { className: 'product-media' }, [
        img,
        el('span', {
          className: 'product-status-badge badge badge-disponivel',
          text: disp < desejada ? `Restam ${disp}` : 'Disponível',
        }),
      ]),
      el('div', { className: 'product-body' }, [
        el('span', { className: 'product-category', text: catNome }),
        el('h3', { className: 'product-title', text: item.nome }),
        el('p', {
          className: 'product-availability',
          text: `${disp} ${disp === 1 ? 'unidade disponível' : 'unidades disponíveis'}`,
        }),
        preco ? el('p', { className: 'product-price', text: preco }) : null,
        el('div', { className: 'product-actions' }, [
          el(
            'a',
            {
              href: `./presentes.html?escolher=${encodeURIComponent(item.id)}`,
              className: 'btn btn-primary btn-sm btn-block',
            },
            'Escolher presente',
          ),
        ]),
      ]),
    ]);
    frag.appendChild(card);
  }

  grid.appendChild(frag);
  atualizarIcones();
}

function iniciar() {
  registrarServiceWorker();
  inicializarCompartilhamentoModal();
  inicializarModalPix();
  aplicarConfiguracoesNaHome(CONFIGURACAO_FALLBACK);
  renderizarCategoriasDestaque();
  atualizarIcones();

  if (!isFirebaseConfigured || !db) return;

  const uConfig = observarConfiguracoes(aplicarConfiguracoesNaHome);
  const uCats = observarCategorias((cats) => {
    if (cats.length > 0) {
      mapaCategorias = new Map(cats.map((c) => [c.id, c.nome]));
      renderizarCategoriasDestaque();
    }
  });

  // Carrega somente uma fatia leve de presentes reais cadastrados no Firestore
  const uDestaques = onSnapshot(
    query(collection(db, 'presentes'), orderBy('ordem', 'asc'), limit(24)),
    (snap) => {
      const itens = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderizarPresentesDestaque(itens);
    },
    () => {
      document.getElementById('featured-gifts-section')?.classList.add('hidden');
    },
  );

  unsubscribers = [uConfig, uCats, uDestaques];

  window.addEventListener('beforeunload', () => {
    unsubscribers.forEach((fn) => fn());
    if (countdownTimer) window.clearInterval(countdownTimer);
  });
}

document.addEventListener('DOMContentLoaded', iniciar);
