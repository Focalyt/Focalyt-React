const express = require('express');
const mongoose = require('mongoose');
const moment = require('moment');
const path = require('path');
const fs = require('fs');
const XLSX = require('xlsx');
const router = express.Router();
const { isCollege } = require('../../../helpers');
const StatusHr = require('../../models/statusHr');
const College = require('../../models/college');
const User = require('../../models/users');
const CandidateProfile = require('../../models/candidateProfile');
const Project = require('../../models/Project');
let Status = require('../../models/status');
const Vertical = require('../../models/verticals');
const Vacancy = require('../../models/vacancy');
const AppliedJobs = require('../../models/appliedJobs');
const Source = require('../../models/source');
const HiringStatus = require('../../models/hiringstatus');
const Company = require('../../models/company');
const createHrHiring = require('./hrHiring');
const { resolveJobHrOwner } = require('../../../helpers/resolveJobHrOwner');
const B2cStatusAssignment = require('../../models/b2cStatusAssignment');
const B2cMilestone = require('../../models/b2cMilestone');
const B2cMilestoneAssignment = require('../../models/b2cMilestoneAssignment');
const { getStatusProjectScope, getAssignedForProjects } = require('../../../helpers/b2cStatusAssignment');
const { ensureMilestonePositions } = require('../../../helpers/b2cMilestoneAssignment');

const STATUS_POPULATE = { path: 'leadStatus', select: 'title milestone substatuses' };
const HR_DOCUMENT_TYPES = [
  { key: 'resume', name: 'Resume / CV' },
];
const { resolvePublicUrl } = require('../../../helpers/s3Storage');
const { uploadSinglefile } = require('../functions/images');

const isActualMediaFile = (value) => {
  const v = String(value || '').trim();
  if (!v) return false;
  if (/^(n\/?a|null|undefined|not found|none|-)$/i.test(v)) return false;
  const path = v.split('?')[0];
  if (/\.(pdf|png|jpe?g|gif|webp|bmp|doc|docx)$/i.test(path)) return true;
  return /(?:^|\/)uploads\//i.test(v);
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MOBILE_RE = /^[6-9]\d{9}$/;

// Lead sources send mobiles as +91XXXXXXXXXX, 91XXXXXXXXXX, 0XXXXXXXXXX or plain 10 digits.
const normalizeMobile = (value) => {
  let mobile = String(value || '')
    .trim()
    .replace(/[\s\-()]/g, '');

  if (mobile.startsWith('+91')) mobile = mobile.slice(3);
  else if (mobile.startsWith('0091')) mobile = mobile.slice(4);
  else if (mobile.startsWith('91') && mobile.length === 12) mobile = mobile.slice(2);
  else if (mobile.startsWith('0') && mobile.length === 11) mobile = mobile.slice(1);

  return mobile;
};

const capitalizeWords = (str) => {
  if (!str) return '';
  return String(str)
    .trim()
    .split(' ')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
};

const serializeLead = (doc) => {
  const lead = doc?.toObject ? doc.toObject() : { ...doc };
  const candidate = lead._candidate && typeof lead._candidate === 'object' ? lead._candidate : null;
  const job = lead._job && typeof lead._job === 'object' ? lead._job : null;
  if (!lead.fullName && candidate?.name) lead.fullName = candidate.name;
  if (!lead.mobile && (candidate?.mobile || candidate?.mobile === 0)) lead.mobile = candidate.mobile;
  if (!lead.email && candidate?.email) lead.email = candidate.email;
  if (!lead.city && candidate?.personalInfo?.currentAddress?.city) {
    lead.city = candidate.personalInfo.currentAddress.city;
  }
  if (!lead.gender && candidate?.sex) lead.gender = candidate.sex;
  if (!lead.applyingFor && job?.title) lead.applyingFor = job.title;
  if (!lead.experience && candidate?.personalInfo?.totalExperience != null) {
    lead.experience = String(candidate.personalInfo.totalExperience);
  }
  if (!lead.qualification && candidate?.qualifications?.[0]?.specialization) {
    lead.qualification = candidate.qualifications[0].specialization;
  }
  if (!lead.dateOfBirth && candidate?.dob) lead.dateOfBirth = candidate.dob;
  if (!lead.remark && candidate?.remark) lead.remark = candidate.remark;
  if (!lead.source && candidate?.source) lead.source = candidate.source;
  if (!lead.maritalStatus && candidate?.maritalStatus) lead.maritalStatus = candidate.maritalStatus;
  if (!lead.project && candidate?.project) lead.project = candidate.project;
  if (!lead.department && candidate?.department) lead.department = candidate.department;
  if (!lead.resume && candidate?.personalInfo?.resume?.[0]?.url) {
    lead.resume = candidate.personalInfo.resume[0].url;
  }
  if (!lead.leadOwner && job?.hr) lead.leadOwner = job.hr;
  if (isActualMediaFile(lead.resume)) {
    lead.resume = resolvePublicUrl(lead.resume) || lead.resume;
  } else {
    lead.resume = '';
  }
  lead.leadOwner = lead.leadOwner || lead.assignedTo || null;
  lead.projectName = (lead.project && typeof lead.project === 'object' && lead.project.name) ? lead.project.name : '';
  lead.departmentName = (lead.department && typeof lead.department === 'object' && lead.department.name) ? lead.department.name : '';
  if (lead.project && typeof lead.project === 'object' && lead.project.name) {
    lead.project = { _id: lead.project._id, name: lead.project.name };
  }
  if (lead.department && typeof lead.department === 'object' && lead.department.name) {
    lead.department = { _id: lead.department._id, name: lead.department.name };
  }

  const statusRef = lead.leadStatus;
  if (statusRef && typeof statusRef === 'object' && statusRef.title) {
    const sub = (statusRef.substatuses || []).find(
      (item) => String(item._id) === String(lead.leadSubstatus || '')
    );
    lead.leadStatus = {
      _id: statusRef._id,
      title: statusRef.title,
      milestone: statusRef.milestone || '',
    };
    lead.statusTitle = statusRef.title;
    lead.statusMilestone = statusRef.milestone || '';
    lead.subStatusTitle = sub?.title || lead.subStatusTitle || '';
  } else {
    lead.leadStatus = null;
    lead.statusTitle = '';
    lead.statusMilestone = '';
    lead.subStatusTitle = '';
  }

  const savedDocs = Array.isArray(lead.documents) ? lead.documents : [];
  const docsByKey = {};
  const docsByName = {};
  savedDocs.forEach((item) => {
    if (!item || !isActualMediaFile(item.fileUrl)) return;
    if (item.key) docsByKey[String(item.key)] = item;
    const nameKey = String(item.name || item.Name || '').trim().toLowerCase();
    if (nameKey) docsByName[nameKey] = item;
  });
  if (isActualMediaFile(lead.resume) && !docsByKey.resume?.fileUrl) {
    docsByKey.resume = {
      key: 'resume',
      name: 'Resume / CV',
      fileUrl: lead.resume,
      uploadedAt: lead.updatedAt || lead.createdAt || null,
    };
    docsByName['resume / cv'] = docsByKey.resume;
  }
  const mapLeadDocument = (type) => {
    const saved = docsByKey[String(type.key)]
      || docsByName[String(type.name || '').trim().toLowerCase()]
      || {};
    const raw = saved.fileUrl || (type.key === 'resume' ? lead.resume : '') || '';
    const fileUrl = isActualMediaFile(raw) ? (resolvePublicUrl(raw) || raw) : '';
    return {
      key: String(type.key),
      _id: type._id || type.key,
      name: type.name,
      Name: type.name,
      mandatory: !!type.mandatory,
      fileUrl,
      uploadedAt: fileUrl ? (saved.uploadedAt || null) : null,
    };
  };
  const requiredDocs = Array.isArray(lead.docsRequired) ? lead.docsRequired : [];
  lead.documents = requiredDocs.length
    ? requiredDocs.map((doc) => mapLeadDocument({
      key: doc._id || doc.Name || doc.name,
      _id: doc._id,
      name: doc.Name || doc.name || 'Document',
      mandatory: doc.mandatory,
    }))
    : HR_DOCUMENT_TYPES.map((type) => mapLeadDocument(type));
  const summary = buildFollowupSummary(lead.followups);
  lead.followupCounts = summary.counts;
  lead.nextCallFollowup = summary.nextCall;
  lead.nextVisitFollowup = summary.nextVisit;
  return lead;
};

const IST_TIMEZONE = 'Asia/Kolkata';

const getStartOfTodayIST = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year').value;
  const m = parts.find((p) => p.type === 'month').value;
  const d = parts.find((p) => p.type === 'day').value;
  return new Date(`${y}-${m}-${d}T00:00:00+05:30`);
};

const attachHrFollowupCalendar = async ({ reqUser, candidate, job, followupDate, remarks, type, requested }) => {
  if (!requested || !reqUser?.googleAuthToken?.accessToken) {
    return { eventId: '', error: '' };
  }
  try {
    const { createGoogleCalendarEvent } = require('../services/googleservice');
    const name = candidate?.name || 'Candidate';
    const scheduledDateTime = new Date(followupDate);
    const googleEvent = await createGoogleCalendarEvent({
      user: reqUser,
      event: {
        summary: `Job Follow-up: ${name}`,
        description: [
          `${type || 'Call'} follow-up with ${name}`,
          '',
          `Mobile: ${candidate?.mobile || 'N/A'}`,
          `Email: ${candidate?.email || 'N/A'}`,
          `Job: ${job?.title || 'N/A'}`,
          '',
          `Remarks: ${remarks || 'No remarks'}`,
        ].join('\n'),
        start: {
          dateTime: scheduledDateTime.toISOString(),
          timeZone: 'Asia/Kolkata',
        },
        end: {
          dateTime: new Date(scheduledDateTime.getTime() + 30 * 60000).toISOString(),
          timeZone: 'Asia/Kolkata',
        },
        reminders: {
          useDefault: false,
          overrides: [
            { method: 'email', minutes: 24 * 60 },
            { method: 'popup', minutes: 60 },
          ],
        },
      },
    });
    if (googleEvent?.error) return { eventId: '', error: googleEvent.error };
    return { eventId: googleEvent?.event?.id || '', error: '' };
  } catch (error) {
    console.error('[HR followup] calendar error:', error);
    return { eventId: '', error: error.message || 'Failed to create calendar event' };
  }
};

const closeOpenHrFollowups = (lead, type) => {
  const now = new Date();
  const startOfToday = getStartOfTodayIST();
  (lead.followups || []).forEach((item) => {
    if (item.type !== type || item.status !== 'planned') return;
    const when = item.followupDate ? new Date(item.followupDate) : null;
    if (when && when.getTime() < startOfToday.getTime()) {
      item.status = 'missed';
      return;
    }
    item.status = 'done';
    item.completedAt = now;
  });
};

const isHrFollowupMissed = (item, startOfToday = getStartOfTodayIST()) => {
  if (!item || item.status === 'done') return false;
  if (item.status === 'missed') return true;
  const followupDate = item.followupDate ? new Date(item.followupDate) : null;
  return Boolean(followupDate && followupDate < startOfToday);
};

const buildFollowupSummary = (followups = []) => {
  const startOfToday = getStartOfTodayIST();
  const counts = {
    call: { done: 0, planned: 0, missed: 0 },
    visit: { done: 0, planned: 0, missed: 0 },
  };
  let nextCall = null;
  let nextVisit = null;

  (followups || []).forEach((item) => {
    const bucketKey = item?.type === 'Visit' ? 'visit' : 'call';
    const followupDate = item?.followupDate ? new Date(item.followupDate) : null;
    if (item?.status === 'done') {
      counts[bucketKey].done += 1;
      return;
    }
    if (isHrFollowupMissed(item, startOfToday)) {
      counts[bucketKey].missed += 1;
      return;
    }
    if (!followupDate) return;
    counts[bucketKey].planned += 1;
    const current = bucketKey === 'visit' ? nextVisit : nextCall;
    if (!current || followupDate < new Date(current.followupDate)) {
      const next = { followupDate, remarks: item.remarks || '' };
      if (bucketKey === 'visit') nextVisit = next;
      else nextCall = next;
    }
  });

  return { counts, nextCall, nextVisit };
};

const followupMatch = (type, bucket) => {
  const startOfToday = getStartOfTodayIST();
  if (bucket === 'done') {
    return { followups: { $elemMatch: { type, status: 'done' } } };
  }
  if (bucket === 'missed') {
    return {
      followups: {
        $elemMatch: {
          type,
          $or: [
            { status: 'missed' },
            { status: 'planned', followupDate: { $lt: startOfToday } },
          ],
        },
      },
    };
  }
  return { followups: { $elemMatch: { type, status: 'planned', followupDate: { $gte: startOfToday } } } };
};

const parseHrFollowupDate = (value) => {
  if (!value || value === 'null') return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(value))) {
    const parsed = moment(value, 'YYYY-MM-DD');
    return parsed.isValid() ? parsed : null;
  }
  const parsed = moment(value);
  return parsed.isValid() ? parsed : null;
};

const resolveHrFollowupRange = (fromDate, toDate, allTime) => {
  if (String(allTime) === 'true') return { from: null, to: null };
  const fromM = parseHrFollowupDate(fromDate);
  const toM = parseHrFollowupDate(toDate) || fromM;
  if (!fromM && !toM) {
    return {
      from: moment().startOf('day').toDate(),
      to: moment().endOf('day').toDate(),
    };
  }
  return {
    from: fromM ? fromM.clone().startOf('day').toDate() : null,
    to: toM ? toM.clone().endOf('day').toDate() : null,
  };
};

const buildHrUnwoundFollowupMatch = (status = 'planned', from, to) => {
  const startOfToday = getStartOfTodayIST();
  const dateFilter = {};

  if (status === 'done') {
    if (from) dateFilter.$gte = from;
    if (to) dateFilter.$lte = to;
    return {
      'followups.status': 'done',
      ...(Object.keys(dateFilter).length ? { 'followups.followupDate': dateFilter } : {}),
    };
  }

  if (status === 'missed') {
    const missedDate = {};
    if (from) missedDate.$gte = from;
    if (to) missedDate.$lte = to;
    const overdueDate = { $lt: startOfToday };
    if (from) overdueDate.$gte = from;
    if (to && to < startOfToday) overdueDate.$lt = to;
    return {
      $or: [
        {
          'followups.status': 'missed',
          ...(Object.keys(missedDate).length ? { 'followups.followupDate': missedDate } : {}),
        },
        { 'followups.status': 'planned', 'followups.followupDate': overdueDate },
      ],
    };
  }

  const plannedFrom = from && from > startOfToday ? from : startOfToday;
  dateFilter.$gte = plannedFrom;
  if (to) dateFilter.$lte = to;
  if (dateFilter.$lte && dateFilter.$gte > dateFilter.$lte) {
    dateFilter.$gte = new Date('9999-01-01');
  }
  return { 'followups.status': 'planned', 'followups.followupDate': dateFilter };
};

