/**
 * Módulo de Dashboard Administrativo com Chart.js:
 * - 9 indicadores oficiais atualizados em tempo real;
 * - Barra de progresso geral;
 * - Gráfico de rosca por status das unidades;
 * - Gráfico de barras de unidades por categoria;
 * - Gráfico de evolução das reservas por data;
 * - Lista das reservas mais recentes.
 */

import {
  calcularIndicadoresDashboard,
  el,
  formatarDataBR,
  formatarDataHoraBR,
} from './utils.js';

const instanciasGraficos = {
  rosca: null,
  categorias: null,
  evolucao: null,
};

export function destruirGraficosDashboard() {
  for (const chave of Object.keys(instanciasGraficos)) {
    if (instanciasGraficos[chave]) {
      instanciasGraficos[chave].destroy();
      instanciasGraficos[chave] = null;
    }
  }
}

export function renderizarDashboard({ presentes, categorias, reservas, presentesLivres }) {
  const kpis = calcularIndicadoresDashboard(presentes, reservas, presentesLivres);

  const setTexto = (id, val) => {
    const node = document.getElementById(id);
    if (node) node.textContent = String(val);
  };

  setTexto('kpi-tipos', kpis.totalTiposPresentes);
  setTexto('kpi-desejadas', kpis.totalUnidadesDesejadas);
  setTexto('kpi-disponiveis', kpis.totalUnidadesDisponiveis);
  setTexto('kpi-reservadas', kpis.totalUnidadesReservadas);
  setTexto('kpi-recebidas', kpis.totalUnidadesRecebidas);
  setTexto('kpi-livres', kpis.totalPresentesLivres);
  setTexto('kpi-sessoes', kpis.totalSessoesConvidados);
  setTexto('kpi-pct-comprometido', `${kpis.percentualComprometido}%`);
  setTexto('kpi-pct-recebido', `${kpis.percentualRecebido}%`);

  const progressFill = document.getElementById('dashboard-progress-fill');
  const progressResumo = document.getElementById('dashboard-progress-resumo');
  if (progressFill) {
    progressFill.style.width = `${Math.min(kpis.percentualComprometido, 100)}%`;
  }
  if (progressResumo) {
    const comprometidas = kpis.totalUnidadesReservadas + kpis.totalUnidadesRecebidas;
    progressResumo.textContent = `${comprometidas} de ${kpis.totalUnidadesDesejadas} unidades comprometidas (${kpis.percentualComprometido}%) • ${kpis.totalUnidadesRecebidas} recebidas (${kpis.percentualRecebido}%)`;
  }

  renderizarReservasRecentes(reservas, presentes);

  if (typeof window.Chart !== 'function') return;

  renderizarGraficoRosca(kpis);
  renderizarGraficoCategorias(categorias, presentes);
  renderizarGraficoEvolucao(reservas);
}

function renderizarGraficoRosca(kpis) {
  const canvas = document.getElementById('chart-status-unidades');
  if (!canvas) return;
  if (instanciasGraficos.rosca) instanciasGraficos.rosca.destroy();

  instanciasGraficos.rosca = new window.Chart(canvas, {
    type: 'doughnut',
    data: {
      labels: ['Disponíveis', 'Reservadas (aguardando)', 'Recebidas'],
      datasets: [
        {
          data: [
            kpis.totalUnidadesDisponiveis,
            kpis.totalUnidadesReservadas,
            kpis.totalUnidadesRecebidas,
          ],
          backgroundColor: ['#E4D8C7', '#8A9A86', '#C98970'],
          borderColor: '#FDFBF7',
          borderWidth: 3,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '62%',
      plugins: {
        legend: {
          position: 'bottom',
          labels: { color: '#5C4B42', font: { family: 'Poppins', size: 12 } },
        },
      },
    },
  });
}

function renderizarGraficoCategorias(categorias, presentes) {
  const canvas = document.getElementById('chart-categorias');
  if (!canvas) return;
  if (instanciasGraficos.categorias) instanciasGraficos.categorias.destroy();

  const ativas = categorias.filter((c) => c.ativo !== false).sort((a, b) => a.ordem - b.ordem);
  const labels = [];
  const disponiveis = [];
  const reservadas = [];
  const recebidas = [];

  for (const cat of ativas) {
    const itens = presentes.filter((p) => p.ativo !== false && p.categoriaId === cat.id);
    if (itens.length === 0) continue;
    labels.push(cat.nome);
    disponiveis.push(itens.reduce((s, p) => s + Number(p.quantidadeDisponivel || 0), 0));
    reservadas.push(itens.reduce((s, p) => s + Number(p.quantidadeReservada || 0), 0));
    recebidas.push(itens.reduce((s, p) => s + Number(p.quantidadeRecebida || 0), 0));
  }

  instanciasGraficos.categorias = new window.Chart(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        { label: 'Recebidas', data: recebidas, backgroundColor: '#C98970' },
        { label: 'Reservadas', data: reservadas, backgroundColor: '#8A9A86' },
        { label: 'Disponíveis', data: disponiveis, backgroundColor: '#E4D8C7' },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        x: { stacked: true, ticks: { color: '#5C4B42', font: { size: 11 } } },
        y: { stacked: true, beginAtZero: true, ticks: { precision: 0, color: '#7B695F' } },
      },
      plugins: {
        legend: {
          position: 'bottom',
          labels: { color: '#5C4B42', font: { family: 'Poppins', size: 12 } },
        },
      },
    },
  });
}

