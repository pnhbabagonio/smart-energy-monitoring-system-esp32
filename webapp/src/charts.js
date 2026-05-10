/**
 * charts.js - historical charts and readings table.
 */

import 'chart.js/auto';
import { Chart } from 'chart.js';
import 'chartjs-adapter-date-fns';
import { db, ref, query, orderByChild, limitToLast, get } from './firebase.js';
import {
  applyReading,
  describeLightCondition,
  describeOccupancyCondition,
  describeTemperatureCondition,
} from './dashboard.js';
import { READINGS_PATH, snapshotToReadingRecords } from './readings.js';

const RANGE_MS = { '1h': 3_600_000, '6h': 21_600_000, '24h': 86_400_000 };
let currentRange = '1h';

let lineChart = null;
let barChart = null;
let soundChart = null;

function buildLineChart(labels, tempData, humData) {
  const ctx = document.getElementById('chart-line')?.getContext('2d');
  if (!ctx) return;
  if (lineChart) lineChart.destroy();

  lineChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: 'Temperature (C)',
          data: tempData,
          borderColor: '#dc2626',
          backgroundColor: 'rgba(220, 38, 38, 0.08)',
          tension: 0.32,
          pointRadius: 2,
          pointHoverRadius: 5,
          yAxisID: 'yTemp',
        },
        {
          label: 'Humidity (%)',
          data: humData,
          borderColor: '#2563eb',
          backgroundColor: 'rgba(37, 99, 235, 0.08)',
          tension: 0.32,
          pointRadius: 2,
          pointHoverRadius: 5,
          yAxisID: 'yHum',
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          position: 'top',
          labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true },
        },
        tooltip: {
          callbacks: {
            title: (items) => new Date(items[0].parsed.x).toLocaleString(),
          },
        },
      },
      scales: {
        x: {
          type: 'time',
          grid: { display: false },
          time: { tooltipFormat: 'HH:mm', displayFormats: { minute: 'HH:mm', hour: 'HH:mm' } },
          ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 6 },
        },
        yTemp: {
          type: 'linear',
          position: 'left',
          title: { display: true, text: 'Temperature (C)' },
        },
        yHum: {
          type: 'linear',
          position: 'right',
          title: { display: true, text: 'Humidity (%)' },
          grid: { drawOnChartArea: false },
        },
      },
    },
  });
}

function buildBarChart(labels, lightData) {
  const ctx = document.getElementById('chart-bar')?.getContext('2d');
  if (!ctx) return;
  if (barChart) barChart.destroy();

  barChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          label: 'Light Level (ADC)',
          data: lightData,
          backgroundColor: 'rgba(245, 158, 11, 0.58)',
          borderColor: '#b45309',
          borderWidth: 1,
          borderRadius: 4,
          maxBarThickness: 34,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: 'top',
          labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true },
        },
        tooltip: {
          callbacks: {
            title: (items) => new Date(items[0].parsed.x).toLocaleString(),
          },
        },
      },
      scales: {
        x: {
          type: 'time',
          grid: { display: false },
          time: { tooltipFormat: 'HH:mm', displayFormats: { minute: 'HH:mm', hour: 'HH:mm' } },
          ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 6 },
        },
        y: {
          min: 0,
          max: 1023,
          title: { display: true, text: 'Light Level (ADC 0-1023)' },
        },
      },
    },
  });
}

function soundAxisMax(soundData) {
  const highest = soundData.reduce((max, point) => {
    const value = Number.parseFloat(point.y);
    return Number.isFinite(value) ? Math.max(max, value) : max;
  }, 0);

  const paddedMax = Math.ceil((highest * 1.15) / 100) * 100;
  return Math.min(4095, Math.max(1200, paddedMax));
}

