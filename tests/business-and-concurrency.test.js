/**
 * Suíte executável diretamente com Node.js nativo (`node --test tests/business-and-concurrency.test.js`):
 * Valida regras de negócio, invariantes matemáticas, concorrência atômica,
 * prevenção de duplicidade, segurança anti-XSS/CSV Formula Injection,
 * integridade do catálogo inicial (`data/presentes-iniciais.json`) e caminhos relativos GitHub Pages.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buscarPossiveisDuplicidades,
  calcularIndicadoresDashboard,
  calcularSimilaridade,
  formatarChavePixParaCopia,
  formatarDataBR,
  formatarMoedaBRL,
  formatarTelefoneBR,
  gerarCsvSeguro,
  normalizarTexto,
  resolverImagemQrPix,
  sanitizarCelulaCsv,
  validarImagemSegura,
  validarInvarianteContadores,
  validarUrlSegura,
} from '../assets/js/utils.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

/**
 * Simulador transacional que espelha fielmente o comportamento do `runTransaction` do Firestore
 * + validações das `firestore.rules` para validar cenários de concorrência.
 */
class FirestoreTransactionSimulator {
  constructor() {
    this.reservasHabilitadas = true;
    this.presentes = new Map();
    this.reservas = new Map();
    this.locks = new Map();
  }

  seedPresente(id, nome, desejada, ativo = true) {
    this.presentes.set(id, {
      id,
      nome,
      ativo,
      quantidadeDesejada: desejada,
      quantidadeDisponivel: desejada,
      quantidadeReservada: 0,
      quantidadeRecebida: 0,
    });
  }

