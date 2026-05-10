export const DEVICE_ID = 'esp32_group4';
export const READINGS_PATH = `readings/${DEVICE_ID}`;
export const THRESHOLDS_PATH = `settings/${DEVICE_ID}/thresholds`;

const SENSOR_FIELDS = ['temperature', 'humidity', 'light_level', 'sound_level'];

export function isReadingRecord(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return value.timestamp !== undefined || SENSOR_FIELDS.some((field) => value[field] !== undefined);
}

function recordTime(record) {
  const time = Date.parse(record?.data?.timestamp ?? record?.timestamp ?? '');
  return Number.isFinite(time) ? time : Number.NEGATIVE_INFINITY;
}

export function compareReadingRecords(a, b) {
  const timeDiff = recordTime(a) - recordTime(b);
  if (timeDiff !== 0) return timeDiff;
  return String(a.key ?? '').localeCompare(String(b.key ?? ''));
}

export function snapshotToReadingRecords(snapshot) {
  if (!snapshot?.exists()) return [];

  const raw = snapshot.val();
  if (isReadingRecord(raw)) {
    return [{ key: snapshot.key, data: raw }];
  }

  const records = [];
  snapshot.forEach((childSnapshot) => {
    const data = childSnapshot.val();
    if (isReadingRecord(data)) {
      records.push({ key: childSnapshot.key, data });
    }
  });

  return records.sort(compareReadingRecords);
}

export function latestReadingFromSnapshot(snapshot) {
  const records = snapshotToReadingRecords(snapshot);
  return records.length > 0 ? records[records.length - 1].data : null;
}

export function isOn(value) {
  return value === true || value === 1 || value === 'true' || value === '1' || value === 'ON' || value === 'on';
}
