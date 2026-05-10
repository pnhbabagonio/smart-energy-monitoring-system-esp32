/**
 * alerts.js - alert banners for readings with an alert field.
 */

import { db, ref, onValue, query, orderByChild, limitToLast } from './firebase.js';
import { READINGS_PATH, snapshotToReadingRecords } from './readings.js';

const alertsList = document.getElementById('alerts-list');
const alertsEmpty = document.getElementById('alerts-empty');
const shownAlerts = new Set();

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

function createBanner(key, parsed, timestamp) {
  const isCritical = parsed.severity.toLowerCase() === 'critical';
  const banner = document.createElement('div');
  const ts = timestamp ? new Date(timestamp).toLocaleString() : new Date().toLocaleString();

  banner.className = `alert-banner alert-banner--${isCritical ? 'critical' : 'warning'}`;
  banner.dataset.key = key;
  banner.setAttribute('role', 'alert');

  banner.innerHTML = `
    <div class="alert-banner__body">
      <span class="alert-banner__severity">${escapeHtml(parsed.severity)}</span>
      <span class="alert-banner__text">
        <strong>${escapeHtml(parsed.parameter)}</strong>: ${escapeHtml(parsed.value)}
      </span>
      <time class="alert-banner__time">${escapeHtml(ts)}</time>
    </div>
    <button class="alert-banner__dismiss" aria-label="Dismiss alert">x</button>
  `;

  banner.querySelector('.alert-banner__dismiss').addEventListener('click', () => {
    banner.classList.add('alert-banner--dismissed');
    setTimeout(() => {
      banner.remove();
      if (alertsList.querySelectorAll('.alert-banner:not(.alert-banner--dismissed)').length === 0) {
        if (alertsEmpty) alertsEmpty.style.display = 'block';
      }
    }, 300);
  });

  return banner;
}

function addAlert(key, alertStr, timestamp) {
  if (shownAlerts.has(key)) return;

  const parsed = parseAlert(alertStr);
  if (!parsed || !alertsList) return;

  shownAlerts.add(key);
  if (alertsEmpty) alertsEmpty.style.display = 'none';

  const banner = createBanner(key, parsed, timestamp);
  alertsList.insertBefore(banner, alertsList.firstChild);
}

export function initAlerts() {
  const q = query(
    ref(db, READINGS_PATH),
    orderByChild('timestamp'),
    limitToLast(100),
  );

  onValue(q, (snapshot) => {
    if (!snapshot.exists()) return;

    for (const { key, data: record } of snapshotToReadingRecords(snapshot)) {
      if (record.alert && record.alert !== 'null') {
        addAlert(key, record.alert, record.timestamp);
      }
    }
  }, (error) => {
    console.error('[alerts] Firebase read error:', error);
  });
}
