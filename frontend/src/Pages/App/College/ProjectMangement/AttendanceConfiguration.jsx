import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import {
  deleteAttendanceConfigItem,
  getCachedAttendanceConfigItems,
  loadAttendanceConfigs,
  saveAttendanceConfigItem,
} from './attendanceConfigStore';
import './AttendanceConfiguration.css';
const MAX_SESSIONS = 24 * 60 - 1;
const WEEK_DAYS = [
  ['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'],
  ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun'],
];
const ENTITIES = [
  { key: 'projectIds', label: 'Project' },
  { key: 'centreIds', label: 'Centre' },
  { key: 'courseIds', label: 'Course' },
  { key: 'batchIds', label: 'Batch' },
];
const MODES = [
  ['fullDay', 'Full Day', 'fa-sun'],
  ['fixedSessions', 'Fixed Sessions', 'fa-layer-group'],
];
const CALCULATIONS = {
  fullDay: [['daily', 'Daily attendance']],
  fixedSessions: [
    ['allSessions', 'Present in all sessions'],
    ['atLeastOne', 'Present in at least one session'],
    ['minPercentage', 'Minimum attendance percentage'],
    ['proportional', 'Proportional attendance'],
    ['trainingHours', 'Training hours based'],
  ],
};
// Attendance rule checks are commented out for now.
// const RULES = [
//   { key: 'excludeHolidays', label: 'Exclude holidays' },
//   { key: 'allowBackdated', label: 'Allow backdated attendance', field: 'maxBackdatedDays', fieldLabel: 'Maximum backdated days', min: 1, unit: 'days' },
//   { key: 'allowCorrection', label: 'Allow attendance correction' },
//   { key: 'allowLate', label: 'Allow late attendance', field: 'lateGraceMinutes', fieldLabel: 'Grace period (minutes)', min: 0, max: MAX_SESSIONS, unit: 'min' },
//   { key: 'allowHalfDay', label: 'Allow half-day attendance' },
//   { key: 'allowExtraSessions', label: 'Allow extra sessions' },
//   { key: 'requireApproval', label: 'Require attendance approval' },
//   { key: 'lockAfterSubmission', label: 'Lock after submission' },
// ];

const MOCK_ENTITIES = {
  list_all_projects: [
    { _id: 'sample-project-1', name: 'Skills Development' },
    { _id: 'sample-project-2', name: 'Workforce Training' },
  ],
  'list-centers': [
    { _id: 'sample-centre-1', name: 'Chandigarh Centre', projectId: 'sample-project-1' },
    { _id: 'sample-centre-2', name: 'Mohali Centre', projectId: 'sample-project-1' },
    { _id: 'sample-centre-3', name: 'Ludhiana Centre', projectId: 'sample-project-2' },
  ],
  all_coursescopy_centerwise: [
    { _id: 'sample-course-1', name: 'Digital Skills', projectId: 'sample-project-1', centerId: 'sample-centre-1' },
    { _id: 'sample-course-2', name: 'Office Administration', projectId: 'sample-project-1', centerId: 'sample-centre-2' },
    { _id: 'sample-course-3', name: 'Retail Operations', projectId: 'sample-project-2', centerId: 'sample-centre-3' },
  ],
  get_batches: [
    { _id: 'sample-batch-1', name: 'Digital Skills A', courseId: 'sample-course-1', centerId: 'sample-centre-1' },
    { _id: 'sample-batch-2', name: 'Digital Skills B', courseId: 'sample-course-1', centerId: 'sample-centre-1' },
    { _id: 'sample-batch-3', name: 'Office Administration A', courseId: 'sample-course-2', centerId: 'sample-centre-2' },
    { _id: 'sample-batch-4', name: 'Retail Operations A', courseId: 'sample-course-3', centerId: 'sample-centre-3' },
  ],
};

const EMPTY = [];
const PROJECT_REQUEST = [{}];

const todayIso = () => {
  const date = new Date();
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return localDate.toISOString().slice(0, 10);
};

const defaultConfig = () => ({
  projectIds: [],
  centreIds: [],
  courseIds: [],
  batchIds: [],
  attendanceMode: 'fullDay',
  calculation: 'daily',
  fixedCalculation: 'allSessions',
  minPercentage: 75,
  fullDay: { name: 'Full Day', startTime: '09:00', endTime: '17:00' },
  sessionCount: 2,
  fixedSessions: [
    { name: 'Morning', startTime: '09:00', endTime: '12:00' },
    { name: 'Afternoon', startTime: '13:00', endTime: '16:00' },
  ],
  workingDays: { mon: true, tue: true, wed: true, thu: true, fri: true, sat: false, sun: false },
  excludeHolidays: true,
  allowBackdated: true,
  maxBackdatedDays: 7,
  allowCorrection: true,
  allowLate: true,
  lateGraceMinutes: 15,
  allowHalfDay: false,
  allowExtraSessions: false,
  requireApproval: false,
  lockAfterSubmission: true,
  effectiveFrom: todayIso(),
  periodsByBatch: {},
  attendancePeriods: {},
});

