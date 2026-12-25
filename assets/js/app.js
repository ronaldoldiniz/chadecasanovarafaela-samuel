/**
 * Controlador da Página Inicial (`index.html`):
 * - Carrega configurações do evento em tempo real;
 * - Atualiza fotografia do casal (ou placeholder), mensagem, local, mapa e contagem regressiva;
 * - Gera QR Code com a URL oficial e habilita compartilhamento pelo WhatsApp e cópia do link.
 */

import { observarConfiguracoes } from './configuracoes.js';
import { isFirebaseConfigured } from './firebase-config.js';
import {
  atualizarIcones,
  exibirToast,
  formatarDataBR,
  inicializarMenuMobile,
  montarLinkWhatsAppCompartilhamento,
  registrarServiceWorker,
  resolverImagemCasal,
  TEXTOS_OFICIAIS,
  URL_OFICIAL,
  validarUrlSegura,
} from './utils.js';

let countdownTimer = null;
let unsubscribeConfig = null;

function construirDataAlvoEvento(dataEvento, horarioEvento) {
  const dataStr = String(dataEvento || '').trim();
  if (!dataStr) return null;

  const horaStr = /^\d{2}:\d{2}$/.test(String(horarioEvento || '').trim())
    ? String(horarioEvento).trim()
    : '15:00';

  // Aceita YYYY-MM-DD (input date) com fuso oficial de São Paulo (-03:00)
  if (/^\d{4}-\d{2}-\d{2}$/.test(dataStr)) {
    const dt = new Date(`${dataStr}T${horaStr}:00-03:00`);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }

  // Aceita DD/MM/AAAA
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

  function renderTick() {
    const agora = Date.now();
    const diff = alvo.getTime() - agora;

    if (diff <= 0) {
      if (labelEl) labelEl.textContent = 'Chegou o grande dia de celebrar nosso novo lar!';
      if (diasEl) diasEl.textContent = '00';
      if (horasEl) horasEl.textContent = '00';
      if (minEl) minEl.textContent = '00';
      if (segEl) segEl.textContent = '00';
      if (countdownTimer) {
        window.clearInterval(countdownTimer);
        countdownTimer = null;
      }
      return;
    }

    const totalSeg = Math.floor(diff / 1000);
    const dias = Math.floor(totalSeg / 86400);
    const horas = Math.floor((totalSeg % 86400) / 3600);
    const minutos = Math.floor((totalSeg % 3600) / 60);
    const segundos = totalSeg % 60;

    if (labelEl) labelEl.textContent = 'Contagem regressiva para o nosso encontro';
    if (diasEl) diasEl.textContent = String(dias).padStart(2, '0');
    if (horasEl) horasEl.textContent = String(horas).padStart(2, '0');
    if (minEl) minEl.textContent = String(minutos).padStart(2, '0');
    if (segEl) segEl.textContent = String(segundos).padStart(2, '0');
  }

  box.classList.remove('hidden');
  renderTick();
  countdownTimer = window.setInterval(renderTick, 1000);
}

