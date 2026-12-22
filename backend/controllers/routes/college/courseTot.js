const express = require('express');
const mongoose = require('mongoose');
const { isCollege } = require('../../../helpers');
const { CourseTot, Courses, CoursesCopy, College, SessionPlan } = require('../../models');
const { mapSessionToClient } = require('./sessionPlan');

const router = express.Router();
const { ObjectId } = mongoose.Types;

const TOT_PASS_PERCENT_DEFAULT = 40;
const TOT_MAX_ATTEMPTS_DEFAULT = 3;
const TOT_MAX_ATTEMPTS_CAP = 20;

const toObjectId = (value) => {
  if (!value) return null;
  const str = String(value);
  if (!ObjectId.isValid(str)) return null;
  return new ObjectId(str);
};

const normalizePassPercentage = (value, fallback = TOT_PASS_PERCENT_DEFAULT) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(100, Math.max(1, Math.round(n)));
};

const normalizeMaxAttempts = (value, fallback = TOT_MAX_ATTEMPTS_DEFAULT) => {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback === 0 ? 0 : fallback;
  return Math.min(TOT_MAX_ATTEMPTS_CAP, Math.max(1, Math.round(n)));
};

const copyQuestions = (items = []) => (Array.isArray(items) ? items : [])
  .map((item) => ({
    question: String(item.question || '').trim(),
    options: Array.isArray(item.options) ? item.options.map((option) => String(option || '')) : [],
    correctIndex: Number(item.correctIndex) || 0,
    marks: Number(item.marks) > 0 ? Number(item.marks) : 1,
  }))
  .filter((item) => item.question && item.options.some((option) => option.trim()));

const resolveCollege = async (req) => {
  if (req.college?._id) return req.college;
  const college = await College.findOne({ '_concernPerson._id': req.user._id });
  if (!college) throw new Error('College not found');
  return college;
};

const assertCourse = async (collegeId, courseId) => {
  const courseFilter = {
    _id: courseId,
    isDeleted: { $ne: true },
    $or: [{ college: collegeId }, { college: null }, { college: { $exists: false } }],
  };
  const course = await Courses.findOne(courseFilter).select('_id name').lean()
    || await CoursesCopy.findOne(courseFilter).select('_id name').lean();
  if (!course) {
    const err = new Error('Course not found');
    err.statusCode = 404;
    throw err;
  }
  return course;
};

const sessionCountsForCourse = async (collegeId, courseId) => {
  const rows = await SessionPlan.aggregate([
    {
      $match: {
        college: collegeId,
        course: courseId,
        isDeleted: false,
        sourceTot: { $ne: null },
      },
    },
    { $group: { _id: '$sourceTot', count: { $sum: 1 } } },
  ]);
  const map = {};
  rows.forEach((row) => {
    map[String(row._id)] = row.count;
  });
  return map;
};

const mapTot = (doc, sessionCount = 0) => {
  const item = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  return {
    id: String(item._id),
    _id: String(item._id),
    course: item.course ? String(item.course) : '',
    name: item.name || '',
    totTrainingMethod: item.totTrainingMethod || '',
    totPassPercentage: normalizePassPercentage(item.totPassPercentage),
    totMaxAttempts: normalizeMaxAttempts(item.totMaxAttempts, 0),
    totQuestionBank: item.totQuestionBank || [],
    sessionCount,
  };
};

const applyTemplate = (session, tot) => {
  session.includeTot = true;
  session.totUseSameTopics = true;
  session.totTopicCovered = '';
  session.totTrainingMethod = tot.totTrainingMethod || '';
  session.totQuestionBank = copyQuestions(tot.totQuestionBank);
  session.totQuestionBankLastUpdated = new Date();
  session.totPassPercentage = normalizePassPercentage(tot.totPassPercentage);
  session.totMaxAttempts = normalizeMaxAttempts(tot.totMaxAttempts, 0);
  session.sourceTot = tot._id;
  session.sourceTotName = tot.name || '';
  session.markModified('totQuestionBank');
};

const clearTemplate = (session) => {
  session.includeTot = false;
  session.totQuestionBank = [];
  session.totQuestionBankLastUpdated = new Date();
  session.sourceTot = null;
  session.sourceTotName = '';
  session.markModified('totQuestionBank');
};