const normalizeConfig = (saved) => {
  const defaults = defaultConfig();
  if (!saved || typeof saved !== 'object') return defaults;

  const next = { ...defaults };
  Object.keys(defaults).forEach((key) => {
    if (saved[key] != null) next[key] = saved[key];
  });
  ENTITIES.forEach(({ key }) => {
    const savedIds = saved[key] || [saved[key.slice(0, -1)]];
    next[key] = Array.isArray(savedIds) ? [...new Set(savedIds.filter(Boolean).map(String))] : [];
  });
  next.workingDays = { ...defaults.workingDays, ...saved.workingDays };
  next.attendanceMode = saved.attendanceMode === 'fixedSessions' ? 'fixedSessions' : 'fullDay';
  const legacySessions = Array.isArray(saved.sessions) ? saved.sessions : [];
  if (saved.attendanceMode === 'fullDay' && !saved.fullDay && legacySessions[0]) {
    next.fullDay = { ...defaults.fullDay, ...legacySessions[0] };
  }
  if (next.attendanceMode === 'fixedSessions' && !saved.fixedSessions && legacySessions.length
    && !legacySessions.some((session) => /^day\s*\d+/i.test(session.name?.trim()))) {
    next.fixedSessions = legacySessions.slice(0, MAX_SESSIONS);
    next.sessionCount = next.fixedSessions.length;
  }
  const fixedCalculation = saved.fixedCalculation || saved.calculation;
  next.fixedCalculation = CALCULATIONS.fixedSessions.some(([id]) => id === fixedCalculation)
    ? fixedCalculation : defaults.fixedCalculation;
  next.calculation = next.attendanceMode === 'fullDay' ? 'daily' : next.fixedCalculation;
  return next;
};

const configIdFor = (config) => (
  [...(config?.batchIds || [])].map(String).filter(Boolean).sort().join(',') || 'unscoped'
);

const mapSavedItems = (rows) => (Array.isArray(rows) ? rows : []).map((item) => {
  const config = normalizeConfig(item.config || item);
  return {
    id: String(item.id || configIdFor(config)),
    name: item.name || 'Saved configuration',
    scope: item.scope || '',
    savedAt: item.savedAt || 0,
    config,
  };
});

const timeToMinutes = (value) => {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
};

const minutesToClock = (minutes) => {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return String(hours).padStart(2, '0') + ':' + String(mins).padStart(2, '0');
};

const PERIOD_MINUTES = [30, 45, 60, 90, 120];

const periodsFromTemplate = (template) => {
  if (!template) return [];
  const start = timeToMinutes(template.startTime);
  if (start == null) return [];
  if (template.mode === 'full') {
    const end = timeToMinutes(template.endTime);
    if (end == null || end <= start) return [];
    return [{ name: 'Full Day', startTime: template.startTime, endTime: template.endTime }];
  }
  const count = Number(template.periodCount);
  const duration = Number(template.periodMinutes);
  if (!Number.isInteger(count) || count < 1 || count > 12 || !PERIOD_MINUTES.includes(duration)) return [];

  const lunchStart = timeToMinutes(template.lunchStart);
  const lunchEnd = timeToMinutes(template.lunchEnd);
  const hasLunch = lunchStart != null && lunchEnd != null && lunchEnd > lunchStart;
  const periods = [];
  let cursor = start;
  let lunchPlaced = !hasLunch;

  for (let index = 1; index <= count; index += 1) {
    if (!lunchPlaced && lunchStart < cursor + duration) {
      if (lunchStart !== cursor) break;
      cursor = lunchEnd;
      lunchPlaced = true;
    }
    const end = cursor + duration;
    if (end >= 24 * 60) break;
    periods.push({
      name: 'Period ' + index,
      startTime: minutesToClock(cursor),
      endTime: minutesToClock(end),
    });
    cursor = end;
  }
  return periods;
};

const pickTemplateForBatch = (rows, batchId) => {
  const list = Array.isArray(rows) ? rows : [];
  const specific = list.filter((row) => String(row.batch || '') === String(batchId));
  const pool = specific.length ? specific : list.filter((row) => !row.batch);
  return pool.find((row) => row.isDefault) || pool[0] || null;
};

const getSessionError = (sessions, fixed, requireComplete) => {
  const usedNames = new Set();
  const intervals = [];

  for (const [index, session] of sessions.entries()) {
    const label = fixed ? 'Session ' + (index + 1) : 'Full Day';
    const name = session.name.trim();
    if (fixed && requireComplete && !name) return label + ' needs a name.';
    if (fixed && name) {
      const key = name.toLowerCase();
      if (usedNames.has(key)) return 'Session names must be unique. "' + name + '" appears more than once.';
      usedNames.add(key);
    }

    const start = timeToMinutes(session.startTime);
    const end = timeToMinutes(session.endTime);
    if (start === null || end === null) {
      if (requireComplete) return label + ' needs a valid start and end time.';
      continue;
    }
    if (end <= start) return label + ' must end after its start time.';
    intervals.push({ label: name || label, start, end });
  }

  intervals.sort((first, second) => first.start - second.start);
  const overlap = intervals.findIndex((interval, index) => (
    index > 0 && interval.start < intervals[index - 1].end
  ));
  return overlap < 0 ? '' : intervals[overlap - 1].label + ' overlaps with ' + intervals[overlap].label + '.';
};

