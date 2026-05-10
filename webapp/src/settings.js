import { db, ref, onValue, set } from './firebase.js';
import { THRESHOLDS_PATH } from './readings.js';

export const DEFAULT_THRESHOLDS = {
  temperature_high_c: 33,
  temperature_low_c: 18,
  humidity_high_pct: 80,
  light_dark_adc: 700,
  light_hysteresis_adc: 30,
  sound_activity_adc: 100,
  sound_loud_adc: 700,
  silence_timeout_sec: 300,
};

const FIELD_IDS = Object.keys(DEFAULT_THRESHOLDS);
const form = document.getElementById('threshold-form');
const saveButton = document.getElementById('threshold-save');
const statusEl = document.getElementById('threshold-status');

function setStatus(message, state = 'idle') {
  if (!statusEl) return;
  statusEl.textContent = message;
  statusEl.dataset.state = state;
}

function numberOrDefault(value, fallback) {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function normalizeThresholds(raw = {}) {
  return {
    temperature_high_c: numberOrDefault(raw.temperature_high_c, DEFAULT_THRESHOLDS.temperature_high_c),
    temperature_low_c: numberOrDefault(raw.temperature_low_c, DEFAULT_THRESHOLDS.temperature_low_c),
    humidity_high_pct: numberOrDefault(raw.humidity_high_pct, DEFAULT_THRESHOLDS.humidity_high_pct),
    light_dark_adc: Math.round(numberOrDefault(raw.light_dark_adc, DEFAULT_THRESHOLDS.light_dark_adc)),
    light_hysteresis_adc: Math.round(numberOrDefault(raw.light_hysteresis_adc, DEFAULT_THRESHOLDS.light_hysteresis_adc)),
    sound_activity_adc: Math.round(numberOrDefault(raw.sound_activity_adc, DEFAULT_THRESHOLDS.sound_activity_adc)),
    sound_loud_adc: Math.round(numberOrDefault(raw.sound_loud_adc, DEFAULT_THRESHOLDS.sound_loud_adc)),
    silence_timeout_sec: Math.round(numberOrDefault(raw.silence_timeout_sec, DEFAULT_THRESHOLDS.silence_timeout_sec)),
  };
}

function populateForm(thresholds) {
  for (const key of FIELD_IDS) {
    const input = document.getElementById(key);
    if (input && document.activeElement !== input) {
      input.value = thresholds[key];
    }
  }
}

function readForm() {
  const values = {};
  for (const key of FIELD_IDS) {
    const input = document.getElementById(key);
    values[key] = input ? input.value : DEFAULT_THRESHOLDS[key];
  }
  return normalizeThresholds(values);
}

async function saveThresholds(event) {
  event.preventDefault();
  if (!form) return;

  const thresholds = readForm();
  if (thresholds.temperature_low_c >= thresholds.temperature_high_c) {
    setStatus('Low temperature must be below high temperature.', 'error');
    return;
  }

  if (saveButton) saveButton.disabled = true;
  setStatus('Saving...', 'saving');

  try {
    await set(ref(db, THRESHOLDS_PATH), thresholds);
    setStatus('Saved to Firebase.', 'success');
  } catch (error) {
    console.error('[settings] Save failed:', error);
    setStatus('Save failed. Check database rules.', 'error');
  } finally {
    if (saveButton) saveButton.disabled = false;
  }
}

export function initSettings() {
  if (!form) return;

  form.addEventListener('submit', saveThresholds);

  onValue(ref(db, THRESHOLDS_PATH), (snapshot) => {
    const thresholds = normalizeThresholds(snapshot.val() ?? DEFAULT_THRESHOLDS);
    populateForm(thresholds);
    if (!snapshot.exists()) {
      setStatus('Using default thresholds.', 'idle');
    } else if (statusEl?.dataset.state !== 'success') {
      setStatus('Loaded from Firebase.', 'idle');
    }
  }, (error) => {
    console.error('[settings] Firebase read error:', error);
    setStatus('Cannot load threshold settings.', 'error');
  });
}
