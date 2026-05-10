/**
 * dashboard.js - real-time sensor tile and room condition updates.
 */

import { db, ref, onValue } from './firebase.js';
import { READINGS_PATH, THRESHOLDS_PATH, latestReadingFromSnapshot } from './readings.js';

const DEFAULT_THRESHOLDS = {
  temperature_high_c: 33,
  temperature_low_c: 18,
  humidity_high_pct: 80,
  light_dark_adc: 700,
  light_hysteresis_adc: 30,
  sound_activity_adc: 100,
  sound_loud_adc: 700,
  silence_timeout_sec: 300,
};

let thresholds = { ...DEFAULT_THRESHOLDS };

const ONLINE_WINDOW_MS = 30_000;

const BADGE_LABELS = {
  temperature: {
    normal: 'Comfortable',
    warning: 'Check',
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
    warning: 'Activity',
    critical: 'Loud',
    unknown: 'Waiting',
  },
};

const statusDot = document.getElementById('status-dot');
const statusLabel = document.getElementById('status-label');
const lastUpdate = document.getElementById('last-update');
const lastUpdateDetail = document.getElementById('last-update-detail');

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
  occupancy: {
    card: document.getElementById('condition-occupancy'),
    state: document.getElementById('occupancy-state'),
    detail: document.getElementById('occupancy-detail'),
  },
};

let lastDataTimestamp = 0;
let onlineCheckTimer = null;
let currentReading = null;

function toNumber(value) {
  const numericValue = Number.parseFloat(value);
  return Number.isFinite(numericValue) ? numericValue : null;
}

function normalizeThresholds(raw = {}) {
  const next = { ...thresholds };
  for (const key of Object.keys(DEFAULT_THRESHOLDS)) {
    const value = toNumber(raw[key]);
    next[key] = value === null ? DEFAULT_THRESHOLDS[key] : value;
  }
  next.light_dark_adc = Math.round(next.light_dark_adc);
  next.light_hysteresis_adc = Math.round(next.light_hysteresis_adc);
  next.sound_activity_adc = Math.round(next.sound_activity_adc);
  next.sound_loud_adc = Math.round(next.sound_loud_adc);
  next.silence_timeout_sec = Math.round(next.silence_timeout_sec);
  return next;
}

function formatReading(key, value) {
  if (value === null) return '--';
  return value.toFixed(key === 'temperature' || key === 'humidity' ? 1 : 0);
}