const tokenFromSession = () => {
  try {
    return JSON.parse(sessionStorage.getItem('user'))?.token;
  } catch {
    return undefined;
  }
};

const useEntityLookup = (endpoint, requests, backendUrl, token) => {
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const requestKey = JSON.stringify([backendUrl, token, requests, attempt]);
  const current = result?.key === requestKey ? result : null;

  useEffect(() => {
    const [, , paramsList] = JSON.parse(requestKey);
    if (!paramsList.length) return;

    const controller = new AbortController();
    const fetchRows = async () => {
      try {
        const groups = await Promise.all(paramsList.map(async (params) => {
          let rows;
          if (backendUrl && token) {
            const response = await axios.get(backendUrl + '/college/' + endpoint, {
              headers: { 'x-auth': token },
              params,
              signal: controller.signal,
            });
            rows = response.data?.data;
            if (response.data?.success === false || !Array.isArray(rows)) throw new Error('Lookup failed');
          } else {
            rows = MOCK_ENTITIES[endpoint].filter((row) => (
              Object.entries(params).every(([key, value]) => row[key] === value)
            ));
          }
          return rows.filter((row) => row?._id).map((row) => ({ ...row, _id: String(row._id), params }));
        }));
        if (!controller.signal.aborted) setResult({ key: requestKey, rows: groups.flat() });
      } catch {
        if (!controller.signal.aborted) {
          controller.abort();
          setResult({ key: requestKey, error: true });
        }
      }
    };
    fetchRows();
    return () => controller.abort();
  }, [backendUrl, endpoint, requestKey, token]);

  const rows = current?.rows || EMPTY;
  const loading = requests.length > 0 && !current;
  const error = Boolean(current?.error);
  return useMemo(() => ({
    rows,
    options: [...new Map(rows.map((row) => [row._id, row])).values()],
    loading,
    error,
    retry: () => setAttempt((value) => value + 1),
  }), [rows, loading, error]);
};

const EntitySelect = ({ label, options, ids, onChange, disabled, loading, error, retry, placeholder }) => {
  const id = useId();
  const trigger = useRef(null);
  const search = useRef(null);
  const container = useRef(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const expanded = open && !disabled && !loading && !error;
  const optionIds = options.map((option) => option._id);
  const allSelected = optionIds.length > 0 && optionIds.every((optionId) => ids.includes(optionId));
  const visible = options.filter((option) => (option.name || '').toLowerCase().includes(query.trim().toLowerCase()));

  const close = () => {
    setOpen(false);
    setQuery('');
  };

  useEffect(() => {
    if (!expanded) return;
    search.current?.focus();
    const closeOutside = (event) => {
      if (!container.current?.contains(event.target)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [expanded]);

  return (
    <div
      className="ac-picker"
      ref={container}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) close();
      }}
      onKeyDown={(event) => {
        if (expanded && event.key === 'Escape') {
          event.stopPropagation();
          close();
          trigger.current?.focus();
        }
      }}
    >
      <span className="ac-label" id={id + '-label'}>{label}</span>
      <button
        type="button"
        ref={trigger}
        className="ac-picker__trigger"
        id={id + '-trigger'}
        aria-labelledby={id + '-label ' + id + '-trigger'}
        aria-expanded={expanded}
        aria-controls={expanded ? id + '-panel' : undefined}
        disabled={disabled || loading || error}
        onClick={() => open ? close() : setOpen(true)}
      >
        {loading ? 'Loading…' : error ? 'Unavailable' : ids.length ? ids.length + ' selected' : placeholder}
      </button>
      {error && <button type="button" className="ac-text-button" onClick={retry}>Retry loading {label.toLowerCase()} options</button>}
      {expanded && (
        <div className="ac-picker__panel" id={id + '-panel'} role="group" aria-labelledby={id + '-label'}>
          <input
            type="search"
            className="form-control"
            ref={search}
            aria-label={'Search ' + label.toLowerCase() + ' options'}
            placeholder="Search options"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.preventDefault();
            }}
          />
          <div className="ac-picker__actions">
            <button
              type="button"
              className="ac-text-button"
              aria-disabled={!optionIds.length || allSelected}
              onClick={() => optionIds.length && !allSelected && onChange(optionIds)}
            >
              Select All
            </button>
            <button type="button" className="ac-text-button" aria-disabled={!ids.length} onClick={() => ids.length && onChange([])}>
              Clear All
            </button>
          </div>
          <div className="ac-picker__options">
            {visible.map((option) => (
              <label key={option._id}>
                <input
                  type="checkbox"
                  checked={ids.includes(option._id)}
                  onChange={(event) => onChange(event.target.checked
                    ? [...ids, option._id] : ids.filter((selectedId) => selectedId !== option._id))}
                />
                <span>{option.name || 'Untitled ' + label.toLowerCase()}</span>
              </label>
            ))}
            {!visible.length && <p>{options.length ? 'No matching options.' : 'No options available.'}</p>}
          </div>
        </div>
      )}
    </div>
  );
};