function aplicarConfiguracoesNaHome(cfg) {
  const tituloEl = document.getElementById('hero-title');
  const casalEl = document.getElementById('hero-couple');
  const sloganEl = document.getElementById('hero-slogan');
  const mensagemEl = document.getElementById('hero-welcome-message');
  const fotoEl = document.getElementById('hero-couple-photo');

  if (tituloEl) tituloEl.textContent = cfg.nomeEvento || TEXTOS_OFICIAIS.tituloEvento;
  if (casalEl) casalEl.textContent = cfg.nomeCasal || TEXTOS_OFICIAIS.nomeCasal;
  if (sloganEl) sloganEl.textContent = `“${cfg.slogan || TEXTOS_OFICIAIS.slogan}”`;
  if (mensagemEl) {
    mensagemEl.textContent = cfg.mensagemBoasVindas || TEXTOS_OFICIAIS.mensagemBoasVindas;
  }

  if (fotoEl) {
    const srcSeguro = resolverImagemCasal(cfg.fotoCasal);
    fotoEl.src = srcSeguro;
    fotoEl.alt = cfg.fotoCasal
      ? `Fotografia de ${cfg.nomeCasal || TEXTOS_OFICIAIS.nomeCasal}`
      : 'Espaço reservado para fotografia do casal Rafaela e Samuel';
  }

  // Seção Informações do Evento: não inventa dados — exibe placeholder ou oculta
  const cardData = document.getElementById('info-card-data');
  const valData = document.getElementById('event-date-value');
  const cardHora = document.getElementById('info-card-horario');
  const valHora = document.getElementById('event-time-value');
  const cardLocal = document.getElementById('info-card-local');
  const valLocal = document.getElementById('event-location-value');
  const valEndereco = document.getElementById('event-address-value');
  const mapAction = document.getElementById('event-map-action');
  const mapLink = document.getElementById('event-map-link');
  const infoPlaceholder = document.getElementById('event-info-placeholder');

  const temData = Boolean(cfg.dataEvento && cfg.dataEvento.trim());
  const temHora = Boolean(cfg.horarioEvento && cfg.horarioEvento.trim());
  const temLocal = Boolean(cfg.localEvento && cfg.localEvento.trim());
  const temEndereco = Boolean(cfg.enderecoEvento && cfg.enderecoEvento.trim());
  const mapsSeguro = validarUrlSegura(cfg.linkMaps, false);

  if (cardData && valData) {
    cardData.classList.toggle('hidden', !temData);
    valData.textContent = temData ? formatarDataBR(cfg.dataEvento) : '';
  }

  if (cardHora && valHora) {
    cardHora.classList.toggle('hidden', !temHora);
    valHora.textContent = temHora ? cfg.horarioEvento : '';
  }

  if (cardLocal && valLocal) {
    cardLocal.classList.toggle('hidden', !temLocal && !temEndereco);
    valLocal.textContent = temLocal ? cfg.localEvento : 'Local do evento';
    if (valEndereco) {
      valEndereco.textContent = temEndereco ? cfg.enderecoEvento : '';
      valEndereco.classList.toggle('hidden', !temEndereco);
    }
  }

  if (mapAction && mapLink) {
    mapAction.classList.toggle('hidden', !mapsSeguro);
    if (mapsSeguro) mapLink.href = mapsSeguro;
  }

  const temAlgumaInfo = temData || temHora || temLocal || temEndereco;
  if (infoPlaceholder) {
    infoPlaceholder.classList.toggle('hidden', temAlgumaInfo);
  }

  // Aviso de reservas encerradas
  const avisoEncerrado = document.getElementById('reservas-encerradas-banner');
  if (avisoEncerrado) {
    avisoEncerrado.classList.toggle('hidden', cfg.reservasHabilitadas !== false);
  }

  atualizarContagemRegressiva(cfg);
}

function renderizarQrCodeOficial() {
  const container = document.getElementById('qrcode-container');
  if (!container) return;
  container.textContent = '';

  if (typeof window.QRCode === 'function') {
    new window.QRCode(container, {
      text: URL_OFICIAL,
      width: 176,
      height: 176,
      colorDark: '#5C4B42',
      colorLight: '#FFFFFF',
      correctLevel: window.QRCode.CorrectLevel ? window.QRCode.CorrectLevel.M : undefined,
    });
  } else {
    const fallback = document.createElement('p');
    fallback.className = 'form-hint';
    fallback.textContent = URL_OFICIAL;
    container.appendChild(fallback);
  }
}

function configurarCompartilhamento() {
  const linkWpp = montarLinkWhatsAppCompartilhamento();
  document.querySelectorAll('[data-whatsapp-share]').forEach((elLink) => {
    elLink.setAttribute('href', linkWpp);
  });

  document.querySelectorAll('[data-copy-link]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(URL_OFICIAL);
        exibirToast('Link oficial copiado com sucesso!', 'success');
      } catch {
        exibirToast('Não foi possível copiar automaticamente. Copie o link da barra de endereço.', 'info');
      }
    });
  });

  const btnBaixarQr = document.getElementById('btn-download-qr');
  if (btnBaixarQr) {
    btnBaixarQr.addEventListener('click', () => {
      const canvas = document.querySelector('#qrcode-container canvas');
      const img = document.querySelector('#qrcode-container img');
      const dataUrl = canvas ? canvas.toDataURL('image/png') : img?.src;
      if (!dataUrl) {
        exibirToast('QR Code ainda está sendo gerado.', 'info');
        return;
      }
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = 'qrcode-cha-casa-nova-rafaela-samuel.png';
      a.click();
    });
  }
}

function iniciar() {
  inicializarMenuMobile();
  registrarServiceWorker();
  atualizarIcones();
  renderizarQrCodeOficial();
  configurarCompartilhamento();

  const bannerConfig = document.getElementById('firebase-config-banner');
  if (bannerConfig && !isFirebaseConfigured) {
    bannerConfig.classList.remove('hidden');
  }

  unsubscribeConfig = observarConfiguracoes(aplicarConfiguracoesNaHome);

  window.addEventListener('beforeunload', () => {
    if (unsubscribeConfig) unsubscribeConfig();
    if (countdownTimer) window.clearInterval(countdownTimer);
  });
}

document.addEventListener('DOMContentLoaded', iniciar);