function readingTimestampMs(reading) {
  const timestamp = Date.parse(reading?.timestamp ?? '');
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function formatAge(ms) {
  if (!Number.isFinite(ms) || ms < 0) return 'just now';

  const seconds = Math.floor(ms / 1000);
  if (seconds < 5) return 'just now';
  if (seconds < 60) return `${seconds} sec ago`;

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;

  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

function getBadgeLevel(key, value) {
  if (value === null) return 'unknown';

  if (key === 'temperature') {
    if (value >= thresholds.temperature_high_c) return 'critical';
    if (value <= thresholds.temperature_low_c || value >= thresholds.temperature_high_c - 3) return 'warning';
    return 'normal';
  }

  if (key === 'humidity') {
    if (value >= thresholds.humidity_high_pct + 10) return 'critical';
    if (value >= thresholds.humidity_high_pct) return 'warning';
    return 'normal';
  }

  if (key === 'light_level') {
    if (value >= thresholds.light_dark_adc) return 'critical';
    if (value >= thresholds.light_dark_adc - 100) return 'warning';
    return 'normal';
  }

  if (key === 'sound_level') {
    if (value >= thresholds.sound_loud_adc) return 'critical';
    if (value >= thresholds.sound_activity_adc) return 'warning';
    return 'normal';
  }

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

function setOnlineStatus(state) {
  if (!statusDot || !statusLabel) return;
  statusDot.className = `status-dot status-dot--${state}`;

  const labels = {
    online: 'System Online',
    stale: 'Stale Data',
    offline: 'Offline',
    waiting: 'Waiting for data',
  };
  statusLabel.textContent = labels[state] ?? labels.offline;
}

function updateFreshnessStatus() {
  if (!currentReading || lastDataTimestamp <= 0) {
    setOnlineStatus('waiting');
    if (lastUpdate) lastUpdate.textContent = '--';
    if (lastUpdateDetail) lastUpdateDetail.textContent = 'No sensor reading has been received yet.';
    return;
  }

  const ageMs = Date.now() - lastDataTimestamp;
  const isFresh = ageMs < ONLINE_WINDOW_MS;
  setOnlineStatus(isFresh ? 'online' : 'stale');

  if (lastUpdateDetail) {
    lastUpdateDetail.textContent = `${isFresh ? 'Fresh' : 'Last ESP32 update was'} ${formatAge(ageMs)}.`;
  }
}

function resetLiveReadings() {
  const sensorKeys = ['temperature', 'humidity', 'light_level', 'sound_level'];
  for (const key of sensorKeys) {
    if (valueEls[key]) valueEls[key].textContent = '--';
    updateBadge(key, 'unknown');
  }

  updateCondition('temperature', describeTemperatureCondition(null));
  updateCondition('light_level', describeLightCondition(null));
  updateCondition('occupancy', describeOccupancyCondition({}));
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

  if (value >= thresholds.temperature_high_c) {
    return {
      level: 'critical',
      state: 'Room is hot',
      detail: `${value.toFixed(1)} C is at or above ${thresholds.temperature_high_c} C.`,
    };
  }

  if (value <= thresholds.temperature_low_c) {
    return {
      level: 'warning',
      state: 'Room is cold',
      detail: `${value.toFixed(1)} C is at or below ${thresholds.temperature_low_c} C.`,
    };
  }

  if (value >= thresholds.temperature_high_c - 3) {
    return {
      level: 'warning',
      state: 'Room is warm',
      detail: `${value.toFixed(1)} C is getting close to the hot threshold.`,
    };
  }

  return {
    level: 'normal',
    state: 'Room is comfortable',
    detail: `${value.toFixed(1)} C is within the configured range.`,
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

  if (value >= thresholds.light_dark_adc) {
    return {
      level: 'critical',
      state: 'Room is dark',
      detail: `${value.toFixed(0)} ADC is at or above ${thresholds.light_dark_adc} ADC.`,
    };
  }

  if (value >= thresholds.light_dark_adc - 100) {
    return {
      level: 'warning',
      state: 'Room is dim',
      detail: `${value.toFixed(0)} ADC is rising toward the dark threshold.`,
    };
  }

  return {
    level: 'normal',
    state: 'Room is bright',
    detail: `${value.toFixed(0)} ADC is below the dark threshold.`,
  };
}

export function describeOccupancyCondition(reading = {}) {
  const silenceSeconds = toNumber(reading.silence_duration_sec);
  const roomOccupied = reading.room_occupied === false || reading.occupancy_status === 'vacant'
    ? false
    : silenceSeconds === null || silenceSeconds < thresholds.silence_timeout_sec;

  if (!roomOccupied) {
    return {
      level: 'warning',
      state: 'Room may be vacant',
      detail: `No sound activity for ${Math.round(silenceSeconds ?? thresholds.silence_timeout_sec)} seconds.`,
    };
  }

  if (silenceSeconds === null) {
    return {
      level: 'unknown',
      state: 'Waiting for activity',
      detail: 'No occupancy timing data yet.',
    };
  }

  return {
    level: 'normal',
    state: 'Activity detected',
    detail: `Last sound activity was ${Math.round(silenceSeconds)} seconds ago.`,
  };
}

function showReadError(error) {
  console.error('[dashboard] Firebase read error:', error);
  setOnlineStatus('offline');
  if (statusLabel) {
    statusLabel.textContent = error?.code === 'PERMISSION_DENIED'
      ? 'Database read denied'
      : 'Firebase error';
  }
  if (lastUpdate) lastUpdate.textContent = 'Read failed';
}

function checkOnline() {
  updateFreshnessStatus();
}

function applyThresholdSnapshot(snapshot) {
  thresholds = normalizeThresholds(snapshot.val() ?? DEFAULT_THRESHOLDS);
  if (currentReading) applyReading(currentReading);
}

export function applyReading(reading) {
  if (!reading) {
    currentReading = null;
    lastDataTimestamp = 0;
    resetLiveReadings();
    updateFreshnessStatus();
    return;
  }

  currentReading = reading;
  lastDataTimestamp = readingTimestampMs(reading);
  updateFreshnessStatus();

  const sensorKeys = ['temperature', 'humidity', 'light_level', 'sound_level'];
  for (const key of sensorKeys) {
    const value = toNumber(reading[key]);
    const level = getBadgeLevel(key, value);

    if (valueEls[key]) valueEls[key].textContent = formatReading(key, value);
    updateBadge(key, level);
  }

  updateCondition('temperature', describeTemperatureCondition(reading.temperature));
  updateCondition('light_level', describeLightCondition(reading.light_level));
  updateCondition('occupancy', describeOccupancyCondition(reading));

  if (lastUpdate && reading.timestamp) {
    const timestamp = new Date(reading.timestamp);
    lastUpdate.textContent = Number.isNaN(timestamp.getTime())
      ? reading.timestamp
      : timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }
}

export function initDashboard() {
  onValue(ref(db, THRESHOLDS_PATH), applyThresholdSnapshot, (error) => {
    console.error('[dashboard] Threshold read error:', error);
  });

  onValue(ref(db, READINGS_PATH), (snapshot) => {
    applyReading(latestReadingFromSnapshot(snapshot));
  }, showReadError);

  if (onlineCheckTimer) clearInterval(onlineCheckTimer);
  onlineCheckTimer = setInterval(checkOnline, 5_000);
}