const Field = ({ label, ...inputProps }) => (
  <label className="ac-field">
    <span>{label}</span>
    <input className="form-control" {...inputProps} />
  </label>
);

// const ToggleSwitch = ({ checked, onChange, label }) => (
//   <label className="ac-toggle">
//     <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
//     <span className="ac-toggle__track" aria-hidden="true" />
//     <span className="ac-toggle__label">{label}</span>
//   </label>
// );

const Card = ({ title, children, className = '' }) => (
  <section className={'ac-card ' + className}>
    <h5 className="ac-card__title">{title}</h5>
    {children}
  </section>
);

const SessionFields = ({ session, fixed, onChange }) => (
  <div className={'ac-session-fields' + (fixed ? ' ac-session-fields--fixed' : '')}>
    {fixed && (
      <Field label="Session Name" value={session.name} onChange={(event) => onChange('name', event.target.value)} />
    )}
    <Field label="Start Time" type="time" value={session.startTime} onChange={(event) => onChange('startTime', event.target.value)} />
    <Field label="End Time" type="time" value={session.endTime} onChange={(event) => onChange('endTime', event.target.value)} />
  </div>
);

const AttendanceConfiguration = () => {
  const backendUrl = process.env.REACT_APP_MIPIE_BACKEND_URL;
  const [token] = useState(tokenFromSession);
  const [savedItems, setSavedItems] = useState(() => mapSavedItems(getCachedAttendanceConfigItems()));
  const [listLoading, setListLoading] = useState(Boolean(backendUrl && token));
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState('');
  const [config, setConfig] = useState(defaultConfig);
  const [savedConfig, setSavedConfig] = useState(defaultConfig);
  const [feedback, setFeedback] = useState(null);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    if (!backendUrl || !token) {
      setSavedItems(mapSavedItems(getCachedAttendanceConfigItems()));
      setListLoading(false);
      return undefined;
    }
    let active = true;
    setListLoading(true);
    loadAttendanceConfigs(backendUrl, token)
      .then((items) => {
        if (!active) return;
        setSavedItems(mapSavedItems(items));
      })
      .catch((error) => {
        if (!active) return;
        setFeedback({
          message: error?.response?.data?.message || error?.message || 'Could not load saved configurations from the server.',
          error: true,
        });
        setSavedItems(mapSavedItems(getCachedAttendanceConfigItems()));
      })
      .finally(() => {
        if (active) setListLoading(false);
      });
    return () => { active = false; };
  }, [backendUrl, token]);

  const projects = useEntityLookup('list_all_projects', PROJECT_REQUEST, backendUrl, token);
  const projectRequests = projects.options
    .filter(({ _id }) => config.projectIds.includes(_id))
    .map(({ _id }) => ({ projectId: _id }));
  const centres = useEntityLookup('list-centers', projectRequests, backendUrl, token);
  const centreRequests = centres.rows
    .filter(({ _id }) => config.centreIds.includes(_id))
    .map(({ _id, params }) => ({ projectId: params.projectId, centerId: _id }));
  const courses = useEntityLookup('all_coursescopy_centerwise', centreRequests, backendUrl, token);
  const courseRequests = courses.options
    .filter(({ _id }) => config.courseIds.includes(_id))
    .map(({ _id, params }) => ({ centerId: params.centerId, courseId: _id }));
  const batches = useEntityLookup('get_batches', courseRequests, backendUrl, token);
  const lookups = useMemo(() => [projects, centres, courses, batches], [projects, centres, courses, batches]);

  // Only reconcile selections against a completed lookup for the current parents.
  useEffect(() => {
    setConfig((previous) => {
      let next = previous;
      for (const [index, { key }] of ENTITIES.entries()) {
        const { options, loading, error } = lookups[index];
        if (loading || error) break;
        const valid = new Set(options.map(({ _id }) => _id));
        const ids = previous[key].filter((id) => valid.has(id));
        if (ids.length !== previous[key].length) next = { ...next, [key]: ids };
      }
      return next;
    });
  }, [lookups]);

  const fixed = config.attendanceMode === 'fixedSessions';
  const selectedBatches = useMemo(() => (
    batches.options
      .filter((row) => config.batchIds.includes(row._id))
      .map((row) => ({
        id: row._id,
        name: row.name || 'Untitled batch',
        courseId: String(row.courseId || row.params?.courseId || ''),
        centerId: String(row.centerId || row.params?.centerId || ''),
      }))
  ), [batches.options, config.batchIds]);
  const batchKey = selectedBatches.map((batch) => batch.id + ':' + batch.courseId + ':' + batch.centerId).join('|');
  const [periodState, setPeriodState] = useState({ key: '', status: 'idle', byBatch: {}, message: '' });

  useEffect(() => {
    if (!fixed || !selectedBatches.length) return undefined;
    if (!backendUrl || !token) {
      setPeriodState({
        key: batchKey,
        status: 'error',
        byBatch: {},
        message: 'Sign in to load timetable periods for the selected batch.',
      });
      return undefined;
    }

    const controller = new AbortController();
    const requestedKey = batchKey;
    const requestedBatches = selectedBatches;
    setPeriodState({ key: requestedKey, status: 'loading', byBatch: {}, message: '' });

    const loadPeriods = async () => {
      try {
        const entries = await Promise.all(requestedBatches.map(async (batch) => {
          const params = new URLSearchParams();
          params.set('batchId', batch.id);
          if (batch.courseId) params.set('courseId', batch.courseId);
          if (batch.centerId) params.set('centerId', batch.centerId);
          const response = await axios.get(backendUrl + '/college/timetable/templates?' + params.toString(), {
            headers: { 'x-auth': token },
            signal: controller.signal,
          });
          const rows = response.data?.data;
          if (!response.data?.status || !Array.isArray(rows)) {
            throw new Error(response.data?.message || 'Could not load timetable periods');
          }
          const template = pickTemplateForBatch(rows, batch.id);
          return [batch.id, {
            batchId: batch.id,
            batchName: batch.name,
            templateName: template?.name || '',
            periods: periodsFromTemplate(template),
          }];
        }));
        if (!controller.signal.aborted) {
          setPeriodState({
            key: requestedKey,
            status: 'ready',
            byBatch: Object.fromEntries(entries),
            message: '',
          });
        }
      } catch (error) {
        if (controller.signal.aborted || error?.code === 'ERR_CANCELED') return;
        setPeriodState({
          key: requestedKey,
          status: 'error',
          byBatch: {},
          message: error?.response?.data?.message || error?.message || 'Could not load timetable periods',
        });
      }
    };

    loadPeriods();
    return () => controller.abort();
  }, [fixed, batchKey, backendUrl, token, selectedBatches]);

  const periodsReady = fixed && periodState.key === batchKey && periodState.status === 'ready';
  const periodGroups = periodsReady
    ? selectedBatches.map((batch) => periodState.byBatch[batch.id]).filter(Boolean)
    : [];
  const sessions = fixed ? [] : [config.fullDay];
  const sessionError = fixed ? '' : getSessionError(sessions, false, submitted);
  // Attendance calculation options are commented out for now.
  // const calculationOptions = CALCULATIONS[config.attendanceMode];
  // const calculationLabel = calculationOptions.find(([id]) => id === config.calculation)?.[1];
  // const showPercentage = config.calculation === 'minPercentage';
  const workingDays = WEEK_DAYS.filter(([key]) => config.workingDays[key]).map(([, label]) => label);
  const anyLoading = lookups.some(({ loading }) => loading);
  const anyError = lookups.some(({ error }) => error);

  const edit = (patch) => {
    setFeedback(null);
    setConfig((previous) => ({ ...previous, ...(typeof patch === 'function' ? patch(previous) : patch) }));
  };

  const changeSession = (index, field, value) => {
    edit((previous) => fixed
      ? { fixedSessions: previous.fixedSessions.map((session, i) => i === index ? { ...session, [field]: value } : session) }
      : { fullDay: { ...previous.fullDay, [field]: value } });
  };

  const periodTakesAttendance = (batchId, periodName) => {
    const saved = config.attendancePeriods?.[batchId];
    if (!saved || saved[periodName] == null) return true;
    return Boolean(saved[periodName]);
  };

  const toggleAttendancePeriod = (batchId, periodName, checked) => {
    edit((previous) => ({
      attendancePeriods: {
        ...(previous.attendancePeriods || {}),
        [batchId]: {
          ...(previous.attendancePeriods?.[batchId] || {}),
          [periodName]: checked,
        },
      },
    }));
  };

  const periodsWithAttendance = (group) => (
    (group?.periods || []).map((period) => ({
      ...period,
      takeAttendance: periodTakesAttendance(group.batchId, period.name),
    }))
  );

  const validate = () => {
    if (anyLoading) return 'Wait for the configuration options to finish loading.';
    if (anyError) return 'Retry the unavailable configuration options before saving.';
    for (const [index, { key, label }] of ENTITIES.entries()) {
      const options = lookups[index].options;
      if (!config[key].length) {
        return 'Select at least one ' + label.toLowerCase() + '.';
      }
      if (config[key].some((id) => !options.some(({ _id }) => _id === id))) {
        return 'Review the selected ' + label.toLowerCase() + ' options.';
      }
    }
    if (fixed) {
      if (!periodsReady) {
        return periodState.key === batchKey && periodState.status === 'error'
          ? (periodState.message || 'Could not load timetable periods.')
          : 'Wait for the batch periods to finish loading.';
      }
      const missing = periodGroups.find((group) => !group.periods.length);
      if (missing) return missing.batchName + ' has no timetable periods. Set them on the Session Timetable.';
    } else {
      const scheduleError = sessionError || getSessionError(sessions, false, true);
      if (scheduleError) return scheduleError;
    }
    // if (showPercentage && (config.minPercentage === '' || !(Number(config.minPercentage) >= 1 && Number(config.minPercentage) <= 100))) {
    //   return 'Enter a minimum attendance percentage between 1 and 100.';
    // }
    if (!workingDays.length) return 'Select at least one working day.';
    // for (const { key, field, fieldLabel, min, max } of RULES) {
    //   if (field && config[key] && !validInteger(config[field], min, max)) {
    //     return fieldLabel + ' must be a whole number' + (max ? ' between ' + min + ' and ' + max : ' of at least ' + min) + '.';
    //   }
    // }
    // if (!/^\d{4}-\d{2}-\d{2}$/.test(config.effectiveFrom)) return 'Choose a valid Effective From date.';
    return '';
  };

  const handleSave = async (event) => {
    event.preventDefault();
    setSubmitted(true);
    const error = validate();
    if (error) {
      setFeedback({ message: error, error: true });
      return;
    }
    if (!backendUrl || !token) {
      setFeedback({ message: 'Sign in to save attendance configuration to the database.', error: true });
      return;
    }
    setSaving(true);
    try {
      const periodsByBatch = Object.fromEntries(
        periodGroups.map((group) => [group.batchId, { ...group, periods: periodsWithAttendance(group) }])
      );
      const configToSave = fixed
        ? {
          ...config,
          periodsByBatch,
          ...(periodGroups.length === 1 ? {
            sessionCount: periodGroups[0].periods.length,
            fixedSessions: periodsWithAttendance(periodGroups[0]),
          } : {}),
        }
        : config;
      const namesFor = (index, key) => lookups[index].options
        .filter(({ _id }) => config[key].includes(_id))
        .map(({ name }) => name)
        .filter(Boolean);
      const batchNames = namesFor(3, 'batchIds');
      const payload = {
        id: editingId || undefined,
        name: batchNames.join(', ') || 'Batch',
        scope: [namesFor(0, 'projectIds'), namesFor(1, 'centreIds'), namesFor(2, 'courseIds')]
          .map((names) => names.join(', '))
          .filter(Boolean)
          .join(' · '),
        config: normalizeConfig(JSON.parse(JSON.stringify(configToSave))),
      };
      await saveAttendanceConfigItem(backendUrl, token, payload);
      const items = mapSavedItems(await loadAttendanceConfigs(backendUrl, token));
      const fresh = defaultConfig();
      setSavedItems(items);
      setConfig(fresh);
      setSavedConfig(fresh);
      setEditingId('');
      setSubmitted(false);
      setFeedback({ message: payload.name + ' configuration saved to the database. The form is clear for the next batch.' });
    } catch (saveError) {
      setFeedback({
        message: saveError?.response?.data?.message || saveError?.message || 'Could not save the configuration.',
        error: true,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item) => {
    if (!item?.id || !backendUrl || !token) return;
    if (!window.confirm(`Delete configuration for ${item.name}?`)) return;
    try {
      await deleteAttendanceConfigItem(backendUrl, token, item.id);
      setSavedItems(mapSavedItems(getCachedAttendanceConfigItems()));
      if (editingId === item.id) startNew();
      setFeedback({ message: `${item.name} configuration deleted.` });
    } catch (deleteError) {
      setFeedback({
        message: deleteError?.response?.data?.message || deleteError?.message || 'Could not delete the configuration.',
        error: true,
      });
    }
  };

  const openSaved = (item) => {
    const next = normalizeConfig(JSON.parse(JSON.stringify(item.config)));
    setConfig(next);
    setSavedConfig(next);
    setEditingId(item.id);
    setSubmitted(false);
    setFeedback(null);
  };

  const startNew = () => {
    const fresh = defaultConfig();
    setConfig(fresh);
    setSavedConfig(fresh);
    setEditingId('');
    setSubmitted(false);
    setFeedback(null);
  };

  const handleReset = () => {
    const scope = Object.fromEntries(ENTITIES.map(({ key }) => [key, config[key]]));
    setConfig({ ...defaultConfig(), ...scope });
    setSubmitted(false);
    setFeedback({ message: 'Default settings restored.' });
  };

  const handleCancel = () => {
    setConfig(savedConfig);
    setSubmitted(false);
    setFeedback({ message: 'Unsaved changes discarded.' });
  };

  return (
    <div className="container-fluid py-3 ac-page">
      <div className="ac-workspace">
      <aside className="ac-saved" aria-label="Saved batch configurations">
        <h5 className="ac-card__title">Saved</h5>
        <p className="ac-hint">One entry per batch.</p>
        <button type="button" className="btn ac-btn-primary ac-saved__new" onClick={startNew}>New configuration</button>
        <div className="ac-saved__list">
          {listLoading && <p className="ac-hint ac-saved__empty">Loading saved configurations…</p>}
          {!listLoading && savedItems.map((item) => (
            <div key={item.id} className={'ac-saved__row' + (item.id === editingId ? ' is-active' : '')}>
              <button
                type="button"
                className={'ac-saved__item' + (item.id === editingId ? ' is-active' : '')}
                onClick={() => openSaved(item)}
              >
                <strong>{item.name}</strong>
                {item.scope ? <small>{item.scope}</small> : null}
              </button>
              <button
                type="button"
                className="ac-saved__delete"
                aria-label={`Delete ${item.name}`}
                onClick={() => handleDelete(item)}
              >
                Delete
              </button>
            </div>
          ))}
          {!listLoading && !savedItems.length && <p className="ac-hint ac-saved__empty">No configuration yet.</p>}
        </div>
      </aside>
      <form className="ac-shell" onSubmit={handleSave} noValidate>
        <h4 className="ac-title">{editingId ? 'Edit attendance configuration' : 'Attendance Configuration'}</h4>

        <div className="ac-layout">
          <div className="ac-main">
            <Card title="Configuration Details">
              {(!backendUrl || !token) && <p className="ac-hint">Configuration options are using sample data.</p>}
              <div className="ac-entity-grid">
                {ENTITIES.map(({ key, label }, index) => {
                  const parent = ENTITIES[index - 1];
                  const disabled = Boolean(parent && !lookups[index - 1].options.some(({ _id }) => config[parent.key].includes(_id)));
                  return (
                    <EntitySelect
                      key={key}
                      label={label}
                      ids={config[key]}
                      options={lookups[index].options}
                      loading={lookups[index].loading}
                      error={lookups[index].error}
                      retry={lookups[index].retry}
                      disabled={disabled}
                      placeholder={disabled ? 'Select ' + parent.label.toLowerCase() + ' first' : 'Select ' + label.toLowerCase()}
                      onChange={(ids) => edit({ [key]: ids })}
                    />
                  );
                })}
              </div>
            </Card>

            <Card title="Attendance Mode">
              <div className="ac-mode-grid">
                {MODES.map(([id, label, icon]) => (
                  <label key={id} className={'ac-mode-card' + (config.attendanceMode === id ? ' is-active' : '')}>
                    <input
                      type="radio"
                      name="attendance-mode"
                      checked={config.attendanceMode === id}
                      onChange={() => edit((previous) => ({
                        attendanceMode: id,
                        calculation: id === 'fullDay' ? 'daily' : previous.fixedCalculation,
                      }))}
                    />
                    <span className="ac-mode-card__icon" aria-hidden="true"><i className={'fas ' + icon} /></span>
                    <strong>{label}</strong>
                  </label>
                ))}
              </div>
            </Card>

            <Card title="Session Configuration">
              {fixed && (
                <>
                  {!selectedBatches.length && (
                    <p className="ac-hint">Select a batch. Its timetable periods will appear here.</p>
                  )}
                  {selectedBatches.length > 0 && !periodsReady && periodState.status !== 'error' && (
                    <p className="ac-hint">Loading periods for the selected batch…</p>
                  )}
                  {periodState.key === batchKey && periodState.status === 'error' && (
                    <p className="ac-inline-error" role="alert">{periodState.message}</p>
                  )}
                  {periodGroups.map((group) => (
                    <div className="ac-batch-periods" key={group.batchId}>
                      <p className="ac-batch-periods__title">
                        {group.batchName}
                        {group.templateName ? ' · ' + group.templateName : ''}
                      </p>
                      {!group.periods.length ? (
                        <p className="ac-hint">No timetable periods for this batch. Set them on the Session Timetable.</p>
                      ) : (
                        <div className="ac-session-list">
                          <p className="ac-hint">Tick the periods where attendance will be taken.</p>
                          {group.periods.map((period) => {
                            const checked = periodTakesAttendance(group.batchId, period.name);
                            return (
                              <div className="ac-period-line" key={period.name}>
                                <label className="ac-period-check">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    aria-label={'Take attendance in ' + period.name}
                                    onChange={(event) => toggleAttendancePeriod(group.batchId, period.name, event.target.checked)}
                                  />
                                </label>
                                <fieldset className="ac-session-row">
                                  <legend>{period.name}</legend>
                                  <div className="ac-session-fields ac-session-fields--fixed">
                                    <Field label="Session Name" value={period.name} readOnly />
                                    <Field label="Start Time" type="time" value={period.startTime} readOnly />
                                    <Field label="End Time" type="time" value={period.endTime} readOnly />
                                  </div>
                                </fieldset>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ))}
                </>
              )}
              {!fixed && <SessionFields session={config.fullDay} onChange={(field, value) => changeSession(0, field, value)} />}
              {sessionError && <p className="ac-inline-error" role="status">{sessionError}</p>}
            </Card>

            {/* Attendance calculation commented out
            <Card title="Attendance Calculation">
              <div className="ac-calc-list">
                {calculationOptions.map(([id, label]) => (
                  <label key={id} className={'ac-calc-item' + (config.calculation === id ? ' is-active' : '')}>
                    <input
                      type="radio"
                      name="calculation"
                      checked={config.calculation === id}
                      onChange={() => edit(fixed ? { calculation: id, fixedCalculation: id } : { calculation: id })}
                    />
                    {label}
                  </label>
                ))}
              </div>
              {showPercentage && (
                <div className="ac-field--narrow ac-field-spacing">
                  <Field label="Minimum attendance (%)" type="number" min="1" max="100" step="any" value={config.minPercentage} onChange={(event) => edit({ minPercentage: event.target.value })} />
                </div>
              )}
            </Card>
            */}

            <Card title="Attendance Rules">
              <span className="ac-label" id="ac-working-days">Working days</span>
              <div className="ac-days" role="group" aria-labelledby="ac-working-days">
                {WEEK_DAYS.map(([key, label]) => (
                  <button
                    type="button"
                    key={key}
                    className={'ac-day' + (config.workingDays[key] ? ' is-active' : '')}
                    aria-pressed={config.workingDays[key]}
                    onClick={() => edit((previous) => ({ workingDays: { ...previous.workingDays, [key]: !previous.workingDays[key] } }))}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {/* Attendance rule checks commented out
              <div className="ac-rules-grid">
                {RULES.map(({ key, label, field, fieldLabel, min, max }) => (
                  <div className="ac-rule" key={key}>
                    <ToggleSwitch checked={config[key]} label={label} onChange={(checked) => edit({ [key]: checked })} />
                    {field && config[key] && (
                      <Field label={fieldLabel} type="number" min={min} max={max} step="1" value={config[field]} onChange={(event) => edit({ [field]: event.target.value })} />
                    )}
                  </div>
                ))}
              </div>
              <div className="ac-field--narrow ac-field-spacing">
                <Field label="Effective From" type="date" value={config.effectiveFrom} onChange={(event) => edit({ effectiveFrom: event.target.value })} />
              </div>
              */}
            </Card>
          </div>

          <aside className="ac-summary">
            <Card title="Live Summary" className="ac-summary-card">
              <dl className="ac-summary-list">
                {ENTITIES.map(({ key, label }, index) => {
                  const names = lookups[index].options
                    .filter(({ _id }) => config[key].includes(_id))
                    .map(({ name }) => name || 'Untitled ' + label.toLowerCase());
                  return (
                    <div key={key}>
                      <dt>{label}</dt>
                      <dd>{names.join(', ') || (config[key].length ? config[key].length + ' selected' : 'None selected')}</dd>
                    </div>
                  );
                })}
                <div><dt>Mode</dt><dd>{MODES.find(([id]) => id === config.attendanceMode)?.[1]}</dd></div>
                {fixed ? periodGroups.map((group) => (
                  <div key={group.batchId}>
                    <dt>{group.batchName} ({group.periods.length})</dt>
                    <dd>
                      {group.periods.length ? (
                        <ul className="ac-summary-sessions">
                          {group.periods.map((period) => (
                            <li key={period.name}>
                              <span>{period.name}{periodTakesAttendance(group.batchId, period.name) ? '' : ' · skipped'}</span>
                              <span>{period.startTime} to {period.endTime}</span>
                            </li>
                          ))}
                        </ul>
                      ) : 'No periods'}
                    </dd>
                  </div>
                )) : (
                  <div>
                    <dt>Hours</dt>
                    <dd>
                      <ul className="ac-summary-sessions">
                        {sessions.map((session, index) => (
                          <li key={index}>
                            <span>{session.startTime || '—'} to {session.endTime || '—'}</span>
                          </li>
                        ))}
                      </ul>
                    </dd>
                  </div>
                )}
                {/* Calculation summary commented out */}
                <div><dt>Working days</dt><dd>{workingDays.join(', ') || 'None'}</dd></div>
                {/* <div><dt>Effective From</dt><dd>{config.effectiveFrom || '—'}</dd></div> */}
              </dl>
              {/* Attendance rule checks commented out
              <dl className="ac-summary-list ac-summary-rules">
                {RULES.map(({ key, label, field, unit }) => (
                  <div key={key}>
                    <dt>{label}</dt>
                    <dd>{config[key] ? (field && config[field] !== '' ? config[field] + ' ' + unit : 'Yes') : 'Off'}</dd>
                  </div>
                ))}
              </dl>
              */}
            </Card>
          </aside>
        </div>

        <div className="ac-footer">
          {feedback && (
            <div className={'ac-toast' + (feedback.error ? ' is-error' : ' is-success')} role={feedback.error ? 'alert' : 'status'}>
              {feedback.message}
            </div>
          )}
          <button type="button" className="btn btn-light border" onClick={handleCancel}>Cancel</button>
          <div className="ac-footer__right">
            <button type="button" className="btn ac-btn-outline" onClick={handleReset}>Reset to Defaults</button>
            <button type="submit" className="btn ac-btn-primary" disabled={saving || listLoading}>
              {saving ? 'Saving…' : 'Save Configuration'}
            </button>
          </div>
        </div>
      </form>
      </div>
    </div>
  );
};

export default AttendanceConfiguration;
