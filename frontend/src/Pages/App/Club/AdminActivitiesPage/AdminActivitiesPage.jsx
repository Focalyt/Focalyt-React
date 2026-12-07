import React, { useMemo, useState } from 'react';
import { Copy, Edit3, IndianRupee, Plus, Trash2, X } from 'lucide-react';
import { useClub } from '../../../../contexts/ClubContext';
import { Can } from '../Components/cms/Can';
import { usePermission } from '../hooks/usePermission';
import { ClubVenuePicker } from '../Components/ClubVenuePicker';
import { CertificateTemplatePicker } from '../Components/CertificateTemplatePicker';
import { staffManageableClubs } from '../../../../services/club/clubLiveState';
import {
  DEFAULT_CERTIFICATE_TEMPLATE_ID,
  getCertificateTemplate,
} from '../../../../config/club/certificateTemplates';
import {
  BUDGET_CATEGORIES,
  emptyBudgetLine,
  formatInr,
} from '../../../../config/club/budgetCategories';

const MODES = ['In-Person', 'Online', 'Hybrid'];
const ATTENDANCE_OPTIONS = ['Pending', 'Present', 'Absent'];
const today = () => new Date().toISOString().slice(0, 10);

const to12Hour = (value) => {
  if (!value) return '';
  const [hourStr, minuteStr] = String(value).split(':');
  const hour = Number(hourStr);
  const minute = Number(minuteStr);
  if (Number.isNaN(hour)) return String(value);
  const ampm = hour >= 12 ? 'PM' : 'AM';
  const displayHour = ((hour + 11) % 12) + 1;
  return `${displayHour}:${String(Number.isNaN(minute) ? 0 : minute).padStart(2, '0')} ${ampm}`;
};

const formatTimeRange = (start, end) => {
  if (!start) return '';
  const from = to12Hour(start);
  return end ? `${from} – ${to12Hour(end)}` : from;
};

const parseClock = (part) => {
  const text = String(part || '').trim();
  const match24 = text.match(/^(\d{2}):(\d{2})$/);
  if (match24) return text;
  const match = text.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
  if (!match) return '';
  let hour = Number(match[1]);
  const minute = match[2];
  const ampm = (match[3] || '').toUpperCase();
  if (ampm === 'PM' && hour < 12) hour += 12;
  if (ampm === 'AM' && hour === 12) hour = 0;
  return `${String(hour).padStart(2, '0')}:${minute}`;
};

const parseTimeRange = (value) => {
  const text = String(value || '').trim();
  if (!text) return { start: '', end: '' };
  const parts = text.split(/\s*[–-]\s*/);
  return { start: parseClock(parts[0]), end: parseClock(parts[1]) };
};

const splitVenueAndLink = (modeValue, locationValue) => {
  const text = String(locationValue || '').trim();
  if (modeValue === 'Online') return { venue: '', meetingLink: text };
  if (modeValue === 'Hybrid') {
    const [venue, ...rest] = text.split(' | ');
    return { venue: venue || '', meetingLink: rest.join(' | ') };
  }
  return { venue: text, meetingLink: '' };
};

const joinVenueAndLink = (modeValue, venue, meetingLink) => {
  const place = String(venue || '').trim();
  const link = String(meetingLink || '').trim();
  if (modeValue === 'Online') return link;
  if (modeValue === 'Hybrid') return [place, link].filter(Boolean).join(' | ');
  return place;
};

const nextActivityAction = (status, canFn) => {
  const key = String(status || '').toLowerCase();
  if (key === 'scheduled') return null;
  if (canFn('activities.recommend') && ['', 'draft', 'pending', 'requested'].includes(key)) {
    return { action: 'recommend', label: 'Recommend', permission: 'activities.recommend' };
  }
  if (canFn('activities.request') && (key === 'draft' || key === 'pending')) {
    return { action: 'request', label: 'Request', permission: 'activities.request' };
  }
  return null;
};

const isActivityLive = (status) => String(status || '').toLowerCase() === 'scheduled';

