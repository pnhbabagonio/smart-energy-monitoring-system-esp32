/**
 * dashboard.js - real-time sensor tile and room condition updates.
 * Listens to /readings/esp32_group4 via Firebase onValue.
 */

import { db, ref, onValue } from './firebase.js';
import { READINGS_PATH, latestReadingFromSnapshot } from './readings.js';

const THRESHOLDS = {
  temperature: { warn: 27, critical: 30 },
  humidity: { warn: 70, critical: 80 },
  light_level: { warn: 200, critical: 100 },
  sound_level: { warn: 500, critical: 700 },
};

const ONLINE_WINDOW_MS = 30_000;

const BADGE_LABELS = {
  temperature: {
    normal: 'Comfortable',
    warning: 'Warm',
    critical: 'Hot',
    unknown: 'Waiting',
  },
  humidity: {
    normal: 'Normal',
    warning: 'Humid',
    critical: 'Very humid',
    unknown: 'Waiting',
  },
  light_level: {
    normal: 'Bright',
    warning: 'Dim',
    critical: 'Dark',
    unknown: 'Waiting',
  },
  sound_level: {
    normal: 'Quiet',
    warning: 'Noisy',
    critical: 'Loud',
    unknown: 'Waiting',
  },
};

const statusDot = document.getElementById('status-dot');
const statusLabel = document.getElementById('status-label');
const lastUpdate = document.getElementById('last-update');

const valueEls = {
  temperature: document.getElementById('val-temperature'),
  humidity: document.getElementById('val-humidity'),
  light_level: document.getElementById('val-light'),
  sound_level: document.getElementById('val-sound'),
};

const badgeEls = {
  temperature: document.getElementById('badge-temperature'),
  humidity: document.getElementById('badge-humidity'),
  light_level: document.getElementById('badge-light'),
  sound_level: document.getElementById('badge-sound'),
};

const tileEls = {
  temperature: document.getElementById('tile-temperature'),
  humidity: document.getElementById('tile-humidity'),
  light_level: document.getElementById('tile-light'),
  sound_level: document.getElementById('tile-sound'),
};

const conditionEls = {
  temperature: {
    card: document.getElementById('condition-temperature'),
    state: document.getElementById('heat-state'),
    detail: document.getElementById('heat-detail'),
  },
  light_level: {
    card: document.getElementById('condition-light'),
    state: document.getElementById('light-condition-state'),
    detail: document.getElementById('light-condition-detail'),
  },
};

let lastDataTimestamp = 0;
let onlineCheckTimer = null;

function toNumber(value) {
  const numericValue = Number.parseFloat(value);
  return Number.isFinite(numericValue) ? numericValue : null;
}

function formatReading(key, value) {
  if (value === null) return '--';
  return value.toFixed(key === 'temperature' || key === 'humidity' ? 1 : 0);
}

function getBadgeLevel(key, value) {
  const thresholds = THRESHOLDS[key];
  if (!thresholds || value === null) return 'unknown';

  if (key === 'light_level') {
    if (value <= thresholds.critical) return 'critical';
    if (value <= thresholds.warn) return 'warning';
    return 'normal';
  }

  if (value >= thresholds.critical) return 'critical';
  if (value >= thresholds.warn) return 'warning';
  return 'normal';
}

function updateBadge(key, level) {
  const badge = badgeEls[key];
  const tile = tileEls[key];
  if (!badge || !tile) return;

  badge.className = `badge badge--${level}`;
  badge.textContent = BADGE_LABELS[key]?.[level] ?? level;
  tile.dataset.level = level;
}

function setOnlineStatus(online) {
  if (!statusDot || !statusLabel) return;
  statusDot.className = `status-dot status-dot--${online ? 'online' : 'offline'}`;
  statusLabel.textContent = online ? 'System Online' : 'Offline';
}

function updateCondition(key, condition) {
  const refs = conditionEls[key];
  if (!refs?.card || !refs?.state || !refs?.detail) return;

  refs.card.dataset.level = condition.level;
  refs.state.textContent = condition.state;
  refs.detail.textContent = condition.detail;
}

export function describeTemperatureCondition(rawValue) {
  const value = toNumber(rawValue);
  if (value === null) {
    return {
      level: 'unknown',
      state: 'Waiting for data',
      detail: 'No temperature reading yet.',
    };
  }

  if (value >= THRESHOLDS.temperature.critical) {
    return {
      level: 'critical',
      state: 'Room is hot',
      detail: `${value.toFixed(1)} C is above the hot threshold.`,
    };
  }

  if (value >= THRESHOLDS.temperature.warn) {
    return {
      level: 'warning',
      state: 'Room is warm',
      detail: `${value.toFixed(1)} C is getting close to hot.`,
    };
  }

  return {
    level: 'normal',
    state: 'Room is comfortable',
    detail: `${value.toFixed(1)} C is within the normal range.`,
  };
}

export function describeLightCondition(rawValue) {
  const value = toNumber(rawValue);
  if (value === null) {
    return {
      level: 'unknown',
      state: 'Waiting for data',
      detail: 'No light reading yet.',
    };
  }

  if (value <= THRESHOLDS.light_level.critical) {
    return {
      level: 'critical',
      state: 'Room is dark',
      detail: `${value.toFixed(0)} ADC is below the dark threshold.`,
    };
  }

  if (value <= THRESHOLDS.light_level.warn) {
    return {
      level: 'warning',
      state: 'Room is dim',
      detail: `${value.toFixed(0)} ADC means the room is getting darker.`,
    };
  }

  return {
    level: 'normal',
    state: 'Room is bright',
    detail: `${value.toFixed(0)} ADC is within the bright range.`,
  };
}

function showReadError(error) {
  console.error('[dashboard] Firebase read error:', error);
  setOnlineStatus(false);
  if (statusLabel) {
    statusLabel.textContent = error?.code === 'PERMISSION_DENIED'
      ? 'Database read denied'
      : 'Firebase error';
  }
  if (lastUpdate) lastUpdate.textContent = 'Read failed';
}

function checkOnline() {
  setOnlineStatus(Date.now() - lastDataTimestamp < ONLINE_WINDOW_MS);
}

export function applyReading(reading) {
  if (!reading) return;

  lastDataTimestamp = Date.now();
  setOnlineStatus(true);

  const sensorKeys = ['temperature', 'humidity', 'light_level', 'sound_level'];
  for (const key of sensorKeys) {
    const value = toNumber(reading[key]);
    const level = getBadgeLevel(key, value);

    if (valueEls[key]) valueEls[key].textContent = formatReading(key, value);
    updateBadge(key, level);
  }

  updateCondition('temperature', describeTemperatureCondition(reading.temperature));
  updateCondition('light_level', describeLightCondition(reading.light_level));

  if (lastUpdate && reading.timestamp) {
    const timestamp = new Date(reading.timestamp);
    lastUpdate.textContent = Number.isNaN(timestamp.getTime())
      ? reading.timestamp
      : timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }
}

export function initDashboard() {
  const deviceRef = ref(db, READINGS_PATH);

  onValue(deviceRef, (snapshot) => {
    applyReading(latestReadingFromSnapshot(snapshot));
  }, showReadError);

  if (onlineCheckTimer) clearInterval(onlineCheckTimer);
  onlineCheckTimer = setInterval(checkOnline, 5_000);
}