const syncLinkedSessions = async (tot) => {
  const sessions = await SessionPlan.find({
    college: tot.college,
    course: tot.course,
    sourceTot: tot._id,
    isDeleted: false,
  });
  for (const session of sessions) {
    applyTemplate(session, tot);
    await session.save();
  }
  return sessions;
};

router.use(isCollege);

// GET /college/course-tots?courseId=
router.get('/', async (req, res) => {
  try {
    const college = await resolveCollege(req);
    const courseId = toObjectId(req.query.courseId);
    if (!courseId) {
      return res.status(400).json({ status: false, message: 'courseId is required' });
    }
    await assertCourse(college._id, courseId);

    const tots = await CourseTot.find({
      college: college._id,
      course: courseId,
      isDeleted: false,
    }).sort({ createdAt: 1 });

    const counts = await sessionCountsForCourse(college._id, courseId);
    return res.json({
      status: true,
      data: tots.map((item) => mapTot(item, counts[String(item._id)] || 0)),
    });
  } catch (err) {
    console.error('GET /college/course-tots', err);
    return res.status(err.statusCode || 400).json({ status: false, message: err.message || 'Failed to load TOTs' });
  }
});

// POST /college/course-tots
router.post('/', async (req, res) => {
  try {
    const college = await resolveCollege(req);
    const courseId = toObjectId(req.body.courseId);
    const name = String(req.body.name || '').trim();
    const questions = copyQuestions(req.body.totQuestionBank);
    if (!courseId) {
      return res.status(400).json({ status: false, message: 'courseId is required' });
    }
    if (!name) {
      return res.status(400).json({ status: false, message: 'TOT name is required' });
    }
    if (!questions.length) {
      return res.status(400).json({ status: false, message: 'Add at least one MCQ with an option' });
    }
    await assertCourse(college._id, courseId);

    const created = await CourseTot.create({
      college: college._id,
      course: courseId,
      name,
      totTrainingMethod: String(req.body.totTrainingMethod || '').trim(),
      totPassPercentage: normalizePassPercentage(req.body.totPassPercentage),
      totMaxAttempts: normalizeMaxAttempts(req.body.totMaxAttempts, TOT_MAX_ATTEMPTS_DEFAULT),
      totQuestionBank: questions,
      createdBy: req.user._id,
    });

    return res.status(201).json({
      status: true,
      message: 'TOT created',
      data: mapTot(created, 0),
    });
  } catch (err) {
    console.error('POST /college/course-tots', err);
    return res.status(err.statusCode || 400).json({ status: false, message: err.message || 'Failed to create TOT' });
  }
});

// PUT /college/course-tots/:id — also refreshes sessions still linked to this TOT
router.put('/:id', async (req, res) => {
  try {
    const college = await resolveCollege(req);
    const tot = await CourseTot.findOne({
      _id: req.params.id,
      college: college._id,
      isDeleted: false,
    });
    if (!tot) {
      return res.status(404).json({ status: false, message: 'TOT not found' });
    }

    if (req.body.name !== undefined) {
      const name = String(req.body.name || '').trim();
      if (!name) {
        return res.status(400).json({ status: false, message: 'TOT name is required' });
      }
      tot.name = name;
    }
    if (req.body.totTrainingMethod !== undefined) {
      tot.totTrainingMethod = String(req.body.totTrainingMethod || '').trim();
    }
    if (req.body.totPassPercentage !== undefined) {
      tot.totPassPercentage = normalizePassPercentage(req.body.totPassPercentage);
    }
    if (req.body.totMaxAttempts !== undefined) {
      tot.totMaxAttempts = normalizeMaxAttempts(req.body.totMaxAttempts, TOT_MAX_ATTEMPTS_DEFAULT);
    }
    if (req.body.totQuestionBank !== undefined) {
      const questions = copyQuestions(req.body.totQuestionBank);
      if (!questions.length) {
        return res.status(400).json({ status: false, message: 'Add at least one MCQ with an option' });
      }
      tot.totQuestionBank = questions;
      tot.markModified('totQuestionBank');
    }

    await tot.save();
    const sessions = await syncLinkedSessions(tot);
    const counts = await sessionCountsForCourse(college._id, tot.course);

    return res.json({
      status: true,
      message: sessions.length
        ? `TOT updated on ${sessions.length} session${sessions.length === 1 ? '' : 's'}`
        : 'TOT updated',
      data: mapTot(tot, counts[String(tot._id)] || sessions.length),
      sessions: sessions.map(mapSessionToClient),
    });
  } catch (err) {
    console.error('PUT /college/course-tots/:id', err);
    return res.status(err.statusCode || 400).json({ status: false, message: err.message || 'Failed to update TOT' });
  }
});

