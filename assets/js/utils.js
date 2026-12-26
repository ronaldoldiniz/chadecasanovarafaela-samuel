/**
 * Utilitários compartilhados, formatação pt-BR, validação anti-XSS,
 * proteção contra Formula Injection em CSV e métricas do Dashboard.
 */

export const URL_OFICIAL = 'https://ronaldoldiniz.github.io/chadecasanovarafaela-samuel/';
export const IMAGEM_PRESENTE_PADRAO = './assets/images/categorias/decoracao.jpg';
export const IMAGEM_HERO_PADRAO = './assets/images/backgrounds/hero-home.jpg';
export const IMAGEM_CASAL_PLACEHOLDER = IMAGEM_HERO_PADRAO;
export const IMAGEM_PIX_QR_PADRAO = './assets/images/pix/qrcode-pix-rafaela.webp';

export const PIX_PADRAO = Object.freeze({
  pixHabilitado: true,
  pixBeneficiario: 'Rafaela Araujo Diniz',
  pixBanco: 'Itaú',
  pixTipoChave: 'Telefone',
  pixChave: '+55 (11) 98333-0233',
  pixQrCodeUrl: IMAGEM_PIX_QR_PADRAO,
  pixMensagem:
    'Se você não tiver tempo de escolher um presente ou preferir contribuir de outra forma, também pode nos presentear via Pix, com o valor que desejar.\n\n' +
    'Cada gesto de carinho nos ajudará a construir nosso novo lar e será recebido com muita gratidão.',
});

export const IMAGENS_CATEGORIAS = Object.freeze({
  cozinha: './assets/images/categorias/cozinha.jpg',
  quarto: './assets/images/categorias/quarto.jpg',
  banheiro: './assets/images/categorias/banheiro.jpg',
  sala: './assets/images/categorias/sala.jpg',
  lavanderia: './assets/images/categorias/lavanderia.jpg',
  organizacao: './assets/images/categorias/organizacao.jpg',
  decoracao: './assets/images/categorias/decoracao.jpg',
  eletrodomesticos: './assets/images/categorias/eletrodomesticos.jpg',
  outros: './assets/images/categorias/decoracao.jpg',
});

export const TEXTOS_OFICIAIS = Object.freeze({
  tituloEvento: 'Chá de Casa Nova',
  nomeCasal: 'Rafaela & Samuel',
  slogan: 'Um novo lar, uma nova história, o mesmo amor.',
  mensagemBoasVindas:
    'Estamos começando uma nova etapa das nossas vidas e queremos compartilhar essa alegria com pessoas especiais que fazem parte da nossa história.\n\n' +
    'Preparamos uma lista de sugestões de presentes para ajudar a construir nosso novo lar. Cada contribuição será recebida com muito carinho e fará parte das nossas novas memórias.\n\n' +
    'Mais importante do que qualquer presente é ter você fazendo parte desse momento tão especial.\n\n' +
    'Com carinho,\n\n' +
    'Rafaela & Samuel.',
  avisoPreReserva:
    'Você está prestes a reservar este presente para Rafaela e Samuel. Após a confirmação, a quantidade escolhida ficará indisponível para outros convidados.',
  mensagemPosReserva:
    'Presente reservado com sucesso!\n\n' +
    'Muito obrigado por fazer parte deste momento tão especial. Seu carinho estará presente em nosso novo lar!\n\n' +
    'Com carinho,\n\n' +
    'Rafaela & Samuel.',
  confirmacaoCancelamento:
    'Tem certeza de que deseja cancelar esta reserva? O presente ficará novamente disponível para outros convidados.',
  mensagemWhatsApp:
    'É com muita alegria que convidamos você para fazer parte do nosso Chá de Casa Nova!\n\n' +
    'Preparamos uma lista de presentes para ajudar a construir nosso novo lar.\n\n' +
    'Acesse pelo link abaixo:\n\n' +
    `${URL_OFICIAL}\n\n` +
    'Esperamos você!\n\n' +
    'Com carinho,\n\n' +
    'Rafaela & Samuel.',
});

const PREF_CONVIDADO_KEY = 'cha_casa_nova_rs_pref_convidado';