const buildHrFollowupLeadMatch = (req) => {
  const match = {
    isDeleted: { $ne: true },
    followups: { $exists: true, $not: { $size: 0 } },
  };

  const name = String(req.query.name || '').trim();
  if (name) {
    match.$or = [
      { fullName: new RegExp(name, 'i') },
      { email: new RegExp(name, 'i') },
      { mobile: new RegExp(name, 'i') },
    ];
  }

  let counselorArray = [];
  try {
    if (req.query.counselor) counselorArray = JSON.parse(req.query.counselor);
  } catch (error) {
    counselorArray = [];
  }
  if (Array.isArray(counselorArray) && counselorArray.length) {
    const ids = counselorArray
      .filter((id) => mongoose.Types.ObjectId.isValid(id))
      .map((id) => new mongoose.Types.ObjectId(id));
    if (ids.length) {
      const ownerOr = [
        { leadOwner: { $in: ids } },
        { assignedTo: { $in: ids } },
        { 'followups.createdBy': { $in: ids } },
      ];
      if (match.$or) {
        match.$and = [{ $or: match.$or }, { $or: ownerOr }];
        delete match.$or;
      } else {
        match.$or = ownerOr;
      }
    }
  }

  return applyCollegeScope(match, req.user?.college?._id);
};

const serializeHrFollowupRow = (lead, item) => ({
  _id: item._id,
  leadId: lead._id,
  appliedCourseId: lead._id,
  name: lead.fullName,
  mobile: lead.mobile,
  email: lead.email,
  city: lead.city,
  applyingFor: lead.applyingFor,
  followupDate: item.followupDate,
  followUpType: item.type || 'Call',
  remarks: item.remarks || '',
  status: item.status,
  _candidate: {
    name: lead.fullName,
    mobile: lead.mobile,
    email: lead.email,
  },
});

const toObjectId = (value) => {
  if (!value) return null;
  const id = typeof value === 'object' ? (value._id || value.id) : value;
  if (!id || !mongoose.Types.ObjectId.isValid(String(id))) return null;
  return String(id);
};

const sameId = (a, b) => {
  const left = toObjectId(a);
  const right = toObjectId(b);
  return Boolean(left && right && left === right);
};

const toCollegeObjectId = (value) => {
  const id = toObjectId(value);
  return id ? new mongoose.Types.ObjectId(id) : null;
};

const collegeScopeFilter = (collegeId) => {
  const id = toCollegeObjectId(collegeId);
  if (!id) return {};
  return { college: id };
};

const applyCollegeScope = (match, collegeId) => {
  const scope = collegeScopeFilter(collegeId);
  if (scope.college) match.college = scope.college;
  return match;
};

const parseIdList = (value) => {
  if (value == null || value === '') return [];
  let items = value;
  if (typeof value === 'string') {
    try {
      items = JSON.parse(value);
    } catch {
      items = value.split(',');
    }
  }
  if (!Array.isArray(items)) items = [items];
  return items
    .map((id) => String(id || '').trim())
    .filter((id) => mongoose.Types.ObjectId.isValid(id))
    .map((id) => new mongoose.Types.ObjectId(id));
};

const parseYesNo = (value) => {
  const raw = String(value ?? '').trim().toLowerCase();
  if (raw === 'true' || raw === 'yes' || raw === '1') return true;
  if (raw === 'false' || raw === 'no' || raw === '0') return false;
  return null;
};

const hrLeadOwnerId = (lead) => String(
  lead?.leadOwner?._id || lead?.leadOwner || lead?.assignedTo?._id || lead?.assignedTo || ''
);

const hrLeadPersonIds = (lead) => [
  hrLeadOwnerId(lead),
  String(lead?.leadCoOwner?._id || lead?.leadCoOwner || ''),
  String(lead?.leadCoOwner2?._id || lead?.leadCoOwner2 || ''),
].filter(Boolean);

const dayRange = (from, to) => {
  const range = {};
  if (from) {
    const start = moment(from).startOf('day').toDate();
    if (!Number.isNaN(start.getTime())) range.$gte = start;
  }
  if (to) {
    const end = moment(to).endOf('day').toDate();
    if (!Number.isNaN(end.getTime())) range.$lte = end;
  }
  return Object.keys(range).length ? range : null;
};

