import axios from 'axios';

export const ATTENDANCE_CONFIG_STORAGE_KEY = 'focalyt_attendance_config_ui_v1';

const WEEK_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const WEEK_LABELS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

let memoryItems = null;
let loadPromise = null;

const readLocalItems = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(ATTENDANCE_CONFIG_STORAGE_KEY));
    if (!saved) return [];
    if (Array.isArray(saved.items)) return saved.items;
    if (saved.projectIds || saved.batchIds || saved.attendanceMode) {
      return [{ config: saved, name: 'Saved configuration' }];
    }
    return [];
  } catch {
    return [];
  }
};

const writeLocalItems = (items) => {
  try {
    localStorage.setItem(ATTENDANCE_CONFIG_STORAGE_KEY, JSON.stringify({ items }));
  } catch {
    // ignore quota / private mode
  }
};

const normalizeItems = (rows) => (Array.isArray(rows) ? rows : []).map((item) => ({
  id: String(item.id || item._id || ''),
  name: item.name || 'Saved configuration',
  scope: item.scope || '',
  savedAt: item.savedAt || 0,
  config: item.config || item,
}));

export const getCachedAttendanceConfigItems = () => {
  if (Array.isArray(memoryItems)) return memoryItems;
  return readLocalItems();
};

export const setCachedAttendanceConfigItems = (items) => {
  memoryItems = normalizeItems(items);
  writeLocalItems(memoryItems);
  return memoryItems;
};

export const loadAttendanceConfigs = async (backendUrl, token) => {
  if (!backendUrl || !token) {
    memoryItems = readLocalItems();
    return memoryItems;
  }
  if (loadPromise) return loadPromise;

  loadPromise = axios.get(`${backendUrl}/college/attendance-configurations`, {
    headers: { 'x-auth': token },
  }).then(({ data }) => {
    if (!data?.status) throw new Error(data?.message || 'Unable to load attendance configurations.');
    return setCachedAttendanceConfigItems(data.data || []);
  }).catch((error) => {
    memoryItems = readLocalItems();
    if (!memoryItems.length) throw error;
    return memoryItems;
  }).finally(() => {
    loadPromise = null;
  });

  return loadPromise;
};

export const saveAttendanceConfigItem = async (backendUrl, token, payload) => {
  const { data } = await axios.post(`${backendUrl}/college/attendance-configurations`, payload, {
    headers: { 'x-auth': token },
  });
  if (!data?.status) throw new Error(data?.message || 'Unable to save attendance configuration.');
  const saved = data.data;
  const current = getCachedAttendanceConfigItems();
  const next = [
    saved,
    ...current.filter((item) => item.id !== saved.id && item.id !== payload.id),
  ];
  setCachedAttendanceConfigItems(next);
  return saved;
};

export const deleteAttendanceConfigItem = async (backendUrl, token, id) => {
  const { data } = await axios.delete(`${backendUrl}/college/attendance-configurations/${id}`, {
    headers: { 'x-auth': token },
  });
  if (!data?.status) throw new Error(data?.message || 'Unable to delete attendance configuration.');
  const next = getCachedAttendanceConfigItems().filter((item) => item.id !== id);
  setCachedAttendanceConfigItems(next);
  return true;
};

const slotsFromConfig = (config, batchId) => {
  if (config?.attendanceMode !== 'fixedSessions') {
    const fullDay = config?.fullDay || {};
    return [{
      name: fullDay.name || 'Full Day',
      startTime: fullDay.startTime || '',
      endTime: fullDay.endTime || '',
    }];
  }

  const group = config.periodsByBatch?.[batchId];
  const periods = Array.isArray(group?.periods) && group.periods.length
    ? group.periods
    : (Array.isArray(config.fixedSessions) ? config.fixedSessions : []);

  return periods
    .filter((period) => period && period.takeAttendance !== false && String(period.name || '').trim())
    .map((period) => ({
      name: String(period.name).trim(),
      startTime: period.startTime || '',
      endTime: period.endTime || '',
    }));
};

export const findAttendanceConfigForBatch = (batchId) => {
  const id = String(batchId || '');
  if (!id) return null;

  const match = getCachedAttendanceConfigItems().find((item) => {
    const ids = item?.config?.batchIds || item?.batchIds || [];
    return ids.map(String).includes(id);
  });
  if (!match?.config) return null;

  const config = match.config;
  const mode = config.attendanceMode === 'fixedSessions' ? 'fixedSessions' : 'fullDay';
  return {
    name: match.name || 'Batch',
    scope: match.scope || '',
    mode,
    modeLabel: mode === 'fixedSessions' ? 'Fixed Sessions' : 'Full Day',
    slots: slotsFromConfig(config, id),
    workingDays: config.workingDays || null,
  };
};

export const configWorkingDayMessage = (config, date) => {
  if (!config?.workingDays || !(date instanceof Date) || Number.isNaN(date.getTime())) return '';
  const index = date.getDay();
  if (config.workingDays[WEEK_KEYS[index]] === false) {
    return WEEK_LABELS[index] + ' is not a working day in this batch attendance configuration.';
  }
  return '';
};

export const rollupPeriodStatus = (periods = []) => {
  if (!periods.length) return 'Not Marked';
  if (periods.some((period) => period.status !== 'Present' && period.status !== 'Absent')) return 'Not Marked';
  if (periods.every((period) => period.status === 'Present')) return 'Present';
  return 'Absent';
};

export const applyBatchConfigToRows = (rows, config) => {
  if (!config || config.mode !== 'fixedSessions' || !config.slots?.length) {
    return rows.map((row) => ({ ...row, periods: [] }));
  }

  return rows.map((row) => {
    if (row.status === 'Dropout') {
      return { ...row, periods: [], status: 'Dropout' };
    }
    const previous = Array.isArray(row.periods) ? row.periods : [];
    const periods = config.slots.map((slot) => {
      const saved = previous.find((period) => period.name === slot.name);
      const status = saved?.status === 'Present' || saved?.status === 'Absent' ? saved.status : 'Not Marked';
      return { ...slot, status, remarks: status === 'Absent' ? (saved?.remarks || '') : '' };
    });
    const anyMarked = periods.some((period) => period.status === 'Present' || period.status === 'Absent');
    return {
      ...row,
      periods,
      status: anyMarked ? rollupPeriodStatus(periods) : (row.status || 'Not Marked'),
    };
  });
};