/**
 * Remove acentos, pontuação e normaliza espaços para pesquisa e comparação.
 */
export function normalizarTexto(valor) {
  return String(valor ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function gerarSlug(valor) {
  return normalizarTexto(valor).replace(/\s+/g, '-');
}

/**
 * Calcula similaridade entre dois nomes de presentes (0 a 1) usando
 * correspondência de substring + índice de Jaccard ignorando palavras comuns.
 */
export function calcularSimilaridade(textoA, textoB) {
  const a = normalizarTexto(textoA);
  const b = normalizarTexto(textoB);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.includes(b) || b.includes(a)) return 0.85;

  const stopWords = new Set([
    'de', 'da', 'do', 'das', 'dos', 'para', 'com', 'em', 'e', 'o', 'a', 'os', 'as', 'jogo', 'kit',
  ]);
  const tokensA = new Set(a.split(' ').filter((t) => t.length > 1 && !stopWords.has(t)));
  const tokensB = new Set(b.split(' ').filter((t) => t.length > 1 && !stopWords.has(t)));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;

  let intersecao = 0;
  for (const token of tokensA) {
    if (tokensB.has(token)) intersecao += 1;
  }
  const dice = (2 * intersecao) / (tokensA.size + tokensB.size);
  return dice;
}

/**
 * Identifica possíveis duplicidades na lista principal e nos presentes livres públicos ativos.
 */
export function buscarPossiveisDuplicidades(nomeDigitado, presentes = [], presentesLivresPublicos = []) {
  const consulta = normalizarTexto(nomeDigitado);
  if (consulta.length < 3) return [];

  const encontrados = [];

  for (const item of presentes) {
    if (item.ativo === false) continue;
    const score = calcularSimilaridade(consulta, item.nomeNormalizado || item.nome);
    if (score >= 0.38) {
      let situacao = 'Disponível na lista oficial';
      if (Number(item.quantidadeDisponivel) === 0) {
        situacao = 'Já escolhido na lista';
      } else if (Number(item.quantidadeReservada) > 0 || Number(item.quantidadeRecebida) > 0) {
        situacao = 'Parcialmente escolhido na lista';
      }
      encontrados.push({
        origem: 'lista',
        nome: item.nome,
        situacao,
        score,
      });
    }
  }

  for (const livre of presentesLivresPublicos) {
    if (livre.status === 'cancelado') continue;
    const score = calcularSimilaridade(consulta, livre.nomeNormalizado || livre.nomePresente);
    if (score >= 0.38) {
      encontrados.push({
        origem: 'presente_livre',
        nome: livre.nomePresente,
        situacao: 'Já oferecido como presente livre',
        score,
      });
    }
  }

  return encontrados.sort((a, b) => b.score - a.score).slice(0, 6);
}

const MAX_DATA_IMAGE_CHARS = 240000;
const SAFE_RASTER_DATA_IMAGE_RE = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;

/**
 * Valida se uma URL é segura para links externos ou caminhos relativos (bloqueia javascript:, data:, etc.).
 */
export function validarUrlSegura(url, permitirRelativa = false) {
  const limpa = String(url ?? '').trim();
  if (!limpa) return '';
  if (permitirRelativa && (limpa.startsWith('./') || limpa.startsWith('assets/'))) {
    if (limpa.includes('..')) return '';
    return limpa;
  }
  try {
    const parsed = new URL(limpa);
    if (parsed.protocol === 'https:') {
      return parsed.href;
    }
    return '';
  } catch {
    return '';
  }
}

/**
 * Valida URLs de imagem seguras: aceita HTTPS, caminhos relativos `./assets/...`
 * ou imagens raster otimizadas (`data:image/jpeg|png|webp;base64,...`) dentro do limite seguro.
 * Bloqueia `data:image/svg+xml`, `data:text/html`, `javascript:` e HTTP inseguro.
 */
export function validarImagemSegura(url) {
  const limpa = String(url ?? '').trim();
  if (!limpa) return '';
  if (limpa.startsWith('data:')) {
    if (limpa.length <= MAX_DATA_IMAGE_CHARS && SAFE_RASTER_DATA_IMAGE_RE.test(limpa)) {
      return limpa;
    }
    return '';
  }
  return validarUrlSegura(limpa, true);
}

/**
 * Redimensiona e comprime um arquivo de imagem selecionado no navegador para JPEG otimizado,
 * permitindo armazenar fotos de presentes diretamente no Firestore sem precisar de Storage pago.
 */
export async function otimizarImagemArquivo(
  file,
  { maxLargura = 640, maxAltura = 480, maxChars = 180000 } = {},
) {
  if (!file || typeof file.type !== 'string' || !file.type.startsWith('image/')) {
    throw new Error('Selecione um arquivo de imagem válido (JPG, PNG ou WebP).');
  }
  if (file.type === 'image/svg+xml') {
    throw new Error('Arquivos SVG não são permitidos por segurança. Use JPG, PNG ou WebP.');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('A imagem selecionada é muito grande (máximo 15 MB antes da otimização).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const imagem = new Image();
      imagem.onload = () => resolve(imagem);
      imagem.onerror = () => reject(new Error('Não foi possível ler a imagem selecionada.'));
      imagem.src = objectUrl;
    });

    const escala = Math.min(1, maxLargura / img.naturalWidth, maxAltura / img.naturalHeight);
    const largura = Math.max(1, Math.round(img.naturalWidth * escala));
    const altura = Math.max(1, Math.round(img.naturalHeight * escala));

    const canvas = document.createElement('canvas');
    canvas.width = largura;
    canvas.height = altura;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Seu navegador não suportou o processamento da imagem.');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, largura, altura);
    ctx.drawImage(img, 0, 0, largura, altura);

    let dataUrl = '';
    for (const qualidade of [0.84, 0.74, 0.64, 0.52, 0.42]) {
      dataUrl = canvas.toDataURL('image/jpeg', qualidade);
      if (dataUrl.length <= maxChars) break;
    }

    if (!validarImagemSegura(dataUrl)) {
      throw new Error('Não foi possível otimizar a imagem dentro do limite seguro. Tente uma foto menor.');
    }

    return {
      dataUrl,
      largura,
      altura,
      tamanhoKB: Math.max(1, Math.round((dataUrl.length * 3) / 4 / 1024)),
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function resolverImagemPresente(url, categoriaId = '', itemId = '') {
  const segura = validarImagemSegura(url);
  if (segura) return segura;
  if (itemId && /^[a-z0-9-]+$/.test(itemId)) {
    return `./assets/images/presentes/${itemId}.jpg`;
  }
  if (categoriaId && IMAGENS_CATEGORIAS[categoriaId]) {
    return IMAGENS_CATEGORIAS[categoriaId];
  }
  return IMAGEM_PRESENTE_PADRAO;
}

export function resolverImagemCasal(url) {
  return validarImagemSegura(url) || IMAGEM_HERO_PADRAO;
}

export function resolverImagemQrPix(url) {
  return validarUrlSegura(url, true) || IMAGEM_PIX_QR_PADRAO;
}

/**
 * Formata a chave Pix para cópia limpa em aplicativos bancários.
 * Ex.: "+55 (11) 98333-0233" -> "+5511983330233" quando tipo for Telefone.
 */
export function formatarChavePixParaCopia(chave, tipoChave = 'Telefone') {
  const limpa = String(chave ?? '').trim();
  if (!limpa) return '';
  const tipoNorm = normalizarTexto(tipoChave);
  if (tipoNorm === 'telefone' || tipoNorm === 'celular') {
    const temMais = limpa.startsWith('+');
    const digitos = limpa.replace(/\D/g, '');
    if (!digitos) return limpa;
    if (temMais) return `+${digitos}`;
    return digitos.startsWith('55') ? `+${digitos}` : `+55${digitos}`;
  }
  if (tipoNorm === 'cpf' || tipoNorm === 'cnpj') {
    return limpa.replace(/\D/g, '');
  }
  return limpa;
}

export function formatarMoedaBRL(valor) {
  if (valor === null || valor === undefined || valor === '' || Number.isNaN(Number(valor))) {
    return '';
  }
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(Number(valor));
}

export function converterTimestampParaDate(valor) {
  if (!valor) return null;
  if (valor instanceof Date) return Number.isNaN(valor.getTime()) ? null : valor;
  if (typeof valor.toDate === 'function') return valor.toDate();
  if (typeof valor.seconds === 'number') return new Date(valor.seconds * 1000);
  const parsed = new Date(valor);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function formatarDataBR(valor) {
  if (typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(valor.trim())) {
    const [ano, mes, dia] = valor.trim().split('-');
    return `${dia}/${mes}/${ano}`;
  }
  const dt = converterTimestampParaDate(valor);
  if (!dt) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(dt);
}

export function formatarDataHoraBR(valor) {
  const dt = converterTimestampParaDate(valor);
  if (!dt) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(dt);
}

export function formatarTelefoneBR(raw) {
  const digitos = String(raw ?? '').replace(/\D/g, '').slice(0, 11);
  if (digitos.length <= 2) return digitos;
  if (digitos.length <= 6) return `(${digitos.slice(0, 2)}) ${digitos.slice(2)}`;
  if (digitos.length <= 10) {
    return `(${digitos.slice(0, 2)}) ${digitos.slice(2, 6)}-${digitos.slice(6)}`;
  }
  return `(${digitos.slice(0, 2)}) ${digitos.slice(2, 7)}-${digitos.slice(7)}`;
}

export function validarTelefoneOpcional(raw) {
  const texto = String(raw ?? '').trim();
  if (!texto) return true;
  const digitos = texto.replace(/\D/g, '');
  return digitos.length >= 10 && digitos.length <= 13;
}

export function montarLinkWhatsAppCompartilhamento(mensagem = TEXTOS_OFICIAIS.mensagemWhatsApp) {
  return `https://wa.me/?text=${encodeURIComponent(mensagem)}`;
}

export function montarLinkWhatsAppContato(telefone, mensagem = '') {
  const digitos = String(telefone ?? '').replace(/\D/g, '');
  if (digitos.length < 10) return '';
  const numero = digitos.startsWith('55') ? digitos : `55${digitos}`;
  const query = mensagem ? `?text=${encodeURIComponent(mensagem)}` : '';
  return `https://wa.me/${numero}${query}`;
}

export function gerarIdOperacao() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `op_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * Garante a invariante matemática obrigatória dos contadores de presentes.
 */
export function validarInvarianteContadores(desejada, disponivel, reservada, recebida) {
  const valores = [desejada, disponivel, reservada, recebida];
  if (valores.some((v) => !Number.isInteger(v))) return false;
  if (desejada < 1 || disponivel < 0 || reservada < 0 || recebida < 0) return false;
  return desejada === disponivel + reservada + recebida;
}

/**
 * Calcula indicadores reais do Dashboard administrativo seguindo as fórmulas oficiais.
 */
export function calcularIndicadoresDashboard(presentes = [], reservas = [], presentesLivres = []) {
  const ativos = presentes.filter((p) => p.ativo !== false);
  const totalTiposPresentes = ativos.length;
  const totalUnidadesDesejadas = ativos.reduce((acc, p) => acc + Number(p.quantidadeDesejada || 0), 0);
  const totalUnidadesDisponiveis = ativos.reduce((acc, p) => acc + Number(p.quantidadeDisponivel || 0), 0);
  const totalUnidadesReservadas = ativos.reduce((acc, p) => acc + Number(p.quantidadeReservada || 0), 0);
  const totalUnidadesRecebidas = ativos.reduce((acc, p) => acc + Number(p.quantidadeRecebida || 0), 0);

  const livresNaoCancelados = presentesLivres.filter((l) => l.status !== 'cancelado');
  const totalPresentesLivres = livresNaoCancelados.length;

  const sessoesAtivas = new Set();
  for (const r of reservas) {
    if ((r.status === 'reservado' || r.status === 'recebido') && r.convidadoUid) {
      sessoesAtivas.add(r.convidadoUid);
    }
  }
  for (const l of livresNaoCancelados) {
    if (l.convidadoUid) {
      sessoesAtivas.add(l.convidadoUid);
    }
  }

  const percentualComprometido =
    totalUnidadesDesejadas > 0
      ? Number((((totalUnidadesReservadas + totalUnidadesRecebidas) / totalUnidadesDesejadas) * 100).toFixed(1))
      : 0;

  const percentualRecebido =
    totalUnidadesDesejadas > 0
      ? Number(((totalUnidadesRecebidas / totalUnidadesDesejadas) * 100).toFixed(1))
      : 0;

  return {
    totalTiposPresentes,
    totalUnidadesDesejadas,
    totalUnidadesDisponiveis,
    totalUnidadesReservadas,
    totalUnidadesRecebidas,
    totalPresentesLivres,
    totalSessoesConvidados: sessoesAtivas.size,
    percentualComprometido,
    percentualRecebido,
  };
}

/**
 * Protege células CSV contra execução de fórmulas em planilhas (CSV Formula Injection).
 */
export function sanitizarCelulaCsv(valor) {
  let texto = String(valor ?? '');
  // Remove quebras nulas e previne prefixos interpretados como fórmula por Excel/LibreOffice/Sheets
  texto = texto.replace(/\u0000/g, '');
  if (/^[=+\-@\t\r]/.test(texto)) {
    texto = `'${texto}`;
  }
  if (/[;"\n\r,]/.test(texto)) {
    return `"${texto.replace(/"/g, '""')}"`;
  }
  return texto;
}

export function gerarCsvSeguro(cabecalhos, linhas) {
  const headerLine = cabecalhos.map(sanitizarCelulaCsv).join(';');
  const dataLines = linhas.map((row) => row.map(sanitizarCelulaCsv).join(';'));
  return `\uFEFF${[headerLine, ...dataLines].join('\r\n')}`;
}

export function baixarCsv(nomeArquivo, conteudoCsv) {
  const blob = new Blob([conteudoCsv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = nomeArquivo;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Cria elementos DOM de maneira segura usando textContent (proteção contra XSS).
 */
export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, val] of Object.entries(attrs)) {
    if (val === undefined || val === null || val === false) continue;
    if (key === 'className') {
      node.className = val;
    } else if (key === 'text') {
      node.textContent = String(val);
    } else if (key.startsWith('on') && typeof val === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), val);
    } else if (key === 'dataset' && typeof val === 'object') {
      for (const [dKey, dVal] of Object.entries(val)) {
        node.dataset[dKey] = String(dVal);
      }
    } else {
      node.setAttribute(key, val === true ? '' : String(val));
    }
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === null || child === undefined || child === false) continue;
    if (typeof child === 'string' || typeof child === 'number') {
      node.appendChild(document.createTextNode(String(child)));
    } else {
      node.appendChild(child);
    }
  }
  return node;
}

