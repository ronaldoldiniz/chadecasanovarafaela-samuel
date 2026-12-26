/**
 * Módulo reutilizável "Presentear via Pix":
 * - Renderiza o modal responsivo (desktop centralizado / mobile bottom sheet) e o ampliador de QR Code;
 * - Preserva integralmente a imagem original do QR Code sem filtros, animações, distorções ou sobreposições;
 * - Sincroniza em tempo real com `configuracoes/evento` no Firestore (habilitação, beneficiária, banco, chave, QR, mensagem);
 * - Não processa pagamentos nem declara confirmação de transferência.
 */

import {
  atualizarIcones,
  criarControladorModal,
  criarIconeLucide,
  el,
  exibirToast,
  formatarChavePixParaCopia,
  PIX_PADRAO,
  resolverImagemQrPix,
} from './utils.js';

let configPixAtual = { ...PIX_PADRAO };
let modalPixCtrl = null;
let modalZoomCtrl = null;
let inicializado = false;
let feedbackTimer = null;

function criarEstruturaModalPix() {
  if (document.getElementById('modal-pix')) return;

  const modalPix = el(
    'div',
    {
      id: 'modal-pix',
      className: 'modal-backdrop',
      'aria-hidden': 'true',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'modal-pix-titulo',
    },
    [
      el('div', { className: 'modal-dialog pix-modal-dialog' }, [
        el('div', { className: 'modal-sheet-handle', 'aria-hidden': 'true' }),
        el('div', { className: 'modal-header pix-modal-header' }, [
          el('div', {}, [
            el('span', { className: 'pix-modal-eyebrow', text: 'Carinho para o nosso lar' }),
            el('h2', { id: 'modal-pix-titulo', className: 'modal-title', text: 'Presentear via Pix' }),
          ]),
          el(
            'button',
            {
              type: 'button',
              className: 'modal-close',
              'data-modal-close': '',
              'aria-label': 'Fechar janela Pix',
            },
            [criarIconeLucide('x')],
          ),
        ]),
        el('div', { className: 'modal-body pix-modal-body' }, [
          el('p', {
            id: 'pix-modal-mensagem',
            className: 'pix-modal-thanks',
            text: PIX_PADRAO.pixMensagem,
          }),

          el('div', { className: 'pix-qr-stage' }, [
            el('div', { className: 'pix-qr-frame' }, [
              el('img', {
                id: 'pix-qr-img',
                className: 'pix-qr-image',
                src: PIX_PADRAO.pixQrCodeUrl,
                alt: 'QR Code Pix oficial para presentear Rafaela Araujo Diniz',
                width: '371',
                height: '475',
                decoding: 'async',
              }),
            ]),
            el(
              'button',
              {
                id: 'btn-pix-zoom',
                type: 'button',
                className: 'btn btn-ghost btn-sm pix-zoom-btn',
              },
              [criarIconeLucide('maximize-2'), 'Ampliar QR Code'],
            ),
          ]),

          el('div', { className: 'pix-details-card' }, [
            el('div', { className: 'pix-detail-row' }, [
              el('span', { className: 'pix-detail-label', text: 'Beneficiária' }),
              el('strong', { id: 'pix-beneficiario', className: 'pix-detail-value', text: PIX_PADRAO.pixBeneficiario }),
            ]),
            el('div', { className: 'pix-detail-row' }, [
              el('span', { className: 'pix-detail-label', text: 'Instituição' }),
              el('strong', { id: 'pix-banco', className: 'pix-detail-value', text: PIX_PADRAO.pixBanco }),
            ]),
            el('div', { className: 'pix-detail-row' }, [
              el('span', { id: 'pix-tipo-chave-label', className: 'pix-detail-label', text: `Chave Pix (${PIX_PADRAO.pixTipoChave})` }),
              el('code', { id: 'pix-chave-display', className: 'pix-key-code', text: PIX_PADRAO.pixChave }),
            ]),
          ]),

          el('div', {
            id: 'pix-copy-feedback',
            className: 'alert alert-success hidden',
            role: 'status',
            'aria-live': 'polite',
          }),

          el('div', { className: 'pix-actions-grid' }, [
            el(
              'button',
              {
                id: 'btn-pix-copiar',
                type: 'button',
                className: 'btn btn-primary btn-block',
              },
              [criarIconeLucide('copy'), 'Copiar chave Pix'],
            ),
            el(
              'button',
              {
                id: 'btn-pix-salvar-qr',
                type: 'button',
                className: 'btn btn-secondary btn-block',
              },
              [criarIconeLucide('download'), 'Salvar QR Code'],
            ),
          ]),

          el('div', { className: 'pix-steps-box' }, [
            el('p', { className: 'pix-steps-title', text: 'Como presentear pelo aplicativo do seu banco' }),
            el('ol', { className: 'pix-steps-list' }, [
              el('li', { text: 'Abra o aplicativo do seu banco.' }),
              el('li', { text: 'Acesse a opção Pix.' }),
              el('li', { text: 'Escaneie o QR Code ou utilize a chave Pix.' }),
              el('li', { text: 'Informe o valor que deseja presentear.' }),
              el('li', { text: 'Confira o nome da beneficiária.' }),
              el('li', { text: 'Confirme a transferência.' }),
            ]),
            el('div', { className: 'pix-verify-note' }, [
              criarIconeLucide('shield-check'),
              el('span', {
                id: 'pix-verify-note-text',
                text: `Antes de confirmar, confira sempre se a beneficiária exibida no banco é ${PIX_PADRAO.pixBeneficiario} (${PIX_PADRAO.pixBanco}).`,
              }),
            ]),
          ]),

          el('p', {
            className: 'pix-voluntary-note',
            text: 'Mais importante do que o valor é ter você fazendo parte da nossa história. A contribuição é totalmente voluntária e realizada diretamente no seu banco.',
          }),

          el('div', { className: 'modal-actions', style: 'justify-content: flex-end;' }, [
            el(
              'button',
              {
                type: 'button',
                className: 'btn btn-secondary',
                'data-modal-close': '',
              },
              'Fechar',
            ),
          ]),
        ]),
      ]),
    ],
  );

  const modalZoom = el(
    'div',
    {
      id: 'modal-pix-zoom',
      className: 'modal-backdrop pix-zoom-backdrop',
      'aria-hidden': 'true',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'modal-pix-zoom-titulo',
    },
    [
      el('div', { className: 'modal-dialog pix-zoom-dialog' }, [
        el('div', { className: 'modal-header' }, [
          el('h2', { id: 'modal-pix-zoom-titulo', className: 'modal-title', text: 'QR Code Pix Oficial' }),
          el(
            'button',
            {
              type: 'button',
              className: 'modal-close',
              'data-modal-close': '',
              'aria-label': 'Fechar ampliação',
            },
            [criarIconeLucide('x')],
          ),
        ]),
        el('div', { className: 'modal-body pix-zoom-body' }, [
          el('div', { className: 'pix-qr-frame pix-qr-frame-lg' }, [
            el('img', {
              id: 'pix-zoom-img',
              className: 'pix-qr-image pix-qr-image-lg',
              src: PIX_PADRAO.pixQrCodeUrl,
              alt: 'QR Code Pix ampliado de Rafaela Araujo Diniz',
              width: '371',
              height: '475',
            }),
          ]),
          el('p', {
            id: 'pix-zoom-caption',
            className: 'form-hint',
            style: 'text-align: center; margin-top: 0.75rem;',
            text: `${PIX_PADRAO.pixBeneficiario} • ${PIX_PADRAO.pixBanco}`,
          }),
          el('div', { className: 'modal-actions', style: 'justify-content: center; margin-top: 1rem;' }, [
            el(
              'button',
              {
                type: 'button',
                className: 'btn btn-secondary',
                'data-modal-close': '',
              },
              'Fechar',
            ),
          ]),
        ]),
      ]),
    ],
  );

  document.body.appendChild(modalPix);
  document.body.appendChild(modalZoom);
}

