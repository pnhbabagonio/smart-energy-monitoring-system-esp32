/**
 * dashboard.js — Real-time sensor tile updates (FR-W01 to FR-W04)
 * Listens to /readings/esp32_group4 via Firebase onValue.
 * Updates 4 sensor tiles, actuator states, and system-online indicator.
 */

import { db, ref, onValue } from './firebase.js';
import { READINGS_PATH, isOn, latestReadingFromSnapshot } from './readings.js';

// ── Thresholds (match SRS Appendix 10.1 & main.cpp #defines) ──────────────
const THRESHOLDS = {
  temperature: { warn: 27,  critical: 30  },  // °C
  humidity:    { warn: 70,  critical: 80  },  // %
  light_level: { warn: 200, critical: 100 },  // ADC (lower = darker = warning)
  sound_level: { warn: 500, critical: 700 },  // ADC
};

const ONLINE_WINDOW_MS = 30_000; // 30 s

// DOM references
const statusDot   = document.getElementById('status-dot');
const statusLabel = document.getElementById('status-label');
const lastUpdate  = document.getElementById('last-update');
const fanState    = document.getElementById('fan-state');
const lightState  = document.getElementById('light-state');

// Sensor tile maps
const valueEls = {
  temperature: document.getElementById('val-temperature'),
  humidity:    document.getElementById('val-humidity'),
  light_level: document.getElementById('val-light'),
  sound_level: document.getElementById('val-sound'),
};
const badgeEls = {
  temperature: document.getElementById('badge-temperature'),
  humidity:    document.getElementById('badge-humidity'),
  light_level: document.getElementById('badge-light'),
  sound_level: document.getElementById('badge-sound'),
};
const tileEls = {
  temperature: document.getElementById('tile-temperature'),
  humidity:    document.getElementById('tile-humidity'),
  light_level: document.getElementById('tile-light'),
  sound_level: document.getElementById('tile-sound'),
};

let lastDataTimestamp = 0;
let onlineCheckTimer  = null;

/**
 * Determine badge level for a reading.
 * For light_level the threshold logic is inverted (lower = worse).
 */
function getBadgeLevel(key, value) {
  const t = THRESHOLDS[key];
  if (!t) return 'normal';

  if (key === 'light_level') {
    if (value <= t.critical) return 'critical';
    if (value <= t.warn)     return 'warning';
    return 'normal';
  }

  if (value >= t.critical) return 'critical';
  if (value >= t.warn)     return 'warning';
  return 'normal';
}

/** Apply badge class and text to a tile */
function updateBadge(key, level) {
  const el   = badgeEls[key];
  const tile = tileEls[key];
  if (!el || !tile) return;

  el.className = `badge badge--${level}`;
  el.textContent = level.charAt(0).toUpperCase() + level.slice(1);

  // Tile border accent
  tile.dataset.level = level;
}

/** Update the system-online dot + label */
function setOnlineStatus(online) {
  statusDot.className   = `status-dot status-dot--${online ? 'online' : 'offline'}`;
  statusLabel.textContent = online ? 'System Online' : 'Offline';
}

function showReadError(error) {
  console.error('[dashboard] Firebase read error:', error);
  setOnlineStatus(false);
  statusLabel.textContent = error?.code === 'PERMISSION_DENIED' ? 'Database read denied' : 'Firebase error';
  if (lastUpdate) lastUpdate.textContent = 'Read failed';
}

/** Check if the last received data is within 30 s */
function checkOnline() {
  setOnlineStatus(Date.now() - lastDataTimestamp < ONLINE_WINDOW_MS);
}

/** Process a single reading snapshot and update the UI */
export function applyReading(reading) {
  if (!reading) return;

  lastDataTimestamp = Date.now();
  setOnlineStatus(true);

  // Sensor tiles
  const sensorKeys = ['temperature', 'humidity', 'light_level', 'sound_level'];
  for (const key of sensorKeys) {
    const raw   = reading[key];
    const val   = parseFloat(raw);
    const level = getBadgeLevel(key, val);

    if (valueEls[key]) {
      valueEls[key].textContent = isNaN(val) ? '—' : val.toFixed(key === 'temperature' || key === 'humidity' ? 1 : 0);
    }
    updateBadge(key, level);
  }

  // Actuator status (FR-W04)
  const fanOn  = isOn(reading.fan_status);
  const litOn  = isOn(reading.light_status);

  fanState.textContent  = fanOn  ? 'ON'  : 'OFF';
  lightState.textContent = litOn ? 'ON'  : 'OFF';

  document.getElementById('actuator-fan').dataset.active   = fanOn  ? 'true' : 'false';
  document.getElementById('actuator-light').dataset.active = litOn  ? 'true' : 'false';

  // Last update timestamp
  if (reading.timestamp) {
    try {
      const d = new Date(reading.timestamp);
      lastUpdate.textContent = d.toLocaleTimeString();
    } catch {
      lastUpdate.textContent = reading.timestamp;
    }
  }
}

/** Start the real-time listener for the latest device reading */
export function initDashboard() {
  const deviceRef = ref(db, READINGS_PATH);

  onValue(deviceRef, (snapshot) => {
    const latest = latestReadingFromSnapshot(snapshot);

    applyReading(latest);
  }, showReadError);

  // Periodic online check
  if (onlineCheckTimer) clearInterval(onlineCheckTimer);
  onlineCheckTimer = setInterval(checkOnline, 5_000);
}