function buildSoundChart(labels, soundData) {
  const ctx = document.getElementById('chart-sound')?.getContext('2d');
  if (!ctx) return;
  if (soundChart) soundChart.destroy();

  const axisMax = soundAxisMax(soundData);

  soundChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: 'Sound Level (ADC)',
          data: soundData,
          borderColor: '#7c3aed',
          backgroundColor: 'rgba(124, 58, 237, 0.1)',
          fill: true,
          tension: 0.28,
          pointRadius: 2,
          pointHoverRadius: 5,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          position: 'top',
          labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true },
        },
        tooltip: {
          callbacks: {
            title: (items) => new Date(items[0].parsed.x).toLocaleString(),
          },
        },
      },
      scales: {
        x: {
          type: 'time',
          grid: { display: false },
          time: { tooltipFormat: 'HH:mm', displayFormats: { minute: 'HH:mm', hour: 'HH:mm' } },
          ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 6 },
        },
        y: {
          min: 0,
          max: axisMax,
          title: { display: true, text: `Sound Level (ADC 0-${axisMax})` },
        },
      },
    },
  });
}

async function loadCharts() {
  const cutoff = Date.now() - RANGE_MS[currentRange];
  const readingsRef = ref(db, READINGS_PATH);
  const q = query(readingsRef, orderByChild('timestamp'), limitToLast(100));

  let records = [];
  try {
    const snapshot = await get(q);
    if (!snapshot.exists()) {
      buildLineChart([], [], []);
      buildBarChart([], []);
      buildSoundChart([], []);
      updateTable([]);
      return;
    }

    records = snapshotToReadingRecords(snapshot).map((record) => record.data);
  } catch (err) {
    console.error('[charts] Firebase fetch error:', err);
    updateTable([]);
    return;
  }

  const filtered = records
    .filter((reading) => {
      const time = new Date(reading.timestamp).getTime();
      return Number.isFinite(time) && time >= cutoff;
    })
    .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

  const labels = filtered.map((reading) => new Date(reading.timestamp));
  const tempData = filtered.map((reading) => ({ x: new Date(reading.timestamp), y: Number.parseFloat(reading.temperature) }));
  const humData = filtered.map((reading) => ({ x: new Date(reading.timestamp), y: Number.parseFloat(reading.humidity) }));
  const lightData = filtered.map((reading) => ({ x: new Date(reading.timestamp), y: Number.parseInt(reading.light_level, 10) }));
  const soundData = filtered.map((reading) => ({ x: new Date(reading.timestamp), y: Number.parseInt(reading.sound_level, 10) }));

  buildLineChart(labels, tempData, humData);
  buildBarChart(labels, lightData);
  buildSoundChart(labels, soundData);
  updateTable(filtered);

  if (filtered.length > 0) applyReading(filtered[filtered.length - 1]);
}

let allRows = [];
let filteredRows = [];
let currentPage = 1;
let pageSize = 10;

function updateTable(records) {
  allRows = records.slice().reverse();
  applyTableFilter({ resetPage: false });
}

function formatNumber(value, digits = 0) {
  const numericValue = Number.parseFloat(value);
  return Number.isFinite(numericValue) ? numericValue.toFixed(digits) : '--';
}