async function copiarTextoSeguro(texto) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(texto);
      return true;
    } catch {
      // Continua para fallback compatível com iOS / contextos restritos
    }
  }
  const textarea = document.createElement('textarea');
  textarea.value = texto;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  textarea.setSelectionRange(0, texto.length);
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(textarea);
  return ok;
}

async function handleCopiarChavePix() {
  const chaveCopia = formatarChavePixParaCopia(configPixAtual.pixChave, configPixAtual.pixTipoChave);
  if (!chaveCopia) {
    exibirToast('Chave Pix indisponível no momento.', 'error');
    return;
  }

  const copiou = await copiarTextoSeguro(chaveCopia);
  const msgSucesso =
    'Chave Pix copiada! Abra o aplicativo do seu banco e realize a contribuição no valor que desejar.';
  const feedbackEl = document.getElementById('pix-copy-feedback');
  const btnCopiar = document.getElementById('btn-pix-copiar');

  if (copiou) {
    if (feedbackEl) {
      feedbackEl.textContent = msgSucesso;
      feedbackEl.classList.remove('hidden');
    }
    if (btnCopiar) {
      btnCopiar.textContent = '';
      btnCopiar.appendChild(criarIconeLucide('check'));
      btnCopiar.appendChild(document.createTextNode('Chave Pix copiada!'));
      atualizarIcones();
      window.clearTimeout(feedbackTimer);
      feedbackTimer = window.setTimeout(() => {
        btnCopiar.textContent = '';
        btnCopiar.appendChild(criarIconeLucide('copy'));
        btnCopiar.appendChild(document.createTextNode('Copiar chave Pix'));
        atualizarIcones();
      }, 3200);
    }
    exibirToast(msgSucesso, 'success');
  } else {
    exibirToast(`Copie manualmente a chave: ${chaveCopia}`, 'info');
  }
}