export const AdminActivitiesPage = () => {
  const { state, upsertActivity, markAttendance, generateCertificate, workflowActivity } = useClub();
  const { can } = usePermission();
  const manageableClubs = staffManageableClubs(state.clubs);
  const canAttachBudget = can('budgets.create') || can('budgets.request');
  const canDecideBudget = can('budgets.approve');

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [attendanceModalActId, setAttendanceModalActId] = useState(null);
  const [editingActivityId, setEditingActivityId] = useState(undefined);

  const [title, setTitle] = useState('');
  const [clubId, setClubId] = useState(manageableClubs[0]?.id || '');
  const [inChargeId, setInChargeId] = useState('');
  const [date, setDate] = useState('');
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [venue, setVenue] = useState('');
  const [venueLat, setVenueLat] = useState(null);
  const [venueLng, setVenueLng] = useState(null);
  const [venuePlaceId, setVenuePlaceId] = useState('');
  const [meetingLink, setMeetingLink] = useState('');
  const [mode, setMode] = useState('In-Person');
  const [description, setDescription] = useState('');
  const [capacity, setCapacity] = useState('40');
  const [certificateTemplateId, setCertificateTemplateId] = useState(DEFAULT_CERTIFICATE_TEMPLATE_ID);
  const [budgetEnabled, setBudgetEnabled] = useState(false);
  const [budgetId, setBudgetId] = useState('');
  const [budgetStatus, setBudgetStatus] = useState('');
  const [budgetPurpose, setBudgetPurpose] = useState('');
  const [budgetLines, setBudgetLines] = useState([emptyBudgetLine()]);
  const [errors, setErrors] = useState({});
  const [formMode, setFormMode] = useState('create');
  const budgetLocked = String(budgetStatus || '').toLowerCase() === 'approved';

  const needsVenue = mode === 'In-Person' || mode === 'Hybrid';
  const needsLink = mode === 'Online' || mode === 'Hybrid';

  const budgetTotal = useMemo(
    () => budgetLines.reduce((sum, line) => sum + (Math.max(0, Number(line.amount) || 0)), 0),
    [budgetLines]
  );

  const budgetByActivityId = useMemo(() => {
    const map = new Map();
    (state.budgets || []).forEach((budget) => {
      if (!budget.activityId) return;
      const key = String(budget.activityId);
      const prev = map.get(key);
      if (!prev) {
        map.set(key, budget);
        return;
      }
      // Prefer the latest non-draft when duplicates exist
      map.set(key, budget);
    });
    return map;
  }, [state.budgets]);

  const resetBudgetForm = (linkedBudget = null, { asCopy = false } = {}) => {
    if (linkedBudget) {
      setBudgetEnabled(true);
      setBudgetId(asCopy ? '' : linkedBudget.id || '');
      setBudgetStatus(asCopy ? '' : linkedBudget.status || '');
      setBudgetPurpose(linkedBudget.purpose || '');
      const lines =
        Array.isArray(linkedBudget.lineItems) && linkedBudget.lineItems.length
          ? linkedBudget.lineItems.map((item) => ({
              category: item.category || 'Other',
              description: item.description || '',
              amount: item.amount != null ? String(item.amount) : '',
            }))
          : [
              {
                category: 'Other',
                description: linkedBudget.purpose || '',
                amount: linkedBudget.amount != null ? String(linkedBudget.amount) : '',
              },
            ];
      setBudgetLines(lines);
      return;
    }
    setBudgetEnabled(false);
    setBudgetId('');
    setBudgetStatus('');
    setBudgetPurpose('');
    setBudgetLines([emptyBudgetLine()]);
  };

  const fillActivityForm = (act, { asCopy = false } = {}) => {
    const times = parseTimeRange(act?.time);
    const place = splitVenueAndLink(act?.mode || 'In-Person', act?.location);
    setTitle(act?.title || '');
    setClubId(act?.clubId || manageableClubs[0]?.id || '');
    setInChargeId(act?.inChargeId || '');
    setDate(act?.startDate || act?.date || today());
    setStartTime(times.start);
    setEndTime(times.end);
    setVenue(place.venue);
    setVenueLat(act?.latitude != null ? Number(act.latitude) : null);
    setVenueLng(act?.longitude != null ? Number(act.longitude) : null);
    setVenuePlaceId(act?.placeId || '');
    setMeetingLink(place.meetingLink);
    setMode(act?.mode || 'In-Person');
    setDescription(act?.description || act?.summary || '');
    setCapacity(String(act?.capacity || 40));
    setCertificateTemplateId(act?.certificateTemplateId || DEFAULT_CERTIFICATE_TEMPLATE_ID);
    setErrors({});
    setEditingActivityId(asCopy ? undefined : act?.id);
    setFormMode(asCopy ? 'copy' : act?.id ? 'edit' : 'create');
    const linked = act?.id ? budgetByActivityId.get(String(act.id)) : null;
    resetBudgetForm(linked || null, { asCopy });
    setFormModalOpen(true);
  };

  const openAddActivity = () => {
    fillActivityForm(
      {
        title: '',
        clubId: manageableClubs[0]?.id || '',
        date: today(),
        startDate: today(),
        mode: 'In-Person',
        capacity: 40,
        certificateTemplateId: DEFAULT_CERTIFICATE_TEMPLATE_ID,
      },
      { asCopy: false }
    );
    setEditingActivityId(undefined);
    setFormMode('create');
    setStartTime('');
    setEndTime('');
    setVenue('');
    setVenueLat(null);
    setVenueLng(null);
    setVenuePlaceId('');
    setMeetingLink('');
    setInChargeId('');
    setDescription('');
    resetBudgetForm(null);
  };

  const openEditActivity = (act) => {
    fillActivityForm(act);
  };

  const openCopyActivity = (act) => {
    const copiedTitle = String(act?.title || '').trim();
    fillActivityForm(
      {
        ...act,
        title: copiedTitle && !copiedTitle.toLowerCase().startsWith('copy of ')
          ? `Copy of ${copiedTitle}`
          : copiedTitle,
      },
      { asCopy: true }
    );
  };

  const toggleActivityLive = (act) => {
    workflowActivity(act.id, isActivityLive(act.scheduleStatus) ? 'unpublish' : 'schedule');
  };

  const updateBudgetLine = (index, patch) => {
    setBudgetLines((prev) => prev.map((line, i) => (i === index ? { ...line, ...patch } : line)));
  };

  const addBudgetLine = () => {
    setBudgetLines((prev) => [...prev, emptyBudgetLine()]);
  };

  const removeBudgetLine = (index) => {
    setBudgetLines((prev) => (prev.length <= 1 ? [emptyBudgetLine()] : prev.filter((_, i) => i !== index)));
  };

  const handleSaveActivity = (e) => {
    e.preventDefault();
    const nextErrors = {};
    if (!title.trim()) nextErrors.title = 'Title is required.';
    if (!clubId) nextErrors.clubId = 'Select a club.';
    if (!date.trim()) nextErrors.date = 'Date is required.';
    if (!startTime) nextErrors.startTime = 'Start time is required.';
    if (needsVenue && !venue.trim()) nextErrors.venue = 'Venue is required.';
    if (needsVenue && (!Number.isFinite(Number(venueLat)) || !Number.isFinite(Number(venueLng)))) {
      nextErrors.venue = 'Pick the venue on the map or use current location.';
    }
    if (needsLink && !meetingLink.trim()) nextErrors.meetingLink = 'Meeting link is required.';

    let normalizedLines = [];
    if (budgetEnabled && canAttachBudget && !budgetLocked) {
      normalizedLines = budgetLines
        .map((line) => ({
          category: String(line.category || 'Other').trim() || 'Other',
          description: String(line.description || '').trim(),
          amount: Math.max(0, Number(line.amount) || 0),
        }))
        .filter((line) => line.amount > 0 || line.description);
      // Requesters must justify the ask; Institute / approvers may skip (they decide).
      if (!canDecideBudget && !budgetPurpose.trim()) {
        nextErrors.budgetPurpose = 'Explain what the money is for (campus finance needs a justification).';
      }
      if (!normalizedLines.length || budgetTotal <= 0) {
        nextErrors.budgetLines = 'Add at least one funded line item with an amount.';
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    const existing = editingActivityId
      ? state.activities.find((item) => item.id === editingActivityId)
      : null;
    const details = description.trim();
    const activityTitle = title.trim();

    upsertActivity({
      id: editingActivityId,
      title: activityTitle,
      clubId,
      inChargeId,
      date: date.trim(),
      startDate: date.trim(),
      endDate: date.trim(),
      time: formatTimeRange(startTime, endTime),
      location: joinVenueAndLink(mode, venue, meetingLink),
      latitude: needsVenue ? Number(venueLat) : null,
      longitude: needsVenue ? Number(venueLng) : null,
      placeId: needsVenue ? venuePlaceId : '',
      mode,
      summary: details,
      description: details,
      featured: Boolean(existing?.featured),
      capacity: Math.max(1, parseInt(capacity, 10) || 40),
      tags: existing?.tags || [],
      certificateTemplateId,
      budget:
        budgetEnabled && canAttachBudget && !budgetLocked
          ? {
              enabled: true,
              id: budgetId || undefined,
              title: `Budget — ${activityTitle}`,
              purpose: budgetPurpose.trim(),
              amount: budgetTotal,
              lineItems: normalizedLines,
            }
          : undefined,
    });

    setFormModalOpen(false);
  };

  const activeAttendanceActivity = attendanceModalActId
    ? state.activities.find((item) => item.id === attendanceModalActId) || null
    : null;

  return (
    <div className="club-list-page">
      <div className="club-list-page__header">
        <div>
          <h1>Activities</h1>
          <p>Create events, attach campus funding when needed, approve live like jobs, and set certificates.</p>
        </div>
        {can('activities.create') ? (
          <button type="button" className="fc-btn fc-btn-primary" onClick={openAddActivity}>
            <Plus size={16} /> Create activity
          </button>
        ) : can('activities.request') ? (
          <button type="button" className="fc-btn fc-btn-outline" onClick={openAddActivity}>
            <Plus size={16} /> Request activity
          </button>
        ) : null}
      </div>

      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th>Activity</th>
              <th>Club</th>
              <th>In-charge</th>
              <th>When</th>
              <th>Registered</th>
              <th>Live</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {state.activities.length === 0 ? (
              <tr>
                <td colSpan={7} className="club-list-page__empty">
                  No activities yet. Click Create activity to add one.
                </td>
              </tr>
            ) : (
              state.activities.map((act) => {
                const club = state.clubs.find((item) => item.id === act.clubId);
                const inCharge = state.people.find((item) => item.id === act.inChargeId);
                const registrations = act.registrations || [];
                const presentCount = registrations.filter((item) => item.attendance === 'Present').length;
                const nextAction = nextActivityAction(act.scheduleStatus, can);
                const linkedBudget = budgetByActivityId.get(String(act.id));

                return (
                  <tr key={act.id}>
                    <td>
                      <div className="club-list-page__name">{act.title}</div>
                      <div className="club-list-page__meta">
                        {act.mode}
                        {act.scheduleStatus ? ` · ${act.scheduleStatus}` : ''}
                      </div>
                      {linkedBudget ? (
                        <div className="activity-budget-chip" title={linkedBudget.purpose || 'Event budget'}>
                          <IndianRupee size={12} aria-hidden />
                          <span>
                            {formatInr(linkedBudget.amount)} · {linkedBudget.status || 'Draft'}
                          </span>
                        </div>
                      ) : null}
                    </td>
                    <td>{club?.name || '—'}</td>
                    <td>{inCharge?.name || '—'}</td>
                    <td>
                      <div>{act.startDate || act.date || '—'}</div>
                      <div className="club-list-page__meta">
                        {[act.time, act.location].filter(Boolean).join(' · ') || '—'}
                      </div>
                    </td>
                    <td>
                      {registrations.length}/{act.capacity || 0}
                      {presentCount > 0 ? (
                        <div className="club-list-page__meta">{presentCount} present</div>
                      ) : null}
                    </td>
                    <td>
                      {(can('activities.schedule') || can('activities.approveSchedule')) ? (
                        <label className="club-switch" title={isActivityLive(act.scheduleStatus) ? 'Live' : 'Off'}>
                          <input
                            type="checkbox"
                            checked={isActivityLive(act.scheduleStatus)}
                            onChange={() => toggleActivityLive(act)}
                            aria-label={`Set ${act.title} live`}
                          />
                          <span />
                        </label>
                      ) : (
                        <span className="club-list-page__meta">
                          {isActivityLive(act.scheduleStatus) ? 'Live' : act.scheduleStatus || 'Draft'}
                        </span>
                      )}
                    </td>
                    <td>
                      <div className="club-list-page__actions">
                        <button
                          type="button"
                          className="club-link-btn"
                          onClick={() => setAttendanceModalActId(act.id)}
                        >
                          Registrations
                        </button>
                        <Can permission="activities.create">
                          <button
                            type="button"
                            className="club-icon-btn"
                            title="Copy"
                            aria-label={`Copy ${act.title}`}
                            onClick={() => openCopyActivity(act)}
                          >
                            <Copy size={14} />
                          </button>
                        </Can>
                        <Can permission="activities.edit">
                          <button
                            type="button"
                            className="club-icon-btn"
                            title="Edit"
                            aria-label={`Edit ${act.title}`}
                            onClick={() => openEditActivity(act)}
                          >
                            <Edit3 size={14} />
                          </button>
                        </Can>
                        {nextAction ? (
                          <Can permission={nextAction.permission}>
                            <button
                              type="button"
                              className="club-link-btn"
                              onClick={() => workflowActivity(act.id, nextAction.action)}
                            >
                              {nextAction.label}
                            </button>
                          </Can>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {activeAttendanceActivity && (
        <div
          className="fc-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="attendance-modal-title"
          onClick={() => setAttendanceModalActId(null)}
        >
          <div className="fc-modal-panel fc-modal-panel-lg" onClick={(e) => e.stopPropagation()}>
            <div className="fc-modal-header">
              <div>
                <h2 id="attendance-modal-title" style={{ fontSize: '1.2rem' }}>
                  {activeAttendanceActivity.title} — Registrations
                </h2>
                <p style={{ fontSize: '0.84rem', color: '#64748b' }}>
                  {[activeAttendanceActivity.date, activeAttendanceActivity.time].filter(Boolean).join(' · ')}
                </p>
              </div>
              <button
                type="button"
                className="fc-btn fc-btn-ghost fc-btn-sm"
                onClick={() => setAttendanceModalActId(null)}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            <div className="fc-modal-body">
              {(activeAttendanceActivity.registrations || []).length === 0 ? (
                <p className="club-list-page__empty">No students have registered yet.</p>
              ) : (
                <div className="admin-table-wrap">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Student</th>
                        <th>Registered</th>
                        <th>Status</th>
                        <th>Attendance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeAttendanceActivity.registrations.map((reg) => (
                        <tr key={reg.id}>
                          <td>
                            <div className="club-list-page__name">{reg.studentName}</div>
                            <div className="club-list-page__meta">{reg.studentEmail}</div>
                          </td>
                          <td>{reg.registeredAt || '—'}</td>
                          <td>{reg.attendance || 'Pending'}</td>
                          <td>
                            <div className="club-list-page__actions">
                              {ATTENDANCE_OPTIONS.map((statusOption) => (
                                <button
                                  key={statusOption}
                                  type="button"
                                  className={reg.attendance === statusOption ? 'club-link-btn' : 'club-icon-btn'}
                                  style={reg.attendance === statusOption ? undefined : { width: 'auto', padding: '0 8px' }}
                                  onClick={() =>
                                    markAttendance(activeAttendanceActivity.id, reg.id, statusOption)
                                  }
                                >
                                  {statusOption}
                                </button>
                              ))}
                              {reg.attendance === 'Present' && (
                                <Can permission="certificates.generate">
                                  <button
                                    type="button"
                                    className="club-link-btn"
                                    onClick={() =>
                                      generateCertificate({
                                        studentId: reg.studentId,
                                        studentName: reg.studentName,
                                        clubId: activeAttendanceActivity.clubId,
                                        activityId: activeAttendanceActivity.id,
                                        title: `Participation — ${activeAttendanceActivity.title}`,
                                        templateId:
                                          activeAttendanceActivity.certificateTemplateId ||
                                          DEFAULT_CERTIFICATE_TEMPLATE_ID,
                                      })
                                    }
                                  >
                                    Certificate
                                  </button>
                                </Can>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {formModalOpen && (
        <div
          className="fc-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="activity-form-modal-title"
          onClick={() => setFormModalOpen(false)}
        >
          <div className="fc-modal-panel fc-modal-panel-lg" onClick={(e) => e.stopPropagation()}>
            <div className="fc-modal-header">
              <h2 id="activity-form-modal-title" style={{ fontSize: '1.2rem' }}>
                {formMode === 'edit' ? 'Edit activity' : formMode === 'copy' ? 'Copy activity' : 'Create activity'}
              </h2>
              <button
                type="button"
                className="fc-btn fc-btn-ghost fc-btn-sm"
                onClick={() => setFormModalOpen(false)}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveActivity} noValidate>
              <div className="fc-modal-body">
                <div className="form-grid">
                  <div className="form-field full-width">
                    <label className="form-label" htmlFor="act-title">
                      Title *
                    </label>
                    <input
                      id="act-title"
                      type="text"
                      className="form-input"
                      placeholder="Independence Day rehearsal"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                    />
                    {errors.title ? <span className="form-error">{errors.title}</span> : null}
                  </div>

                  <div className="form-field">
                    <label className="form-label" htmlFor="act-club">
                      Club *
                    </label>
                    <select
                      id="act-club"
                      className="form-select"
                      value={clubId}
                      onChange={(e) => setClubId(e.target.value)}
                    >
                      <option value="">Select club</option>
                      {manageableClubs.map((club) => (
                        <option key={club.id} value={club.id}>
                          {club.name}
                        </option>
                      ))}
                    </select>
                    {errors.clubId ? <span className="form-error">{errors.clubId}</span> : null}
                  </div>

                  <div className="form-field">
                    <label className="form-label" htmlFor="act-mode">
                      Mode *
                    </label>
                    <select
                      id="act-mode"
                      className="form-select"
                      value={mode}
                      onChange={(e) => setMode(e.target.value)}
                    >
                      {MODES.map((item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="form-field">
                    <label className="form-label" htmlFor="act-date">
                      Date *
                    </label>
                    <input
                      id="act-date"
                      type="date"
                      className="form-input"
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                    />
                    {errors.date ? <span className="form-error">{errors.date}</span> : null}
                  </div>

                  <div className="form-field">
                    <label className="form-label" htmlFor="act-start-time">
                      Start time *
                    </label>
                    <input
                      id="act-start-time"
                      type="time"
                      className="form-input"
                      value={startTime}
                      onChange={(e) => setStartTime(e.target.value)}
                    />
                    {errors.startTime ? <span className="form-error">{errors.startTime}</span> : null}
                  </div>

                  <div className="form-field">
                    <label className="form-label" htmlFor="act-end-time">
                      End time
                    </label>
                    <input
                      id="act-end-time"
                      type="time"
                      className="form-input"
                      value={endTime}
                      onChange={(e) => setEndTime(e.target.value)}
                    />
                  </div>

                  {needsVenue ? (
                    <div className="form-field full-width">
                      <label className="form-label" htmlFor="act-venue">
                        Venue *
                      </label>
                      <ClubVenuePicker
                        value={{
                          address: venue,
                          lat: venueLat,
                          lng: venueLng,
                          placeId: venuePlaceId,
                        }}
                        onChange={(next) => {
                          setVenue(next.address || '');
                          setVenueLat(next.lat);
                          setVenueLng(next.lng);
                          setVenuePlaceId(next.placeId || '');
                        }}
                        error={errors.venue}
                      />
                    </div>
                  ) : null}

                  {needsLink ? (
                    <div className={`form-field ${needsVenue ? '' : 'full-width'}`}>
                      <label className="form-label" htmlFor="act-link">
                        Meeting link *
                      </label>
                      <input
                        id="act-link"
                        type="text"
                        className="form-input"
                        placeholder="https://meet.google.com/..."
                        value={meetingLink}
                        onChange={(e) => setMeetingLink(e.target.value)}
                      />
                      {errors.meetingLink ? <span className="form-error">{errors.meetingLink}</span> : null}
                    </div>
                  ) : null}

                  <div className="form-field">
                    <label className="form-label" htmlFor="act-incharge">
                      In-charge
                    </label>
                    <select
                      id="act-incharge"
                      className="form-select"
                      value={inChargeId}
                      onChange={(e) => setInChargeId(e.target.value)}
                    >
                      <option value="">Unassigned</option>
                      {state.people.map((person) => (
                        <option key={person.id} value={person.id}>
                          {person.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="form-field">
                    <label className="form-label" htmlFor="act-cap">
                      Capacity
                    </label>
                    <input
                      id="act-cap"
                      type="number"
                      min={1}
                      className="form-input"
                      value={capacity}
                      onChange={(e) => setCapacity(e.target.value)}
                    />
                  </div>

                  <div className="form-field full-width">
                    <label className="form-label" htmlFor="act-desc">
                      Description
                    </label>
                    <textarea
                      id="act-desc"
                      rows={3}
                      className="form-textarea"
                      placeholder="Agenda, what to bring, dress code"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                    />
                  </div>

                  <div className="form-field full-width">
                    <label className="form-label">Certificate template</label>
                    <p className="club-list-page__meta" style={{ marginBottom: 8 }}>
                      Certificates issued from this activity use {getCertificateTemplate(certificateTemplateId).label}.
                    </p>
                    <CertificateTemplatePicker value={certificateTemplateId} onChange={setCertificateTemplateId} />
                  </div>

                  {canAttachBudget ? (
                    <div className="form-field full-width">
                      <section className={`activity-budget-panel ${budgetEnabled ? 'is-open' : ''}`}>
                        <div className="activity-budget-panel__head">
                          <div className="activity-budget-panel__title">
                            <span className="activity-budget-panel__icon" aria-hidden>
                              <IndianRupee size={16} />
                            </span>
                            <div>
                              <h3>Event funding</h3>
                              <p>
                                {canDecideBudget
                                  ? 'As Institute / approver, you can set the spend for this activity here, then approve it on Budgets.'
                                  : 'Plan spend with the activity, then send it for Institute / Club Admin approval on Budgets.'}
                              </p>
                            </div>
                          </div>
                          <label className="activity-budget-toggle">
                            <input
                              type="checkbox"
                              checked={budgetEnabled}
                              onChange={(e) => {
                                const on = e.target.checked;
                                setBudgetEnabled(on);
                                if (on && !budgetPurpose.trim() && title.trim()) {
                                  setBudgetPurpose(
                                    `Materials, venue, and operating costs for “${title.trim()}”`
                                  );
                                }
                                setErrors((prev) => {
                                  const next = { ...prev };
                                  delete next.budgetPurpose;
                                  delete next.budgetLines;
                                  return next;
                                });
                              }}
                            />
                            <span>{canDecideBudget ? 'Set event budget' : 'Include budget request'}</span>
                          </label>
                        </div>

                        {budgetEnabled ? (
                          <div className="activity-budget-panel__body">
                            {budgetLocked ? (
                              <p className="activity-budget-note" style={{ marginBottom: 0 }}>
                                This event’s budget is already <strong>Approved</strong> ({formatInr(budgetTotal)}).
                                Approved spend can’t be edited here — raise a new ask from Budgets if costs change.
                              </p>
                            ) : null}

                            {!canDecideBudget ? (
                              <div className="form-field full-width">
                                <label className="form-label" htmlFor="act-budget-purpose">
                                  Justification *
                                </label>
                                <textarea
                                  id="act-budget-purpose"
                                  rows={2}
                                  className="form-textarea"
                                  placeholder="Why does this event need campus funds? Who benefits?"
                                  value={budgetPurpose}
                                  onChange={(e) => setBudgetPurpose(e.target.value)}
                                  disabled={budgetLocked}
                                />
                                {errors.budgetPurpose ? (
                                  <span className="form-error">{errors.budgetPurpose}</span>
                                ) : null}
                              </div>
                            ) : null}

                            <div className="activity-budget-lines">
                              <div className="activity-budget-lines__head">
                                <span>Cost breakdown</span>
                                <strong>{formatInr(budgetTotal)}</strong>
                              </div>

                              <div className="activity-budget-lines__table" role="table" aria-label="Budget line items">
                                <div className="activity-budget-lines__row activity-budget-lines__row--head" role="row">
                                  <span role="columnheader">Category</span>
                                  <span role="columnheader">What for</span>
                                  <span role="columnheader">Amount (₹)</span>
                                  <span role="columnheader" className="sr-only">
                                    Remove
                                  </span>
                                </div>
                                {budgetLines.map((line, index) => (
                                  <div className="activity-budget-lines__row" role="row" key={`budget-line-${index}`}>
                                    <select
                                      className="form-select"
                                      aria-label={`Category for line ${index + 1}`}
                                      value={line.category}
                                      onChange={(e) => updateBudgetLine(index, { category: e.target.value })}
                                      disabled={budgetLocked}
                                    >
                                      {BUDGET_CATEGORIES.map((category) => (
                                        <option key={category} value={category}>
                                          {category}
                                        </option>
                                      ))}
                                    </select>
                                    <input
                                      type="text"
                                      className="form-input"
                                      placeholder="e.g. Hall booking, snacks for 80"
                                      aria-label={`Description for line ${index + 1}`}
                                      value={line.description}
                                      onChange={(e) => updateBudgetLine(index, { description: e.target.value })}
                                      disabled={budgetLocked}
                                    />
                                    <input
                                      type="number"
                                      min={0}
                                      step={1}
                                      className="form-input"
                                      placeholder="0"
                                      aria-label={`Amount for line ${index + 1}`}
                                      value={line.amount}
                                      onChange={(e) => updateBudgetLine(index, { amount: e.target.value })}
                                      disabled={budgetLocked}
                                    />
                                    <button
                                      type="button"
                                      className="club-icon-btn"
                                      title="Remove line"
                                      aria-label={`Remove budget line ${index + 1}`}
                                      onClick={() => removeBudgetLine(index)}
                                      disabled={budgetLocked || budgetLines.length <= 1}
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  </div>
                                ))}
                              </div>

                              {errors.budgetLines ? (
                                <span className="form-error">{errors.budgetLines}</span>
                              ) : null}

                              {!budgetLocked ? (
                                <div className="activity-budget-lines__footer">
                                  <button
                                    type="button"
                                    className="fc-btn fc-btn-outline fc-btn-sm"
                                    onClick={addBudgetLine}
                                  >
                                    <Plus size={14} /> Add line
                                  </button>
                                  <p className="activity-budget-note">
                                    {canDecideBudget
                                      ? 'Saves as a Draft linked to this activity. Open Budgets to approve it when you’re ready to release funds.'
                                      : 'Saves as a Requested budget. Institute (or Club Admin / SSE) must approve spend on Budgets.'}
                                  </p>
                                </div>
                              ) : null}
                            </div>
                          </div>
                        ) : (
                          <p className="activity-budget-panel__hint">
                            {canDecideBudget
                              ? 'Leave off if this event needs no campus money.'
                              : 'Leave off if the event needs no campus money (room already booked, no refreshments, etc.).'}
                          </p>
                        )}
                      </section>
                    </div>
                  ) : null}
                </div>
              </div>
              <div className="fc-modal-footer">
                <button type="button" className="fc-btn fc-btn-outline fc-btn-sm" onClick={() => setFormModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="fc-btn fc-btn-primary fc-btn-sm">
                  {formMode === 'edit'
                    ? budgetEnabled
                      ? canDecideBudget
                        ? 'Save activity & budget'
                        : 'Save activity & request'
                      : 'Save changes'
                    : formMode === 'copy'
                      ? budgetEnabled
                        ? canDecideBudget
                          ? 'Create copy with budget'
                          : 'Create copy with request'
                        : 'Create copy'
                      : budgetEnabled
                        ? canDecideBudget
                          ? 'Save activity & budget'
                          : 'Save activity & request'
                        : 'Save activity'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminActivitiesPage;