export function criarIconeLucide(nome, className = '') {
  return el('i', {
    'data-lucide': nome,
    'aria-hidden': 'true',
    className,
  });
}

export function atualizarIcones() {
  if (typeof window !== 'undefined' && window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }
}

export function exibirToast(mensagem, tipo = 'info') {
  if (typeof document === 'undefined') return;
  let container = document.getElementById('toast-container');
  if (!container) {
    container = el('div', { id: 'toast-container', className: 'toast-container', 'aria-live': 'polite' });
    document.body.appendChild(container);
  }
  const toast = el('div', { className: `toast toast-${tipo}`, role: 'status' }, [
    el('span', { text: mensagem }),
  ]);
  container.appendChild(toast);
  window.setTimeout(() => {
    toast.remove();
  }, 4600);
}

/**
 * Gerenciador de modal acessível com foco controlado e fechamento por ESC.
 */
export function criarControladorModal(backdropEl) {
  let lastFocused = null;

  function onKeyDown(e) {
    if (e.key === 'Escape') {
      fechar();
    }
  }

  function abrir() {
    if (!backdropEl) return;
    lastFocused = document.activeElement;
    backdropEl.classList.add('is-open');
    backdropEl.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);

    const firstFocusable = backdropEl.querySelector(
      'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])',
    );
    if (firstFocusable && typeof firstFocusable.focus === 'function') {
      window.setTimeout(() => firstFocusable.focus(), 60);
    }
  }

  function fechar() {
    if (!backdropEl) return;
    backdropEl.classList.remove('is-open');
    backdropEl.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    window.removeEventListener('keydown', onKeyDown);
    if (lastFocused && typeof lastFocused.focus === 'function') {
      lastFocused.focus();
    }
  }

  if (backdropEl) {
    backdropEl.addEventListener('click', (e) => {
      if (e.target === backdropEl) fechar();
    });
    backdropEl.querySelectorAll('[data-modal-close]').forEach((btn) => {
      btn.addEventListener('click', fechar);
    });
  }

  return { abrir, fechar };
}