// POST /college/course-tots/:id/assign
// mode "set" makes the checklist the full set. mode "add" only applies to the given sessions.
router.post('/:id/assign', async (req, res) => {
  try {
    const college = await resolveCollege(req);
    const tot = await CourseTot.findOne({
      _id: req.params.id,
      college: college._id,
      isDeleted: false,
    });
    if (!tot) {
      return res.status(404).json({ status: false, message: 'TOT not found' });
    }
    if (!copyQuestions(tot.totQuestionBank).length) {
      return res.status(400).json({ status: false, message: 'Add at least one MCQ before assigning this TOT' });
    }

    const requestedIds = Array.isArray(req.body?.sessionIds) ? req.body.sessionIds : null;
    if (!requestedIds) {
      return res.status(400).json({ status: false, message: 'sessionIds is required' });
    }
    const mode = req.body?.mode === 'set' ? 'set' : 'add';
    const selectedIds = [...new Set(requestedIds.map((id) => String(id || '')).filter((id) => ObjectId.isValid(id)))];

    const sessions = await SessionPlan.find({
      college: college._id,
      course: tot.course,
      isDeleted: false,
    });
    const byId = new Map(sessions.map((session) => [String(session._id), session]));
    const missing = selectedIds.filter((id) => !byId.has(id));
    if (missing.length) {
      return res.status(400).json({ status: false, message: 'One or more sessions were not found on this course' });
    }

    const touched = [];
    for (const id of selectedIds) {
      const session = byId.get(id);
      applyTemplate(session, tot);
      await session.save();
      touched.push(session);
    }

    if (mode === 'set') {
      const selected = new Set(selectedIds);
      for (const session of sessions) {
        if (selected.has(String(session._id))) continue;
        if (!session.sourceTot || String(session.sourceTot) !== String(tot._id)) continue;
        clearTemplate(session);
        await session.save();
        touched.push(session);
      }
    }

    const counts = await sessionCountsForCourse(college._id, tot.course);
    return res.json({
      status: true,
      message: selectedIds.length
        ? `TOT assigned to ${selectedIds.length} session${selectedIds.length === 1 ? '' : 's'}`
        : 'TOT removed from these sessions',
      data: mapTot(tot, counts[String(tot._id)] || 0),
      sessions: touched.map(mapSessionToClient),
    });
  } catch (err) {
    console.error('POST /college/course-tots/:id/assign', err);
    return res.status(err.statusCode || 400).json({ status: false, message: err.message || 'Failed to assign TOT' });
  }
});

// DELETE /college/course-tots/:id — sessions keep the copied questions, but stop tracking this TOT
router.delete('/:id', async (req, res) => {
  try {
    const college = await resolveCollege(req);
    const tot = await CourseTot.findOne({
      _id: req.params.id,
      college: college._id,
      isDeleted: false,
    });
    if (!tot) {
      return res.status(404).json({ status: false, message: 'TOT not found' });
    }

    tot.isDeleted = true;
    tot.status = false;
    await tot.save();

    const sessions = await SessionPlan.find({
      college: college._id,
      course: tot.course,
      sourceTot: tot._id,
      isDeleted: false,
    });
    for (const session of sessions) {
      session.sourceTot = null;
      session.sourceTotName = '';
      await session.save();
    }

    return res.json({
      status: true,
      message: 'TOT deleted',
      sessions: sessions.map(mapSessionToClient),
    });
  } catch (err) {
    console.error('DELETE /college/course-tots/:id', err);
    return res.status(err.statusCode || 400).json({ status: false, message: err.message || 'Failed to delete TOT' });
  }
});

module.exports = router;
