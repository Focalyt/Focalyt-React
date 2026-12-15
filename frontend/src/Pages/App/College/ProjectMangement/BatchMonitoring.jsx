import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import {
  AlertCircle, AlertTriangle, ArrowUpRight, BarChart3, CalendarCheck2, CalendarDays,
  CheckCircle2, ChevronLeft, ChevronRight, ClipboardList, Download, Layers, Monitor, RefreshCw, Search, Users, UsersRound, XCircle,
} from 'lucide-react';
import './batchMonitoring.css';

const api = `${process.env.REACT_APP_MIPIE_BACKEND_URL}/college/batch-monitoring`;
const emptyFilters = {
  department: '', project: '', center: '', course: '', batch: '', seniorTrainer: '', trainer: '',
};
const dateFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' });
const formatDate = (value) => (value ? dateFormat.format(new Date(value)) : '—');
const formatPercent = (value) => (value == null || Number.isNaN(value) ? '—' : `${Math.round(value)}%`);
const pageSize = 5;
const viewTabs = [
  { id: 'overview', label: 'Overview', icon: Monitor },
  { id: 'sessions', label: 'Sessions', icon: CalendarDays },
  { id: 'attendance', label: 'Attendance', icon: CheckCircle2 },
  { id: 'students', label: 'Students', icon: Users },
];
const viewToDetailTab = {
  overview: 'Overview',
  sessions: 'Sessions',
  attendance: 'Attendance',
  students: 'Students',
};
const detailTabToView = {
  Overview: 'overview',
  Sessions: 'sessions',
  Attendance: 'attendance',
  Students: 'students',
};
const listFilters = [
  { id: 'all', label: 'All Batches' },
  { id: 'attention', label: 'Needs Attention' },
  { id: 'active', label: 'Active' },
  { id: 'inactive', label: 'Inactive' },
  { id: 'completed', label: 'Completed' },
];

const needsAttention = ({ delivery, attendance }) => Boolean(delivery.overdue || delivery.unscheduled || attendance.unmarked);
const progressRate = (batch) => (batch.delivery.assigned
  ? (100 * batch.delivery.completed) / batch.delivery.assigned
  : null);
const csvCell = (value) => {
  const cell = String(value);
  const safe = typeof value === 'string' && /^\s*[=+@-]/.test(cell) ? `'${cell}` : cell;
  return `"${safe.replace(/"/g, '""')}"`;
};
const statusTone = (status) => {
  const value = String(status || '').toLowerCase();
  if (['completed', 'present'].includes(value)) return 'green';
  if (['active', 'enrolled'].includes(value)) return 'green';
  if (['planned', 'scheduled'].includes(value)) return 'blue';
  if (['overdue', 'absent', 'dropped out'].includes(value)) return 'rose';
  if (['unmarked', 'unscheduled', 'due today'].includes(value)) return 'amber';
  return 'neutral';
};

function makePeriod(days) {
  const to = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const from = new Date(to);
  from.setUTCDate(from.getUTCDate() - days + 1);
  return { from: from.toISOString().slice(0, 10), to };
}

function useMonitoringData(path, from, to, token, refresh) {
  const [result, setResult] = useState(null);
  const key = JSON.stringify([path, from, to, token, refresh]);
  useEffect(() => {
    if (!path || !token || !from || !to || from > to) return undefined;
    const controller = new AbortController();
    axios.get(`${api}/${path}`, {
      headers: { 'x-auth': token },
      params: { from, to },
      signal: controller.signal,
    }).then(({ data }) => {
      if (!controller.signal.aborted) setResult({ key, data: data.data, canManageBatches: data.canManageBatches });
    }).catch((error) => {
      if (!controller.signal.aborted) {
        setResult({ key, error: error.response?.data?.message || 'Unable to load batch monitoring. Try refreshing.' });
      }
    });
    return () => controller.abort();
  }, [path, from, to, token, key]);

  if (!token) return { error: 'Sign in to view batch monitoring.' };
  if (!from || !to || from > to) return { error: 'Select a valid reporting period.' };
  return result?.key === key ? result : { loading: Boolean(path) };
}