export function inicializarMenuMobile() {
  const btn = document.getElementById('nav-toggle');
  const nav = document.getElementById('site-nav');
  if (!btn || !nav) return;

  btn.addEventListener('click', () => {
    const aberto = nav.classList.toggle('is-open');
    btn.setAttribute('aria-expanded', String(aberto));
  });

  nav.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => {
      nav.classList.remove('is-open');
      btn.setAttribute('aria-expanded', 'false');
    });
  });
}

/**
 * Inicializa o modal global de compartilhamento (WhatsApp, Copiar Link e QR Code oficial).
 */
export function inicializarCompartilhamentoModal() {
  const modalEl = document.getElementById('modal-compartilhar');
  if (!modalEl) return null;

  const ctrl = criarControladorModal(modalEl);
  let qrGerado = false;

  const wppUrl = montarLinkWhatsAppCompartilhamento();
  modalEl.querySelectorAll('[data-whatsapp-share]').forEach((a) => {
    a.setAttribute('href', wppUrl);
  });

  const urlPill = document.getElementById('share-url-display');
  if (urlPill) urlPill.textContent = URL_OFICIAL;

  function abrirModal() {
    if (!qrGerado) {
      const container = document.getElementById('share-qrcode-box');
      if (container) {
        container.textContent = '';
        if (typeof window.QRCode === 'function') {
          new window.QRCode(container, {
            text: URL_OFICIAL,
            width: 176,
            height: 176,
            colorDark: '#243F35',
            colorLight: '#FFFFFF',
            correctLevel: window.QRCode.CorrectLevel ? window.QRCode.CorrectLevel.M : undefined,
          });
          qrGerado = true;
        }
      }
    }
    ctrl.abrir();
  }

  document.querySelectorAll('[data-open-share]').forEach((btn) => {
    btn.addEventListener('click', abrirModal);
  });

  modalEl.querySelectorAll('[data-copy-link]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(URL_OFICIAL);
        exibirToast('Link oficial copiado!', 'success');
      } catch {
        exibirToast('Copie o link exibido acima.', 'info');
      }
    });
  });

  const btnDownloadQr = document.getElementById('btn-download-qr-modal');
  if (btnDownloadQr) {
    btnDownloadQr.addEventListener('click', () => {
      const canvas = modalEl.querySelector('#share-qrcode-box canvas');
      const img = modalEl.querySelector('#share-qrcode-box img');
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

  return ctrl;
}

export function registrarServiceWorker() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  if (window.location.protocol !== 'https:' && window.location.hostname !== 'localhost') return;

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./service-worker.js').catch(() => {
      // Falha silenciosa em navegadores sem suporte a SW
    });
  });
}

/**
 * Preferências locais não sensíveis apenas para evitar redigitar nome/WhatsApp na mesma sessão.
 */
export function salvarPreferenciaConvidado(nome, whatsapp) {
  try {
    localStorage.setItem(
      PREF_CONVIDADO_KEY,
      JSON.stringify({ nome: String(nome || '').trim(), whatsapp: String(whatsapp || '').trim() }),
    );
  } catch {
    // Storage indisponível
  }
}

export function lerPreferenciaConvidado() {
  try {
    const raw = localStorage.getItem(PREF_CONVIDADO_KEY);
    if (!raw) return { nome: '', whatsapp: '' };
    const parsed = JSON.parse(raw);
    return {
      nome: typeof parsed.nome === 'string' ? parsed.nome : '',
      whatsapp: typeof parsed.whatsapp === 'string' ? parsed.whatsapp : '',
    };
  } catch {
    return { nome: '', whatsapp: '' };
  }
}
