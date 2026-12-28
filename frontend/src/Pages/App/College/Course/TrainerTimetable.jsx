import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import './trainerTimetable.css';

const MOBILE_QUERY = '(max-width: 767px)';
const useMobileTimetable = () => {
  const [isMobile, setIsMobile] = useState(() => (
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia(MOBILE_QUERY).matches
      : false
  ));
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const media = window.matchMedia(MOBILE_QUERY);
    const update = () => setIsMobile(media.matches);
    update();
    if (media.addEventListener) media.addEventListener('change', update);
    else media.addListener(update);
    return () => {
      if (media.removeEventListener) media.removeEventListener('change', update);
      else media.removeListener(update);
    };
  }, []);
  return isMobile;
};

const dateKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const mondayOf = (value) => {
  const date = new Date(value);
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() - (date.getDay() + 6) % 7);
  return date;
};
const addDays = (value, count) => {
  const date = new Date(value);
  date.setDate(date.getDate() + count);
  return date;
};

export default function TrainerTimetable({ backendUrl, token, sessions = [], onSelect, onScheduleLoaded, selectedDate = '', onDateChange }) {
  const [week, setWeek] = useState(() => mondayOf(selectedDate ? `${selectedDate}T12:00:00` : new Date()));
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [batch, setBatch] = useState('');
  const isMobile = useMobileTimetable();
  const days = useMemo(() => Array.from({ length: 7 }, (_, index) => addDays(week, index)), [week]);
  const from = dateKey(days[0]);
  const to = dateKey(days[6]);

  // Keep the visible week in sync with the selected date (day arrows, day headers, class clicks).
  useEffect(() => {
    if (!selectedDate) return;
    const target = mondayOf(`${selectedDate}T12:00:00`);
    if (dateKey(target) === from) return;
    setWeek(target);
    setBatch('');
  }, [selectedDate, from]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setBookings([]);
    const load = async () => {
      try {
        if (!token) throw new Error('Sign in to view your timetable.');
        const response = await axios.get(`${backendUrl}/college/timetable/my-bookings`, {
          headers: { 'x-auth': token }, params: { from, to }, signal: controller.signal,
        });
        if (!response.data?.status) throw new Error(response.data?.message || 'Could not load timetable');
        if (controller.signal.aborted) return;
        const rows = response.data.data || [];
        setBookings(rows);
        onScheduleLoaded(rows);
      } catch (err) {
        if (!controller.signal.aborted) setError(err.response?.data?.message || err.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    load();
    return () => controller.abort();
  }, [backendUrl, token, from, to, refresh, onScheduleLoaded]);

  useEffect(() => {
    const update = () => setRefresh((value) => value + 1);
    window.addEventListener('focus', update);
    const timer = window.setInterval(update, 60000);
    return () => { window.removeEventListener('focus', update); window.clearInterval(timer); };
  }, []);

  const schedule = useMemo(() => {
    const planClasses = (sessions || []).flatMap((session) => {
      const raw = String(session.sessionDate || '');
      const sessionDay = /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : '';
      if (!sessionDay || sessionDay < from || sessionDay > to || !session.startTime || !session.endTime) return [];
      return [{
        _id: `plan-${session.id || session._id}-${sessionDay}-${session.startTime}`,
        assignmentId: session.assignmentId || '',
        sessionId: String(session.id || session._id || ''),
        title: session.title || 'Untitled session',
        topic: session.topicCovered || session.title || '',
        batchId: String(session.batch || ''),
        batchName: session.batchCode || 'Batch',
        dateKey: sessionDay,
        startTime: session.startTime,
        endTime: session.endTime,
        track: session.timetableType || 'course',
        period: 'Session',
        fromSessionDate: true,
      }];
    });
    const booked = new Set(bookings.map((row) => `${row.sessionId}|${row.dateKey}|${row.startTime}`));
    return [
      ...bookings,
      ...planClasses.filter((row) => !booked.has(`${row.sessionId}|${row.dateKey}|${row.startTime}`)),
    ];
  }, [bookings, sessions, from, to]);

  const batches = [...new Map(schedule.map((row) => [row.batchId, row.batchName])).entries()];
  const visible = schedule.filter((row) => !batch || row.batchId === batch);
  const ranges = [...new Set(visible.map((row) => `${row.startTime}|${row.endTime}`))].sort();
  const today = dateKey(new Date());
  const changeWeek = (offset) => {
    setWeek((value) => addDays(value, offset));
    setBatch('');
    if (selectedDate && onDateChange) onDateChange(dateKey(addDays(new Date(`${selectedDate}T12:00:00`), offset)));
  };
  const goToThisWeek = () => {
    setWeek(mondayOf(new Date()));
    setBatch('');
    if (selectedDate && onDateChange) onDateChange(today);
  };
  // Move the selected date one day at a time; the visible week follows the date.
  const changeDay = (offset) => {
    if (!onDateChange) { changeWeek(offset); return; }
    const base = new Date(`${(selectedDate || today)}T12:00:00`);
    onDateChange(dateKey(addDays(base, offset)));
  };
  const toggleDate = (key) => { if (onDateChange) onDateChange(key === selectedDate ? '' : key); };
  const selectedLabel = selectedDate
    ? new Date(`${selectedDate}T12:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
    : '';
  const mobileDate = selectedDate || today;
  const mobileDayClasses = visible
    .filter((row) => row.dateKey === mobileDate)
    .sort((a, b) => String(a.startTime).localeCompare(String(b.startTime)));
  const classTitle = (row) => [row.period, row.title, row.topic, row.batchName, `${row.startTime}?${row.endTime}`].filter(Boolean).join(' ? ');

  return (
    <section className={`trainer-tt${isMobile ? ' trainer-tt--mobile' : ''}`} aria-label="My weekly class timetable">
      <div className="trainer-tt__toolbar">
        <div className="trainer-tt__intro"><h2>My Class Timetable</h2><p>Choose a class to view its topic, study material and attendance.</p></div>
        <div className="trainer-tt__controls">
          <button type="button" aria-label="Previous week" title="Previous week" onClick={() => changeWeek(-7)}>«</button>
          <button type="button" aria-label="Previous day" title="Previous day" onClick={() => changeDay(-1)}>‹</button>
          <strong title={`Week: ${days[0].toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} – ${days[6].toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`}>
            {selectedLabel || `${days[0].toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} – ${days[6].toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`}
          </strong>
          <button type="button" aria-label="Next day" title="Next day" onClick={() => changeDay(1)}>›</button>
          <button type="button" aria-label="Next week" title="Next week" onClick={() => changeWeek(7)}>»</button>
          <button type="button" onClick={goToThisWeek}>Today</button>
          <button type="button" onClick={() => setRefresh((value) => value + 1)}>Refresh</button>
        </div>
      </div>
      <div className="trainer-tt__legend">
        <span>{loading ? 'Loading classes…' : `${visible.length} scheduled classes`}</span>
        <label>Batch <select value={batch} onChange={(event) => setBatch(event.target.value)}><option value="">All batches</option>{batches.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
      </div>
      {error ? <div className="trainer-tt__empty" role="alert">{error} <button type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</button></div> : isMobile ? (
        <div className="trainer-tt__mobile" aria-busy={loading}>
          <div className="trainer-tt__days" role="tablist" aria-label="Days of this week">
            {days.map((day) => {
              const key = dateKey(day);
              const count = visible.filter((row) => row.dateKey === key).length;
              return (
                <button
                  type="button"
                  role="tab"
                  key={key}
                  className={`trainer-tt__daychip${key === today ? ' is-today' : ''}${key === mobileDate ? ' is-selected' : ''}`}
                  aria-selected={key === mobileDate}
                  onClick={() => { if (onDateChange) onDateChange(key); }}
                >
                  <span>{day.toLocaleDateString('en-IN', { weekday: 'short' })}</span>
                  <strong>{day.toLocaleDateString('en-IN', { day: 'numeric' })}</strong>
                  {key === today && <small>Today</small>}
                  {count > 0 && <em>{count}</em>}
                </button>
              );
            })}
          </div>
          <div className="trainer-tt__agenda" role="region" aria-label="Classes for the selected day">
            {loading ? <div className="trainer-tt__empty">Loading timetable…</div> : mobileDayClasses.length ? mobileDayClasses.map((row) => (
              <button type="button" className={`trainer-tt__class trainer-tt__class--agenda trainer-tt__class--${row.track}`} key={row._id} title={classTitle(row)} onClick={() => onSelect(row)}>
                <small>{row.startTime}<span>to {row.endTime}</span></small>
                <strong title={row.title}>{row.title || 'Untitled session'}</strong>
                <span title={row.batchName}>{row.batchName}</span>
                <em>View class →</em>
              </button>
            )) : <div className="trainer-tt__empty">{selectedDate || mobileDate ? 'No classes scheduled for this day.' : 'No classes scheduled for this week.'}</div>}
          </div>
        </div>
      ) : (
        <div className="trainer-tt__scroll" aria-busy={loading} tabIndex={0} role="region" aria-label="Weekly timetable, scroll for more classes">
          <table className="trainer-tt__table">
            <thead><tr><th scope="col">Time</th>{days.map((day) => <th scope="col" key={dateKey(day)} className={`${dateKey(day) === today ? 'is-today' : ''} ${dateKey(day) === selectedDate ? 'is-selected' : ''}`.trim()} aria-selected={dateKey(day) === selectedDate}><button type="button" className="trainer-tt__day" title={dateKey(day) === selectedDate ? 'Showing this date – click to show all dates' : 'Show sessions of this date'} onClick={() => toggleDate(dateKey(day))}><span>{day.toLocaleDateString('en-IN', { weekday: 'short' })}</span><strong>{day.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</strong>{dateKey(day) === today && <small>Today</small>}</button></th>)}</tr></thead>
            <tbody>{ranges.map((range) => {
              const [start, end] = range.split('|');
              return <tr key={range}><th scope="row">{start}<span>to {end}</span></th>{days.map((day) => {
                const rows = visible.filter((row) => row.dateKey === dateKey(day) && row.startTime === start && row.endTime === end);
                return <td key={dateKey(day)} className={`${dateKey(day) === today ? 'is-today' : ''} ${dateKey(day) === selectedDate ? 'is-selected' : ''}`.trim()}>{rows.length ? rows.map((row) => <button type="button" className={`trainer-tt__class trainer-tt__class--${row.track}`} key={row._id} title={classTitle(row)} onClick={() => onSelect(row)}><small>{row.period || 'Class'} · {row.track}</small><strong title={row.title}>{row.title || 'Untitled session'}</strong><span title={row.batchName}>{row.batchName}</span><em>View class →</em></button>) : <span className="trainer-tt__free">—</span>}</td>;
              })}</tr>;
            })}{!ranges.length && <tr><td colSpan={8} className="trainer-tt__empty">{loading ? 'Loading timetable…' : 'No classes scheduled for this week.'}</td></tr>}</tbody>
          </table>
        </div>
      )}
      {!isMobile && !loading && !error && ranges.length > 5 && <div className="trainer-tt__scroll-note">Scroll inside the timetable for more classes ? Click a class for details</div>}
    </section>
  );
}
