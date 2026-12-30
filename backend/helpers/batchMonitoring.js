const dateKey = (date) => date ? new Date(date).toISOString().slice(0, 10) : '';
const portalDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' });
const todayKey = () => portalDate.format(new Date());
const inRange = (date, { from, to }) => Boolean(date && (!from || date >= from) && (!to || date <= to));

function summarizeDelivery(batchId, plans, trainingSessions, bookedDatesBySession, period, today) {
  const sessions = [...plans, ...trainingSessions].map((session) => {
    // A course plan may be referred to multiple batches. Use delivery dates only for its owning batch.
    const ownsDelivery = String(session.batch) === batchId;
    const scheduled = bookedDatesBySession.get(String(session._id)) || (ownsDelivery ? dateKey(session.sessionDate) : '');
    const completedDate = ownsDelivery && session.completedAt ? portalDate.format(new Date(session.completedAt)) : '';
    const workflow = String(session.workflowStatus || session.status || '').toLowerCase();
    const cancelled = ownsDelivery && ['cancelled', 'canceled'].includes(workflow);
    const completed = ownsDelivery && !cancelled && workflow === 'completed';
    const status = cancelled ? 'Cancelled' : completed ? 'Completed' : !scheduled ? 'Unscheduled'
      : scheduled < today ? 'Overdue' : scheduled === today ? 'Due today' : 'Scheduled';
    return { id: String(session._id), title: session.title || 'Untitled session', scheduled, completedDate, status };
  }).sort((a, b) => (a.scheduled || '9999').localeCompare(b.scheduled || '9999') || a.title.localeCompare(b.title));

  const assigned = sessions.filter((session) => session.status !== 'Cancelled');
  return {
    sessions,
    delivery: {
      assigned: assigned.length,
      completed: assigned.filter((session) => session.status === 'Completed').length,
      due: assigned.filter((session) => session.scheduled <= today && inRange(session.scheduled, period)).length,
      dueToday: assigned.filter((session) => session.status === 'Due today' && inRange(session.scheduled, period)).length,
      completedInPeriod: assigned.filter((session) => session.status === 'Completed' && inRange(session.completedDate, period)).length,
      overdue: assigned.filter((session) => session.status === 'Overdue' && inRange(session.scheduled, period)).length,
      unscheduled: assigned.filter((session) => session.status === 'Unscheduled').length,
    },
  };
}

function summarizeAttendance(enrollments, records, sessions, period, today, includeRows) {
  const days = new Set();
  const sessionIdsWithAttendance = new Set(records.map((record) => String(record.session)));
  const marksByDay = new Map();
  for (const record of records) {
    const day = dateKey(record.attendanceDate);
    if (!inRange(day, period) || day > today) continue;
    days.add(day);
    const key = `${day}/${record.appliedCourse}`;
    const status = record.status;
    if (status === 'Present' || status === 'Absent') marksByDay.set(key, status);
  }

  for (const session of sessions) {
    if (session.status !== 'Completed' || sessionIdsWithAttendance.has(session.id)) continue;
    const day = session.scheduled || session.completedDate;
    if (inRange(day, period) && day <= today) days.add(day);
  }

  const eligibility = enrollments.map((enrollment) => ({
    id: String(enrollment._id),
    joined: dateKey(enrollment.batchAssignedAt),
    left: enrollment.dropout ? dateKey(enrollment.dropoutDate) : '',
    dropout: enrollment.dropout,
  }));
  const attendance = { present: 0, absent: 0, unmarked: 0 };
  const attendanceDays = [];
  const attendanceRows = [];
  for (const day of [...days].sort().reverse()) {
    const totals = { date: day, present: 0, absent: 0, unmarked: 0 };
    for (const { id, joined, left, dropout } of eligibility) {
      const status = marksByDay.get(`${day}/${id}`);
      if (status === 'Dropout') continue;
      if (!status && ((joined && joined > day) || (left && left <= day) || (dropout && !left))) continue;
      const bucket = status ? status.toLowerCase() : 'unmarked';
      totals[bucket] += 1;
      attendance[bucket] += 1;
      if (includeRows) attendanceRows.push({ date: day, enrollmentId: id, status: status || 'Unmarked' });
    }
    attendanceDays.push(totals);
  }

  const marked = attendance.present + attendance.absent;
  const expected = marked + attendance.unmarked;
  return {
    attendance: {
      ...attendance,
      rate: marked ? 100 * attendance.present / marked : null,
      coverage: expected ? 100 * marked / expected : null,
    },
    attendanceDays,
    attendanceRows,
  };
}

module.exports = { summarizeDelivery, summarizeAttendance, dateKey, todayKey, inRange };