function handleSalvarQrCode() {
  const qrUrl = resolverImagemQrPix(configPixAtual.pixQrCodeUrl);
  const link = document.createElement('a');
  link.href = qrUrl;
  link.download = 'qrcode-pix-rafaela.webp';
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  exibirToast('QR Code Pix baixado! Abra a imagem ou escaneie pelo app do seu banco.', 'success');
}

export function atualizarConfiguracoesPix(cfg = {}) {
  configPixAtual = {
    pixHabilitado: cfg.pixHabilitado !== false,
    pixBeneficiario: String(cfg.pixBeneficiario || PIX_PADRAO.pixBeneficiario).trim(),
    pixBanco: String(cfg.pixBanco || PIX_PADRAO.pixBanco).trim(),
    pixTipoChave: String(cfg.pixTipoChave || PIX_PADRAO.pixTipoChave).trim(),
    pixChave: String(cfg.pixChave || PIX_PADRAO.pixChave).trim(),
    pixQrCodeUrl: resolverImagemQrPix(cfg.pixQrCodeUrl),
    pixMensagem: String(cfg.pixMensagem || PIX_PADRAO.pixMensagem).trim(),
  };

  const habilitado = Boolean(configPixAtual.pixHabilitado);

  document.querySelectorAll('[data-pix-section], [data-open-pix]').forEach((node) => {
    node.classList.toggle('hidden', !habilitado);
  });

  const setText = (id, text) => {
    const node = document.getElementById(id);
    if (node) node.textContent = text;
  };

  setText('pix-section-mensagem', configPixAtual.pixMensagem);
  setText('pix-modal-mensagem', configPixAtual.pixMensagem);
  setText('pix-beneficiario', configPixAtual.pixBeneficiario || '—');
  setText('pix-banco', configPixAtual.pixBanco || '—');
  setText(
    'pix-tipo-chave-label',
    configPixAtual.pixTipoChave ? `Chave Pix (${configPixAtual.pixTipoChave})` : 'Chave Pix',
  );
  setText('pix-chave-display', configPixAtual.pixChave || '—');
  setText(
    'pix-verify-note-text',
    `Antes de confirmar, confira sempre se a beneficiária exibida no banco é ${configPixAtual.pixBeneficiario}${configPixAtual.pixBanco ? ` (${configPixAtual.pixBanco})` : ''}.`,
  );
  setText(
    'pix-zoom-caption',
    `${configPixAtual.pixBeneficiario}${configPixAtual.pixBanco ? ` • ${configPixAtual.pixBanco}` : ''}`,
  );

  const qrImg = document.getElementById('pix-qr-img');
  const zoomImg = document.getElementById('pix-zoom-img');
  if (qrImg) {
    qrImg.src = configPixAtual.pixQrCodeUrl;
    qrImg.alt = `QR Code Pix oficial para presentear ${configPixAtual.pixBeneficiario}`;
  }
  if (zoomImg) {
    zoomImg.src = configPixAtual.pixQrCodeUrl;
    zoomImg.alt = `QR Code Pix ampliado de ${configPixAtual.pixBeneficiario}`;
  }

  if (!habilitado && modalPixCtrl) {
    modalPixCtrl.fechar();
    modalZoomCtrl?.fechar();
  }
}

export function abrirModalPix() {
  if (!configPixAtual.pixHabilitado) {
    exibirToast('A opção de contribuição via Pix não está ativa no momento.', 'info');
    return;
  }
  const feedbackEl = document.getElementById('pix-copy-feedback');
  if (feedbackEl) feedbackEl.classList.add('hidden');
  modalPixCtrl?.abrir();
  atualizarIcones();
}

export function inicializarModalPix(cfgInicial = PIX_PADRAO) {
  criarEstruturaModalPix();

  if (!inicializado) {
    modalPixCtrl = criarControladorModal(document.getElementById('modal-pix'));
    modalZoomCtrl = criarControladorModal(document.getElementById('modal-pix-zoom'));

    document.getElementById('btn-pix-copiar')?.addEventListener('click', handleCopiarChavePix);
    document.getElementById('btn-pix-salvar-qr')?.addEventListener('click', handleSalvarQrCode);
    document.getElementById('btn-pix-zoom')?.addEventListener('click', () => {
      modalZoomCtrl?.abrir();
      atualizarIcones();
    });
    document.getElementById('pix-qr-img')?.addEventListener('click', () => {
      modalZoomCtrl?.abrir();
      atualizarIcones();
    });

    document.addEventListener('click', (ev) => {
      const trigger = ev.target.closest('[data-open-pix]');
      if (!trigger) return;
      ev.preventDefault();
      abrirModalPix();
    });

    inicializado = true;
  }

  atualizarConfiguracoesPix(cfgInicial);
  atualizarIcones();

  const params = new URLSearchParams(window.location.search);
  if (params.get('pix') === '1' && configPixAtual.pixHabilitado) {
    abrirModalPix();
  }

  return { abrir: abrirModalPix, atualizar: atualizarConfiguracoesPix };
}

