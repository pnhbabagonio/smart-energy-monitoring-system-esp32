/**
 * alerts.js - compact alert panel for readings with an alert field.
 */

import { db, ref, onValue, query, orderByChild, limitToLast } from './firebase.js';
import { READINGS_PATH, snapshotToReadingRecords } from './readings.js';

const MAX_VISIBLE_ALERTS = 5;

const alertsList = document.getElementById('alerts-list');
const alertsMeta = document.getElementById('alerts-meta');
const alertsToggle = document.getElementById('alerts-toggle');

const alertRecords = new Map();
const dismissedAlerts = new Set();
let alertsCollapsed = false;

function parseAlert(alertStr) {
  if (!alertStr || alertStr === 'null') return null;

  const parts = alertStr.split(':');
  if (parts.length >= 3) {
    return { severity: parts[0], parameter: parts[1], value: parts.slice(2).join(':') };
  }

  return { severity: 'Warning', parameter: alertStr, value: '' };
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function timeValue(timestamp) {
  const parsed = Date.parse(timestamp ?? '');
  return Number.isFinite(parsed) ? parsed : 0;
}

function visibleAlerts() {
  return [...alertRecords.values()]
    .filter((record) => !dismissedAlerts.has(record.key))
    .sort((a, b) => timeValue(b.timestamp) - timeValue(a.timestamp));
}

function renderAlerts() {
  if (!alertsList) return;

  const alerts = visibleAlerts();
  const total = alerts.length;
  const shown = alerts.slice(0, MAX_VISIBLE_ALERTS);

  if (alertsMeta) {
    alertsMeta.textContent = total > MAX_VISIBLE_ALERTS
      ? `Showing latest ${MAX_VISIBLE_ALERTS} of ${total}`
      : `${total} active ${total === 1 ? 'alert' : 'alerts'}`;
  }

  if (alertsToggle) {
    alertsToggle.textContent = alertsCollapsed ? 'Expand' : 'Collapse';
    alertsToggle.setAttribute('aria-expanded', String(!alertsCollapsed));
    alertsToggle.disabled = total === 0;
  }

  alertsList.hidden = alertsCollapsed && total > 0;

  if (total === 0) {
    alertsList.innerHTML = '<p class="alerts-empty" id="alerts-empty">No active alerts.</p>';
    return;
  }

  alertsList.innerHTML = shown.map((record) => {
    const isCritical = record.parsed.severity.toLowerCase() === 'critical';
    const ts = record.timestamp ? new Date(record.timestamp).toLocaleString() : new Date().toLocaleString();

    return `
      <div class="alert-banner alert-banner--${isCritical ? 'critical' : 'warning'}" data-key="${escapeHtml(record.key)}" role="alert">
        <div class="alert-banner__body">
          <span class="alert-banner__severity">${escapeHtml(record.parsed.severity)}</span>
          <span class="alert-banner__text">
            <strong>${escapeHtml(record.parsed.parameter)}</strong>: ${escapeHtml(record.parsed.value)}
          </span>
          <time class="alert-banner__time">${escapeHtml(ts)}</time>
        </div>
        <button class="alert-banner__dismiss" type="button" aria-label="Dismiss alert" data-dismiss-alert="${escapeHtml(record.key)}">x</button>
      </div>
    `;
  }).join('');
}

function addAlert(key, alertStr, timestamp) {
  const parsed = parseAlert(alertStr);
  if (!parsed) return;

  alertRecords.set(key, { key, parsed, timestamp });
}

function initAlertEvents() {
  alertsToggle?.addEventListener('click', () => {
    alertsCollapsed = !alertsCollapsed;
    renderAlerts();
  });

  alertsList?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-dismiss-alert]');
    if (!button) return;

    dismissedAlerts.add(button.dataset.dismissAlert);
    renderAlerts();
  });
}

export function initAlerts() {
  initAlertEvents();

  const q = query(
    ref(db, READINGS_PATH),
    orderByChild('timestamp'),
    limitToLast(100),
  );

  onValue(q, (snapshot) => {
    alertRecords.clear();

    if (!snapshot.exists()) {
      renderAlerts();
      return;
    }

    for (const { key, data: record } of snapshotToReadingRecords(snapshot)) {
      if (record.alert && record.alert !== 'null') {
        addAlert(key, record.alert, record.timestamp);
      }
    }

    renderAlerts();
  }, (error) => {
    console.error('[alerts] Firebase read error:', error);
  });
}