function formatTimestamp(value) {
  const timestamp = value ? new Date(value) : null;
  return timestamp && !Number.isNaN(timestamp.getTime()) ? timestamp.toLocaleString() : '--';
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function currentPageRows() {
  if (pageSize === 'all') return filteredRows;
  const start = (currentPage - 1) * pageSize;
  return filteredRows.slice(start, start + pageSize);
}

function totalPages() {
  if (pageSize === 'all') return 1;
  return Math.max(1, Math.ceil(filteredRows.length / pageSize));
}

function updatePagination() {
  const pageInfo = document.getElementById('table-page-info');
  const prevButton = document.getElementById('table-prev');
  const nextButton = document.getElementById('table-next');
  const total = filteredRows.length;
  const pages = totalPages();

  if (currentPage > pages) currentPage = pages;

  const pageRows = currentPageRows();
  const first = total === 0 ? 0 : (pageSize === 'all' ? 1 : (currentPage - 1) * pageSize + 1);
  const last = total === 0 ? 0 : first + pageRows.length - 1;

  if (pageInfo) {
    pageInfo.textContent = pageSize === 'all'
      ? `Showing all ${total} readings`
      : `Showing ${first}-${last} of ${total} readings`;
  }

  if (prevButton) prevButton.disabled = pageSize === 'all' || currentPage <= 1 || total === 0;
  if (nextButton) nextButton.disabled = pageSize === 'all' || currentPage >= pages || total === 0;
}

function renderCurrentPage() {
  const tbody = document.getElementById('table-body');
  if (!tbody) return;

  updatePagination();
  const rows = currentPageRows();

  if (filteredRows.length === 0) {
    tbody.innerHTML = '<tr><td colspan="9" class="table-empty">No records in this time range.</td></tr>';
    return;
  }

  tbody.innerHTML = rows.map((reading) => {
    const heat = describeTemperatureCondition(reading.temperature);
    const brightness = describeLightCondition(reading.light_level);
    const occupancy = describeOccupancyCondition(reading);
    const alert = reading.alert && reading.alert !== 'null'
      ? `<span class="alert-inline">${escapeHtml(reading.alert)}</span>`
      : '--';

    return `<tr>
      <td>${formatTimestamp(reading.timestamp)}</td>
      <td>${formatNumber(reading.temperature, 1)} C</td>
      <td>${formatNumber(reading.humidity, 1)}%</td>
      <td>${formatNumber(reading.light_level)}</td>
      <td>${formatNumber(reading.sound_level)}</td>
      <td><span class="table-status table-status--${heat.level}">${escapeHtml(heat.state)}</span></td>
      <td><span class="table-status table-status--${brightness.level}">${escapeHtml(brightness.state)}</span></td>
      <td><span class="table-status table-status--${occupancy.level}">${escapeHtml(occupancy.state)}</span></td>
      <td>${alert}</td>
    </tr>`;
  }).join('');
}

function applyTableFilter({ resetPage = true } = {}) {
  const input = document.getElementById('table-search');
  const term = input?.value.toLowerCase() ?? '';

  filteredRows = allRows.filter((reading) => {
    const heat = describeTemperatureCondition(reading.temperature).state;
    const brightness = describeLightCondition(reading.light_level).state;
    const occupancy = describeOccupancyCondition(reading).state;
    return `${JSON.stringify(reading)} ${heat} ${brightness} ${occupancy}`.toLowerCase().includes(term);
  });

  if (resetPage) currentPage = 1;
  renderCurrentPage();
}

function initTableSearch() {
  const input = document.getElementById('table-search');
  if (!input) return;

  input.addEventListener('input', () => {
    applyTableFilter({ resetPage: true });
  });
}

function initTablePagination() {
  const pageSizeSelect = document.getElementById('table-page-size');
  const prevButton = document.getElementById('table-prev');
  const nextButton = document.getElementById('table-next');

  pageSizeSelect?.addEventListener('change', () => {
    pageSize = pageSizeSelect.value === 'all' ? 'all' : Number.parseInt(pageSizeSelect.value, 10);
    currentPage = 1;
    renderCurrentPage();
  });

  prevButton?.addEventListener('click', () => {
    currentPage = Math.max(1, currentPage - 1);
    renderCurrentPage();
  });

  nextButton?.addEventListener('click', () => {
    currentPage = Math.min(totalPages(), currentPage + 1);
    renderCurrentPage();
  });
}

function initRangeButtons() {
  document.querySelectorAll('.range-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.range-btn').forEach((button) => button.classList.remove('range-btn--active'));
      btn.classList.add('range-btn--active');
      currentRange = btn.dataset.range;
      currentPage = 1;
      loadCharts();
    });
  });
}

export function initCharts() {
  initRangeButtons();
  initTableSearch();
  initTablePagination();
  loadCharts();

  setInterval(loadCharts, 60_000);
}
