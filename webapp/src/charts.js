/**
 * charts.js — Historical charts (FR-W05, FR-W06)
 * Uses Chart.js v4 with chartjs-adapter-date-fns and date-fns v4 for time axes.
 * Fetches last 100 records from Firebase, filtered to the selected time range.
 */

import 'chart.js/auto';
import { Chart } from 'chart.js';
import 'chartjs-adapter-date-fns';
import { db, ref, query, orderByChild, limitToLast, get } from './firebase.js';
import { applyReading } from './dashboard.js';
import { READINGS_PATH, isOn, snapshotToReadingRecords } from './readings.js';

// ── Time range helpers ─────────────────────────────────────────────────────
const RANGE_MS = { '1h': 3_600_000, '6h': 21_600_000, '24h': 86_400_000 };
let currentRange = '1h';

// ── Chart instances ────────────────────────────────────────────────────────
let lineChart = null;
let barChart  = null;

function buildLineChart(labels, tempData, humData) {
  const ctx = document.getElementById('chart-line').getContext('2d');
  if (lineChart) lineChart.destroy();

  lineChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: 'Temperature (°C)',
          data: tempData,
          borderColor: 'var(--danger)',
          backgroundColor: 'rgba(220,53,69,0.08)',
          tension: 0.3,
          pointRadius: 2,
          yAxisID: 'yTemp',
        },
        {
          label: 'Humidity (%)',
          data: humData,
          borderColor: 'var(--primary)',
          backgroundColor: 'rgba(13,110,253,0.08)',
          tension: 0.3,
          pointRadius: 2,
          yAxisID: 'yHum',
        },
      ],
    },
    options: {
      responsive: true,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { position: 'top' },
        tooltip: { callbacks: { title: (items) => new Date(items[0].parsed.x).toLocaleString() } },
      },
      scales: {
        x: {
          type: 'time',
          time: { tooltipFormat: 'HH:mm', displayFormats: { minute: 'HH:mm', hour: 'HH:mm' } },
          title: { display: true, text: 'Time' },
        },
        yTemp: {
          type: 'linear',
          position: 'left',
          title: { display: true, text: 'Temperature (°C)' },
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
  const ctx = document.getElementById('chart-bar').getContext('2d');
  if (barChart) barChart.destroy();

  barChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          label: 'Light Level (ADC)',
          data: lightData,
          backgroundColor: 'rgba(255,193,7,0.6)',
          borderColor: 'var(--warning)',
          borderWidth: 1,
        },
      ],
    },
    options: {
      responsive: true,
      plugins: {
        legend: { position: 'top' },
        tooltip: { callbacks: { title: (items) => new Date(items[0].parsed.x).toLocaleString() } },
      },
      scales: {
        x: {
          type: 'time',
          time: { tooltipFormat: 'HH:mm', displayFormats: { minute: 'HH:mm', hour: 'HH:mm' } },
          title: { display: true, text: 'Time' },
        },
        y: {
          min: 0,
          max: 1023,
          title: { display: true, text: 'Light Level (ADC 0–1023)' },
        },
      },
    },
  });
}

/** Fetch historical records and render both charts */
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
      return;
    }

    records = snapshotToReadingRecords(snapshot).map((record) => record.data);
  } catch (err) {
    console.error('[charts] Firebase fetch error:', err);
    updateTable([]);
    return;
  }

  // Filter to selected time window
  const filtered = records
    .filter((r) => {
      try { return new Date(r.timestamp).getTime() >= cutoff; } catch { return false; }
    })
    .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

  const labels   = filtered.map((r) => new Date(r.timestamp));
  const tempData  = filtered.map((r) => ({ x: new Date(r.timestamp), y: parseFloat(r.temperature) }));
  const humData   = filtered.map((r) => ({ x: new Date(r.timestamp), y: parseFloat(r.humidity) }));
  const lightData = filtered.map((r) => ({ x: new Date(r.timestamp), y: parseInt(r.light_level, 10) }));

  buildLineChart(labels, tempData, humData);
  buildBarChart(labels, lightData);

  // Update the table
  updateTable(filtered);

  // Mirror latest reading to dashboard tiles
  if (filtered.length > 0) applyReading(filtered[filtered.length - 1]);
}

// ── Readings log table ─────────────────────────────────────────────────────
let allRows = [];

function updateTable(records) {
  allRows = records.slice().reverse(); // most-recent first
  renderTable(allRows);
}

function renderTable(rows) {
  const tbody = document.getElementById('table-body');
  if (!tbody) return;

  if (rows.length === 0) {
    tbody.innerHTML = '<tr><td colspan="8" class="table-empty">No records in this time range.</td></tr>';
    return;
  }

  tbody.innerHTML = rows.map((r) => {
    const ts   = r.timestamp ? new Date(r.timestamp).toLocaleString() : '—';
    const temp = parseFloat(r.temperature).toFixed(1);
    const hum  = parseFloat(r.humidity).toFixed(1);
    const lit  = parseInt(r.light_level, 10);
    const snd  = parseInt(r.sound_level, 10);
    const fan  = isOn(r.fan_status)   ? 'ON' : 'OFF';
    const lgt  = isOn(r.light_status) ? 'ON' : 'OFF';
    const alrt = r.alert && r.alert !== 'null' ? `<span class="alert-inline">${r.alert}</span>` : '—';

    return `<tr>
      <td>${ts}</td>
      <td>${temp}</td>
      <td>${hum}</td>
      <td>${lit}</td>
      <td>${snd}</td>
      <td>${fan}</td>
      <td>${lgt}</td>
      <td>${alrt}</td>
    </tr>`;
  }).join('');
}

// ── Search filter ──────────────────────────────────────────────────────────
function initTableSearch() {
  const input = document.getElementById('table-search');
  if (!input) return;

  input.addEventListener('input', () => {
    const q = input.value.toLowerCase();
    const filtered = allRows.filter((r) =>
      JSON.stringify(r).toLowerCase().includes(q)
    );
    renderTable(filtered);
  });
}

// ── Time-range selector ────────────────────────────────────────────────────
function initRangeButtons() {
  document.querySelectorAll('.range-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.range-btn').forEach((b) => b.classList.remove('range-btn--active'));
      btn.classList.add('range-btn--active');
      currentRange = btn.dataset.range;
      loadCharts();
    });
  });
}

/** Bootstrap charts module */
export function initCharts() {
  initRangeButtons();
  initTableSearch();
  loadCharts();

  // Refresh charts every 60 s to keep historical data current
  setInterval(loadCharts, 60_000);
}
