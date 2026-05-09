/**
 * alerts.js — Alert banners (FR-W08, FR-W09)
 * Listens to Firebase for records where alert != null/undefined.
 * Prepends a colored dismissible banner per alert.
 */

import { db, ref, onValue, query, orderByChild, limitToLast } from './firebase.js';
import { READINGS_PATH, snapshotToReadingRecords } from './readings.js';

const alertsList  = document.getElementById('alerts-list');
const alertsEmpty = document.getElementById('alerts-empty');

// Track which alert keys have already been displayed (dedup)
const shownAlerts = new Set();

/**
 * Parse the alert string (format: "Severity:Parameter:Value") into parts.
 * Falls back gracefully if the format differs.
 */
function parseAlert(alertStr) {
  if (!alertStr || alertStr === 'null') return null;
  const parts = alertStr.split(':');
  if (parts.length >= 3) {
    return { severity: parts[0], parameter: parts[1], value: parts.slice(2).join(':') };
  }
  return { severity: 'Warning', parameter: alertStr, value: '' };
}

/** Create a dismissible banner element */
function createBanner(key, parsed, timestamp) {
  const isCritical = parsed.severity.toLowerCase() === 'critical';

  const banner = document.createElement('div');
  banner.className = `alert-banner alert-banner--${isCritical ? 'critical' : 'warning'}`;
  banner.dataset.key = key;
  banner.setAttribute('role', 'alert');

  const ts = timestamp ? new Date(timestamp).toLocaleString() : new Date().toLocaleString();

  banner.innerHTML = `
    <div class="alert-banner__body">
      <span class="alert-banner__severity">${parsed.severity}</span>
      <span class="alert-banner__text">
        <strong>${parsed.parameter}</strong>: ${parsed.value}
      </span>
      <time class="alert-banner__time">${ts}</time>
    </div>
    <button class="alert-banner__dismiss" aria-label="Dismiss alert">✕</button>
  `;

  // FR-W09: X button dismisses the banner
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

/** Prepend a new alert banner (new alerts appear at top — FR-W08) */
function addAlert(key, alertStr, timestamp) {
  if (shownAlerts.has(key)) return; // no duplicates
  const parsed = parseAlert(alertStr);
  if (!parsed) return;

  shownAlerts.add(key);

  if (alertsEmpty) alertsEmpty.style.display = 'none';

  const banner = createBanner(key, parsed, timestamp);
  alertsList.insertBefore(banner, alertsList.firstChild);
}

/** Start listening to the last 100 records for alert fields */
export function initAlerts() {
  const q = query(
    ref(db, READINGS_PATH),
    orderByChild('timestamp'),
    limitToLast(100)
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