function FilterSelect({ label, value, items, onChange }) {
  const options = [...new Map(items.filter((item) => item?.name).map(({ _id, id, name }) => [_id || id, name])).entries()]
    .sort((a, b) => a[1].localeCompare(b[1]));
  return (
    <label className="bm-filter-field">
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">All</option>
        {options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
  );
}

function StatusBadge({ status }) {
  if (!status) return '—';
  return <span className={`bm-badge tone-${statusTone(status)}`}>{status}</span>;
}

function RecordTable({ columns, rows, empty, label }) {
  if (!rows.length) {
    return (
      <div className="bm-empty-block">
        <ClipboardList aria-hidden="true" size={22} />
        <p>{empty}</p>
      </div>
    );
  }
  return (
    <div className="bm-table-scroll" role="region" aria-label={label || 'Record table'} tabIndex={0}>
      <table>
        <thead><tr>{columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead>
        <tbody>{rows}</tbody>
      </table>
    </div>
  );
}

function BatchOverview({ detail }) {
  const progress = progressRate(detail);
  const onSchedule = detail.delivery.overdue === 0 && detail.delivery.unscheduled === 0;
  const health = [
    {
      icon: onSchedule ? CheckCircle2 : XCircle,
      tone: onSchedule ? 'good' : 'bad',
      label: 'Training on schedule',
      value: onSchedule ? 'Yes' : 'No',
    },
    {
      icon: detail.delivery.overdue ? AlertTriangle : CheckCircle2,
      tone: detail.delivery.overdue ? 'bad' : 'good',
      label: 'Overdue sessions',
      value: detail.delivery.overdue,
    },
    {
      icon: detail.delivery.unscheduled ? AlertCircle : CheckCircle2,
      tone: detail.delivery.unscheduled ? 'warn' : 'good',
      label: 'Unscheduled sessions',
      value: detail.delivery.unscheduled,
    },
    {
      icon: detail.attendance.unmarked ? AlertCircle : CheckCircle2,
      tone: detail.attendance.unmarked ? 'warn' : 'good',
      label: 'Unmarked student-days',
      value: detail.attendance.unmarked,
    },
  ];

  return (
    <div className="bm-overview">
      <section className="bm-overview-card">
        <h3>Batch Information</h3>
        <dl>
          <div><dt>Enrolled Students</dt><dd>{detail.enrolled}</dd></div>
          <div><dt>Assigned Sessions</dt><dd>{detail.delivery.assigned}</dd></div>
          <div><dt>Completed Sessions</dt><dd>{detail.delivery.completed}</dd></div>
          <div><dt>Pending Sessions</dt><dd>{Math.max(0, detail.delivery.assigned - detail.delivery.completed)}</dd></div>
          <div><dt>Attendance Rate</dt><dd>{formatPercent(detail.attendance.rate)}</dd></div>
          <div><dt>Marking Coverage</dt><dd>{formatPercent(detail.attendance.coverage)}</dd></div>
          <div><dt>Dropouts</dt><dd>{detail.dropouts}</dd></div>
          <div><dt>Start Date</dt><dd>{formatDate(detail.startDate)}</dd></div>
          <div><dt>End Date</dt><dd>{formatDate(detail.endDate)}</dd></div>
        </dl>
      </section>

      <section className="bm-overview-card bm-overview-progress">
        <div className="bm-progress-head">
          <h3>Training Progress</h3>
          <strong>{formatPercent(progress)}</strong>
        </div>
        <div className="bm-progress-track" aria-hidden="true">
          <span style={{ width: `${Math.min(100, Math.max(0, progress || 0))}%` }} />
        </div>
        <p>{detail.delivery.completed} of {detail.delivery.assigned} sessions completed</p>
      </section>

      <section className="bm-overview-card bm-overview-health">
        <h3>Batch Health</h3>
        <ul className="bm-health-list">
          {health.map(({ icon: Icon, tone, label, value }) => (
            <li key={label} className={`tone-${tone}`}>
              <Icon size={16} aria-hidden="true" />
              <span>{label}</span>
              <strong>{value}</strong>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function monthKey(date) {
  return date ? String(date).slice(0, 7) : '';
}

function monthLabel(key) {
  if (!key) return '—';
  const [year, month] = key.split('-').map(Number);
  return new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, month - 1, 1)));
}

function AttendanceMark({ status }) {
  const value = String(status || '').toLowerCase();
  const short = value === 'present' ? 'P' : value === 'absent' ? 'A' : value === 'unmarked' ? 'U' : '—';
  return (
    <span className={`bm-att-mark tone-${statusTone(status)}`} title={status || 'No record'}>
      {short}
    </span>
  );
}

function StudentAttendancePanel({ detail, unmarkedFirst }) {
  const months = useMemo(() => {
    const keys = [...new Set(detail.attendanceDays.map((day) => monthKey(day.date)).filter(Boolean))];
    return keys.sort((a, b) => b.localeCompare(a));
  }, [detail.attendanceDays]);

  const preferredDay = (unmarkedFirst && detail.attendanceDays.find((day) => day.unmarked))
    || detail.attendanceDays[0];
  const [mode, setMode] = useState(unmarkedFirst ? 'date' : 'month');
  const [month, setMonth] = useState(() => monthKey(preferredDay?.date) || months[0] || '');
  const [attendanceDay, setAttendanceDay] = useState(preferredDay?.date || '');

  useEffect(() => {
    if (!months.length) return;
    if (!months.includes(month)) setMonth(months[0]);
  }, [months, month]);

  const selectedDay = detail.attendanceDays.find((day) => day.date === attendanceDay)
    || (unmarkedFirst && detail.attendanceDays.find((day) => day.unmarked))
    || detail.attendanceDays.find((day) => monthKey(day.date) === month)
    || detail.attendanceDays[0];

  const monthDays = useMemo(
    () => detail.attendanceDays
      .filter((day) => monthKey(day.date) === month)
      .sort((a, b) => a.date.localeCompare(b.date)),
    [detail.attendanceDays, month],
  );

  const markByStudentDay = useMemo(() => {
    const map = new Map();
    for (const row of detail.attendanceRows) {
      map.set(`${row.enrollmentId}/${row.date}`, row.status);
    }
    return map;
  }, [detail.attendanceRows]);

  const monthRows = useMemo(
    () => detail.attendanceRows.filter((row) => monthKey(row.date) === month),
    [detail.attendanceRows, month],
  );
  const monthSummary = monthRows.reduce((total, row) => {
    const key = String(row.status || '').toLowerCase();
    if (key === 'present') total.present += 1;
    else if (key === 'absent') total.absent += 1;
    else total.unmarked += 1;
    return total;
  }, { present: 0, absent: 0, unmarked: 0 });

  const dayRows = detail.attendanceRows.filter((record) => record.date === selectedDay?.date);
  const studentNames = new Map(detail.students.map((student) => [student.id, student.name]));

  if (!detail.attendanceDays.length) {
    return (
      <div className="bm-empty-block">
        <CalendarDays aria-hidden="true" size={22} />
        <p>No student-day records for the selected reporting period. Widen the date range on top and Search again.</p>
      </div>
    );
  }

  return (
    <div className="bm-attendance-panel">
      <div className="bm-detail-toolbar bm-attendance-toolbar">
        <div className="bm-att-modes" role="group" aria-label="Attendance view mode">
          <button type="button" aria-pressed={mode === 'month'} onClick={() => setMode('month')}>Full month</button>
          <button type="button" aria-pressed={mode === 'date'} onClick={() => setMode('date')}>Specific date</button>
        </div>
        <span>
          {mode === 'month'
            ? `${monthSummary.present} present · ${monthSummary.absent} absent · ${monthSummary.unmarked} unmarked`
            : `${detail.attendance.present} present · ${detail.attendance.absent} absent · ${detail.attendance.unmarked} unmarked (period)`}
        </span>
      </div>

      {mode === 'month' ? (
        <>
          <div className="bm-detail-toolbar">
            <label>
              Month
              <select
                aria-label="Attendance month"
                value={month}
                onChange={(event) => setMonth(event.target.value)}
              >
                {months.map((key) => (
                  <option key={key} value={key}>{monthLabel(key)}</option>
                ))}
              </select>
            </label>
            <span>{monthDays.length} training day{monthDays.length === 1 ? '' : 's'} in {monthLabel(month)}</span>
          </div>
          {monthDays.length ? (
            <div className="bm-table-scroll bm-att-grid-wrap" role="region" aria-label="Student attendance month grid" tabIndex={0}>
              <table className="bm-att-grid">
                <thead>
                  <tr>
                    <th scope="col">Student</th>
                    {monthDays.map((day) => (
                      <th key={day.date} scope="col" title={formatDate(day.date)}>
                        {Number(day.date.slice(-2))}
                      </th>
                    ))}
                    <th scope="col">P</th>
                    <th scope="col">A</th>
                    <th scope="col">U</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.students.map((student) => {
                    const counts = { present: 0, absent: 0, unmarked: 0 };
                    const cells = monthDays.map((day) => {
                      const status = markByStudentDay.get(`${student.id}/${day.date}`);
                      if (status) {
                        const key = String(status).toLowerCase();
                        if (key === 'present') counts.present += 1;
                        else if (key === 'absent') counts.absent += 1;
                        else counts.unmarked += 1;
                      }
                      return (
                        <td key={`${student.id}/${day.date}`}>
                          {status ? <AttendanceMark status={status} /> : <span className="bm-att-mark tone-empty">·</span>}
                        </td>
                      );
                    });
                    return (
                      <tr key={student.id}>
                        <th scope="row">{student.name}</th>
                        {cells}
                        <td className="is-good">{counts.present || '—'}</td>
                        <td className="is-bad">{counts.absent || '—'}</td>
                        <td className="is-mid">{counts.unmarked || '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="bm-empty-block"><p>No training days in this month for the current period.</p></div>
          )}
          <p className="bm-att-legend">
            <AttendanceMark status="Present" /> Present
            <AttendanceMark status="Absent" /> Absent
            <AttendanceMark status="Unmarked" /> Unmarked
          </p>
        </>
      ) : (
        <>
          <div className="bm-detail-toolbar">
            <label>
              Training day
              <select
                value={selectedDay?.date || ''}
                onChange={(event) => {
                  setAttendanceDay(event.target.value);
                  setMonth(monthKey(event.target.value));
                }}
              >
                {detail.attendanceDays.map((day) => (
                  <option key={day.date} value={day.date}>
                    {formatDate(day.date)} · {day.unmarked} unmarked
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="bm-text-btn"
              onClick={() => {
                if (selectedDay?.date) {
                  setMonth(monthKey(selectedDay.date));
                  setMode('month');
                }
              }}
            >
              Show full month
            </button>
          </div>
          <RecordTable
            columns={['Student', 'Daily attendance']}
            empty="No student-day records for the selected date."
            label="Student attendance for selected date"
            rows={dayRows.map((record) => (
              <tr key={record.enrollmentId}>
                <th scope="row">{studentNames.get(record.enrollmentId)}</th>
                <td><StatusBadge status={record.status} /></td>
              </tr>
            ))}
          />
        </>
      )}
    </div>
  );
}

function BatchInlineView({ detail, selection, onSelect, period }) {
  const { tab, onlyOverdue } = selection;
  const findSession = (session) => !onlyOverdue || (
    session.status === 'Overdue' && session.scheduled >= period.from && session.scheduled <= period.to
  );
  const rememberCourse = () => {
    if (detail.course?._id) sessionStorage.setItem('ac.selectedCourseId', detail.course._id);
  };
  const referParams = new URLSearchParams({ batchId: detail.id });
  if (detail.course?._id) referParams.set('courseId', detail.course._id);
  const meta = [detail.course?.project?.name, detail.center?.name, detail.course?.name].filter(Boolean).join(' | ');

  return (
    <div className="bm-inline-detail" role="region" aria-label="Selected batch">
      <header className="bm-inline-head">
        <div>
          <div className="bm-detail-title-row">
            <h3>{detail.name}</h3>
            <StatusBadge status={detail.status} />
          </div>
          <p>{meta || '—'}</p>
        </div>
        <Link className="bm-ghost-btn" to={`/institute/academicCoordinator?${referParams}`} onClick={rememberCourse}>
          Refer sessions <ArrowUpRight size={14} aria-hidden="true" />
        </Link>
      </header>

      <div className="bm-detail-body">
        {tab === 'Overview' && <BatchOverview detail={detail} />}

        {tab === 'Sessions' && (
          <>
            <div className="bm-detail-toolbar">
              <span>{detail.delivery.due} due · {detail.delivery.dueToday} due today · {detail.delivery.completedInPeriod} completed in period</span>
              <button type="button" className="bm-text-btn" onClick={() => onSelect({ ...selection, onlyOverdue: !onlyOverdue })}>
                {onlyOverdue ? 'Show all sessions' : 'Show overdue in period'}
              </button>
            </div>
            <RecordTable
              columns={['Session', 'Scheduled', 'Completed', 'Status']}
              empty="No sessions match this view."
              rows={detail.sessions.filter(findSession).map((session) => (
                <tr key={session.id}>
                  <th scope="row">{session.title}</th>
                  <td>{formatDate(session.scheduled)}</td>
                  <td>{formatDate(session.completedDate)}</td>
                  <td><StatusBadge status={session.status} /></td>
                </tr>
              ))}
            />
          </>
        )}

        {tab === 'Students' && (
          <>
            <p className="bm-detail-toolbar">{detail.enrolled} enrolled · {detail.dropouts} confirmed dropouts</p>
            <RecordTable
              columns={['Student', 'Assigned on', 'Status']}
              empty="No students are enrolled in this batch."
              rows={detail.students.map((student) => (
                <tr key={student.id}>
                  <th scope="row">{student.name}</th>
                  <td>{formatDate(student.joined)}</td>
                  <td>
                    <StatusBadge status={student.dropout ? 'Dropped out' : 'Enrolled'} />
                    {student.dropoutDate && <small>{formatDate(student.dropoutDate)}</small>}
                  </td>
                </tr>
              ))}
            />
          </>
        )}

        {tab === 'Attendance' && (
          <StudentAttendancePanel
            key={`${detail.id}/${selection.request || 0}/${selection.unmarkedFirst ? 'u' : 'n'}`}
            detail={detail}
            unmarkedFirst={Boolean(selection.unmarkedFirst)}
          />
        )}
      </div>
    </div>
  );
}

export default function BatchMonitoring() {
  const token = JSON.parse(sessionStorage.getItem('user') || '{}')?.token;
  const [period, setPeriod] = useState(() => makePeriod(30));
  const [draftPeriod, setDraftPeriod] = useState(period);
  const [draftFilters, setDraftFilters] = useState(emptyFilters);
  const [filters, setFilters] = useState(emptyFilters);
  const [activeView, setActiveView] = useState('batches');
  const [listFilter, setListFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [selection, setSelection] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const worklistTarget = useRef(null);

  const overview = useMonitoringData('overview', period.from, period.to, token, refresh);
  const batches = overview.data;

  const scopedBatches = useMemo(() => (batches || []).filter((batch) => {
    const { department, project, center, course, batch: batchId, seniorTrainer, trainer } = filters;
    const team = [...(batch.trainers || []), batch.seniorTrainer].filter(Boolean);
    return (!center || batch.center?._id === center)
      && (!department || batch.course?.vertical?._id === department)
      && (!project || batch.course?.project?._id === project)
      && (!course || batch.course?._id === course)
      && (!batchId || batch.id === batchId)
      && (!seniorTrainer || batch.seniorTrainer?._id === seniorTrainer)
      && (!trainer || team.some((member) => member._id === trainer));
  }), [batches, filters]);

  const visibleBatches = useMemo(() => scopedBatches.filter((batch) => {
    if (listFilter === 'attention') return needsAttention(batch);
    if (listFilter === 'all') return true;
    return String(batch.status || '').toLowerCase() === listFilter;
  }), [scopedBatches, listFilter]);

  const pageCount = Math.max(1, Math.ceil(visibleBatches.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageRows = visibleBatches.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const firstBatchId = visibleBatches[0]?.id;
  const activeSelection = useMemo(() => {
    if (!selection?.id) return null;
    if (!visibleBatches.some((batch) => batch.id === selection.id)) return null;
    return selection;
  }, [visibleBatches, selection]);
  const showBatchRecords = activeView !== 'batches' && Boolean(activeSelection);
  const detail = useMonitoringData(showBatchRecords ? `batches/${activeSelection.id}` : '', period.from, period.to, token, refresh);

  useEffect(() => { setPage(1); }, [filters, listFilter, period.from, period.to]);
  useEffect(() => {
    if (showBatchRecords && detail.data) {
      worklistTarget.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }
  }, [detail.data, showBatchRecords, activeSelection?.tab]);

  const totals = scopedBatches.reduce((total, batch) => ({
    enrolled: total.enrolled + batch.enrolled,
    completed: total.completed + batch.delivery.completed,
    assigned: total.assigned + batch.delivery.assigned,
    overdue: total.overdue + batch.delivery.overdue,
    present: total.present + batch.attendance.present,
    absent: total.absent + batch.attendance.absent,
    unmarked: total.unmarked + batch.attendance.unmarked,
  }), {
    enrolled: 0, completed: 0, assigned: 0, overdue: 0, present: 0, absent: 0, unmarked: 0,
  });
  const marked = totals.present + totals.absent;
  const expected = marked + totals.unmarked;
  const summary = [
    { label: 'Batches', value: scopedBatches.length, icon: Layers, tone: 'pink' },
    { label: 'Enrolled Students', value: totals.enrolled, icon: Users, tone: 'blue' },
    { label: 'Training Progress', value: formatPercent(totals.assigned ? (100 * totals.completed) / totals.assigned : null), icon: BarChart3, tone: 'violet' },
    { label: 'Attendance Rate', value: formatPercent(marked ? (100 * totals.present) / marked : null), icon: UsersRound, tone: 'green' },
    { label: 'Marking Coverage', value: formatPercent(expected ? (100 * marked) / expected : null), icon: CalendarCheck2, tone: 'teal' },
    { label: 'Overdue Sessions', value: totals.overdue, icon: AlertTriangle, tone: 'amber', alert: totals.overdue > 0 },
    { label: 'Unmarked Student-Days', value: totals.unmarked, icon: AlertCircle, tone: 'rose', alert: totals.unmarked > 0 },
  ];

  const updateDraft = (key) => (value) => setDraftFilters((current) => ({ ...current, [key]: value }));
  const applyFilters = (event) => {
    event.preventDefault();
    setFilters(draftFilters);
    setPeriod(draftPeriod);
  };
  const resetFilters = () => {
    const defaultPeriod = makePeriod(30);
    setDraftFilters(emptyFilters);
    setFilters(emptyFilters);
    setDraftPeriod(defaultPeriod);
    setPeriod(defaultPeriod);
    setListFilter('all');
    setActiveView('batches');
    setSelection(null);
  };
  const showBatch = (id, tab = 'Overview', onlyOverdue = false, unmarkedFirst = false) => {
    setActiveView(detailTabToView[tab] || 'overview');
    setSelection((current) => ({ id, tab, onlyOverdue, unmarkedFirst, request: (current?.request || 0) + 1 }));
  };
  const handleDetailSelect = (next) => {
    setSelection(next);
    if (next?.tab) setActiveView(detailTabToView[next.tab] || 'overview');
  };
  const openMonitoringView = (viewId) => {
    const batchId = activeSelection?.id || firstBatchId;
    if (!batchId) return;
    showBatch(batchId, viewToDetailTab[viewId] || 'Overview');
  };
  const selectBatchFromDropdown = (batchId) => {
    if (!batchId) {
      setSelection(null);
      setActiveView('batches');
      return;
    }
    const tab = activeView === 'batches' ? 'Overview' : (viewToDetailTab[activeView] || 'Overview');
    showBatch(batchId, tab, false, false);
  };
  const exportCsv = () => {
    const header = ['Batch', 'Centre', 'Course', 'Students', 'Completed', 'Assigned', 'Attendance', 'Coverage', 'Overdue', 'Status'];
    const lines = visibleBatches.map((batch) => [
      batch.name,
      batch.center?.name || '',
      batch.course?.name || '',
      batch.enrolled,
      batch.delivery.completed,
      batch.delivery.assigned,
      formatPercent(batch.attendance.rate),
      formatPercent(batch.attendance.coverage),
      batch.delivery.overdue,
      batch.status || '',
    ].map(csvCell).join(','));
    const blob = new Blob([[header.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'batch-worklist.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  return (
    <main className="bm-shell">
      <header className="bm-page-head">
        <div className="bm-page-title">
          <span className="bm-page-title-icon"><Monitor size={27} aria-hidden="true" /></span>
          <div>
            <h1>Batch Monitoring</h1>
            <p>Track session delivery, attendance, and batch health across centres.</p>
          </div>
        </div>
        <div className="bm-detail-actions">
          <button type="button" className="bm-icon-btn" aria-label="Refresh monitoring" title="Refresh monitoring" onClick={() => setRefresh((value) => value + 1)}><RefreshCw size={16} aria-hidden="true" /></button>
          {overview.canManageBatches && <Link className="bm-secondary-btn" to="/institute/new-training/batches">Training Batches <ArrowUpRight size={15} aria-hidden="true" /></Link>}
        </div>
      </header>

      <form className="bm-filters" aria-label="Monitoring filters" onSubmit={applyFilters}>
        <div className="bm-filter-grid">
          <FilterSelect label="Department" value={draftFilters.department} items={(batches || []).map((batch) => batch.course?.vertical)} onChange={updateDraft('department')} />
          <FilterSelect label="Project" value={draftFilters.project} items={(batches || []).map((batch) => batch.course?.project)} onChange={updateDraft('project')} />
          <FilterSelect label="Centre" value={draftFilters.center} items={(batches || []).map((batch) => batch.center)} onChange={updateDraft('center')} />
          <FilterSelect label="Course" value={draftFilters.course} items={(batches || []).map((batch) => batch.course)} onChange={updateDraft('course')} />
          <FilterSelect label="Batch" value={draftFilters.batch} items={batches || []} onChange={updateDraft('batch')} />
          <FilterSelect label="Sr. Trainer" value={draftFilters.seniorTrainer} items={(batches || []).map((batch) => batch.seniorTrainer)} onChange={updateDraft('seniorTrainer')} />
          <FilterSelect label="Trainer" value={draftFilters.trainer} items={(batches || []).flatMap((batch) => batch.trainers || [])} onChange={updateDraft('trainer')} />
          <div className="bm-filter-field bm-date-field" role="group" aria-label="Date range">
            <span>Date Range</span>
            <div className="bm-date-inputs">
              <input type="date" value={draftPeriod.from} aria-label="From" required onChange={(event) => setDraftPeriod({ ...draftPeriod, from: event.target.value })} />
              <input type="date" value={draftPeriod.to} aria-label="To" required onChange={(event) => setDraftPeriod({ ...draftPeriod, to: event.target.value })} />
            </div>
          </div>
          <div className="bm-filter-actions">
            <button type="submit" className="bm-primary-btn"><Search size={15} aria-hidden="true" /> Search</button>
            <button type="button" className="bm-secondary-btn" onClick={resetFilters}><RefreshCw size={15} aria-hidden="true" /> Reset</button>
          </div>
        </div>
      </form>

      <section className="bm-view-bar" aria-label="Monitoring view">
        <div className="bm-view-tabs">
          <span className="bm-view-label">Monitoring view</span>
          <label className={`bm-batch-select${activeSelection ? ' is-active' : ''}`}>
            
            <select
              aria-label="Select batch"
              value={activeSelection?.id || ''}
              onChange={(event) => selectBatchFromDropdown(event.target.value)}
            >
              <option value="">Select batch</option>
              {visibleBatches.map((batch) => (
                <option key={batch.id} value={batch.id}>
                  {batch.name}{batch.center?.name ? ` · ${batch.center.name}` : ''}
                </option>
              ))}
            </select>
          </label>
          {viewTabs.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-pressed={activeView === id}
              disabled={!activeSelection && !firstBatchId}
              onClick={() => openMonitoringView(id)}
            >
              <Icon size={16} aria-hidden="true" />{label}
            </button>
          ))}
        </div>
       
      </section>

      {overview.loading && <p className="bm-message" role="status">Loading batches…</p>}
      {overview.error && <p className="bm-message is-error" role="alert">{overview.error}</p>}

      {batches && (
        <>
          <dl className="bm-kpi-row" aria-label="Performance summary">
            {summary.map(({ label, value, icon: Icon, tone, alert }) => (
              <div key={label} className={`bm-kpi tone-${tone}${alert ? ' is-alert' : ''}`}>
                <dt>
                  <span>{label}</span>
                  <span className="bm-kpi-icon"><Icon size={16} aria-hidden="true" /></span>
                </dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>

          <section className="bm-worklist" aria-label="Batch worklist" ref={worklistTarget}>
            <div className="bm-worklist-head">
              <h2>Batch Worklist ({visibleBatches.length})</h2>
              <button type="button" className="bm-secondary-btn" onClick={exportCsv} disabled={!visibleBatches.length}>
                <Download size={15} aria-hidden="true" />Export
              </button>
            </div>

            {activeView === 'batches' && (
              <>
                <div className="bm-table-scroll" role="region" aria-label="Batch performance" tabIndex={0}>
                  <table className="bm-worklist-table">
                    <thead>
                      <tr>
                        <th scope="col">Batch / Centre</th>
                        <th scope="col">Course</th>
                        <th scope="col">Students</th>
                        <th scope="col">Sessions<small>Done / Assigned</small></th>
                        <th scope="col">Attendance</th>
                        <th scope="col">Coverage</th>
                        <th scope="col">Overdue</th>
                        <th scope="col">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pageRows.length ? pageRows.map((batch) => {
                        const progress = progressRate(batch);
                        const selected = batch.id === activeSelection?.id;
                        return (
                          <tr key={batch.id} className={selected ? 'is-selected' : ''}>
                            <th scope="row">
                              <button type="button" className="bm-batch-link" onClick={() => showBatch(batch.id, 'Overview')}>
                                {batch.name}
                              </button>
                              <small>{batch.center?.name || '—'}</small>
                            </th>
                            <td>{batch.course?.name || '—'}</td>
                            <td>
                              <button type="button" className="bm-cell-btn" onClick={() => showBatch(batch.id, 'Students')}>
                                {batch.enrolled}
                              </button>
                            </td>
                            <td>
                              <button type="button" className="bm-cell-btn" onClick={() => showBatch(batch.id, 'Sessions')}>
                                {batch.delivery.completed} / {batch.delivery.assigned}
                              </button>
                              <div className="bm-mini-progress" aria-label={`${batch.name} delivery progress`}>
                                <span style={{ width: `${Math.min(100, Math.max(0, progress || 0))}%` }} />
                              </div>
                            </td>
                            <td>
                              <button
                                type="button"
                                className="bm-cell-btn"
                                onClick={() => showBatch(batch.id, 'Attendance')}
                              >
                                {formatPercent(batch.attendance.rate)}
                              </button>
                            </td>
                            <td>
                              <button type="button" className="bm-cell-btn" onClick={() => showBatch(batch.id, 'Attendance')}>
                                {formatPercent(batch.attendance.coverage)}
                              </button>
                            </td>
                            <td>
                              <button
                                type="button"
                                className={`bm-overdue-count ${batch.delivery.overdue ? 'has-overdue' : ''}`}
                                aria-label={`${batch.delivery.overdue} overdue in ${batch.name}`}
                                onClick={() => showBatch(batch.id, 'Sessions', true)}
                              >
                                {batch.delivery.overdue}
                              </button>
                            </td>
                            <td><StatusBadge status={batch.status} /></td>
                          </tr>
                        );
                      }) : (
                        <tr>
                          <td colSpan={8}>
                            <div className="bm-empty-block">
                              <ClipboardList aria-hidden="true" size={22} />
                              <p>No batches match these filters.</p>
                            </div>
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {visibleBatches.length > 0 && (
                  <footer className="bm-pagination">
                    <span>
                      Showing {(currentPage - 1) * pageSize + 1} – {Math.min(currentPage * pageSize, visibleBatches.length)} of {visibleBatches.length} batches
                    </span>
                    <div>
                      <button type="button" aria-label="Previous page" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}><ChevronLeft size={16} aria-hidden="true" /></button>
                      {Array.from({ length: pageCount }, (_, index) => index + 1).filter((number) => Math.abs(currentPage - number) < 3).map((number) => (
                        <button
                          key={number}
                          type="button"
                          aria-current={number === currentPage ? 'page' : undefined}
                          onClick={() => setPage(number)}
                        >
                          {number}
                        </button>
                      ))}
                      <button type="button" aria-label="Next page" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}><ChevronRight size={16} aria-hidden="true" /></button>
                    </div>
                  </footer>
                )}
              </>
            )}

            {activeView !== 'batches' && !activeSelection && (
              <div className="bm-empty-block">
                <ClipboardList aria-hidden="true" size={22} />
                <p>Select a batch from the dropdown to view {activeView}.</p>
              </div>
            )}

            {showBatchRecords && detail.loading && <p className="bm-message" role="status">Loading batch records…</p>}
            {showBatchRecords && detail.error && <p className="bm-message is-error" role="alert">{detail.error}</p>}
            {showBatchRecords && detail.data && (
              <BatchInlineView
                key={`${detail.data.id}/${activeSelection.request}`}
                detail={detail.data}
                selection={activeSelection}
                onSelect={handleDetailSelect}
                period={period}
              />
            )}
          </section>
        </>
      )}
    </main>
  );
}