function renderizarGraficoEvolucao(reservas) {
  const canvas = document.getElementById('chart-evolucao');
  if (!canvas) return;
  if (instanciasGraficos.evolucao) instanciasGraficos.evolucao.destroy();

  const porDia = new Map();
  for (const r of reservas) {
    if (r.status === 'cancelado') continue;
    const dia = formatarDataBR(r.criadoEm);
    if (dia === '—') continue;
    porDia.set(dia, (porDia.get(dia) || 0) + Number(r.quantidade || 1));
  }

  const entradas = Array.from(porDia.entries()).slice(-12);
  const labels = entradas.length > 0 ? entradas.map(([d]) => d) : ['Sem registros'];
  const valores = entradas.length > 0 ? entradas.map(([, v]) => v) : [0];

  instanciasGraficos.evolucao = new window.Chart(canvas, {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: 'Unidades reservadas por dia',
          data: valores,
          borderColor: '#8A9A86',
          backgroundColor: 'rgba(138, 154, 134, 0.2)',
          fill: true,
          tension: 0.3,
          pointBackgroundColor: '#C98970',
          pointRadius: 4,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        y: { beginAtZero: true, ticks: { precision: 0, color: '#7B695F' } },
        x: { ticks: { color: '#5C4B42', font: { size: 11 } } },
      },
      plugins: {
        legend: { display: false },
      },
    },
  });
}

function renderizarReservasRecentes(reservas, presentes) {
  const tbody = document.getElementById('dashboard-recent-body');
  if (!tbody) return;
  tbody.textContent = '';

  const mapaPresentes = new Map(presentes.map((p) => [p.id, p.nome]));
  const recentes = [...reservas]
    .sort((a, b) => (b.criadoEm?.seconds || 0) - (a.criadoEm?.seconds || 0))
    .slice(0, 8);

  if (recentes.length === 0) {
    tbody.appendChild(
      el('tr', {}, [
        el('td', {
          colspan: '5',
          text: 'Nenhuma reserva registrada até o momento.',
          style: 'text-align: center; color: var(--cor-marrom-suave); padding: 1.5rem;',
        }),
      ]),
    );
    return;
  }

  for (const r of recentes) {
    const badgeClass =
      r.status === 'recebido'
        ? 'badge-recebido'
        : r.status === 'cancelado'
          ? 'badge-cancelado'
          : 'badge-disponivel';
    const labelStatus =
      r.status === 'recebido' ? 'Recebido' : r.status === 'cancelado' ? 'Cancelado' : 'Reservado';

    tbody.appendChild(
      el('tr', {}, [
        el('td', { text: r.nomeConvidado || '—' }),
        el('td', { text: mapaPresentes.get(r.presenteId) || r.presenteId }),
        el('td', { text: String(r.quantidade || 1) }),
        el('td', { text: formatarDataHoraBR(r.criadoEm) }),
        el('td', {}, [el('span', { className: `badge ${badgeClass}`, text: labelStatus })]),
      ]),
    );
  }
}
