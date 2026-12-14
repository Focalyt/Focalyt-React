const { Router } = require('express');
const { isValidObjectId } = require('mongoose');
const {
  Batch, AppliedCourses, BatchSessionAssignment, SessionPlan, TrainingSession, SessionAttendance, TimetableBooking,
} = require('../../models');
const { applyBatchListScope, isSeniorTrainer, seesAllTrainingBatches } = require('../../../helpers/trainingTeam');
const { summarizeDelivery, summarizeAttendance, todayKey } = require('../../../helpers/batchMonitoring');

const router = Router();
const dateIsValid = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

function groupByBatch(items) {
  const groups = new Map();
  for (const item of items) {
    const batch = String(item.batch);
    if (!groups.has(batch)) groups.set(batch, []);
    groups.get(batch).push(item);
  }
  return groups;
}

async function getMonitoring(req, res) {
  const college = req.college?._id;
  const canManageBatches = seesAllTrainingBatches(req.user);
  if (!college || (!canManageBatches && !isSeniorTrainer(req.user))) {
    return res.status(403).json({ status: false, message: 'You do not have access to batch monitoring.' });
  }

  const { batchId } = req.params;
  const { from, to } = req.query;
  if ((from !== undefined && !dateIsValid(from)) || (to !== undefined && !dateIsValid(to)) || (from && to && from > to)) {
    return res.status(400).json({ status: false, message: 'Enter a valid reporting period.' });
  }
  if (batchId && !isValidObjectId(batchId)) {
    return res.status(400).json({ status: false, message: 'Invalid batch.' });
  }

  try {
    const filter = applyBatchListScope({ college, ...(batchId ? { _id: batchId } : {}) }, req.user);
    const batches = await Batch.find(filter)
      .select('name status courseId centerId trainers seniorTrainer startDate endDate')
      .populate({
        path: 'courseId', select: 'name vertical project', match: { college },
        populate: { path: 'vertical project', select: 'name' },
      })
      .populate('centerId', 'name')
      .populate('trainers seniorTrainer', 'name')
      .sort({ startDate: -1, name: 1 }).lean();
    if (!batches.length) {
      return batchId ? res.status(404).json({ status: false, message: 'Batch not found.' })
        : res.json({ status: true, data: [], canManageBatches });
    }

    const batchIds = batches.map((batch) => batch._id);
    const batchScope = { $in: batchIds };
    const rosterQuery = AppliedCourses.find({
      batch: batchScope,
      $or: [{ isBatchAssigned: true }, { admissionDone: true }],
    }).select('batch batchAssignedAt dropout dropoutDate _candidate');
    if (batchId) rosterQuery.populate('_candidate', 'name');

    const planFields = 'batch course title sessionDate workflowStatus completedAt';
    const [roster, assignments, ownedPlans, trainingSessions, attendance] = await Promise.all([
      rosterQuery.lean(),
      BatchSessionAssignment.find({ batch: batchScope }).select('batch session').lean(),
      SessionPlan.find({ college, batch: batchScope, isDeleted: false }).select(planFields).lean(),
      TrainingSession.find({ college, batch: batchScope }).select('batch title sessionDate status completedAt').lean(),
      SessionAttendance.find({ batch: batchScope }).select('batch session appliedCourse attendanceDate status').lean(),
    ]);

    const plansById = new Map(ownedPlans.map((plan) => [String(plan._id), plan]));
    const referredIds = [...new Set(assignments.map((item) => String(item.session)))].filter((id) => !plansById.has(id));
    const [referredPlans, bookings] = await Promise.all([
      referredIds.length ? SessionPlan.find({ college, _id: { $in: referredIds }, isDeleted: false }).select(planFields).lean() : [],
      assignments.length ? TimetableBooking.find({
        batchSessionAssignment: { $in: assignments.map((assignment) => assignment._id) }, status: 'active',
      }).select('batchSessionAssignment timetableDay')
        .populate({ path: 'timetableDay', select: 'batch dateKey', match: { college } }).lean() : [],
    ]);
    for (const plan of referredPlans) plansById.set(String(plan._id), plan);
    const daysByAssignment = new Map(bookings.map((booking) => [String(booking.batchSessionAssignment), booking.timetableDay]));

    const rosterByBatch = groupByBatch(roster);
    const assignmentsByBatch = groupByBatch(assignments);
    const ownedPlansByBatch = groupByBatch(ownedPlans);
    const trainingByBatch = groupByBatch(trainingSessions);
    const attendanceByBatch = groupByBatch(attendance);
    const period = { from, to };
    const today = todayKey();
    const data = batches.map((batch) => {
      const id = String(batch._id);
      const enrollments = rosterByBatch.get(id) || [];
      const batchAssignments = assignmentsByBatch.get(id) || [];
      const batchPlans = new Map((ownedPlansByBatch.get(id) || []).map((plan) => [String(plan._id), plan]));
      const bookedDates = new Map();
      for (const assignment of batchAssignments) {
        const plan = plansById.get(String(assignment.session));
        if (plan && String(plan.course) === String(batch.courseId?._id || batch.courseId)) {
          batchPlans.set(String(plan._id), plan);
          const day = daysByAssignment.get(String(assignment._id));
          if (String(day?.batch) === id) bookedDates.set(String(plan._id), day.dateKey);
        }
      }
      const { sessions, delivery } = summarizeDelivery(id, [...batchPlans.values()], trainingByBatch.get(id) || [], bookedDates, period, today);
      const { attendance: marks, attendanceDays, attendanceRows } = summarizeAttendance(
        enrollments, attendanceByBatch.get(id) || [], sessions, period, today, Boolean(batchId)
      );
      const summary = {
        id, name: batch.name, status: batch.status, course: batch.courseId, center: batch.centerId,
        trainers: batch.trainers, seniorTrainer: batch.seniorTrainer,
        startDate: batch.startDate, endDate: batch.endDate,
        enrolled: enrollments.length, dropouts: enrollments.filter((student) => student.dropout).length,
        delivery, attendance: marks,
      };
      if (!batchId) return summary;
      const students = enrollments.map((student) => ({
        id: String(student._id), name: student._candidate?.name || 'Unnamed student', dropout: Boolean(student.dropout),
        joined: student.batchAssignedAt, dropoutDate: student.dropoutDate,
      })).sort((a, b) => a.name.localeCompare(b.name));
      return { ...summary, sessions, students, attendanceDays, attendanceRows };
    });

    return res.json({ status: true, data: batchId ? data[0] : data, canManageBatches });
  } catch (error) {
    console.error('Failed to load batch monitoring', error);
    return res.status(500).json({ status: false, message: 'Unable to load batch monitoring.' });
  }
}

router.get('/overview', getMonitoring);
router.get('/batches/:batchId', getMonitoring);

module.exports = router;