const exactInsensitive = (value) => new RegExp(`^${String(value).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');

const normalizeBodyKey = (key) => String(key || '').trim().toLowerCase().replace(/[\s_\-]+/g, '');

const pickBodyValue = (body, keys) => {
  if (!body || typeof body !== 'object') return undefined;
  const entries = Object.entries(body);
  for (const key of keys) {
    const wanted = normalizeBodyKey(key);
    const hit = entries.find(([bodyKey, value]) => {
      if (value === undefined || value === null || String(value).trim() === '') return false;
      return normalizeBodyKey(bodyKey) === wanted;
    });
    if (hit) return hit[1];
  }
  return undefined;
};

const normalizeGender = (value) => {
  const raw = String(value || '').trim().toLowerCase();
  if (raw === 'm' || raw === 'male') return 'Male';
  if (raw === 'f' || raw === 'female') return 'Female';
  if (raw === 'o' || raw === 'other') return 'Other';
  return String(value || '').trim();
};

const parseIncomingDate = (value) => {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const str = String(value).trim();
  const parsed = moment(str, ['DD/MM/YYYY', 'D/M/YYYY', 'YYYY-MM-DD', 'MM/DD/YYYY', 'M/D/YYYY', moment.ISO_8601], true);
  if (parsed.isValid()) return parsed.toDate();
  const fallback = new Date(str);
  return Number.isNaN(fallback.getTime()) ? null : fallback;
};

const mobileLookupValues = (mobile) => {
  const values = [mobile, String(mobile)];
  const asNumber = Number(mobile);
  if (!Number.isNaN(asNumber)) values.push(asNumber);
  return [...new Set(values)];
};

const resolveNamedProjectAndDepartment = async ({ projectName, departmentName, collegeId }) => {
  const result = { projectId: null, departmentId: null };

  if (departmentName) {
    const departmentId = toCollegeObjectId(departmentName);
    const collegeScoped = !departmentId && collegeId
      ? await Vertical.findOne({ name: exactInsensitive(departmentName), college: collegeId })
      : null;
    const department = departmentId
      ? await Vertical.findById(departmentId)
      : (collegeScoped || await Vertical.findOne({ name: exactInsensitive(departmentName) }));
    if (!department) {
      return { error: 'department_not_found' };
    }
    result.departmentId = department._id;
  }

  if (projectName) {
    const projectId = toCollegeObjectId(projectName);
    let project = null;
    if (projectId) {
      project = await Project.findById(projectId);
    } else {
      const collegeQuery = { name: exactInsensitive(projectName) };
      if (collegeId) collegeQuery.college = collegeId;
      project = await Project.findOne(collegeQuery)
        || await Project.findOne({ name: exactInsensitive(projectName) });
    }
    if (!project) {
      return { error: 'project_not_found' };
    }
    if (result.departmentId && project.vertical && String(project.vertical) !== String(result.departmentId)) {
      return { error: 'project_department_mismatch' };
    }
    result.projectId = project._id;
    if (!result.departmentId && project.vertical) {
      result.departmentId = project.vertical;
    }
  }

  return result;
};

const firstHrStatus = async (collegeId) => {
  const id = toCollegeObjectId(collegeId);
  if (id) {
    const owned = await Status.findOne({ college: id }).sort({ index: 1 });
    if (owned) return owned;
  }
  return Status.findOne({
    $or: [{ college: null }, { college: { $exists: false } }],
  }).sort({ index: 1 });
};

// Digital lead payloads send status/sub-status as titles, so resolve them against HR Status Design.
const resolveHrStatus = async (statusTitle, subStatusTitle, collegeId) => {
  const id = toCollegeObjectId(collegeId);
  let status = null;
  if (statusTitle) {
    if (id) {
      status = await StatusHr.findOne({
        isDeleted: { $ne: true },
        title: exactInsensitive(statusTitle),
        college: id,
      });
    }
    if (!status) {
      status = await StatusHr.findOne({
        isDeleted: { $ne: true },
        title: exactInsensitive(statusTitle),
        $or: [{ college: null }, { college: { $exists: false } }],
      });
    }
    if (!status) return { error: 'Status not found' };
  } else {
    status = await firstHrStatus(collegeId);
  }

  if (!status) return { status: null, substatus: null };

  let substatus = null;
  if (subStatusTitle) {
    substatus = (status.substatuses || []).find(
      (item) => String(item.title || '').trim().toLowerCase() === String(subStatusTitle).trim().toLowerCase()
    );
    if (!substatus) return { error: 'Substatus not found' };
  } else {
    substatus = status.substatuses?.[0] || null;
  }

  return { status, substatus };
};

const findSubstatusByTitle = (statusDoc, subStatusTitle) => {
  const wanted = String(subStatusTitle || '').trim().toLowerCase();
  if (!wanted) return null;
  return (statusDoc?.substatuses || []).find(
    (item) => String(item.title || '').trim().toLowerCase() === wanted
  ) || null;
};

const resolveCollegeStatus = async (statusTitle, subStatusTitle, collegeId) => {
  const title = String(statusTitle || '').trim();
  if (!title) return { error: 'Status not found' };

  const id = toCollegeObjectId(collegeId);
  const statuses = await Status.find({ title: exactInsensitive(title) });
  if (!statuses.length) return { error: 'Status not found' };

  const rank = (doc) => {
    if (id && doc.college && String(doc.college) === String(id)) return 0;
    if (!doc.college) return 1;
    return 2;
  };

  const ordered = [...statuses].sort((a, b) => rank(a) - rank(b));
  for (const status of ordered) {
    const substatus = findSubstatusByTitle(status, subStatusTitle);
    if (substatus) return { status, substatus };
  }

  return { error: 'Substatus not found' };
};

const parseHiringStatusTitles = (hiringStatus = [], jobId) => {
  const entry = (hiringStatus || []).find((item) => String(item?.job || '') === String(jobId || ''));
  const raw = String(entry?.status || '').trim();
  if (!raw) return { statusTitle: '', subStatusTitle: '', entry: null };
  const [statusTitle, ...rest] = raw.split('/').map((part) => part.trim()).filter(Boolean);
  return { statusTitle: statusTitle || '', subStatusTitle: rest.join(' / '), entry: entry || null };
};

const hiringEntryForJob = (candidate, jobId) =>
  (candidate?.hiringStatus || []).find((item) => String(item?.job || '') === String(jobId || '')) || null;

const APPLY_LEAD_POPULATE = [
  {
    path: '_candidate',
    populate: [
      { path: 'project', select: 'name' },
      { path: 'department', select: 'name' },
      { path: 'college', select: 'name' },
    ],
  },
  {
    path: '_job',
    select: 'title hr docsRequired _company isDeleted',
    populate: [
      { path: 'hr', select: 'name email' },
      { path: 'vertical', select: 'name' },
      { path: 'project', select: 'name' },
    ],
  },
  { path: 'leadOwner', select: 'name email' },
  { path: 'leadCoOwner', select: 'name email' },
  { path: 'leadCoOwner2', select: 'name email' },
  { path: 'assignedTo', select: 'name email' },
  { path: 'project', select: 'name' },
  { path: 'department', select: 'name' },
  { path: '_milestone', select: 'title description' },
  { path: 'logs.user', select: 'name email' },
  STATUS_POPULATE,
];

const loadStatusIndex = async (collegeId) => {
  const id = toCollegeObjectId(collegeId);
  const scope = [{ college: null }, { college: { $exists: false } }];
  if (id) scope.unshift({ college: id });
  const list = await Status.find({ $or: scope }).sort({ index: 1 }).lean();
  const byTitle = new Map();
  const byId = new Map();
  list.forEach((status) => {
    byId.set(String(status._id), status);
    byTitle.set(String(status.title || '').trim().toLowerCase(), status);
  });
  return { list, byTitle, byId };
};

const mapApplyToLead = (apply, statusIndex) => {
  const candidate = apply?._candidate && typeof apply._candidate === 'object' ? apply._candidate : {};
  const job = apply?._job && typeof apply._job === 'object' ? apply._job : {};
  const jobId = job._id || apply?._job;
  const { statusTitle, subStatusTitle } = parseHiringStatusTitles(candidate.hiringStatus, jobId);
  let statusDoc = apply.leadStatus && apply.leadStatus.title
    ? apply.leadStatus
    : (apply.leadStatus ? statusIndex.byId.get(String(apply.leadStatus)) : null);
  if (!statusDoc && statusTitle) {
    statusDoc = statusIndex.byTitle.get(statusTitle.toLowerCase()) || null;
  }
  const subFromApply = apply.leadSubstatus
    ? (statusDoc?.substatuses || []).find((item) => String(item._id) === String(apply.leadSubstatus))
    : null;
  const subFromHiring = (statusDoc?.substatuses || []).find(
    (item) => String(item.title || '').trim().toLowerCase() === String(subStatusTitle || '').trim().toLowerCase()
  ) || null;
  const sub = subFromApply || subFromHiring || null;
  const resolvedSubTitle = sub?.title || subStatusTitle || '';
  const resumeUrl = apply.resume
    || (candidate.personalInfo?.resume || []).find((item) => isActualMediaFile(item?.url))?.url
    || '';
  const leadOwner = apply.leadOwner || apply.assignedTo || job.hr || null;

  return serializeLead({
    _id: apply._id,
    fullName: candidate.name || '',
    mobile: candidate.mobile,
    email: candidate.email || '',
    city: candidate.personalInfo?.currentAddress?.city || '',
    gender: candidate.sex || '',
    applyingFor: job.title || '',
    experience: candidate.personalInfo?.totalExperience != null
      ? String(candidate.personalInfo.totalExperience)
      : '',
    qualification: candidate.qualifications?.[0]?.specialization || '',
    dateOfBirth: candidate.dob || null,
    remark: apply.remark || candidate.remark || '',
    source: apply.source || candidate.source || '',
    college: apply.college || candidate.college || null,
    project: apply.project || candidate.project || job.project || null,
    department: apply.department || candidate.department || job.vertical || null,
    maritalStatus: candidate.maritalStatus || '',
    resume: resumeUrl,
    documents: apply.documents || [],
    docsRequired: (Array.isArray(job.docsRequired) ? job.docsRequired : [])
      .filter((doc) => doc && doc.status !== false && (doc.Name || doc.name))
      .map((doc) => ({
        _id: doc._id,
        Name: doc.Name || doc.name,
        mandatory: !!doc.mandatory,
      })),
    leadStatus: statusDoc || null,
    _milestone: apply._milestone && typeof apply._milestone === 'object'
      ? {
        _id: apply._milestone._id,
        title: apply._milestone.title || '',
        description: apply._milestone.description || '',
      }
      : (apply._milestone || null),
    milestoneHistory: (apply.milestoneHistory || []).map((row) => ({
      milestone: row.milestone,
      title: row.title || '',
      reachedAt: row.reachedAt || null,
      droppedOut: row.droppedOut === true,
      droppedAt: row.droppedAt || null,
    })),
    leadSubstatus: sub?._id || apply.leadSubstatus || null,
    subStatusTitle: resolvedSubTitle,
    leadOwner,
    hasStoredLeadOwner: Boolean(apply.leadOwner || apply.assignedTo || apply.leadCoOwner || apply.leadCoOwner2),
    leadCoOwner: apply.leadCoOwner || null,
    leadCoOwner2: apply.leadCoOwner2 || null,
    assignedTo: apply.assignedTo || leadOwner,
    followups: apply.followups || [],
    logs: apply.logs || [],
    approval: apply.approval?.status
      ? {
        status: apply.approval.status,
        approvedBy: apply.approval.approvedBy || null,
        approvedAt: apply.approval.approvedAt || null,
        rejectedBy: apply.approval.rejectedBy || null,
        rejectedAt: apply.approval.rejectedAt || null,
        rejectionReason: apply.approval.rejectionReason || '',
      }
      : { status: 'PENDING' },
    createdAt: apply.createdAt,
    updatedAt: apply.updatedAt,
    candidate: candidate._id || apply._candidate,
    companyId: apply._company?._id || apply._company || job._company?._id || job._company || null,
    _job: job._id || apply._job,
  });
};

const collegeCandidateMatch = (collegeId, extra = {}) => {
  const id = toCollegeObjectId(collegeId);
  const match = { isDeleted: { $ne: true }, ...extra };
  if (id) match.college = id;
  return match;
};

const escapeRegexLiteral = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const isHrPhoneSearchTerm = (searchTerm) => {
  const trimmed = String(searchTerm || '').trim();
  if (!trimmed) return false;
  const digits = trimmed.replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 15 && /^[\d+\s\-()]+$/.test(trimmed);
};

const buildHrCandidateSearchOr = (searchTerm) => {
  const trimmed = String(searchTerm || '').trim();
  if (!trimmed) return null;
  if (isHrPhoneSearchTerm(trimmed)) {
    const digits = trimmed.replace(/\D/g, '');
    const last10 = digits.slice(-10);
    const or = [];
    [last10, digits, `91${last10}`].forEach((value) => {
      if (!value) return;
      or.push({ mobile: value }, { whatsapp: value });
      const asNumber = Number(value);
      if (Number.isFinite(asNumber) && asNumber <= Number.MAX_SAFE_INTEGER) {
        or.push({ mobile: asNumber }, { whatsapp: asNumber });
      }
    });
    return or;
  }
  const searchRegex = new RegExp(escapeRegexLiteral(trimmed), 'i');
  return [{ name: searchRegex }, { email: searchRegex }, { mobile: trimmed }];
};

const leadMatchesHrSearch = (lead, searchTerm) => {
  const trimmed = String(searchTerm || '').trim();
  if (!trimmed) return true;
  if (isHrPhoneSearchTerm(trimmed)) {
    const last10 = trimmed.replace(/\D/g, '').slice(-10);
    const phones = [lead?.mobile, lead?.whatsapp]
      .map((value) => String(value ?? '').replace(/\D/g, ''))
      .filter((value) => value.length >= 10);
    return phones.some((phone) => phone === last10 || phone.slice(-10) === last10);
  }
  const needle = trimmed.toLowerCase();
  return (
    String(lead?.fullName || '').toLowerCase().includes(needle) ||
    String(lead?.email || '').toLowerCase().includes(needle) ||
    String(lead?.mobile || '').toLowerCase().includes(needle)
  );
};

const queryAppliedLeads = async (query, collegeId, viewer = null) => {
  const candMatch = collegeCandidateMatch(collegeId);
  const extraClauses = [];
  const q = String(query.search || '').trim();
  if (q) {
    // A website apply often has no college on the candidate profile.
    // Search by number or name anyway, then match applied jobs.
    delete candMatch.college;
    const searchOr = buildHrCandidateSearchOr(q);
    if (searchOr?.length) extraClauses.push({ $or: searchOr });
  }
  if (query.city) {
    extraClauses.push({ 'personalInfo.currentAddress.city': new RegExp(String(query.city).trim(), 'i') });
  }
  if (extraClauses.length) candMatch.$and = extraClauses;

  const collegeIdObj = toCollegeObjectId(collegeId);
  const candidateIds = await CandidateProfile.find(candMatch).distinct('_id');
  // Default list: college jobs OR candidates that belong to this college.
  // Search must NOT use that $or — it was returning every HR job in the college
  // even when the phone/name did not match.
  if (q && !candidateIds.length) {
    return { leads: [], statusIndex: await loadStatusIndex(collegeId) };
  }
  const applyMatch = {
    isDeleted: { $ne: true },
    movedToCompany: { $ne: true },
    ...(q
      ? { _candidate: { $in: candidateIds } }
      : {
        $or: [
          ...(collegeIdObj ? [{ college: collegeIdObj }] : []),
          { _candidate: { $in: candidateIds.length ? candidateIds : [new mongoose.Types.ObjectId()] } },
        ],
      }),
  };

  const createdRange = dayRange(query.createdFromDate || query.startDate, query.createdToDate || query.endDate);
  if (createdRange) applyMatch.createdAt = createdRange;
  const modifiedRange = dayRange(query.modifiedFromDate, query.modifiedToDate);
  if (modifiedRange) applyMatch.updatedAt = modifiedRange;

  let applies = await AppliedJobs.find(applyMatch)
    .populate(APPLY_LEAD_POPULATE)
    .sort({ createdAt: -1 })
    .lean();

  applies = applies.filter((item) => item._candidate && item._candidate._id);

  // Prefer jobId (ObjectId) — same idea as course filter on registration.
  // Fall back to applyingFor title match (trimmed, case-insensitive) for older clients.
  const jobId = String(query.jobId || '').trim();
  if (jobId && mongoose.Types.ObjectId.isValid(jobId)) {
    applies = applies.filter((item) => String(item._job?._id || item._job || '') === jobId);
  } else if (query.applyingFor) {
    const wanted = String(query.applyingFor).trim().toLowerCase();
    applies = applies.filter((item) => {
      const title = String(item._job?.title || item.applyingFor || '').trim().toLowerCase();
      return title && title === wanted;
    });
  }

  const statusIndex = await loadStatusIndex(collegeId);
  let leads = applies.map((item) => mapApplyToLead(item, statusIndex));
  if (q) {
    leads = leads.filter((lead) => leadMatchesHrSearch(lead, q));
  }

  if (query.leadStatus && query.leadStatus !== 'all') {
    if (query.leadStatus === 'none') {
      leads = leads.filter((lead) => !lead.leadStatus);
    } else {
      leads = leads.filter((lead) => String(lead.leadStatus?._id || '') === String(query.leadStatus));
    }
  }
  if (query.subStatus) {
    leads = leads.filter((lead) => String(lead.leadSubstatus || '') === String(query.subStatus));
  }

  const statusTitle = String(query.statusTitle || '').trim().toLowerCase();
  if (statusTitle && statusTitle !== 'all') {
    leads = leads.filter((lead) => {
      const title = String(lead.leadStatus?.title || '').trim().toLowerCase();
      if (title) return title === statusTitle;
      return statusTitle.includes('untouch');
    });
  }

  const ownerIds = parseIdList(query.owner).map(String);
  const counselorIds = parseIdList(query.counselor).map(String);
  const hasJobFilter = Boolean(String(query.jobId || '').trim() || String(query.applyingFor || '').trim());
  // Match B2C: Owner = primary owner only; Counsellor = owner OR co-owner.
  // Default (no person filter / no search / no job filter): only leads where viewer is Owner / CO-1 / CO-2.
  // When Job is selected (like Course on registration), show all matching job leads — not only the viewer's.
  if (ownerIds.length) {
    leads = leads.filter((lead) => ownerIds.includes(hrLeadOwnerId(lead)));
  } else if (counselorIds.length) {
    leads = leads.filter((lead) => counselorIds.some((id) => hrLeadPersonIds(lead).includes(id)));
  } else if (!q && !hasJobFilter && viewer?._id) {
    const viewerId = String(viewer._id);
    leads = leads.filter((lead) => hrLeadPersonIds(lead).includes(viewerId));
  }

  if (query.project && mongoose.Types.ObjectId.isValid(String(query.project))) {
    const projectId = String(query.project);
    leads = leads.filter((lead) => String(lead.project?._id || lead.project || '') === projectId);
  }
  if (query.department && mongoose.Types.ObjectId.isValid(String(query.department))) {
    const departmentId = String(query.department);
    leads = leads.filter((lead) => {
      const leadDept = String(lead.department?._id || lead.department || '');
      return !leadDept || leadDept === departmentId;
    });
  }

  const approvalStatus = String(query.approvalStatus || '').trim().toUpperCase();
  if (['PENDING', 'APPROVED', 'REJECTED'].includes(approvalStatus)) {
    leads = leads.filter((lead) => String(lead.approval?.status || 'PENDING').toUpperCase() === approvalStatus);
  }

  return { leads, statusIndex };
};

const canApproveHrLeads = (user) => {
  if (!user) return false;
  if (user.permissions?.permission_type === 'Admin') return true;
  return user.permissions?.permission_type === 'Custom'
    && user.permissions?.custom_permissions?.can_approve_leads === true;
};

const loadAppliedLead = async (id, collegeId) => {
  if (!mongoose.Types.ObjectId.isValid(id)) return null;
  const apply = await AppliedJobs.findById(id).populate(APPLY_LEAD_POPULATE);
  if (!apply?._candidate) return null;
  if (apply.movedToCompany === true) return null;
  const college = toCollegeObjectId(collegeId);
  const applyCollege = toCollegeObjectId(apply.college);
  const candidateCollege = toCollegeObjectId(apply._candidate.college);
  if (college) {
    const matchesApply = applyCollege && String(applyCollege) === String(college);
    const matchesCandidate = candidateCollege && String(candidateCollege) === String(college);
    if (!matchesApply && !matchesCandidate) return null;
  }
  const statusIndex = await loadStatusIndex(collegeId);
  return {
    apply,
    candidate: apply._candidate,
    job: apply._job,
    lead: mapApplyToLead(apply, statusIndex),
    statusIndex,
  };
};

const buildMatch = (query = {}, collegeId) => {
  const {
    search,
    leadStatus,
    subStatus,
    applyingFor,
    startDate,
    endDate,
    createdFromDate,
    createdToDate,
    modifiedFromDate,
    modifiedToDate,
    nextActionFromDate,
    nextActionToDate,
    city,
    followupType,
    followupBucket,
    owner,
    counselor,
    hasFollowUpCall,
    hasFollowUpVisit,
  } = query;

  const match = { isDeleted: { $ne: true } };
  const extraClauses = [];
  const followupClauses = [];

  if (followupType && followupBucket) {
    followupClauses.push(followupMatch(followupType === 'Visit' ? 'Visit' : 'Call', followupBucket));
  }

  const hasCall = parseYesNo(hasFollowUpCall);
  if (hasCall === true) {
    followupClauses.push({ followups: { $elemMatch: { type: 'Call' } } });
  } else if (hasCall === false) {
    followupClauses.push({ followups: { $not: { $elemMatch: { type: 'Call' } } } });
  }

  const hasVisit = parseYesNo(hasFollowUpVisit);
  if (hasVisit === true) {
    followupClauses.push({ followups: { $elemMatch: { type: 'Visit' } } });
  } else if (hasVisit === false) {
    followupClauses.push({ followups: { $not: { $elemMatch: { type: 'Visit' } } } });
  }

  const nextActionRange = dayRange(nextActionFromDate, nextActionToDate);
  if (nextActionRange) {
    followupClauses.push({ followups: { $elemMatch: { followupDate: nextActionRange } } });
  }

  if (followupClauses.length === 1) {
    Object.assign(match, followupClauses[0]);
  } else if (followupClauses.length > 1) {
    extraClauses.push(...followupClauses);
  }

  // Job leads use the B2C statuses (Status ids), scoped per project like course leads.
  // 'none' keeps the bucket of leads that were never moved to a configured status.
  if (leadStatus && leadStatus !== 'all') {
    if (leadStatus === 'none') {
      match.$or = [{ leadStatus: null }, { leadStatus: { $exists: false } }];
    } else if (mongoose.Types.ObjectId.isValid(String(leadStatus))) {
      match.leadStatus = new mongoose.Types.ObjectId(String(leadStatus));
    }
  }

  if (subStatus && mongoose.Types.ObjectId.isValid(String(subStatus))) {
    match.leadSubstatus = new mongoose.Types.ObjectId(String(subStatus));
  }

  if (applyingFor) {
    match.applyingFor = applyingFor;
  }

  if (city) {
    match.city = new RegExp(String(city).trim(), 'i');
  }

  const createdStart = createdFromDate || startDate;
  const createdEnd = createdToDate || endDate;
  const createdRange = dayRange(createdStart, createdEnd);
  if (createdRange) match.createdAt = createdRange;

  const modifiedRange = dayRange(modifiedFromDate, modifiedToDate);
  if (modifiedRange) match.updatedAt = modifiedRange;

  const ownerIds = parseIdList(owner);
  const counselorIds = parseIdList(counselor);
  if (ownerIds.length) {
    extraClauses.push({
      $or: [
        { leadOwner: { $in: ownerIds } },
        { assignedTo: { $in: ownerIds } },
      ],
    });
  } else if (counselorIds.length) {
    extraClauses.push({
      $or: [
        { assignedTo: { $in: counselorIds } },
        { leadOwner: { $in: counselorIds } },
        { leadCoOwner: { $in: counselorIds } },
        { leadCoOwner2: { $in: counselorIds } },
      ],
    });
  }

  if (extraClauses.length) {
    match.$and = [...(match.$and || []), ...extraClauses];
  }

  const q = String(search || '').trim();
  if (q) {
    const searchOr = [
      { fullName: new RegExp(q, 'i') },
      { email: new RegExp(q, 'i') },
      { mobile: new RegExp(q, 'i') },
      { city: new RegExp(q, 'i') },
      { applyingFor: new RegExp(q, 'i') },
      { experience: new RegExp(q, 'i') },
    ];
    if (match.$or) {
      match.$and = [...(match.$and || []), { $or: match.$or }, { $or: searchOr }];
      delete match.$or;
    } else if (match.$and) {
      match.$and.push({ $or: searchOr });
    } else {
      match.$or = searchOr;
    }
  }

  return applyCollegeScope(match, collegeId);
};

router.get('/leads', isCollege, async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);
    const skip = (page - 1) * limit;
    const { leads } = await queryAppliedLeads(req.query, req.user?.college?._id, req.user);
    const total = leads.length;
    const paged = await hrHiring.attach(leads.slice(skip, skip + limit));

    return res.json({
      success: true,
      data: {
        leads: paged,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(Math.ceil(total / limit) || 1, 1),
        },
      },
    });
  } catch (error) {
    console.error('[HR leads] list error:', error);
    return res.status(500).json({ success: false, message: 'Failed to fetch HR leads' });
  }
});

router.get('/leads/counts', isCollege, async (req, res) => {
  try {
    const { leads } = await queryAppliedLeads({
      ...req.query,
      leadStatus: 'all',
      followupType: undefined,
      followupBucket: undefined,
    }, req.user?.college?._id, req.user);

    const counts = { all: leads.length, none: 0 };
    const countsByTitle = {};
    const roles = new Set();
    const approvalCounts = { total: leads.length, approved: 0, pending: 0, rejected: 0 };
    const followups = {
      call: { done: 0, planned: 0, missed: 0 },
      visit: { done: 0, planned: 0, missed: 0 },
    };
    const startOfToday = getStartOfTodayIST();

    leads.forEach((lead) => {
      if (lead.applyingFor) roles.add(lead.applyingFor);
      const key = lead.leadStatus?._id ? String(lead.leadStatus._id) : 'none';
      counts[key] = (counts[key] || 0) + 1;
      if (key === 'none') counts.none += 1;
      const title = String(lead.leadStatus?.title || 'untouch').trim().toLowerCase();
      countsByTitle[title] = (countsByTitle[title] || 0) + 1;
      const approval = String(lead.approval?.status || 'PENDING').toUpperCase();
      if (approval === 'APPROVED') approvalCounts.approved += 1;
      else if (approval === 'REJECTED') approvalCounts.rejected += 1;
      else approvalCounts.pending += 1;

      (lead.followups || []).forEach((item) => {
        const bucketKey = item?.type === 'Visit' ? 'visit' : 'call';
        if (item?.status === 'done') followups[bucketKey].done += 1;
        else if (isHrFollowupMissed(item, startOfToday)) followups[bucketKey].missed += 1;
        else if (item?.status === 'planned') followups[bucketKey].planned += 1;
      });
    });

    return res.json({
      success: true,
      data: {
        counts,
        countsByTitle,
        approvalCounts,
        followups,
        roles: [...roles].sort((a, b) => a.localeCompare(b)),
      },
    });
  } catch (error) {
    console.error('[HR leads] counts error:', error);
    return res.status(500).json({ success: false, message: 'Failed to fetch HR lead counts' });
  }
});

router.get('/my-followups', isCollege, async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200);
    const skip = (page - 1) * limit;
    const followupStatus = String(req.query.followupStatus || 'planned').toLowerCase();
    const { from, to } = resolveHrFollowupRange(req.query.fromDate, req.query.toDate, req.query.allTime);
    const { leads } = await queryAppliedLeads({ search: req.query.name }, req.user?.college?._id);
    const startOfToday = getStartOfTodayIST();

    const matchesStatus = (item) => {
      const when = item.followupDate ? new Date(item.followupDate) : null;
      if (followupStatus === 'done') return item.status === 'done';
      if (followupStatus === 'missed') return isHrFollowupMissed(item, startOfToday);
      return item.status === 'planned' && when && when >= startOfToday;
    };
    const matchesDate = (item) => {
      if (!from && !to) return true;
      const when = item.followupDate ? new Date(item.followupDate) : null;
      if (!when) return false;
      if (from && when < from) return false;
      if (to && when > to) return false;
      return true;
    };

    const rows = [];
    leads.forEach((lead) => {
      (lead.followups || []).forEach((item) => {
        if (!matchesStatus(item) || !matchesDate(item)) return;
        rows.push(serializeHrFollowupRow(lead, item));
      });
    });
    rows.sort((a, b) => new Date(a.followupDate) - new Date(b.followupDate));
    const total = rows.length;
    const data = rows.slice(skip, skip + limit);

    return res.json({
      success: true,
      data,
      page,
      totalPages: Math.max(Math.ceil(total / limit) || 1, 1),
      total,
    });
  } catch (error) {
    console.error('[HR followups] list error:', error);
    return res.status(500).json({ success: false, message: 'Failed to fetch HR followups' });
  }
});

router.get('/followupcounts', isCollege, async (req, res) => {
  try {
    const startOfToday = getStartOfTodayIST();
    const { from, to } = resolveHrFollowupRange(req.query.fromDate, req.query.toDate, req.query.allTime);
    const { leads } = await queryAppliedLeads({ search: req.query.name }, req.user?.college?._id);
    const counts = { planned: 0, done: 0, missed: 0 };

    leads.forEach((lead) => {
      (lead.followups || []).forEach((item) => {
        const when = item.followupDate ? new Date(item.followupDate) : null;
        if (from && when && when < from) return;
        if (to && when && when > to) return;
        if (item.status === 'done') counts.done += 1;
        else if (isHrFollowupMissed(item, startOfToday)) counts.missed += 1;
        else if (item.status === 'planned') counts.planned += 1;
      });
    });

    return res.json({ success: true, data: counts });
  } catch (error) {
    console.error('[HR followups] counts error:', error);
    return res.status(500).json({ success: false, message: 'Failed to fetch HR followup counts' });
  }
});

// B2C statuses visible to the user, filtered by the projects their role can access
router.get('/statuses', isCollege, async (req, res) => {
  try {
    const collegeId = req.user?.college?._id;
    const scope = [{ college: null }, { college: { $exists: false } }];
    if (collegeId) scope.unshift({ college: collegeId });

    let statuses = await Status.find({ $or: scope }).sort({ index: 1 }).lean();
    const projectIds = await getStatusProjectScope(req.user);
    if (projectIds) {
      const assigned = await getAssignedForProjects(collegeId, projectIds);
      statuses = statuses
        .filter((status) => assigned.has(String(status._id)))
        .map((status) => {
          const subIds = assigned.get(String(status._id));
          return { ...status, substatuses: (status.substatuses || []).filter((sub) => subIds.has(String(sub._id))) };
        });
    }

    return res.json({
      success: true,
      data: statuses.map((status) => ({
        _id: status._id,
        title: status.title,
        description: status.description,
        milestone: status.milestone,
        index: status.index,
        substatuses: (status.substatuses || []).map((sub) => ({
          _id: sub._id,
          title: sub.title,
          description: sub.description,
          hasRemarks: sub.hasRemarks,
          hasFollowup: sub.hasFollowup,
          hasAttachment: sub.hasAttachment,
        })),
      })),
    });
  } catch (error) {
    console.error('[HR leads] statuses error:', error);
    return res.status(500).json({ success: false, message: 'Failed to fetch HR statuses' });
  }
});

router.get('/leads/download', isCollege, async (req, res) => {
  try {
    const { leads } = await queryAppliedLeads(req.query, req.user?.college?._id, req.user);

    const rows = leads.map((lead) => ({
      Date: moment(lead.createdAt).utcOffset('+05:30').format('DD/MM/YYYY hh:mm A'),
      Name: lead.fullName || '',
      Mobile: lead.mobile || '',
      Email: lead.email || '',
      City: lead.city || '',
      'Applying For': lead.applyingFor || '',
      Qualification: lead.qualification || '',
      'Date Of Birth': lead.dateOfBirth ? moment(lead.dateOfBirth).format('DD/MM/YYYY') : '',
      Experience: lead.experience || '',
      Status: lead.leadStatus?.title || '',
      'Sub-Status': (lead.leadStatus?.substatuses || []).find(
        (item) => String(item._id) === String(lead.leadSubstatus || '')
      )?.title || '',
      'Lead Owner': lead.leadOwner?.name || '',
      'Lead Co-Owner': lead.leadCoOwner?.name || '',
      'Lead Co-Owner 2': lead.leadCoOwner2?.name || '',
      Source: lead.source || '',
      Remark: lead.remark || '',
      Resume: lead.resume ? resolvePublicUrl(lead.resume) || lead.resume : '',
    }));

    return res.json({ success: true, data: rows });
  } catch (error) {
    console.error('[HR leads] download error:', error);
    return res.status(500).json({ success: false, message: 'Failed to download HR leads' });
  }
});

router.post('/leads/refer', isCollege, async (req, res) => {
  try {
    const counselorId = toCollegeObjectId(req.body.counselorId);
    let leadIds = req.body.leadIds || req.body.appliedCourseId;
    if (!Array.isArray(leadIds)) leadIds = leadIds ? [leadIds] : [];
    leadIds = [...new Set(leadIds.map((id) => String(id || '').trim()).filter(Boolean))];

    if (!counselorId) {
      return res.status(400).json({ success: false, message: 'Valid counselor is required' });
    }
    if (!leadIds.length) {
      return res.status(400).json({ success: false, message: 'Select at least one lead to refer' });
    }

    const counselor = await User.findById(counselorId).select('name').lean();
    if (!counselor) {
      return res.status(404).json({ success: false, message: 'Counselor not found' });
    }

    const validIds = leadIds.filter((id) => mongoose.Types.ObjectId.isValid(id));
    const applies = await AppliedJobs.find({ _id: { $in: validIds }, isDeleted: { $ne: true } })
      .populate('_candidate', 'name college')
      .populate('_job', 'hr');
    const collegeId = toCollegeObjectId(req.user?.college?._id);
    const leads = applies.filter((item) => {
      if (!collegeId) return true;
      if (item.college && String(item.college) === String(collegeId)) return true;
      return item._candidate && String(item._candidate.college) === String(collegeId);
    });

    if (!leads.length) {
      return res.status(404).json({ success: false, message: 'No HR leads found' });
    }

    const newName = counselor.name?.trim() || 'Unknown';
    let referred = 0;
    let skipped = 0;

    for (const apply of leads) {
      const previousOwnerId = toCollegeObjectId(apply.leadOwner || apply.assignedTo || apply._job?.hr);
      if (sameId(previousOwnerId, counselorId)) {
        skipped += 1;
        continue;
      }

      let nextCo1 = toCollegeObjectId(apply.leadCoOwner);
      let nextCo2 = toCollegeObjectId(apply.leadCoOwner2);
      if (sameId(nextCo1, counselorId)) nextCo1 = null;
      if (sameId(nextCo2, counselorId)) nextCo2 = null;

      let coOwnerNote = 'No previous owner to set as co-owner';
      if (previousOwnerId && !sameId(previousOwnerId, counselorId)) {
        const alreadyCoOwner = sameId(nextCo1, previousOwnerId) || sameId(nextCo2, previousOwnerId);
        if (!alreadyCoOwner) {
          if (!nextCo1) {
            nextCo1 = previousOwnerId;
            coOwnerNote = 'Previous owner set as co-owner 1';
          } else if (!nextCo2) {
            nextCo2 = previousOwnerId;
            coOwnerNote = 'Previous owner set as co-owner 2';
          } else {
            nextCo2 = previousOwnerId;
            coOwnerNote = 'Previous owner replaced co-owner 2';
          }
        } else {
          coOwnerNote = 'Previous owner already a co-owner';
        }
      }

      const previousOwner = previousOwnerId
        ? await User.findById(previousOwnerId).select('name').lean()
        : null;
      const oldName = previousOwner?.name?.trim() || 'Unassigned';

      apply.leadOwner = counselorId;
      apply.assignedTo = counselorId;
      apply.leadCoOwner = nextCo1;
      apply.leadCoOwner2 = nextCo2;
      apply.logs = apply.logs || [];
      apply.logs.push({
        user: req.user?._id,
        timestamp: new Date(),
        action: `Lead referred from ${oldName} to ${newName}`,
        remarks: coOwnerNote,
      });
      await apply.save();
      referred += 1;
    }

    return res.json({
      success: true,
      message: referred
        ? `Referred ${referred} lead(s) successfully${skipped ? `, ${skipped} already owned` : ''}`
        : 'Selected leads are already owned by this counselor',
      data: { referred, skipped, found: leads.length },
    });
  } catch (error) {
    console.error('[HR leads] refer error:', error);
    return res.status(500).json({ success: false, message: 'Failed to refer HR leads' });
  }
});

// Manual add from the HR panel.
router.post('/leads', isCollege, async (req, res) => {
  try {
    const fullName = capitalizeWords(req.body.fullName || req.body.name);
    const email = String(req.body.email || '').trim().toLowerCase();
    const mobile = normalizeMobile(req.body.mobile);
    const city = String(req.body.city || '').trim();
    const applyingFor = String(req.body.applyingFor || req.body.position || '').trim();
    const experience = String(req.body.experience || '').trim();
    const qualification = String(req.body.qualification || '').trim();
    const dateOfBirth = req.body.dateOfBirth ? new Date(req.body.dateOfBirth) : null;
    const remark = String(req.body.remark || '').trim();
    const registeredById = toCollegeObjectId(req.body.registeredBy || req.body.sourceId);
    let source = String(req.body.source || '').trim();
    if (registeredById) {
      const sourceDoc = await Source.findById(registeredById).select('name').lean();
      if (sourceDoc?.name) source = sourceDoc.name;
    }
    if (!source) source = 'manual';

    if (!fullName || fullName.length < 2) {
      return res.status(400).json({ success: false, message: 'Please enter a valid full name' });
    }
    if (!email || !EMAIL_RE.test(email)) {
      return res.status(400).json({ success: false, message: 'Please enter a valid email ID' });
    }
    if (!mobile || !MOBILE_RE.test(mobile)) {
      return res.status(400).json({ success: false, message: 'Please enter a valid 10-digit mobile number' });
    }
    if (!applyingFor) {
      return res.status(400).json({ success: false, message: 'Applying for is required' });
    }
    if (!experience) {
      return res.status(400).json({ success: false, message: 'Experience is required' });
    }

    let resumeUrl = String(req.body.resume || '').trim();
    const resumeFile = req.files?.resume || req.files?.cv;
    if (resumeFile) {
      const cvKey = await uploadSinglefile(resumeFile);
      resumeUrl = resolvePublicUrl(cvKey);
    }

    const collegeId = req.user?.college?._id || null;
    const defaultStatus = await firstHrStatus(collegeId);
    // Manual counselor from Add Lead form wins over job HR auto-assign.
    const manualOwnerId = toCollegeObjectId(
      req.body.counselorId || req.body.counsellorId || req.body.leadOwner || req.body.owner || req.body.assignedTo
    );
    const manualCoOwnerId = toCollegeObjectId(req.body.leadCoOwner);
    const manualCoOwner2Id = toCollegeObjectId(req.body.leadCoOwner2);
    const jobOwner = await resolveJobHrOwner({
      applyingFor,
      jobId: req.body.jobId || req.body._job,
      collegeId,
    });
    const resolvedOwnerId = manualOwnerId || jobOwner.hrId || undefined;

    const jobId = toCollegeObjectId(jobOwner.jobId);
    const vacancy = jobId ? await Vacancy.findById(jobId).select('_id title _company hr').lean() : null;
    const mobileValues = mobileLookupValues(mobile);
    const mobileNumber = parseInt(mobile, 10);
    const existingStudent = await User.findOne({
      mobile: { $in: mobileValues },
      role: 3,
      isDeleted: { $ne: true },
    }).select('_id').lean();
    if (!existingStudent) {
      await User.create({
        name: fullName,
        email,
        mobile: mobileNumber,
        role: 3,
        status: true,
        source,
        isImported: true,
        userAddedby: req.user?._id,
      });
    }
    let candidate = await CandidateProfile.findOne({
      mobile: { $in: mobileValues },
      isDeleted: { $ne: true },
    });

    const experienceYears = parseInt(String(experience || '').replace(/_/g, ' '), 10);
    const statusLabel = defaultStatus
      ? `${defaultStatus.title}${defaultStatus.substatuses?.[0]?.title ? ` / ${defaultStatus.substatuses[0].title}` : ''}`
      : '';

    if (!candidate) {
      candidate = await CandidateProfile.create({
        name: fullName,
        email,
        mobile: parseInt(mobile, 10),
        source,
        remark,
        college: collegeId,
        dob: dateOfBirth && !Number.isNaN(dateOfBirth.getTime()) ? dateOfBirth : undefined,
        isImported: true,
        personalInfo: {
          totalExperience: Number.isFinite(experienceYears) ? experienceYears : undefined,
          currentAddress: { city },
          resume: isActualMediaFile(resumeUrl) ? [{ name: 'Resume / CV', url: resumeUrl, uploadedAt: new Date() }] : [],
        },
        qualifications: qualification ? [{ specialization: qualification }] : [],
        appliedJobs: jobId ? [{ jobId }] : [],
        hiringStatus: jobId ? [{
          company: vacancy?._company,
          job: jobId,
          status: statusLabel,
          comment: remark,
          eventDate: new Date().toISOString(),
        }] : [],
      });
    } else {
      if (!candidate.college) candidate.college = collegeId;
      if (remark && !candidate.remark) candidate.remark = remark;
      if (city) {
        candidate.personalInfo = candidate.personalInfo || {};
        candidate.personalInfo.currentAddress = candidate.personalInfo.currentAddress || {};
        if (!candidate.personalInfo.currentAddress.city) candidate.personalInfo.currentAddress.city = city;
      }
      if (jobId) {
        const alreadyLinked = (candidate.appliedJobs || []).some((item) => String(item.jobId || item) === String(jobId));
        if (!alreadyLinked) {
          candidate.appliedJobs = candidate.appliedJobs || [];
          candidate.appliedJobs.push({ jobId });
        }
        const existingHiring = hiringEntryForJob(candidate, jobId);
        if (!existingHiring) {
          candidate.hiringStatus = candidate.hiringStatus || [];
          candidate.hiringStatus.push({
            company: vacancy?._company,
            job: jobId,
            status: statusLabel,
            comment: remark,
            eventDate: new Date().toISOString(),
          });
        }
      }
      await candidate.save();
    }

    if (jobId) {
      const alreadyApplied = await AppliedJobs.findOne({ _candidate: candidate._id, _job: jobId });
      if (alreadyApplied) {
        const currentSource = String(alreadyApplied.source || '').trim();
        if (source && source !== 'manual' && (!currentSource || /^(manual|bulk_upload|website)$/i.test(currentSource))) {
          alreadyApplied.source = source;
          await alreadyApplied.save();
        }
        const loaded = await loadAppliedLead(alreadyApplied._id, collegeId);
        return res.status(200).json({
          success: true,
          message: 'Candidate already applied for this job',
          data: loaded?.lead,
        });
      }
    }

    const applied = await AppliedJobs.create({
      _candidate: candidate._id,
      _job: jobId || undefined,
      _company: vacancy?._company || undefined,
      college: collegeId,
      remark,
      source,
      resume: isActualMediaFile(resumeUrl) ? resumeUrl : '',
      leadStatus: defaultStatus?._id || null,
      leadSubstatus: defaultStatus?.substatuses?.[0]?._id || null,
      leadOwner: resolvedOwnerId,
      assignedTo: resolvedOwnerId,
      leadCoOwner: manualCoOwnerId || undefined,
      leadCoOwner2: manualCoOwner2Id || undefined,
      logs: [{
        user: req.user?._id,
        action: 'Lead created',
        remarks: source === 'manual'
          ? (manualOwnerId ? 'Added from HR panel (manual counselor)' : 'Added from HR panel')
          : source,
      }],
    });
    const loaded = await loadAppliedLead(applied._id, collegeId);

    return res.status(201).json({
      success: true,
      message: 'HR lead added successfully',
      data: loaded?.lead,
    });
  } catch (error) {
    console.error('[HR leads] create error:', error);
    return res.status(500).json({ success: false, message: 'Failed to add HR lead' });
  }
});

const bulkHeaderKey = (value) => String(value || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');

const BULK_HEADER_MAP = {
  name: 'name',
  fullname: 'name',
  candidatename: 'name',
  mobile: 'mobile',
  mobilenumber: 'mobile',
  phone: 'mobile',
  phonenumber: 'mobile',
  email: 'email',
  emailid: 'email',
  whatsapp: 'whatsapp',
  whatsappnumber: 'whatsapp',
  address: 'address',
  dateofbirth: 'dob',
  dob: 'dob',
  gender: 'gender',
  sex: 'gender',
};

const normalizeBulkGender = (value) => {
  const raw = String(value || '').trim().toLowerCase();
  if (['male', 'm', 'M'].includes(raw)) return 'male';
  if (['female', 'f', 'F'].includes(raw)) return 'female';
  if (['other', 'o', 'O'].includes(raw)) return 'other';
  return '';
};

const mapBulkExcelRows = (sheetRows) => {
  const headers = sheetRows[0] || [];
  return sheetRows.slice(1).map((row) => {
    const obj = {};
    headers.forEach((header, index) => {
      const mapped = BULK_HEADER_MAP[bulkHeaderKey(header)];
      if (!mapped) return;
      const value = row[index];
      if (value === null || value === undefined || value === '') return;
      if (mapped === 'mobile' || mapped === 'whatsapp') {
        const phone = normalizeMobile(value);
        if (phone) obj[mapped] = phone;
        return;
      }
      if (mapped === 'gender') {
        const gender = normalizeBulkGender(value);
        if (gender) obj[mapped] = gender;
        return;
      }
      if (mapped === 'dob' && value instanceof Date && !Number.isNaN(value.getTime())) {
        obj[mapped] = value;
        return;
      }
      const text = String(value).trim();
      if (text && text !== 'undefined' && text !== 'null') obj[mapped] = text;
    });
    return obj;
  });
};

// Excel import from the Jobs "Add Bulk Leads" panel.
router.post('/leads/import', isCollege, async (req, res) => {
  try {
    const jobId = toCollegeObjectId(req.body.jobId);
    const centerId = toCollegeObjectId(req.body.centerId);
    const counselorId = toCollegeObjectId(req.body.counselorId);
    const statusId = toCollegeObjectId(req.body.statusId || req.body.leadStatus);
    const subStatusId = toCollegeObjectId(req.body.subStatusId || req.body.leadSubstatus);
    const leadCoOwnerId = toCollegeObjectId(req.body.leadCoOwner);
    const leadCoOwner2Id = toCollegeObjectId(req.body.leadCoOwner2);
    const qualification = String(req.body.qualification || '').trim();
    const sourceName = String(req.body.sourceName || req.body.source || 'bulk_upload').trim() || 'bulk_upload';

    if (!jobId) {
      return res.status(400).json({ success: false, status: false, message: 'Please select a job' });
    }
    if (!statusId || !subStatusId) {
      return res.status(400).json({ success: false, status: false, message: 'Status and sub status are required' });
    }

    const vacancy = await Vacancy.findById(jobId).select('_id title _company center').lean();
    if (!vacancy) {
      return res.status(400).json({ success: false, status: false, message: 'Selected job was not found' });
    }
    const jobCenterId = vacancy.center ? String(vacancy.center) : '';
    if (jobCenterId && centerId && String(centerId) !== jobCenterId) {
      return res.status(400).json({ success: false, status: false, message: 'Selected center does not belong to this job' });
    }
    if (jobCenterId && !centerId) {
      return res.status(400).json({ success: false, status: false, message: 'This job has no selected center' });
    }

    const statusDoc = await Status.findById(statusId).select('title substatuses').lean();
    const subStatusDoc = (statusDoc?.substatuses || []).find((item) => String(item._id) === String(subStatusId));
    if (!statusDoc || !subStatusDoc) {
      return res.status(400).json({ success: false, status: false, message: 'Selected status or sub status was not found' });
    }

    const uploadedFile = req.files?.file
      ? (Array.isArray(req.files.file) ? req.files.file[0] : req.files.file)
      : null;
    if (!uploadedFile) {
      return res.status(400).json({ success: false, status: false, message: 'Please upload a file' });
    }
    const fileName = uploadedFile.name || uploadedFile.originalname || '';
    const fileExtension = path.extname(fileName).toLowerCase();
    if (fileExtension !== '.xlsx' && fileExtension !== '.xls') {
      return res.status(400).json({ success: false, status: false, message: 'Please upload an Excel file (.xlsx or .xls)' });
    }

    let buffer = uploadedFile.data;
    if ((!buffer || !buffer.length) && uploadedFile.tempFilePath) {
      buffer = fs.readFileSync(uploadedFile.tempFilePath);
    }
    const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true });
    const sheetName = workbook.SheetNames[0];
    if (!sheetName) {
      return res.status(400).json({ success: false, status: false, message: 'Excel file has no sheet' });
    }
    const sheet = workbook.Sheets[sheetName];
    const sheetRows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false });
    const leads = mapBulkExcelRows(sheetRows).filter((row) => row.name || row.mobile);
    if (!leads.length) {
      return res.status(400).json({
        success: false,
        status: false,
        message: 'No valid rows found. Required Excel columns: Name, Mobile, WhatsApp, Gender.',
      });
    }

    const collegeId = req.user?.college?._id || null;
    const statusLabel = `${statusDoc.title}${subStatusDoc.title ? ` / ${subStatusDoc.title}` : ''}`;
    const errors = [];
    const seenMobiles = new Set();
    let inserted = 0;

    for (let index = 0; index < leads.length; index += 1) {
      const row = leads[index];
      const excelRow = index + 2;
      const fullName = capitalizeWords(row.name);
      const mobile = normalizeMobile(row.mobile);
      const email = String(row.email || '').trim().toLowerCase();
      const whatsapp = normalizeMobile(row.whatsapp);
      const gender = normalizeBulkGender(row.gender);
      if (!fullName || fullName.length < 2) {
        errors.push(`Row ${excelRow}: Name is required`);
        continue;
      }
      if (!mobile || !MOBILE_RE.test(mobile)) {
        errors.push(`Valid 10-digit mobile is required`);
        continue;
      }
      if (seenMobiles.has(mobile)) {
        errors.push(` Duplicate mobile in this file`);
        continue;
      }
      seenMobiles.add(mobile);
      if (!email ) {
        errors.push(`Valid email is required`);
        continue;
      }
      
     

      try {
        const mobileValues = mobileLookupValues(mobile);
        const mobileNumber = parseInt(mobile, 10);
        const existingStudent = await User.findOne({
          mobile: { $in: mobileValues },
          role: 3,
          isDeleted: { $ne: true },
        }).select('_id').lean();
        if (!existingStudent) {
          await User.create({
            name: fullName,
            email,
            mobile: mobileNumber,
            whatsapp: parseInt(whatsapp, 10),
            role: 3,
            status: true,
            source: sourceName,
            isImported: true,
            userAddedby: req.user?._id,
          });
        }

        let candidate = await CandidateProfile.findOne({
          mobile: { $in: mobileValues },
          isDeleted: { $ne: true },
        });
        const dob = row.dob ? new Date(row.dob) : null;
        if (!candidate) {
          candidate = await CandidateProfile.create({
            name: fullName,
            email,
            mobile: mobileNumber,
            whatsapp: parseInt(whatsapp, 10),
            sex: gender,
            source: sourceName,
            college: collegeId,
            dob: dob && !Number.isNaN(dob.getTime()) ? dob : undefined,
            isImported: true,
            personalInfo: {
              currentAddress: { fullAddress: row.address || '' },
            },
            qualifications: qualification ? [{ specialization: qualification }] : [],
            appliedJobs: [{ jobId }],
            hiringStatus: [{
              company: vacancy._company,
              job: jobId,
              status: statusLabel,
              eventDate: new Date().toISOString(),
            }],
          });
        } else {
          const alreadyApplied = await AppliedJobs.findOne({ _candidate: candidate._id, _job: jobId }).select('_id').lean();
          if (alreadyApplied) {
            errors.push(`Row ${excelRow}: Candidate already applied for this job`);
            continue;
          }
          const alreadyLinked = (candidate.appliedJobs || []).some((item) => String(item.jobId || item) === String(jobId));
          if (!alreadyLinked) {
            candidate.appliedJobs = candidate.appliedJobs || [];
            candidate.appliedJobs.push({ jobId });
          }
          candidate.hiringStatus = candidate.hiringStatus || [];
          candidate.hiringStatus.push({
            company: vacancy._company,
            job: jobId,
            status: statusLabel,
            eventDate: new Date().toISOString(),
          });
          await candidate.save();
        }

        await AppliedJobs.create({
          _candidate: candidate._id,
          _job: jobId,
          _company: vacancy._company || undefined,
          college: collegeId,
          source: sourceName,
          leadStatus: statusId,
          leadSubstatus: subStatusId,
          leadOwner: counselorId || undefined,
          assignedTo: counselorId || undefined,
          leadCoOwner: leadCoOwnerId || undefined,
          leadCoOwner2: leadCoOwner2Id || undefined,
          logs: [{
            user: req.user?._id,
            action: 'Lead created',
            remarks: 'Added from HR bulk upload',
          }],
        });
        inserted += 1;
      } catch (rowError) {
        console.error('[HR leads] bulk row error:', rowError);
        errors.push(`Row ${excelRow}: Failed to save lead`);
      }
    }

    return res.status(200).json({
      success: true,
      status: true,
      message: `${inserted} leads imported`,
      data: {
        inserted,
        errors: errors.length,
        errorDetails: errors,
      },
    });
  } catch (error) {
    console.error('[HR leads] import error:', error);
    return res.status(500).json({ success: false, status: false, message: 'Failed to import HR leads' });
  }
});

// Public ingestion for digital career leads (ads / landing pages / Excel).
// Verify User by mobile. New numbers create User then CandidateProfile, then AppliedJobs.
// Repeat apply for the same job is returned as duplicate. HR list reads AppliedJobs.
router.route("/digitalhrleads").post(async (req, res) => {
  try {
      let fullname = pickBodyValue(req.body, ['fullname', 'full_name', 'fullName', 'name']);
      let mobile = pickBodyValue(req.body, ['mobile', 'phone_number', 'phoneNumber', 'phone']);
      let email = pickBodyValue(req.body, ['email']);
      let gender = pickBodyValue(req.body, ['gender']);
      let city = pickBodyValue(req.body, ['city']);
      let applyingFor = pickBodyValue(req.body, ['applyingFor', 'applying_for']);
      let experience = pickBodyValue(req.body, ['experience']);
      let qualification = pickBodyValue(req.body, ['qualification', 'education_level', 'educationLevel', 'education']);
      let dob = pickBodyValue(req.body, ['dob', 'date_of_birth', 'dateOfBirth', 'date of birth']);
      let source = pickBodyValue(req.body, ['source']);
      let remark = pickBodyValue(req.body, ['remark', 'Remarks', 'remarks']);
      let status = pickBodyValue(req.body, ['status']);
      let subStatus = pickBodyValue(req.body, ['subStatus', 'sub_status', 'sub status', 'substatus']);
      let college = pickBodyValue(req.body, ['college', 'CollegeId', 'collegeId', 'college_id']);
      const projectName = String(pickBodyValue(req.body, ['project_name', 'projectName', 'project name', 'project']) || '').trim();
      const departmentName = String(pickBodyValue(req.body, ['department_name', 'departmentName', 'department name', 'department']) || '').trim();
      const maritalStatus = String(pickBodyValue(req.body, ['marital_status', 'maritalStatus', 'marital', 'marital status']) || '').trim();
      const incomingJobId = pickBodyValue(req.body, ['jobId', '_job', 'job_id', 'job id']);
      const incomingOwnerId = pickBodyValue(req.body, ['owner', 'leadOwner', 'lead_owner', 'lead owner']);
      const incomingCounselorId = pickBodyValue(req.body, ['counselor', 'counsellor', 'assignedTo', 'assigned_to']);

      console.log("[DigitalHRLead] POST /digitalhrleads →", {
          fullname,
          mobile,
          applyingFor,
          jobId: incomingJobId,
          city,
          college,
          projectName,
          departmentName,
          source: source || "Digital Lead"
      });

      if (!fullname || !mobile || !email || !gender || !city || !status || !subStatus || !college) {
          return res.status(400).json({
              status: false,
              msg: "All required fields must be provided"
          });
      }

      const collegeId = toCollegeObjectId(college);
      if (!collegeId) {
          return res.status(400).json({
              status: false,
              msg: "Valid college is required"
          });
      }

      const collegeDoc = await College.findOne({ _id: collegeId, isDeleted: { $ne: true } });
      if (!collegeDoc) {
          return res.status(404).json({
              status: false,
              msg: "College not found"
          });
      }

      if (!source) {
        source = 'Digital Lead';
      }

      mobile = normalizeMobile(mobile);

      if (!MOBILE_RE.test(mobile)) {
          return res.status(400).json({
              status: false,
              msg: "Invalid Indian mobile number"
          });
      }

      if (!EMAIL_RE.test(String(email).trim())) {
          return res.status(400).json({
              status: false,
              msg: "Invalid email format"
          });
      }

      gender = normalizeGender(gender);
      const namedRefs = await resolveNamedProjectAndDepartment({
          projectName,
          departmentName,
          collegeId,
      });
      if (namedRefs.error === 'department_not_found') {
          return res.status(404).json({
              status: false,
              msg: "Department not found"
          });
      }
      if (namedRefs.error === 'project_not_found') {
          return res.status(404).json({
              status: false,
              msg: "Project not found"
          });
      }
      if (namedRefs.error === 'project_department_mismatch') {
          return res.status(400).json({
              status: false,
              msg: "Project does not belong to the given department"
          });
      }

      const resolvedStatus = await resolveCollegeStatus(status, subStatus, collegeId);
      if (resolvedStatus.error) {
          return res.status(404).json({
              status: false,
              msg: resolvedStatus.error
          });
      }
      const statusId = resolvedStatus.status;
      const subStatusId = resolvedStatus.substatus;

      const parsedDob = parseIncomingDate(dob);

      if (dob && !parsedDob) {
          return res.status(400).json({
              status: false,
              msg: "Invalid date of birth"
          });
      }

      let resumeUrl = String(req.body.resume || req.body.cv || "").trim();
      const resumeFile = req.files?.resume || req.files?.cv;
      if (resumeFile) {
          const cvKey = await uploadSinglefile(resumeFile);
          resumeUrl = resolvePublicUrl(cvKey);
      }

      applyingFor = String(applyingFor || '').trim();
      const jobOwner = await resolveJobHrOwner({
          applyingFor,
          jobId: incomingJobId,
          collegeId,
      });

      if (jobOwner.error === 'invalid_job_id') {
          return res.status(400).json({
              status: false,
              msg: "Invalid job id"
          });
      }
      if (jobOwner.error === 'job_not_found') {
          return res.status(404).json({
              status: false,
              msg: "Job not found"
          });
      }

      if (incomingJobId) {
          applyingFor = String(jobOwner.jobTitle || applyingFor).trim();
      }

      if (!applyingFor) {
          return res.status(400).json({
              status: false,
              msg: "A valid job id or applyingFor is required"
          });
      }

      const jobId = toCollegeObjectId(jobOwner.jobId || incomingJobId);
      if (!jobId) {
          return res.status(400).json({
              status: false,
              msg: "A valid job id is required"
          });
      }

      const vacancy = await Vacancy.findById(jobId).select('_id title _company vertical project center').lean();
      if (!vacancy) {
          return res.status(404).json({
              status: false,
              msg: "Job not found"
          });
      }

      if (!namedRefs.projectId && vacancy.project) {
          namedRefs.projectId = vacancy.project;
      }
      if (!namedRefs.departmentId && vacancy.vertical) {
          namedRefs.departmentId = vacancy.vertical;
      }

      const excelOwnerId = toCollegeObjectId(incomingOwnerId);
      const excelCounselorId = toCollegeObjectId(incomingCounselorId);
      let resolvedOwnerId = jobOwner.hrId || undefined;
      let resolvedCoOwnerId;
      if (excelOwnerId) {
          const ownerUser = await User.findById(excelOwnerId).select('_id').lean();
          if (ownerUser) resolvedOwnerId = ownerUser._id;
      }
      if (excelCounselorId && String(excelCounselorId) !== String(excelOwnerId || '')) {
          const counselorUser = await User.findById(excelCounselorId).select('_id').lean();
          if (counselorUser) {
              if (!resolvedOwnerId) resolvedOwnerId = counselorUser._id;
              else resolvedCoOwnerId = counselorUser._id;
          }
      }

      const mobileNumber = parseInt(mobile, 10);
      const mobileValues = mobileLookupValues(mobile);
      const existingUser = await User.findOne({
          mobile: { $in: mobileValues },
          isDeleted: { $ne: true },
      });
      let existingCandidate = await CandidateProfile.findOne({
          mobile: { $in: mobileValues },
          isDeleted: { $ne: true },
      });

      if (existingCandidate) {
          const alreadyApplied = await AppliedJobs.findOne({
              _candidate: existingCandidate._id,
              _job: jobId,
          });
          const alreadyOnProfile = (existingCandidate.appliedJobs || []).some(
              (item) => String(item.jobId || item) === String(jobId)
          );
          if (alreadyApplied || alreadyOnProfile) {
              console.log("[DigitalHRLead] Duplicate apply →", {
                  mobile,
                  candidateId: existingCandidate._id.toString(),
                  jobId: jobId.toString(),
                  appliedJobId: alreadyApplied?._id?.toString(),
              });
              return res.status(200).json({
                  status: false,
                  duplicate: true,
                  msg: existingUser
                      ? "User already exists for this number and job already applied"
                      : "Candidate already exists and job already applied",
                  data: {
                      appliedJobId: alreadyApplied?._id || null,
                      candidateId: existingCandidate._id,
                      jobId,
                      existingUser: Boolean(existingUser),
                  }
              });
          }
      }

      if (!existingUser) {
          await User.create({
              name: capitalizeWords(fullname),
              email: String(email).trim().toLowerCase(),
              mobile: mobileNumber,
              role: 3,
              status: true,
              source,
              isImported: true,
          });
          console.log("[DigitalHRLead] User created →", { mobile, name: fullname });
      }

      const experienceYears = parseInt(String(experience || '').replace(/_/g, ' '), 10);
      const hiringStatusEntry = {
          company: vacancy._company || undefined,
          job: jobId,
          status: `${statusId.title}${subStatusId?.title ? ` / ${subStatusId.title}` : ''}`,
          comment: remark || '',
          eventDate: new Date().toISOString(),
      };

      if (!existingCandidate) {
          const candidateData = {
              name: capitalizeWords(fullname),
              mobile: mobileNumber,
              email: String(email).trim().toLowerCase(),
              sex: gender,
              dob: parsedDob || undefined,
              verified: false,
              source,
              isImported: true,
              maritalStatus,
              remark: remark || '',
              college: collegeId,
              project: namedRefs.projectId || undefined,
              department: namedRefs.departmentId || undefined,
              isExperienced: Number.isFinite(experienceYears) && experienceYears > 0,
              personalInfo: {
                  totalExperience: Number.isFinite(experienceYears) ? experienceYears : undefined,
                  currentAddress: {
                      city: city || '',
                  },
              },
              appliedJobs: [{ jobId }],
              hiringStatus: [hiringStatusEntry],
          };
          if (qualification) {
              candidateData.qualifications = [{
                  specialization: String(qualification).trim(),
              }];
          }
          if (isActualMediaFile(resumeUrl)) {
              candidateData.personalInfo.resume = [{
                  name: 'Resume / CV',
                  url: resumeUrl,
                  uploadedAt: new Date(),
              }];
          }
          existingCandidate = await CandidateProfile.create(candidateData);
          console.log("[DigitalHRLead] CandidateProfile created →", {
              candidateId: existingCandidate._id.toString(),
              mobile,
          });
      } else {
          const alreadyLinked = (existingCandidate.appliedJobs || []).some(
              (item) => String(item.jobId || item) === String(jobId)
          );
          if (!alreadyLinked) {
              existingCandidate.appliedJobs = existingCandidate.appliedJobs || [];
              existingCandidate.appliedJobs.push({ jobId });
          }
          existingCandidate.personalInfo = existingCandidate.personalInfo || {};
          existingCandidate.personalInfo.currentAddress = existingCandidate.personalInfo.currentAddress || {};
          if (city && !existingCandidate.personalInfo.currentAddress.city) {
              existingCandidate.personalInfo.currentAddress.city = city;
          }
          if (Number.isFinite(experienceYears) && !existingCandidate.personalInfo.totalExperience) {
              existingCandidate.personalInfo.totalExperience = experienceYears;
              existingCandidate.isExperienced = experienceYears > 0;
          }
          if (maritalStatus && !existingCandidate.maritalStatus) existingCandidate.maritalStatus = maritalStatus;
          if (remark && !existingCandidate.remark) existingCandidate.remark = remark;
          if (!existingCandidate.college) existingCandidate.college = collegeId;
          if (!existingCandidate.project && namedRefs.projectId) existingCandidate.project = namedRefs.projectId;
          if (!existingCandidate.department && namedRefs.departmentId) existingCandidate.department = namedRefs.departmentId;
          if (qualification && !(existingCandidate.qualifications || []).length) {
              existingCandidate.qualifications = [{ specialization: String(qualification).trim() }];
          }
          existingCandidate.hiringStatus = existingCandidate.hiringStatus || [];
          existingCandidate.hiringStatus.push(hiringStatusEntry);
          if (isActualMediaFile(resumeUrl)) {
              existingCandidate.personalInfo.resume = existingCandidate.personalInfo.resume || [];
              existingCandidate.personalInfo.resume.push({
                  name: 'Resume / CV',
                  url: resumeUrl,
                  uploadedAt: new Date(),
              });
          }
          await existingCandidate.save();
      }

      const appliedJob = await AppliedJobs.create({
          _candidate: existingCandidate._id,
          _job: jobId,
          _company: vacancy._company || undefined,
          college: collegeId,
          project: namedRefs.projectId || existingCandidate.project || undefined,
          department: namedRefs.departmentId || existingCandidate.department || undefined,
          remark: remark || '',
          source: source || 'Digital Lead',
          resume: isActualMediaFile(resumeUrl) ? resumeUrl : '',
          leadStatus: statusId?._id || null,
          leadSubstatus: subStatusId?._id || null,
          leadOwner: resolvedOwnerId || undefined,
          assignedTo: resolvedOwnerId || undefined,
          leadCoOwner: resolvedCoOwnerId || undefined,
          logs: [{
              action: 'Lead created',
              remarks: 'Imported from digital job apply',
              timestamp: new Date(),
          }],
      });

      const createdApply = await AppliedJobs.findById(appliedJob._id)
          .populate({
              path: '_candidate',
              select: 'name mobile email sex dob source maritalStatus remark college project department personalInfo.currentAddress.city personalInfo.totalExperience qualifications hiringStatus appliedJobs',
              populate: [
                  { path: 'college', select: 'name' },
                  { path: 'project', select: 'name' },
                  { path: 'department', select: 'name' },
              ],
          })
          .populate('_job', 'title')
          .populate('_company', 'name');

      console.log("[DigitalHRLead] AppliedJobs created →", {
          appliedJobId: appliedJob._id.toString(),
          mobile,
          jobId: jobId.toString(),
          jobTitle: vacancy.title,
          projectId: namedRefs.projectId,
          departmentId: namedRefs.departmentId,
      });

      return res.status(201).json({
          status: true,
          msg: "Candidate saved and job applied successfully",
          data: {
              appliedJobId: appliedJob._id,
              candidateId: existingCandidate._id,
              jobId,
              appliedJob: createdApply,
          }
      });
  } catch (err) {
      console.error("[DigitalHRLead] Error:", err);


      return res.status(500).json({
          status: false,
          msg: err.message || "Failed to add HR lead"
      });
  }
});
const hrHiring = createHrHiring({ HiringStatus, Company, loadAppliedLead });
router.get('/leads/:id/hiring', isCollege, hrHiring.get);
router.put('/leads/:id/hiring', isCollege, hrHiring.update);

router.get('/leads/:id', isCollege, async (req, res) => {
  try {
    const loaded = await loadAppliedLead(req.params.id, req.user?.college?._id);
    if (!loaded) {
      return res.status(404).json({ success: false, message: 'Lead not found' });
    }
    const [lead] = await hrHiring.attach([loaded.lead]);
    return res.json({ success: true, data: lead });
  } catch (error) {
    console.error('[HR leads] get error:', error);
    return res.status(500).json({ success: false, message: 'Failed to fetch HR lead' });
  }
});

router.patch('/leads/:id', isCollege, async (req, res) => {
  try {
    const loaded = await loadAppliedLead(req.params.id, req.user?.college?._id);
    if (!loaded) {
      return res.status(404).json({ success: false, message: 'Lead not found' });
    }

    const apply = await AppliedJobs.findById(loaded.apply._id);
    if (!apply) {
      return res.status(404).json({ success: false, message: 'Lead not found' });
    }
    if (!apply.followups) apply.followups = [];
    if (!apply.logs) apply.logs = [];
    const candidate = await CandidateProfile.findById(loaded.candidate._id);
    const logActions = [];

    if (typeof req.body.leadStatus !== 'undefined') {
      const statusId = toObjectId(req.body.leadStatus);
      if (!statusId) {
        return res.status(400).json({ success: false, message: 'Please select a valid status' });
      }

      const status = await Status.findOne({ _id: statusId });
      if (!status) {
        return res.status(404).json({ success: false, message: 'Selected status no longer exists' });
      }

      let substatus = null;
      const substatusId = toObjectId(req.body.leadSubstatus);
      if (substatusId) {
        substatus = (status.substatuses || []).find((item) => String(item._id) === String(substatusId)) || null;
        if (!substatus) {
          return res.status(400).json({ success: false, message: 'Selected sub-status does not belong to this status' });
        }
      } else if ((status.substatuses || []).length) {
        return res.status(400).json({ success: false, message: 'Please select a sub-status' });
      }

      const leadProjectId = apply.project || loaded.lead?.project?._id || loaded.lead?.project || null;
      const statusChanging = String(apply.leadStatus || '') !== String(status._id)
        || String(apply.leadSubstatus || '') !== String(substatus?._id || '');
      if (req.user?.permissions?.permission_type !== 'Admin' && leadProjectId && statusChanging) {
        const assignment = await B2cStatusAssignment.findOne({
          college: req.user.college._id,
          project: leadProjectId,
          status: status._id,
        }).select('substatuses').lean();
        const subAllowed = !substatus
          || (assignment?.substatuses || []).map(String).includes(String(substatus._id));
        if (!assignment || !subAllowed) {
          return res.status(403).json({
            success: false,
            message: "This status/sub-status is not assigned to the lead's project",
          });
        }
      }

      if (substatus?.hasRemarks && !String(req.body.remark || '').trim()) {
        return res.status(400).json({ success: false, message: 'Remarks are mandatory for this sub-status' });
      }

      if (substatus?.hasFollowup) {
        const nextFollowup = req.body.followupDate ? new Date(req.body.followupDate) : null;
        if (!nextFollowup || Number.isNaN(nextFollowup.getTime())) {
          return res.status(400).json({ success: false, message: 'Followup date and time are mandatory for this sub-status' });
        }

        const followupType = req.body.followupType === 'Visit' ? 'Visit' : 'Call';
        const followupRemarks = String(req.body.remark || '').trim();
        closeOpenHrFollowups(apply, followupType);
        const calendar = await attachHrFollowupCalendar({
          reqUser: req.user,
          candidate: loaded.candidate,
          job: loaded.job,
          followupDate: nextFollowup,
          remarks: followupRemarks,
          type: followupType,
          requested: req.body.googleCalendarEvent,
        });
        apply.followups.push({
          type: followupType,
          followupDate: nextFollowup,
          remarks: followupRemarks,
          status: 'planned',
          createdBy: req.user?._id,
          ...(calendar.eventId ? { googleCalendarEventId: calendar.eventId } : {}),
        });
        logActions.push(`${followupType} followup scheduled`);
        if (calendar.error) req.hrCalendarError = calendar.error;
      }

      apply.leadStatus = statusId;
      apply.leadSubstatus = substatus?._id || null;
      logActions.push(`Status changed to ${status.title}${substatus?.title ? ` / ${substatus.title}` : ''}`);
    }

    if (typeof req.body.remark === 'string') {
      apply.remark = req.body.remark.trim();
      logActions.push('Remark updated');
    }

    if (candidate && typeof req.body.qualification === 'string') {
      if (!(candidate.qualifications || []).length) candidate.qualifications = [{ specialization: req.body.qualification.trim() }];
      else candidate.qualifications[0].specialization = req.body.qualification.trim();
      logActions.push('Qualification updated');
    }

    if (candidate && typeof req.body.dateOfBirth !== 'undefined') {
      const nextDob = req.body.dateOfBirth ? new Date(req.body.dateOfBirth) : null;
      candidate.dob = nextDob && !Number.isNaN(nextDob.getTime()) ? nextDob : null;
      logActions.push('Date of birth updated');
    }

    if (typeof req.body.leadOwner !== 'undefined' || typeof req.body.assignedTo !== 'undefined') {
      apply.leadOwner = toObjectId(req.body.leadOwner ?? req.body.assignedTo);
      apply.assignedTo = apply.leadOwner;
      logActions.push('Lead owner updated');
    }

    if (typeof req.body.leadCoOwner !== 'undefined') {
      apply.leadCoOwner = toObjectId(req.body.leadCoOwner);
      logActions.push('Lead co-owner updated');
    }

    if (typeof req.body.leadCoOwner2 !== 'undefined') {
      apply.leadCoOwner2 = toObjectId(req.body.leadCoOwner2);
      logActions.push('Lead co-owner 2 updated');
    }

    logActions.forEach((action) => {
      apply.logs.push({
        user: req.user?._id,
        action,
        remarks: req.body.remark || '',
        timestamp: new Date(),
      });
    });

    await apply.save();
    if (candidate) await candidate.save();
    const next = await loadAppliedLead(req.params.id, req.user?.college?._id);
    return res.json({
      success: true,
      message: req.hrCalendarError
        ? `Lead updated. Calendar event was not created: ${req.hrCalendarError}`
        : (logActions.length ? 'Lead updated' : 'No changes'),
      calendarError: req.hrCalendarError || '',
      data: next?.lead,
    });
  } catch (error) {
    console.error('[HR leads] update error:', error);
    return res.status(500).json({ success: false, message: 'Failed to update HR lead' });
  }
});

router.post('/leads/:id/followup', isCollege, async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid lead id' });
    }

    const type = req.body.type === 'Visit' ? 'Visit' : 'Call';
    const followupDate = req.body.followupDate ? new Date(req.body.followupDate) : null;
    const remarks = String(req.body.remarks || '').trim();

    if (!followupDate || Number.isNaN(followupDate.getTime())) {
      return res.status(400).json({ success: false, message: 'Please select a valid followup date and time' });
    }
    if (!remarks) {
      return res.status(400).json({ success: false, message: 'Remarks are mandatory for followup' });
    }

    const loaded = await loadAppliedLead(id, req.user?.college?._id);
    if (!loaded) {
      return res.status(404).json({ success: false, message: 'Lead not found' });
    }

    const apply = await AppliedJobs.findById(id);
    if (!apply.followups) apply.followups = [];
    if (!apply.logs) apply.logs = [];
    closeOpenHrFollowups(apply, type);

    const calendar = await attachHrFollowupCalendar({
      reqUser: req.user,
      candidate: loaded.candidate,
      job: loaded.job,
      followupDate,
      remarks,
      type,
      requested: req.body.googleCalendarEvent,
    });

    apply.followups.push({
      type,
      followupDate,
      remarks,
      status: 'planned',
      createdBy: req.user?._id,
      ...(calendar.eventId ? { googleCalendarEventId: calendar.eventId } : {}),
    });
    apply.logs.push({
      user: req.user?._id,
      action: `${type} followup scheduled`,
      remarks,
      timestamp: new Date(),
    });
    await apply.save();

    const updated = await loadAppliedLead(id, req.user?.college?._id);

    return res.json({
      success: true,
      message: calendar.error
        ? `${type} followup set. Calendar event was not created: ${calendar.error}`
        : `${type} followup set successfully`,
      calendarError: calendar.error || '',
      data: updated?.lead,
    });
  } catch (error) {
    console.error('[HR leads] followup error:', error);
    return res.status(500).json({ success: false, message: 'Failed to set followup' });
  }
});

router.post('/leads/:id/followup/:followupId/complete', isCollege, async (req, res) => {
  try {
    const { id, followupId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id) || !mongoose.Types.ObjectId.isValid(followupId)) {
      return res.status(400).json({ success: false, message: 'Invalid id' });
    }

    const loaded = await loadAppliedLead(id, req.user?.college?._id);
    if (!loaded) {
      return res.status(404).json({ success: false, message: 'Lead not found' });
    }

    const apply = await AppliedJobs.findById(id);
    if (!apply.followups) apply.followups = [];
    if (!apply.logs) apply.logs = [];
    const item = apply.followups.id
      ? apply.followups.id(followupId)
      : (apply.followups || []).find((row) => String(row._id) === String(followupId));
    if (!item) {
      return res.status(404).json({ success: false, message: 'Followup not found' });
    }
    if (item.status === 'done') {
      return res.status(400).json({ success: false, message: 'Followup is already complete' });
    }

    item.status = 'done';
    item.completedAt = new Date();
    apply.logs.push({
      user: req.user?._id,
      action: `${item.type || 'Call'} followup marked complete`,
      remarks: item.remarks || '',
      timestamp: new Date(),
    });
    await apply.save();

    return res.json({
      success: true,
      message: 'Follow-up marked complete successfully',
      data: serializeHrFollowupRow(loaded.lead, item),
    });
  } catch (error) {
    console.error('[HR followups] complete error:', error);
    return res.status(500).json({ success: false, message: 'Failed to mark followup complete' });
  }
});

router.post('/leads/:id/documents', isCollege, async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid lead id' });
    }

    const key = String(req.body.key || req.body.documentKey || '').trim();
    const name = String(req.body.name || req.body.Name || '').trim();

    const file = req.files?.file || req.files?.document || req.files?.resume;
    if (!file) {
      return res.status(400).json({ success: false, message: 'Please choose a file to upload' });
    }

    const loaded = await loadAppliedLead(id, req.user?.college?._id);
    if (!loaded) {
      return res.status(404).json({ success: false, message: 'Lead not found' });
    }

    const required = Array.isArray(loaded.lead?.docsRequired) ? loaded.lead.docsRequired : [];
    const match = required.find((doc) => {
      const id = String(doc._id || '');
      const docName = String(doc.Name || doc.name || '').trim().toLowerCase();
      return (key && id === key)
        || (name && docName === name.toLowerCase())
        || (key && docName === key.toLowerCase());
    });
    const fallback = HR_DOCUMENT_TYPES.find((item) => item.key === key);
    const docType = match
      ? { key: String(match._id || match.Name || match.name), name: match.Name || match.name }
      : fallback;
    if (!docType) {
      return res.status(400).json({ success: false, message: 'Invalid document type' });
    }

    const uploadedKey = await uploadSinglefile(file);
    const fileUrl = resolvePublicUrl(uploadedKey) || uploadedKey;
    const nextDoc = {
      key: docType.key,
      name: docType.name,
      fileUrl,
      uploadedAt: new Date(),
    };

    const apply = await AppliedJobs.findById(id);
    if (!apply.documents) apply.documents = [];
    if (!apply.logs) apply.logs = [];
    const docs = Array.isArray(apply.documents) ? apply.documents.map((item) => item.toObject?.() || item) : [];
    const existingIndex = docs.findIndex((item) => item.key === docType.key);
    if (existingIndex >= 0) docs[existingIndex] = { ...docs[existingIndex], ...nextDoc };
    else docs.push(nextDoc);
    apply.documents = docs;
    if (docType.key === 'resume') apply.resume = fileUrl;
    apply.logs.push({
      user: req.user?._id,
      action: `${docType.name} uploaded`,
      remarks: '',
      timestamp: new Date(),
    });
    await apply.save();

    const updated = await loadAppliedLead(id, req.user?.college?._id);

    return res.json({
      success: true,
      message: `${docType.name} uploaded`,
      data: updated?.lead,
    });
  } catch (error) {
    console.error('[HR leads] document upload error:', error);
    return res.status(500).json({ success: false, message: 'Failed to upload document' });
  }
});

router.put('/leads/:id/approval', isCollege, async (req, res) => {
  try {
    if (!canApproveHrLeads(req.user)) {
      return res.status(403).json({
        success: false,
        message: 'You do not have permission to approve or reject leads',
      });
    }

    const normalized = String(req.body?.status || '').toUpperCase();
    if (!['APPROVED', 'REJECTED'].includes(normalized)) {
      return res.status(400).json({
        success: false,
        message: 'status must be APPROVED or REJECTED',
      });
    }

    const loaded = await loadAppliedLead(req.params.id, req.user?.college?._id);
    if (!loaded) {
      return res.status(404).json({ success: false, message: 'Lead not found' });
    }

    const apply = await AppliedJobs.findById(loaded.apply._id);
    if (!apply) {
      return res.status(404).json({ success: false, message: 'Lead not found' });
    }

    const now = new Date();
    const rejectionReason = req.body?.rejectionReason ? String(req.body.rejectionReason).trim() : '';
    if (normalized === 'APPROVED') {
      apply.approval = {
        status: 'APPROVED',
        approvedBy: req.user._id,
        approvedAt: now,
        rejectedBy: undefined,
        rejectedAt: undefined,
        rejectionReason: '',
      };
    } else {
      apply.approval = {
        status: 'REJECTED',
        rejectedBy: req.user._id,
        rejectedAt: now,
        rejectionReason,
        approvedBy: undefined,
        approvedAt: undefined,
      };
    }

    apply.logs = apply.logs || [];
    apply.logs.push({
      user: req.user._id,
      timestamp: now,
      action: `Lead approval set to ${apply.approval.status}`,
      remarks: normalized === 'REJECTED' ? rejectionReason : '',
    });
    await apply.save();

    return res.json({
      success: true,
      data: { approval: apply.approval },
      message: 'Lead approval updated successfully',
    });
  } catch (error) {
    console.error('[HR leads] approval error:', error);
    return res.status(500).json({ success: false, message: 'Failed to update lead approval' });
  }
});

router.get('/leads/:id/reapply-history', isCollege, async (req, res) => {
  try {
    const loaded = await loadAppliedLead(req.params.id, req.user?.college?._id);
    if (!loaded) {
      return res.status(404).json({ success: false, message: 'Lead not found' });
    }

    const candidateId = loaded.candidate?._id || loaded.apply?._candidate;
    const jobTitle = loaded.job?.title || loaded.lead?.applyingFor || '';
    const applications = candidateId
      ? await AppliedJobs.find({
        _candidate: candidateId,
        isDeleted: { $ne: true },
      })
        .populate('_job', 'title')
        .sort({ createdAt: -1 })
        .lean()
      : [];

    return res.json({
      success: true,
      data: {
        courseName: jobTitle,
        reEnquiries: applications.map((item) => ({
          _id: item._id,
          reEnquireDate: item.createdAt,
          createdAt: item.createdAt,
          source: item.source || 'Job apply',
          course: { name: item._job?.title || jobTitle },
          appliedCourse: {},
        })),
      },
      message: 'Job applications retrieved successfully',
    });
  } catch (error) {
    console.error('[HR leads] reapply history error:', error);
    return res.status(500).json({ success: false, message: 'Failed to retrieve job applications' });
  }
});

const hrMilestoneHistoryPayload = (rows) => (rows || []).map((row) => ({
  milestone: row.milestone,
  title: row.title || '',
  reachedAt: row.reachedAt || null,
  droppedOut: row.droppedOut === true,
  droppedAt: row.droppedAt || null,
}));

const hrLeadProjectId = (loaded) => {
  const ref = loaded?.apply?.project || loaded?.candidate?.project || loaded?.job?.project || null;
  return ref?._id || ref || null;
};

const hrLeadStatusTitle = (loaded) => String(
  loaded?.apply?.leadStatus?.title || loaded?.lead?.statusTitle || ''
).trim().toLowerCase();

const orderedHrProjectMilestones = async (collegeId, projectId) => {
  await ensureMilestonePositions(collegeId);
  const assignedRows = await B2cMilestoneAssignment.find({
    college: collegeId,
    project: projectId,
  }).sort({ index: 1, createdAt: 1 }).select('milestone').lean();
  const docs = await B2cMilestone.find({
    _id: { $in: assignedRows.map((row) => row.milestone) },
    college: collegeId,
  }).select('_id title').lean();
  const byId = new Map(docs.map((item) => [String(item._id), item]));
  return assignedRows.map((row) => byId.get(String(row.milestone))).filter(Boolean);
};

// Same Won-status milestone path as B2C, stored on the job application.
router.put('/leads/:id/milestone', isCollege, async (req, res) => {
  try {
    const milestoneId = req.body._milestone;
    const collegeId = req.user?.college?._id;
    if (!collegeId) {
      return res.status(400).json({ success: false, message: 'College not found for this user' });
    }
    if (!mongoose.Types.ObjectId.isValid(req.params.id) || !mongoose.Types.ObjectId.isValid(String(milestoneId || ''))) {
      return res.status(400).json({ success: false, message: 'Invalid lead or milestone' });
    }

    const loaded = await loadAppliedLead(req.params.id, collegeId);
    if (!loaded) {
      return res.status(404).json({ success: false, message: 'Lead not found' });
    }
    if (hrLeadStatusTitle(loaded) !== 'won') {
      return res.status(400).json({ success: false, message: 'Milestone can be set when the lead status is Won' });
    }

    const milestone = await B2cMilestone.findOne({ _id: milestoneId, college: collegeId }).lean();
    if (!milestone) {
      return res.status(404).json({ success: false, message: 'Milestone not found' });
    }

    const projectId = hrLeadProjectId(loaded);
    if (!projectId) {
      return res.status(400).json({ success: false, message: "This lead's job has no project, so it has no milestones" });
    }
    const assigned = await B2cMilestoneAssignment.findOne({
      college: collegeId,
      milestone: milestone._id,
      project: projectId,
    }).select('_id').lean();
    if (!assigned) {
      return res.status(400).json({ success: false, message: "This milestone is not aligned to the lead's project" });
    }

    const apply = loaded.apply;
    const savedMilestone = {
      _id: milestone._id,
      title: milestone.title,
      description: milestone.description || '',
    };
    if (!Array.isArray(apply.milestoneHistory)) apply.milestoneHistory = [];
    if (!Array.isArray(apply.logs)) apply.logs = [];
    const reachedIds = new Set(apply.milestoneHistory.map((row) => String(row.milestone)));
    if (apply._milestone && !reachedIds.has(String(apply._milestone._id || apply._milestone))) {
      const existingId = apply._milestone._id || apply._milestone;
      const existing = apply._milestone.title
        ? apply._milestone
        : await B2cMilestone.findById(existingId).select('title').lean();
      if (existing) {
        apply.milestoneHistory.push({
          milestone: existing._id || existingId,
          title: existing.title || '',
          reachedAt: apply.updatedAt || new Date(),
          reachedBy: req.user._id,
        });
        reachedIds.add(String(existing._id || existingId));
      }
    }

    const droppedRow = apply.milestoneHistory.find((row) => row.droppedOut);
    if (droppedRow) {
      return res.status(400).json({
        success: false,
        message: `This lead dropped out from "${droppedRow.title || 'a milestone'}". The next milestone cannot be updated.`,
      });
    }

    const ordered = await orderedHrProjectMilestones(collegeId, projectId);
    const orderedIds = ordered.map((item) => String(item._id));
    const currentRow = apply.milestoneHistory.length
      ? apply.milestoneHistory[apply.milestoneHistory.length - 1]
      : null;
    const currentId = currentRow ? String(currentRow.milestone) : '';
    const requestedId = String(milestone._id);

    if (reachedIds.has(requestedId)) {
      if (requestedId === currentId) {
        apply._milestone = milestone._id;
        await apply.save();
        return res.json({
          success: true,
          message: 'Milestone already reached',
          data: { _id: apply._id, _milestone: savedMilestone, milestoneHistory: hrMilestoneHistoryPayload(apply.milestoneHistory) },
        });
      }
      return res.status(400).json({
        success: false,
        message: `"${milestone.title}" is already reached and stays on this lead`,
      });
    }

    const currentPos = currentId ? orderedIds.indexOf(currentId) : -1;
    const nextId = !currentId
      ? (orderedIds[0] || '')
      : (currentPos >= 0 ? (orderedIds[currentPos + 1] || '') : (orderedIds.find((itemId) => !reachedIds.has(itemId)) || ''));
    if (!nextId) {
      return res.status(400).json({ success: false, message: 'This lead is already on the last milestone' });
    }
    if (requestedId !== nextId) {
      const nextMilestone = ordered.find((item) => String(item._id) === nextId);
      return res.status(400).json({
        success: false,
        message: `Move only to the next milestone${nextMilestone?.title ? `: ${nextMilestone.title}` : ''}. Earlier milestones stay reached.`,
      });
    }

    const previousTitle = apply.milestoneHistory.length
      ? (apply.milestoneHistory[apply.milestoneHistory.length - 1].title || '')
      : '';
    apply.milestoneHistory.push({
      milestone: milestone._id,
      title: milestone.title,
      reachedAt: new Date(),
      reachedBy: req.user._id,
    });
    apply._milestone = milestone._id;
    apply.logs.push({
      user: req.user._id,
      timestamp: new Date(),
      action: previousTitle
        ? `Milestone moved from "${previousTitle}" to "${milestone.title}". "${previousTitle}" stays reached.`
        : `Milestone set to "${milestone.title}"`,
      remarks: '',
    });
    await apply.save();

    return res.json({
      success: true,
      message: 'Milestone updated',
      data: { _id: apply._id, _milestone: savedMilestone, milestoneHistory: hrMilestoneHistoryPayload(apply.milestoneHistory) },
    });
  } catch (error) {
    console.error('[HR Lead Milestone Change] Error:', error);
    return res.status(500).json({ success: false, message: error.message || 'Internal Server Error' });
  }
});

router.put('/leads/:id/milestone-dropout', isCollege, async (req, res) => {
  try {
    const requestedMilestoneId = req.body.milestoneId;
    const collegeId = req.user?.college?._id;
    if (!collegeId) {
      return res.status(400).json({ success: false, message: 'College not found for this user' });
    }
    if (!mongoose.Types.ObjectId.isValid(req.params.id) || !mongoose.Types.ObjectId.isValid(String(requestedMilestoneId || ''))) {
      return res.status(400).json({ success: false, message: 'Invalid lead or milestone' });
    }

    const loaded = await loadAppliedLead(req.params.id, collegeId);
    if (!loaded) {
      return res.status(404).json({ success: false, message: 'Lead not found' });
    }
    if (hrLeadStatusTitle(loaded) !== 'won') {
      return res.status(400).json({ success: false, message: 'Milestone dropout can be set when the lead status is Won' });
    }

    const apply = loaded.apply;
    if (!Array.isArray(apply.milestoneHistory)) apply.milestoneHistory = [];
    if (!Array.isArray(apply.logs)) apply.logs = [];
    const currentMilestoneId = apply._milestone?._id || apply._milestone;
    if (currentMilestoneId && !apply.milestoneHistory.some((item) => String(item.milestone) === String(currentMilestoneId))) {
      apply.milestoneHistory.push({
        milestone: currentMilestoneId,
        title: apply._milestone?.title || '',
        reachedAt: apply.updatedAt || new Date(),
        reachedBy: req.user._id,
        droppedOut: false,
      });
    }

    const milestone = await B2cMilestone.findOne({ _id: requestedMilestoneId, college: collegeId }).select('title description').lean();
    if (!milestone) {
      return res.status(404).json({ success: false, message: 'Milestone not found' });
    }
    const projectId = hrLeadProjectId(loaded);
    if (!projectId) {
      return res.status(400).json({ success: false, message: "This lead's job has no project, so it has no milestones" });
    }
    const assigned = await B2cMilestoneAssignment.findOne({
      college: collegeId,
      milestone: milestone._id,
      project: projectId,
    }).select('_id').lean();
    if (!assigned) {
      return res.status(400).json({ success: false, message: "This milestone is not aligned to the lead's project" });
    }

    const row = apply.milestoneHistory.find((item) => String(item.milestone) === String(milestone._id));
    if (!row) {
      return res.status(400).json({ success: false, message: 'Save this milestone on the lead before marking dropout' });
    }
    const milestoneTitle = row.title || milestone.title || '';
    if (row.droppedOut) {
      return res.status(400).json({
        success: false,
        message: `This lead already dropped out from "${milestoneTitle}"`,
      });
    }

    row.droppedOut = true;
    row.droppedAt = new Date();
    row.droppedBy = req.user._id;
    apply.logs.push({
      user: req.user._id,
      timestamp: new Date(),
      action: `Dropped out from milestone "${milestoneTitle}". The next milestone cannot be updated.`,
      remarks: '',
    });
    await apply.save();

    const savedMilestone = apply._milestone
      ? {
        _id: currentMilestoneId,
        title: apply._milestone.title || '',
        description: apply._milestone.description || '',
      }
      : null;

    return res.json({
      success: true,
      message: `Dropped out from "${milestoneTitle}"`,
      data: {
        _id: apply._id,
        _milestone: savedMilestone,
        milestoneHistory: hrMilestoneHistoryPayload(apply.milestoneHistory),
      },
    });
  } catch (error) {
    console.error('[HR Lead Milestone Dropout] Error:', error);
    return res.status(500).json({ success: false, message: error.message || 'Internal Server Error' });
  }
});

module.exports = router;
