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

  buildLineChart(labels, tempData, humData);
  buildBarChart(labels, lightData);
  updateTable(filtered);

  if (filtered.length > 0) applyReading(filtered[filtered.length - 1]);
}

let allRows = [];

function updateTable(records) {
  allRows = records.slice().reverse();
  renderTable(allRows);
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

function renderTable(rows) {
  const tbody = document.getElementById('table-body');
  if (!tbody) return;

  if (rows.length === 0) {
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

function initTableSearch() {
  const input = document.getElementById('table-search');
  if (!input) return;

  input.addEventListener('input', () => {
    const term = input.value.toLowerCase();
    const filtered = allRows.filter((reading) => {
      const heat = describeTemperatureCondition(reading.temperature).state;
      const brightness = describeLightCondition(reading.light_level).state;
      const occupancy = describeOccupancyCondition(reading).state;
      return `${JSON.stringify(reading)} ${heat} ${brightness} ${occupancy}`.toLowerCase().includes(term);
    });
    renderTable(filtered);
  });
}

function initRangeButtons() {
  document.querySelectorAll('.range-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.range-btn').forEach((button) => button.classList.remove('range-btn--active'));
      btn.classList.add('range-btn--active');
      currentRange = btn.dataset.range;
      loadCharts();
    });
  });
}

export function initCharts() {
  initRangeButtons();
  initTableSearch();
  loadCharts();

  setInterval(loadCharts, 60_000);
}