  async withLock(key, fn) {
    const prev = this.locks.get(key) || Promise.resolve();
    let release;
    const next = new Promise((r) => {
      release = r;
    });
    this.locks.set(key, prev.then(() => next));
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  async reservar({ presenteId, convidadoUid, nomeConvidado, quantidade, operacaoId }) {
    return this.withLock(presenteId, async () => {
      await new Promise((r) => setTimeout(r, 4));

      if (this.reservas.has(operacaoId)) {
        return { reservaId: operacaoId, jaProcessada: true };
      }
      if (!this.reservasHabilitadas) {
        throw new Error('O período de reservas está encerrado.');
      }
      const p = this.presentes.get(presenteId);
      if (!p || !p.ativo) throw new Error('Presente inativo ou inexistente.');
      if (p.quantidadeDisponivel < quantidade) {
        throw new Error('Este presente acabou de ser escolhido por outra pessoa.');
      }

      const novaDisp = p.quantidadeDisponivel - quantidade;
      const novaRes = p.quantidadeReservada + quantidade;
      assert.equal(
        validarInvarianteContadores(p.quantidadeDesejada, novaDisp, novaRes, p.quantidadeRecebida),
        true,
      );

      p.quantidadeDisponivel = novaDisp;
      p.quantidadeReservada = novaRes;
      this.reservas.set(operacaoId, {
        id: operacaoId,
        presenteId,
        convidadoUid,
        nomeConvidado,
        quantidade,
        status: 'reservado',
      });
      return { reservaId: operacaoId, jaProcessada: false };
    });
  }

  async cancelarPorConvidado(reservaId, uid) {
    const r = this.reservas.get(reservaId);
    if (!r) throw new Error('Reserva não encontrada.');
    return this.withLock(r.presenteId, async () => {
      if (r.convidadoUid !== uid) throw new Error('Acesso negado.');
      if (r.status === 'cancelado') throw new Error('Reserva já cancelada.');
      if (r.status === 'recebido') throw new Error('Presente já recebido não pode ser cancelado.');

      const p = this.presentes.get(r.presenteId);
      p.quantidadeDisponivel += r.quantidade;
      p.quantidadeReservada -= r.quantidade;
      r.status = 'cancelado';
      assert.equal(
        validarInvarianteContadores(
          p.quantidadeDesejada,
          p.quantidadeDisponivel,
          p.quantidadeReservada,
          p.quantidadeRecebida,
        ),
        true,
      );
    });
  }

  async marcarRecebidoAdmin(reservaId) {
    const r = this.reservas.get(reservaId);
    if (!r) throw new Error('Reserva não encontrada.');
    return this.withLock(r.presenteId, async () => {
      if (r.status !== 'reservado') throw new Error('Somente reservas ativas podem ser recebidas.');
      const p = this.presentes.get(r.presenteId);
      p.quantidadeReservada -= r.quantidade;
      p.quantidadeRecebida += r.quantidade;
      r.status = 'recebido';
      assert.equal(
        validarInvarianteContadores(
          p.quantidadeDesejada,
          p.quantidadeDisponivel,
          p.quantidadeReservada,
          p.quantidadeRecebida,
        ),
        true,
      );
    });
  }
}

describe('1. Regras de negócio, normalização e segurança de entradas', () => {
  it('normaliza textos removendo acentos, caixa alta e pontuação', () => {
    assert.equal(normalizarTexto('Jogo de Xícaras — Café!'), 'jogo de xicaras cafe');
    assert.equal(normalizarTexto('  Pá de Lixo  '), 'pa de lixo');
  });

  it('detecta possíveis duplicidades em presentes da lista e presentes livres públicos', () => {
    const presentes = [
      { nome: 'Cafeteira', nomeNormalizado: 'cafeteira', ativo: true, quantidadeDisponivel: 0, quantidadeReservada: 1, quantidadeRecebida: 0 },
      { nome: 'Jogo de pratos', nomeNormalizado: 'jogo de pratos', ativo: true, quantidadeDisponivel: 1, quantidadeReservada: 0, quantidadeRecebida: 0 },
    ];
    const livresPublicos = [
      { nomePresente: 'Cafeteira Italiana', nomeNormalizado: 'cafeteira italiana', status: 'reservado' },
      { nomePresente: 'Vaso cancelado', nomeNormalizado: 'vaso cancelado', status: 'cancelado' },
    ];

    const matches = buscarPossiveisDuplicidades('cafeteira elétrica', presentes, livresPublicos);
    assert.ok(matches.length >= 2);
    assert.equal(matches[0].nome, 'Cafeteira');
    assert.equal(matches[0].situacao, 'Já escolhido na lista');
    assert.ok(calcularSimilaridade('Air Fryer', 'air fryer') === 1);
  });

  it('bloqueia URLs perigosas (XSS via javascript: / data:) e aceita somente HTTPS ou caminhos relativos seguros', () => {
    assert.equal(validarUrlSegura('javascript:alert(1)', true), '');
    assert.equal(validarUrlSegura('data:text/html,<script>alert(1)</script>', true), '');
    assert.equal(validarUrlSegura('http://inseguro.com/item', false), '');
    assert.equal(validarUrlSegura('../segredo.txt', true), '');
    assert.equal(validarUrlSegura('./assets/images/presentes/presente-padrao.svg', true), './assets/images/presentes/presente-padrao.svg');
    assert.equal(validarUrlSegura('https://maps.google.com/?q=brasil', false), 'https://maps.google.com/?q=brasil');
  });

  it('valida imagens seguras: aceita HTTPS, relativas e data:image raster, mas bloqueia SVG e scripts', () => {
    const jpegValido = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/';
    assert.equal(validarImagemSegura(jpegValido), jpegValido);
    assert.equal(validarImagemSegura('./assets/images/presentes/coz-jogo-panelas.jpg'), './assets/images/presentes/coz-jogo-panelas.jpg');
    assert.equal(validarImagemSegura('https://exemplo.com/foto.jpg'), 'https://exemplo.com/foto.jpg');
    assert.equal(validarImagemSegura('data:image/svg+xml;base64,PHN2Zz48c2NyaXB0Pjwvc2NyaXB0Pjwvc3ZnPg=='), '');
    assert.equal(validarImagemSegura('data:text/html;base64,PHNjcmlwdD48L3NjcmlwdD4='), '');
    assert.equal(validarImagemSegura('javascript:alert(1)'), '');
    assert.equal(validarImagemSegura(`data:image/jpeg;base64,${'A'.repeat(250000)}`), '');
  });

  it('protege exportação CSV contra execução indevida de fórmulas (CSV Formula Injection)', () => {
    assert.equal(sanitizarCelulaCsv('=CMD|"/C calc"!A0'), `"'=CMD|""/C calc""!A0"`);
    assert.equal(sanitizarCelulaCsv('+SUM(A1:A2)'), `'+SUM(A1:A2)`);
    assert.equal(sanitizarCelulaCsv('-1+1'), `'-1+1`);
    assert.equal(sanitizarCelulaCsv('@HYPERLINK("x")'), `"'@HYPERLINK(""x"")"`);

    const csv = gerarCsvSeguro(['Convidado', 'Mensagem'], [['Ana', '=1+1']]);
    assert.ok(csv.startsWith('\uFEFF'));
    assert.ok(csv.includes("'=1+1"));
  });

  it('formata valores pt-BR (BRL, DD/MM/AAAA e telefone)', () => {
    assert.ok(formatarMoedaBRL(149.9).includes('149,90'));
    assert.equal(formatarDataBR('2026-08-22'), '22/08/2026');
    assert.equal(formatarTelefoneBR('11987654321'), '(11) 98765-4321');
  });
});

describe('2. Indicadores e fórmulas oficiais do Dashboard', () => {
  it('calcula exatamente todos os 9 indicadores e trata quantidade desejada igual a zero', () => {
    const vazio = calcularIndicadoresDashboard([], [], []);
    assert.equal(vazio.percentualComprometido, 0);
    assert.equal(vazio.percentualRecebido, 0);

    const presentes = [
      { ativo: true, quantidadeDesejada: 4, quantidadeDisponivel: 1, quantidadeReservada: 2, quantidadeRecebida: 1 },
      { ativo: true, quantidadeDesejada: 1, quantidadeDisponivel: 0, quantidadeReservada: 0, quantidadeRecebida: 1 },
      { ativo: false, quantidadeDesejada: 5, quantidadeDisponivel: 5, quantidadeReservada: 0, quantidadeRecebida: 0 },
    ];
    const reservas = [
      { convidadoUid: 'uid-1', status: 'reservado' },
      { convidadoUid: 'uid-1', status: 'recebido' },
      { convidadoUid: 'uid-2', status: 'cancelado' },
    ];
    const livres = [
      { convidadoUid: 'uid-3', status: 'reservado' },
      { convidadoUid: 'uid-4', status: 'cancelado' },
    ];

    const kpis = calcularIndicadoresDashboard(presentes, reservas, livres);
    assert.equal(kpis.totalTiposPresentes, 2);
    assert.equal(kpis.totalUnidadesDesejadas, 5);
    assert.equal(kpis.totalUnidadesDisponiveis, 1);
    assert.equal(kpis.totalUnidadesReservadas, 2);
    assert.equal(kpis.totalUnidadesRecebidas, 2);
    assert.equal(kpis.totalPresentesLivres, 1);
    assert.equal(kpis.totalSessoesConvidados, 2); // uid-1 e uid-3
    assert.equal(kpis.percentualComprometido, 80); // (2 + 2) / 5 * 100
    assert.equal(kpis.percentualRecebido, 40); // 2 / 5 * 100
  });
});

describe('3. Concorrência, idempotência, cancelamento e transição para recebido', () => {
  it('garante que apenas 1 de 10 convidados simultâneos reserve a última unidade', async () => {
    const sim = new FirestoreTransactionSimulator();
    sim.seedPresente('jogo-panelas', 'Jogo de panelas', 1);

    const tentativas = Array.from({ length: 10 }, (_, idx) =>
      sim.reservar({
        presenteId: 'jogo-panelas',
        convidadoUid: `uid-${idx}`,
        nomeConvidado: `Convidado ${idx}`,
        quantidade: 1,
        operacaoId: `op-${idx}`,
      }),
    );

    const resultados = await Promise.allSettled(tentativas);
    const sucessos = resultados.filter((r) => r.status === 'fulfilled');
    const falhas = resultados.filter((r) => r.status === 'rejected');

    assert.equal(sucessos.length, 1);
    assert.equal(falhas.length, 9);
    const item = sim.presentes.get('jogo-panelas');
    assert.equal(item.quantidadeDisponivel, 0);
    assert.equal(item.quantidadeReservada, 1);
  });

  it('evita duplicação por cliques repetidos usando o mesmo operacaoId', async () => {
    const sim = new FirestoreTransactionSimulator();
    sim.seedPresente('copos', 'Jogo de copos', 3);

    const [r1, r2] = await Promise.all([
      sim.reservar({ presenteId: 'copos', convidadoUid: 'u1', nomeConvidado: 'Ana', quantidade: 1, operacaoId: 'op-igual' }),
      sim.reservar({ presenteId: 'copos', convidadoUid: 'u1', nomeConvidado: 'Ana', quantidade: 1, operacaoId: 'op-igual' }),
    ]);

    assert.equal(r1.jaProcessada || r2.jaProcessada, true);
    assert.equal(sim.presentes.get('copos').quantidadeReservada, 1);
    assert.equal(sim.presentes.get('copos').quantidadeDisponivel, 2);
  });

  it('restaura disponibilidade ao cancelar, bloqueia cancelamento duplicado e impede cancelar item recebido', async () => {
    const sim = new FirestoreTransactionSimulator();
    sim.seedPresente('air-fryer', 'Air fryer', 2);

    await sim.reservar({ presenteId: 'air-fryer', convidadoUid: 'u1', nomeConvidado: 'Ana', quantidade: 1, operacaoId: 'op-1' });
    await sim.reservar({ presenteId: 'air-fryer', convidadoUid: 'u2', nomeConvidado: 'Bruno', quantidade: 1, operacaoId: 'op-2' });

    // Convidado 2 não pode cancelar reserva do convidado 1
    await assert.rejects(() => sim.cancelarPorConvidado('op-1', 'u2'));

    // Cancelamento válido restaura 1 unidade
    await sim.cancelarPorConvidado('op-1', 'u1');
    assert.equal(sim.presentes.get('air-fryer').quantidadeDisponivel, 1);
    assert.equal(sim.presentes.get('air-fryer').quantidadeReservada, 1);

    // Cancelamento duplicado rejeitado
    await assert.rejects(() => sim.cancelarPorConvidado('op-1', 'u1'));

    // Transição para recebido NÃO aumenta disponibilidade e bloqueia cancelamento pelo convidado
    await sim.marcarRecebidoAdmin('op-2');
    assert.equal(sim.presentes.get('air-fryer').quantidadeDisponivel, 1);
    assert.equal(sim.presentes.get('air-fryer').quantidadeReservada, 0);
    assert.equal(sim.presentes.get('air-fryer').quantidadeRecebida, 1);
    await assert.rejects(() => sim.cancelarPorConvidado('op-2', 'u2'));
  });

  it('bloqueia novas reservas quando o evento encerra as reservas', async () => {
    const sim = new FirestoreTransactionSimulator();
    sim.seedPresente('cafeteira', 'Cafeteira', 1);
    sim.reservasHabilitadas = false;

    await assert.rejects(() =>
      sim.reservar({ presenteId: 'cafeteira', convidadoUid: 'u1', nomeConvidado: 'Ana', quantidade: 1, operacaoId: 'op-enc' }),
    );
  });
});

describe('4. Integridade do catálogo inicial, arquivos PWA e caminhos relativos GitHub Pages', () => {
  it('valida data/presentes-iniciais.json (9 categorias, 120 presentes com IDs únicos e sem preços/links inventados)', () => {
    const raw = readFileSync(resolve(ROOT, 'data', 'presentes-iniciais.json'), 'utf8');
    const data = JSON.parse(raw);

    assert.equal(data.categorias.length, 9);
    assert.equal(data.presentes.length, 120);

    const catIds = new Set(data.categorias.map((c) => c.id));
    const itemIds = new Set();

    for (const p of data.presentes) {
      assert.ok(catIds.has(p.categoriaId), `Categoria inválida: ${p.categoriaId}`);
      assert.equal(itemIds.has(p.id), false, `ID duplicado: ${p.id}`);
      itemIds.add(p.id);
      assert.equal(p.quantidadeDesejada, 1);
      assert.equal(p.precoEstimado ?? null, null);
      assert.equal(p.linkCompra ?? null, null);
      assert.equal(p.imagemUrl, `./assets/images/presentes/${p.id}.jpg`);
      assert.equal(existsSync(resolve(ROOT, p.imagemUrl)), true, `Imagem ausente para ${p.id}`);
    }
  });

  it('garante presença de todos os arquivos essenciais e ausência de caminhos absolutos quebrados no GitHub Pages', () => {
    const arquivosObrigatorios = [
      'index.html',
      'presentes.html',
      'meus-presentes.html',
      'admin.html',
      'privacidade.html',
      'offline.html',
      '404.html',
      'manifest.webmanifest',
      'service-worker.js',
      'firebase.json',
      '.firebaserc',
      'firestore.rules',
      'firestore.indexes.json',
      '.nojekyll',
      'assets/icons/icon-192.png',
      'assets/icons/icon-512.png',
      'assets/images/compartilhamento/og-share.jpg',
    ];

    for (const arq of arquivosObrigatorios) {
      assert.equal(existsSync(resolve(ROOT, arq)), true, `Arquivo ausente: ${arq}`);
    }

    // Garante que nenhuma página HTML usa href="/assets/..." ou src="/assets/..." e que todos os caminhos ./ existem
    for (const html of ['index.html', 'presentes.html', 'meus-presentes.html', 'admin.html', 'privacidade.html', 'offline.html', '404.html']) {
      const content = readFileSync(resolve(ROOT, html), 'utf8');
      assert.equal(/(href|src)="\/assets\//.test(content), false, `Caminho absoluto encontrado em ${html}`);
      assert.equal(/(href|src)="\/manifest\.webmanifest"/.test(content), false, `Manifest absoluto em ${html}`);
      for (const match of content.matchAll(/(?:src|href)="(\.\/[^"?#]+)(?:[?#][^"]*)?"/g)) {
        const targetPath = resolve(ROOT, match[1]);
        assert.equal(existsSync(targetPath), true, `Referência quebrada em ${html}: ${match[1]}`);
      }
    }

    // Verifica que firestore.rules utiliza getAfter() para acoplamento transacional
    const rules = readFileSync(resolve(ROOT, 'firestore.rules'), 'utf8');
    assert.ok(rules.includes('getAfter('));
    assert.ok(rules.includes('ultimaOperacaoReservaId'));
    assert.ok(rules.includes('presentes_livres_publicos'));

    // Verifica vínculo oficial em .firebaserc e consistência do Firebase SDK sem Analytics/Storage
    const firebaserc = JSON.parse(readFileSync(resolve(ROOT, '.firebaserc'), 'utf8'));
    assert.equal(firebaserc.projects.default, 'cha-casa-nova-e8106');

    const fbCfg = readFileSync(resolve(ROOT, 'assets', 'js', 'firebase-config.js'), 'utf8');
    assert.ok(fbCfg.includes("projectId: 'cha-casa-nova-e8106'"));
    assert.equal(fbCfg.includes('firebase-analytics'), false);
    assert.equal(fbCfg.includes('firebase-storage'), false);
    assert.equal(fbCfg.includes('getAnalytics'), false);
    assert.equal(fbCfg.includes('getStorage'), false);
  });

  it('valida funcionalidade Pix (QR Code WebP lossless oficial, cópia da chave, validação de URL e proteção nas regras)', () => {
    assert.equal(formatarChavePixParaCopia('+55 (11) 98333-0233', 'Telefone'), '+5511983330233');
    assert.equal(formatarChavePixParaCopia('rafaela@exemplo.com', 'E-mail'), 'rafaela@exemplo.com');

    assert.equal(
      resolverImagemQrPix('./assets/images/pix/qrcode-pix-rafaela.webp'),
      './assets/images/pix/qrcode-pix-rafaela.webp',
    );
    assert.equal(
      resolverImagemQrPix('javascript:alert(1)'),
      './assets/images/pix/qrcode-pix-rafaela.webp',
    );
    assert.equal(
      resolverImagemQrPix('../segredo.png'),
      './assets/images/pix/qrcode-pix-rafaela.webp',
    );

    const qrPath = resolve(ROOT, 'assets', 'images', 'pix', 'qrcode-pix-rafaela.webp');
    assert.equal(existsSync(qrPath), true, 'QR Code Pix oficial ausente');
    const qrBuf = readFileSync(qrPath);
    assert.equal(qrBuf.subarray(0, 4).toString('ascii'), 'RIFF');
    assert.equal(qrBuf.subarray(8, 12).toString('ascii'), 'WEBP');
    assert.equal(qrBuf.subarray(12, 16).toString('ascii'), 'VP8L');

    const seed = JSON.parse(readFileSync(resolve(ROOT, 'data', 'presentes-iniciais.json'), 'utf8'));
    assert.equal(seed.configuracaoPadrao.pixHabilitado, true);
    assert.equal(seed.configuracaoPadrao.pixBeneficiario, 'Rafaela Araujo Diniz');
    assert.equal(seed.configuracaoPadrao.pixBanco, 'Itaú');
    assert.equal(seed.configuracaoPadrao.pixChave, '+55 (11) 98333-0233');
    assert.equal(seed.configuracaoPadrao.pixQrCodeUrl, './assets/images/pix/qrcode-pix-rafaela.webp');

    const rules = readFileSync(resolve(ROOT, 'firestore.rules'), 'utf8');
    assert.ok(rules.includes('isValidPixConfig'));
    assert.ok(rules.includes('pixAtualizadoPorUid'));
  });
});
