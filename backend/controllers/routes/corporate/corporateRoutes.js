const express = require("express");
const moment = require("moment");
const { permittedCrossDomainPolicies } = require("helmet");
const Razorpay = require('razorpay');
const { ykError, baseUrl } = require("../../../config");
const fs = require('fs')
const ObjectId = require("mongodb").ObjectId;
const mongoose = require('mongoose');
const { candidateCashbackEventName, cashbackRequestStatus, cashbackEventType } = require('../../db/constant')
const { CompanyValidators } = require('../../../helpers/validators')
const {
  User,
  Skill,
  Company,
  Candidate,
  CandidateProfile,
  Qualification,
  State,
  City,
  Industry,
  SubIndustry,
  Vacancy,
  Vouchers,
  VoucherUses,
  JobCategory,
  SubQualification,
  HiringStatus,
  coinsOffers,
  PaymentDetails,
  CoinsAlgo,
  Consumption,
  CashBackLogic,
  CandidateCashBack,
  AppliedJobs,
  Notification
} = require("../../models");
const { candidateHiringStatusCashBack, checkCandidateCashBack } = require('../services/cashback')
const candidateServices = require('../services/candidate')
const users = require("../../models/users");
const multer = require('multer');
const templates = require("../../models/templates")
const CompanyStatus = require("../../models/companyStatus")
const CompanyMilestone = require("../../models/companyMilestone")

const leadMilestonePerformance = (plain, statusDoc) => {
  const milestoneDoc = plain.leadMilestone && plain.leadMilestone.title ? plain.leadMilestone : null;
  if (milestoneDoc) {
    const sub = plain.leadSubmilestone
      ? (milestoneDoc.submilestones || []).find((item) => String(item._id) === String(plain.leadSubmilestone))
      : null;
    return {
      milestoneId: String(milestoneDoc._id),
      milestone: milestoneDoc.title,
      subMilestoneId: sub ? String(sub._id) : '',
      subMilestone: sub ? sub.title : '',
    };
  }
  const linked = statusDoc && statusDoc.milestone && statusDoc.milestone.title ? statusDoc.milestone : null;
  return {
    milestoneId: linked && linked._id ? String(linked._id) : '',
    milestone: linked ? linked.title : '',
    subMilestoneId: '',
    subMilestone: '',
  };
};
const {
  bucketName,
  msg91ShortlistedTemplate,
  msg91Rejected,
  msg91Hired,
  msg91InterviewScheduled,
  msg91OnHoldTemplate,
  env
} = require("../../../config");

const s3 = require("../../../helpers/objectStorage");
const { crypto, randomBytes } = require("crypto");
const { promisify } = require("util");

const router = express.Router();
const uuid = require("uuid/v1");
const puppeteer = require("puppeteer");
const path = require("path");
const { authenti, isCompany, getDistanceFromLatLonInKm, sendSms, isCandidate, companyUserMatch, findCompanyByUserId } = require("../../../helpers");
const { leadScopeFor, backfillCompanyLeadOwners } = require("../../../helpers/companyLeadScope");
const candidate = require("../../models/candidateProfile");
const { urlencoded } = require("body-parser");
const skills = require("../../models/skills");
const { validateHeaderValue } = require("http");
const { sendNotification } = require('../services/notification');

class InvalidParameterError extends Error {
  constructor(message) {
    super(message);
    this.name = 'InvalidParameterError';
  }
}
const allowedVideoExtensions = ['mp4', 'mkv', 'mov', 'avi', 'wmv'];
const allowedImageExtensions = ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp'];

const destination = path.resolve(__dirname, '..', '..', '..', 'public', 'temp');
if (!fs.existsSync(destination)) fs.mkdirSync(destination);

const storage = multer.diskStorage({
  destination,
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    const basename = path.basename(file.originalname, ext);
    cb(null, `${basename}-${Date.now()}${ext}`);
  },
});

const upload = multer({ storage }).single('file');

/** One card per student; each job stays selectable for status/follow-up (like B2C cross-sale tabs). */
const buildJobApplicationTab = (application, companyFallbackName = '') => {
  const plain = application && application.toObject ? application.toObject() : application;
  const job = plain?._job || {};
  const jobTitle = String(job.title || '').trim();
  const displayCompanyName = String(job.displayCompanyName || companyFallbackName || '').trim();
  const label = jobTitle || displayCompanyName || 'Job unavailable';
  const performance = plain.performance || {
    statusId: '',
    status: 'Not set',
    aiStatus: 'N/A',
    subStatusId: '',
    subStatus: 'N/A',
    milestoneId: '',
    milestone: '',
    subMilestoneId: '',
    subMilestone: '',
  };
  return {
    id: plain?._id ? String(plain._id) : '',
    jobId: job._id ? String(job._id) : '',
    jobTitle: jobTitle || 'Job unavailable',
    displayCompanyName,
    label,
    tooltip: [displayCompanyName, jobTitle].filter(Boolean).join(' · ') || label,
    performance,
    companyFollowups: Array.isArray(plain.companyFollowups) ? plain.companyFollowups : [],
  };
};

const companyFollowupMatch = (type, bucket, now = new Date()) => {
  const typeValue = type === 'visit' ? 'Visit' : 'Call';
  if (bucket === 'done') {
    return { companyFollowups: { $elemMatch: { type: typeValue, status: 'done' } } };
  }
  if (bucket === 'planned') {
    return { companyFollowups: { $elemMatch: { type: typeValue, status: 'planned', followupDate: { $gte: now } } } };
  }
  return {
    $or: [
      { companyFollowups: { $elemMatch: { type: typeValue, status: 'missed' } } },
      { companyFollowups: { $elemMatch: { type: typeValue, status: 'planned', followupDate: { $lt: now } } } },
    ],
  };
};

const groupApplicationsByCandidate = (applications = [], { companyFallbackName = '' } = {}) => {
  const byCandidate = new Map();
  for (const application of applications) {
    const plain = application && application.toObject ? application.toObject() : application;
    if (!plain) continue;
    const candidateId = plain._candidate && (plain._candidate._id || plain._candidate);
    if (!candidateId) continue;
    const key = String(candidateId);
    const jobApp = buildJobApplicationTab(plain, companyFallbackName);
    if (!byCandidate.has(key)) {
      byCandidate.set(key, {
        ...plain,
        jobApplications: jobApp.id ? [jobApp] : [],
        applicationIds: plain._id ? [plain._id] : [],
      });
      continue;
    }
    const existing = byCandidate.get(key);
    if (jobApp.id && !existing.jobApplications.some((item) => item.id === jobApp.id)) {
      existing.jobApplications.push(jobApp);
    }
    if (plain._id) existing.applicationIds.push(plain._id);
  }
  return Array.from(byCandidate.values()).map((item) => {
    const primary = (item.jobApplications && item.jobApplications[0]) || null;
    return {
      ...item,
      companyName: primary
        ? (primary.displayCompanyName || primary.jobTitle)
        : (companyFallbackName || 'Job unavailable'),
      jobLabels: (item.jobApplications || []).map((job) => job.label),
      companyFollowups: primary ? primary.companyFollowups : (item.companyFollowups || []),
      performance: primary ? primary.performance : item.performance,
      _id: primary ? primary.id : item._id,
    };
  });
};

const withExistingCandidateStages = [
  {
    $lookup: {
      from: 'candidateprofiles',
      localField: '_candidate',
      foreignField: '_id',
      as: '_candidateProfile',
    },
  },
  {
    $lookup: {
      from: 'candidates',
      localField: '_candidate',
      foreignField: '_id',
      as: '_candidateUser',
    },
  },
  {
    $match: {
      $or: [
        { '_candidateProfile.0': { $exists: true } },
        { '_candidateUser.0': { $exists: true } },
      ],
    },
  },
];

const apiKey = process.env.MIPIE_RAZORPAY_KEY
const razorSecretKey = process.env.MIPIE_RAZORPAY_SECRET

router.route('/')
  .get(async (req, res) => {
    let user = req.session.user
    if (user && user.role === 1) {
      return res.redirect(`${process.env.MIPIE_BACKEND_URL}/company/dashboard`);
    }
    return res.redirect(`${process.env.MIPIE_BACKEND_URL}/company/login`);
  })

router.route("/dashboard").get(isCompany, async (req, res) => {
  try {
    const company = await Company.findOne({ ...companyUserMatch(req.session.user._id),
    }).select('_id availableCredit unmasked name creditLeft companyExecutives');

    const vacancyCount = await Vacancy.find({
      _company: company._id,
      status: true,
    }).countDocuments();

    let ongoingCandidates = await HiringStatus.find({
      company: company._id,
      status: { $nin: ['shortlisted', 'Shortlisted', 'rejected'] },
      isDeleted: false
    }).populate({
      path: 'candidate',
      select: 'name highestQualification isExperienced totalExperience '
    }).limit(5);

    let shortlistedCandidates = await HiringStatus.find({
      company: company._id,
      isDeleted: false
    }).countDocuments();

    let jobs = await Vacancy.find({ _company: company._id, status: true })
      .select('_id title displayCompanyName')
      .sort({ createdAt: -1 })
      .lean();
    jobs = jobs.map((job) => ({
      ...job,
      label: `${job.title || 'Job requirement'}${job.displayCompanyName || company.name ? ` (${job.displayCompanyName || company.name})` : ''}`,
    }));
    await backfillCompanyLeadOwners(company._id);
    const leadBase = { _company: company._id, isDeleted: false, ...(await leadScopeFor(req)) };
    const applicationCount = await AppliedJobs.countDocuments(leadBase);

    const allowedExperience = ['0', '1', '3', '5'];
    const allowedDates = ['today', 'yesterday', 'prev3days', 'thisMonth', 'custom'];
    const parseDay = (value) => (/^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) ? String(value) : '');
    const istRange = (from, to) => {
      if (!from && !to) return null;
      let start = from ? moment(from, 'YYYY-MM-DD', true).utcOffset('+05:30', true).startOf('day') : null;
      let end = to ? moment(to, 'YYYY-MM-DD', true).utcOffset('+05:30', true).endOf('day') : null;
      if (start && !start.isValid()) start = null;
      if (end && !end.isValid()) end = null;
      if (start && end && start.isAfter(end)) {
        const swapStart = end.clone().startOf('day');
        end = start.clone().endOf('day');
        start = swapStart;
      }
      const range = {};
      if (start) range.$gte = start.toDate();
      if (end) range.$lte = end.toDate();
      return Object.keys(range).length ? range : null;
    };
    const mergeDateRange = (left, right) => {
      if (!left) return right;
      if (!right) return left;
      const start = Math.max(left.$gte ? left.$gte.getTime() : 0, right.$gte ? right.$gte.getTime() : 0);
      const end = Math.min(left.$lte ? left.$lte.getTime() : 8640000000000000, right.$lte ? right.$lte.getTime() : 8640000000000000);
      return { $gte: new Date(start), $lte: new Date(end) };
    };
    const filters = {
      qualification: mongoose.Types.ObjectId.isValid(req.query.qualification) ? String(req.query.qualification) : '',
      experience: allowedExperience.includes(String(req.query.experience || '')) ? String(req.query.experience) : '',
      job: mongoose.Types.ObjectId.isValid(req.query.job) ? String(req.query.job) : '',
      sector: mongoose.Types.ObjectId.isValid(req.query.sector) ? String(req.query.sector) : '',
      date: allowedDates.includes(String(req.query.date || '')) ? String(req.query.date) : '',
      from: parseDay(req.query.from),
      to: parseDay(req.query.to),
      createdFrom: parseDay(req.query.createdFrom),
      createdTo: parseDay(req.query.createdTo),
      modifiedFrom: parseDay(req.query.modifiedFrom),
      modifiedTo: parseDay(req.query.modifiedTo),
      nextFrom: parseDay(req.query.nextFrom),
      nextTo: parseDay(req.query.nextTo),
      status: mongoose.Types.ObjectId.isValid(req.query.status) ? String(req.query.status) : '',
      substatus: mongoose.Types.ObjectId.isValid(req.query.substatus) ? String(req.query.substatus) : '',
      milestone: mongoose.Types.ObjectId.isValid(req.query.milestone) ? String(req.query.milestone) : '',
      followupType: ['call', 'visit'].includes(String(req.query.followupType || '').toLowerCase()) ? String(req.query.followupType).toLowerCase() : '',
      followupBucket: ['done', 'planned', 'missed'].includes(String(req.query.followupBucket || '').toLowerCase()) ? String(req.query.followupBucket).toLowerCase() : '',
      search: String(req.query.search || '').trim().slice(0, 80),
    };
    if (!filters.followupType || !filters.followupBucket) {
      filters.followupType = '';
      filters.followupBucket = '';
    }

    const applicationQuery = { ...leadBase };
    // Aggregate $match does not cast strings → ObjectIds (unlike Model.find).
    if (filters.job) applicationQuery._job = new mongoose.Types.ObjectId(filters.job);
    if (filters.sector) {
      const sectorJobIds = await Vacancy.find({
        _company: company._id,
        _industry: filters.sector,
      }).distinct('_id');
      if (filters.job) {
        const jobMatchesSector = sectorJobIds.some((id) => String(id) === filters.job);
        applicationQuery._job = jobMatchesSector
          ? new mongoose.Types.ObjectId(filters.job)
          : { $in: [] };
      } else {
        applicationQuery._job = { $in: sectorJobIds };
      }
    }

    const nowIst = moment().utcOffset('+05:30');
    let appliedFrom = null;
    let appliedTo = null;
    if (filters.date === 'today') {
      appliedFrom = nowIst.clone().startOf('day');
      appliedTo = nowIst.clone().endOf('day');
    } else if (filters.date === 'yesterday') {
      appliedFrom = nowIst.clone().subtract(1, 'day').startOf('day');
      appliedTo = nowIst.clone().subtract(1, 'day').endOf('day');
    } else if (filters.date === 'prev3days') {
      appliedFrom = nowIst.clone().subtract(2, 'day').startOf('day');
      appliedTo = nowIst.clone().endOf('day');
    } else if (filters.date === 'thisMonth') {
      appliedFrom = nowIst.clone().startOf('month');
      appliedTo = nowIst.clone().endOf('day');
    } else if (filters.date === 'custom' && filters.from && filters.to) {
      appliedFrom = moment(filters.from, 'YYYY-MM-DD', true).utcOffset('+05:30', true).startOf('day');
      appliedTo = moment(filters.to, 'YYYY-MM-DD', true).utcOffset('+05:30', true).endOf('day');
      if (appliedFrom.isValid() && appliedTo.isValid() && appliedFrom.isAfter(appliedTo)) {
        const swap = appliedFrom.clone();
        appliedFrom = appliedTo.clone().startOf('day');
        appliedTo = swap.clone().endOf('day');
      }
    }
    const presetCreatedRange = (appliedFrom && appliedTo && appliedFrom.isValid() && appliedTo.isValid())
      ? { $gte: appliedFrom.toDate(), $lte: appliedTo.toDate() }
      : null;
    const createdRange = mergeDateRange(presetCreatedRange, istRange(filters.createdFrom, filters.createdTo));
    if (createdRange) applicationQuery.createdAt = createdRange;
    const modifiedRange = istRange(filters.modifiedFrom, filters.modifiedTo);
    if (modifiedRange) applicationQuery.updatedAt = modifiedRange;
    const nextActionRange = istRange(filters.nextFrom, filters.nextTo);
    if (nextActionRange) {
      applicationQuery.companyFollowups = {
        $elemMatch: {
          status: 'planned',
          followupDate: nextActionRange,
        },
      };
    }

    if (filters.qualification || filters.experience) {
      const candidateQuery = {};
      if (filters.qualification) candidateQuery.highestQualification = filters.qualification;
      if (filters.experience === '0') {
        candidateQuery.$or = [{ isExperienced: false }, { totalExperience: { $gte: 0 } }];
      } else if (filters.experience) {
        candidateQuery.totalExperience = { $gte: Number(filters.experience) };
      }
      const appliedCandidateIds = await AppliedJobs.distinct('_candidate', leadBase);
      candidateQuery._id = { $in: appliedCandidateIds };
      const [matchingProfiles, matchingCandidates] = await Promise.all([
        CandidateProfile.find(candidateQuery).select('_id'),
        Candidate.find(candidateQuery).select('_id'),
      ]);
      const matchingIds = [...new Set(
        [...matchingProfiles, ...matchingCandidates].map((candidate) => String(candidate._id))
      )].map((id) => new mongoose.Types.ObjectId(id));
      applicationQuery._candidate = { $in: matchingIds };
    }
    if (filters.search) {
      const escapedSearch = filters.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const searchRx = new RegExp(escapedSearch, 'i');
      const appliedIds = applicationQuery._candidate && applicationQuery._candidate.$in
        ? applicationQuery._candidate.$in
        : await AppliedJobs.distinct('_candidate', leadBase);
      const personMatch = {
        _id: { $in: appliedIds },
        $or: [
          { name: searchRx },
          { email: searchRx },
          { $expr: { $regexMatch: { input: { $toString: { $ifNull: ['$mobile', ''] } }, regex: escapedSearch } } },
          { $expr: { $regexMatch: { input: { $toString: { $ifNull: ['$whatsapp', ''] } }, regex: escapedSearch } } },
        ],
      };
      const jobMatch = { _company: company._id, title: searchRx };
      if (applicationQuery._job && applicationQuery._job.$in) jobMatch._id = { $in: applicationQuery._job.$in };
      else if (applicationQuery._job) jobMatch._id = applicationQuery._job;
      const [matchingProfiles, matchingCandidates, matchingJobs] = await Promise.all([
        CandidateProfile.find(personMatch).select('_id'),
        Candidate.find(personMatch).select('_id'),
        Vacancy.find(jobMatch).select('_id'),
      ]);
      const searchCandidateIds = [...new Set(
        [...matchingProfiles, ...matchingCandidates].map((candidate) => String(candidate._id))
      )].map((id) => new mongoose.Types.ObjectId(id));
      const searchJobIds = matchingJobs.map((job) => job._id);
      const searchOr = [];
      if (searchCandidateIds.length) searchOr.push({ _candidate: { $in: searchCandidateIds } });
      if (searchJobIds.length) {
        const jobSearch = { _job: { $in: searchJobIds } };
        if (applicationQuery._candidate) jobSearch._candidate = applicationQuery._candidate;
        searchOr.push(jobSearch);
      }
      if (searchOr.length) {
        applicationQuery.$and = [...(applicationQuery.$and || []), { $or: searchOr }];
      } else {
        applicationQuery._id = { $in: [] };
      }
    }

    const companyStatusDocs = await CompanyStatus.find(CompanyStatus.visibleToCompany(company._id))
      .sort({ index: 1, createdAt: 1 })
      .select('title company substatuses')
      .lean();
    const performanceStatuses = CompanyStatus.collapseByTitle(companyStatusDocs);
    const selectedStatus = performanceStatuses.find((status) => (status.matchIds || []).some((id) => String(id) === filters.status));
    filters.status = selectedStatus ? String(selectedStatus._id) : '';

    const milestoneRows = CompanyMilestone.collapseByTitle(await CompanyMilestone.find(CompanyMilestone.visibleToCompany(company._id))
      .sort({ index: 1, createdAt: 1 })
      .select('title company')
      .lean());
    const selectedMilestone = milestoneRows.find((milestone) => (milestone.matchIds || []).some((id) => String(id) === filters.milestone));
    filters.milestone = selectedMilestone ? String(selectedMilestone._id) : '';

    if (filters.substatus) {
      const selectedSubTitle = companyStatusDocs
        .flatMap((status) => status.substatuses || [])
        .find((item) => String(item._id) === filters.substatus);
      const subTitle = String(selectedSubTitle?.title || '').trim().toLowerCase();
      const allowedStatusIds = selectedStatus
        ? new Set((selectedStatus.matchIds || [selectedStatus._id]).map((id) => String(id)))
        : null;
      const substatusIds = [];
      companyStatusDocs.forEach((status) => {
        if (allowedStatusIds && !allowedStatusIds.has(String(status._id))) return;
        (status.substatuses || []).forEach((item) => {
          const sameTitle = subTitle && String(item.title || '').trim().toLowerCase() === subTitle;
          const sameId = String(item._id) === filters.substatus;
          if (sameTitle || sameId) substatusIds.push(item._id);
        });
      });
      if (substatusIds.length) {
        applicationQuery.leadSubstatus = { $in: substatusIds };
      } else {
        filters.substatus = '';
      }
    }

    const cloneAppQuery = (query) => ({
      ...query,
      ...(query.$and ? { $and: [...query.$and] } : {}),
    });
    const appendAnd = (query, clause) => {
      if (!clause) return query;
      query.$and = [...(query.$and || []), clause];
      return query;
    };
    const statusClause = selectedStatus
      ? { leadStatus: { $in: (selectedStatus.matchIds || [selectedStatus._id]).map((id) => new mongoose.Types.ObjectId(String(id))) } }
      : null;
    let milestoneClause = null;
    if (selectedMilestone) {
      const milestoneIds = (selectedMilestone.matchIds || [selectedMilestone._id]).map((id) => new mongoose.Types.ObjectId(String(id)));
      const linkedStatusIds = (await CompanyStatus.find({ milestone: { $in: milestoneIds } }).select('_id').lean()).map((status) => status._id);
      milestoneClause = {
        $or: [
          { leadMilestone: { $in: milestoneIds } },
          { leadMilestone: null, leadStatus: { $in: linkedStatusIds } },
        ],
      };
    }
    const followupNow = new Date();
    const followupClause = (filters.followupType && filters.followupBucket)
      ? companyFollowupMatch(filters.followupType, filters.followupBucket, followupNow)
      : null;

    const performanceQuery = cloneAppQuery(applicationQuery);
    appendAnd(performanceQuery, milestoneClause);
    appendAnd(performanceQuery, followupClause);
    const performanceCounts = await AppliedJobs.aggregate([
      { $match: performanceQuery },
      ...withExistingCandidateStages,
      { $group: { _id: '$leadStatus', count: { $sum: 1 } } },
    ]);
    const performanceCountByStatus = new Map(performanceCounts.map((row) => [String(row._id), row.count]));
    const performanceChips = performanceStatuses.map((status) => ({
      _id: String(status._id),
      title: status.title,
      count: (status.matchIds || [status._id]).reduce((sum, id) => sum + (performanceCountByStatus.get(String(id)) || 0), 0),
    }));
    const performanceTotal = performanceCounts.reduce((sum, row) => sum + row.count, 0);

    const milestoneQuery = cloneAppQuery(applicationQuery);
    if (statusClause) milestoneQuery.leadStatus = statusClause.leadStatus;
    appendAnd(milestoneQuery, followupClause);
    const milestoneCounts = await AppliedJobs.aggregate([
      { $match: milestoneQuery },
      ...withExistingCandidateStages,
      {
        $lookup: {
          from: 'companystatuses',
          localField: 'leadStatus',
          foreignField: '_id',
          as: 'statusDoc',
        },
      },
      {
        $addFields: {
          effectiveMilestone: {
            $ifNull: ['$leadMilestone', { $arrayElemAt: ['$statusDoc.milestone', 0] }],
          },
        },
      },
      { $group: { _id: '$effectiveMilestone', count: { $sum: 1 } } },
    ]);
    const milestoneCountById = new Map(milestoneCounts.map((row) => [String(row._id), row.count]));
    const milestoneChips = milestoneRows.map((milestone) => ({
      _id: String(milestone._id),
      title: milestone.title,
      count: (milestone.matchIds || [milestone._id]).reduce((sum, id) => sum + (milestoneCountById.get(String(id)) || 0), 0),
    }));
    const milestoneTotal = milestoneCounts.reduce((sum, row) => sum + row.count, 0);

    const followupQuery = cloneAppQuery(applicationQuery);
    if (statusClause) followupQuery.leadStatus = statusClause.leadStatus;
    appendAnd(followupQuery, milestoneClause);
    const followupCountRows = await AppliedJobs.aggregate([
      { $match: followupQuery },
      ...withExistingCandidateStages,
      { $unwind: '$companyFollowups' },
      {
        $addFields: {
          followupKind: {
            $cond: [
              { $eq: [{ $toLower: { $ifNull: ['$companyFollowups.type', 'Call'] } }, 'visit'] },
              'visit',
              'call',
            ],
          },
          followupBucket: {
            $cond: [
              {
                $and: [
                  { $eq: ['$companyFollowups.status', 'planned'] },
                  { $lt: ['$companyFollowups.followupDate', followupNow] },
                ],
              },
              'missed',
              { $toLower: { $ifNull: ['$companyFollowups.status', ''] } },
            ],
          },
        },
      },
      { $group: { _id: { type: '$followupKind', bucket: '$followupBucket' }, count: { $sum: 1 } } },
    ]);
    const followupDashCounts = {
      call: { done: 0, planned: 0, missed: 0 },
      visit: { done: 0, planned: 0, missed: 0 },
    };
    followupCountRows.forEach((row) => {
      const type = row?._id?.type === 'visit' ? 'visit' : 'call';
      const bucket = String(row?._id?.bucket || '');
      if (followupDashCounts[type][bucket] != null) followupDashCounts[type][bucket] += Number(row.count) || 0;
    });

    if (statusClause) applicationQuery.leadStatus = statusClause.leadStatus;
    appendAnd(applicationQuery, milestoneClause);
    appendAnd(applicationQuery, followupClause);

    let populate = [
      {
        path: '_job',
        select: 'title displayCompanyName'
      },
      {
        path: '_candidate',
        model: 'CandidateProfile',
        select: 'name mobile email whatsapp sex totalExperience isExperienced highestQualification',
        populate: {
          path: 'highestQualification',
          select: 'name',
          model: 'Qualification'
        }
      },
      {
        path: 'leadStatus',
        select: 'title milestone substatuses',
        model: 'CompanyStatus',
        populate: { path: 'milestone', select: 'title', model: 'CompanyMilestone' },
      },
      {
        path: 'leadMilestone',
        select: 'title submilestones',
        model: 'CompanyMilestone',
      },
      {
        path: 'leadOwner',
        select: 'name',
      }
    ];


    const perPage = 20;
    const requestedPage = Math.max(1, parseInt(req.query.page, 10) || 1);
    const uniqueCandidates = await AppliedJobs.aggregate([
      { $match: applicationQuery },
      ...withExistingCandidateStages,
      { $sort: { createdAt: -1 } },
      {
        $group: {
          _id: '$_candidate',
          latestAt: { $first: '$createdAt' },
          applicationIds: { $push: '$_id' },
        },
      },
      { $sort: { latestAt: -1 } },
    ]);
    const candidatesTotal = uniqueCandidates.length;
    const filteredApplicationTotal = uniqueCandidates.reduce(
      (sum, row) => sum + ((row.applicationIds || []).length),
      0
    );
    const totalPages = Math.max(1, Math.ceil(candidatesTotal / perPage));
    const page = Math.min(requestedPage, totalPages);
    const pageSlice = uniqueCandidates.slice(perPage * (page - 1), perPage * page);
    const pageApplicationIds = pageSlice.flatMap((row) => row.applicationIds || []);

    let appliedCandidates = pageApplicationIds.length
      ? await AppliedJobs.find({ _id: { $in: pageApplicationIds } }).sort({ createdAt: -1 })
      : [];
    const applicationCandidateId = new Map(
      appliedCandidates.map((row) => [String(row._id), row._candidate])
    );
    if (appliedCandidates.length) {
      appliedCandidates = await AppliedJobs.populate(appliedCandidates, populate);
    }

    const missingCandidateIds = [...new Set(
      appliedCandidates
        .filter((application) => !(application._candidate && application._candidate.name != null))
        .map((application) => applicationCandidateId.get(String(application._id)))
        .filter((id) => id && mongoose.Types.ObjectId.isValid(id))
        .map((id) => String(id))
    )].map((id) => new mongoose.Types.ObjectId(id));

    if (missingCandidateIds.length) {
      const fallbackCandidates = await Candidate.find({ _id: { $in: missingCandidateIds } })
        .select('name mobile email whatsapp sex totalExperience isExperienced highestQualification')
        .populate({ path: 'highestQualification', select: 'name', model: 'Qualification' });
      const fallbackById = new Map(fallbackCandidates.map((row) => [String(row._id), row]));
      appliedCandidates = appliedCandidates.map((application) => {
        if (application._candidate && application._candidate.name != null) return application;
        const rawId = applicationCandidateId.get(String(application._id));
        const fallback = rawId ? fallbackById.get(String(rawId)) : null;
        if (fallback) application._candidate = fallback;
        return application;
      });
    }
    appliedCandidates = appliedCandidates.filter(
      (application) => application._candidate && application._candidate.name != null
    );

    const candidateIds = appliedCandidates
      .map((application) => application._candidate && application._candidate._id)
      .filter(Boolean);
    const hiringRows = candidateIds.length
      ? await HiringStatus.find({
        company: company._id,
        candidate: { $in: candidateIds },
        isDeleted: false,
      }).select('candidate status job comment eventDate concernedPerson')
      : [];
    const hiringByCandidate = new Map(hiringRows.map((row) => [String(row.candidate), row]));
    const unmaskedIds = new Set((company.unmasked || []).map((id) => String(id)));
    appliedCandidates = appliedCandidates.map((application) => {
      const candidateId = application._candidate && application._candidate._id
        ? String(application._candidate._id)
        : '';
      const hiringStatus = candidateId ? hiringByCandidate.get(candidateId) : null;
      const plain = application.toObject ? application.toObject() : application;
      const statusDoc = plain.leadStatus && plain.leadStatus.title ? plain.leadStatus : null;
      const subStatus = statusDoc && plain.leadSubstatus
        ? (statusDoc.substatuses || []).find((item) => String(item._id) === String(plain.leadSubstatus))
        : null;
      return {
        ...plain,
        leadOwnerName: plain.leadOwner && plain.leadOwner.name ? plain.leadOwner.name : '',
        hiringStatus: hiringStatus || null,
        hiringDate: hiringStatus && hiringStatus.eventDate ? moment(hiringStatus.eventDate).utcOffset('+05:30').format('YYYY-MM-DD') : '',
        masked: !(hiringStatus || (candidateId && unmaskedIds.has(candidateId))),
        performance: {
          statusId: statusDoc ? String(statusDoc._id) : '',
          status: statusDoc ? statusDoc.title : 'Not set',
          aiStatus: 'N/A',
          subStatusId: subStatus ? String(subStatus._id) : '',
          subStatus: subStatus ? subStatus.title : 'N/A',
          ...leadMilestonePerformance(plain, statusDoc),
        },
      };
    });
    appliedCandidates = groupApplicationsByCandidate(appliedCandidates, {
      companyFallbackName: company.name,
    });

    let qualifications = await Qualification.find({ status: true }).select('_id name').sort({ level: 1, name: 1 });
    const sectorIds = await Vacancy.distinct('_industry', { _company: company._id, _industry: { $ne: null } });
    const sectors = await Industry.find({ _id: { $in: sectorIds }, deleteStatus: { $ne: true } }).select('_id name').sort({ name: 1 }).lean();
    const filterStatuses = performanceStatuses.map((status) => ({
      _id: String(status._id),
      title: status.title,
      substatuses: (status.substatuses || []).map((item) => ({
        _id: String(item._id),
        title: item.title,
      })),
    }));
    const menu = "dashboard";
    res.render(`${req.vPath}/app/corporate/dashboard`, {
      company,
      menu,
      vacancyCount,
      jobs,
      applicationCount,
      ongoingCandidates,
      shortlistedCandidates,
      appliedCandidates,
      qualifications,
      sectors,
      filterStatuses,
      filters,
      performanceChips,
      performanceTotal,
      filteredApplicationTotal,
      milestoneChips,
      milestoneTotal,
      followupDashCounts,
      page,
      perPage,
      totalPages,
      candidatesTotal,
    });
  } catch (error) {
    console.log(error);
    res.status(500).send('Internal Server Error');
  }
});


router
  .route("/myProfile")
  .get(isCompany, async (req, res) => {
    const menu = "myProfile";
    let user = await users.findOne({
      mobile: req.session.user.mobile,
      role: "1",
    });
    const company = await Company.findOne({ ...companyUserMatch(user._id) });
    const state = await State.find({
      countryId: "101",
      status: { $ne: false },
    });
    let hasState = false;
    let st = {};
    if (company.stateId && company.stateId.length > 3) {
      hasState = true;
      st = await State.findOne({ _id: company.stateId });
    } else {
      hasState = false;
    }

    const city = hasState
      ? await City.find({ stateId: st.stateId, status: { $ne: false } })
      : [];
    const industry = await Industry.find({ status: true });
    const subIndustry = await SubIndustry.find({ status: true });
    res.render(`${req.vPath}/app/corporate/myProfile`, {
      menu,
      user,
      state,
      company,
      industry,
      subIndustry,
      city,
    });
  })
  .post(isCompany, async (req, res) => {
    // const { email, mobile } = req.body.personalInfo;
    const company = await Company.findOne({ ...companyUserMatch(req.session.user._id),
    });
    if (company.isProfileCompleted == false) {
      let notificationData = {
        title: 'Profile Completion',
        message: `Congratulations! Your profile is complete.`,
        _company: company._id,
        source: 'System'
      }
      await sendNotification(notificationData)
    }
    if (!company) throw req.ykError("Company doesn't exist!");
    const userUpdatedFields = {};
    if (req.body.concernedPerson) {
      Object.keys(req.body.concernedPerson).forEach((key) => {
        if (req.body.concernedPerson[key] !== "") {
          userUpdatedFields[key] = req.body.concernedPerson[key];
        }
      });
    }

    const userUpdate = await User.findOneAndUpdate(
      { mobile: req.session.user.mobile, role: "1" },
      userUpdatedFields
    );

    if (!userUpdate) throw req.ykError("User not updated!");

    const updatedFields = {};
    if (req.body.executiveinfo && req.body.executiveinfo.length > 0) {
      updatedFields["companyExecutives"] = req.body.executiveinfo;
    }

    // let galary = req.body.companyInfo[mediaGallery]

    if (req.body.companyInfo) {
      Object.keys(req.body.companyInfo).forEach((key) => {
        if (req.body.companyInfo[key] !== "") {
          updatedFields[key] = req.body.companyInfo[key];
        }
      });
    }

    if (updatedFields["mediaGallery"]) {
      updatedFields["mediaGallery"] = company.mediaGallery.concat(
        updatedFields["mediaGallery"].split(",")
      );
    }

    const industryValue = await Industry.findOne({
      _id: updatedFields.industry,
    });
    const subIndustryValue = await SubIndustry.findOne({
      _id: updatedFields.subindustry,
    });
    delete updatedFields.industry;
    delete updatedFields.subindustry;

    if (industryValue) {
      updatedFields["_industry"] = industryValue._id;
    }

    if (subIndustryValue) {
      updatedFields["_subIndustry"] = subIndustryValue._id;
    }

    const companyUpdate = await Company.findOneAndUpdate(
      { ...companyUserMatch(req.session.user._id) },
      updatedFields,
      { new: true }
    ).populate({ path: '_concernPerson' });


    if (companyUpdate != null && companyUpdate.name != null && companyUpdate._industry != null &&
      companyUpdate._subIndustry != null && companyUpdate.stateId != null && companyUpdate.cityId != null
      && companyUpdate._concernPerson.name != null && companyUpdate._concernPerson.mobile != null &&
      companyUpdate._concernPerson.email != null && companyUpdate._concernPerson.designation != null &&
      companyUpdate._concernPerson.whatsapp != null) {

      await Company.findOneAndUpdate({ _id: companyUpdate._id }, { $set: { isProfileCompleted: true } })

    }

    if (!companyUpdate) throw req.ykError("Candidate not updated!");
    req.flash("success", "Company updated successfully!");
    res.send({ status: 200, message: "Profile Updated Successfully" });
  });

router.get("/search-candidates", isCompany, async (req, res) => {
  const queryStart = req.originalUrl.indexOf('?');
  const search = queryStart === -1 ? '' : req.originalUrl.slice(queryStart);
  return res.redirect('/company/list-candidates' + search);
});
router.get("/list-candidates", isCompany, async (req, res) => {
  try {
    let data = req.query;
    const menu = "list-candidates";
    const qualification = await Qualification.find({ status: true }).sort({ level: 1, name: 1 })
    const company = await Company.findOne({ ...companyUserMatch(req.session.user._id),
    });
    if (!company) throw req.ykError("Company doesn't exist!");
    let companyLat = Number(company.latitude);
    let companyLong = Number(company.longitude)
    const filterFields = {
      status: true,
      isProfileCompleted: true,
      isDeleted: false,
      visibility: true
    };
    let shortlistedCandidates = [];
    let shortlisted = await HiringStatus.find({ company: company._id, isDeleted: false }).select('_id candidate')
    shortlisted.forEach((i) => {
      shortlistedCandidates.push(new mongoose.Types.ObjectId(i.candidate));
    });
    filterFields._id = { $nin: shortlistedCandidates };

    if (data.stateId) {
      filterFields["locationPreferences"] = { $elemMatch: { state: new mongoose.Types.ObjectId(data.stateId) } }
    }
    if (data.cityId) {
      filterFields["locationPreferences"] = { $elemMatch: { city: new mongoose.Types.ObjectId(data.cityId) } }
    }
    if (data.highestqualification) {
      filterFields["highestQualification"] = data.highestqualification;
    }
    if (data.experience) {
      data.experience == "0"
        ? (filterFields["$or"] = [
          { isExperienced: false },
          { totalExperience: { $gte: Number(data.experience) } },
        ])
        : (filterFields["totalExperience"] = { $gte: Number(data.experience) });
    }
    if (data.subQualification) {
      filterFields["qualifications"] = { $elemMatch: { subQualification: new mongoose.Types.ObjectId(data.subQualification) } }
    }
    if (data.gender) {
      filterFields["sex"] = data.gender;
    }
    if (data.techSkills) {
      filterFields["techSkills"] = { $elemMatch: { id: new mongoose.Types.ObjectId(data.techSkills) } }
    }
    if (data.nonTechSkills) {
      filterFields["nonTechSkills"] = { $elemMatch: { id: new mongoose.Types.ObjectId(data.nonTechSkills) } }
    }
    let sorting = []
    if (data.jdLocation) {
      let loc = data.jdLocation.split(',')
      companyLong = Number(loc[0])
      companyLat = Number(loc[1])
    } else {
      sorting = [
        { $sort: { appliedJobs: -1 } }
      ]
    }
    const perPage = 20;
    const p = parseInt(req.query.page);
    const page = p || 1;
    const count = await Candidate.find({ ...filterFields, location: { $exists: true } }).countDocuments();
    const coordinates = [companyLong, companyLat];
    let candidates;
    try {
      candidates = await Candidate.aggregate(
        candidateServices.companyCandidateList(sorting, perPage, page, filterFields, coordinates, company._id, { useGeo: true })
      );
    } catch (geoError) {
      // Test/local DBs often miss the 2dsphere index — keep Search Candidates usable without crashing the app.
      console.warn('list-candidates geoNear failed, falling back to non-geo list:', geoError.message);
      try {
        await Candidate.collection.createIndex({ location: '2dsphere' });
      } catch (indexError) {
        console.warn('Could not create candidates location 2dsphere index:', indexError.message);
      }
      candidates = await Candidate.aggregate(
        candidateServices.companyCandidateList(sorting, perPage, page, filterFields, coordinates, company._id, { useGeo: false })
      );
    }
    const totalPages = Math.ceil(count / perPage);
    const pageCount = candidates.length
    const state = await State.find({ countryId: "101" });
    let cityByState;
    let city;
    if (data.stateId) {
      cityByState = state.findIndex((x) => x._id == req.query.stateId);
      city = await City.find({
        stateId: state[cityByState].stateId,
        status: { $ne: false },
      });
    }
    let subQualification = await SubQualification.find({ status: true })
    let skills = await Skill.find({ status: true })
    let today = moment().startOf('day').toDate()
    const jobs = await Vacancy.find({ _company: company._id, status: true, validity: { $gte: today } });
    const coinsRequired = await CoinsAlgo.findOne().select("SMS shortlist")
    let vacancies = await Vacancy.find({ _company: company._id, location: { $exists: true }, status: true, validity: { $gte: today } }).select('location title')
    let template = await templates.find({ status: true }).select("name templateId categories message")

    res.render(`${req.vPath}/app/corporate/listCandidates`, {
      cache: false,
      menu,
      candidates,
      state,
      qualification,
      city,
      data,
      totalPages,
      page,
      subQualification,
      skills,
      company,
      jobs,
      count,
      template,
      coinsRequired,
      pageCount,
      jdLocation: vacancies
    });
  } catch (error) {
    console.error('list-candidates error:', error);
    res.status(500).send('Unable to load Search Candidates right now.');
  }
});

router.post("/promote", isCompany, async (req, res) => {
  try {
    let consume = {};
    if (req.body) {
      Object.keys(req.body).forEach((key) => {
        if (req.body[key] !== "") {
          consume[key] = req.body[key];
        }
      })
    }
    const company = await Company.findOne({ ...companyUserMatch(req.session.user._id),
    }).select();
    consume._company = company._id;
    const consumeTemplate = await Consumption.create(consume)
    if (!consumeTemplate) {
      console.log("not created")
    }
    else {
      return res.send({ status: 200, consumeTemplate });
    }
  } catch (e) {
    res.status(500).send({ status: false, msg: e.message });
  }
})
router.get("/candidate/shortlisted", isCompany, async (req, res) => {
  try {
    const menu = "shortlisted-candidates";
    let user = req.companyUser;
    let filterType = req.query.filterType;
    let data = req.query;
    let company = await Company.findOne({ ...companyUserMatch(user) });
    let filter = {
      company: company._id,
      status: { "$regex": `${filterType || ''}`, "$options": "i" },
      isDeleted: false
    }
    const perPage = 20;
    const p = parseInt(req.query.page);
    const page = p || 1;

    let numberCheck = isNaN(data?.name)
    let candidateFilter = {}
    let name = ''

    var format = `/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]+/;`;
    data?.name?.split('').some(char => {
      if (!format.includes(char))
        name += char
    })

    if (name && numberCheck) {
      candidateFilter["$or"] = [
        { "candidate.0.name": { "$regex": name, "$options": "i" } },
      ]
    }
    if (data.name && !numberCheck) {
      candidateFilter["$or"] = [
        { "candidate.0.name": { "$regex": name, "$options": "i" } },
        { "candidate.0.mobile": Number(name) },
        { "candidate.0.whatsapp": Number(name) }
      ]
    }

    let countCandidates = await HiringStatus.aggregate([
      { '$match': filter },
      // Normalize string ObjectIds so lookup still finds the candidate.
      {
        '$addFields': {
          _candidateId: {
            $convert: {
              input: '$candidate',
              to: 'objectId',
              onError: '$candidate',
              onNull: null,
            },
          },
        },
      },
      {
        '$lookup': {
          from: 'candidates',
          localField: '_candidateId',
          foreignField: '_id',
          as: 'candidate'
        }
      },
      // Drop orphan shortlist rows (deleted/missing candidates → "Candidate unavailable").
      { '$match': { 'candidate.0': { $exists: true } } },
      { '$match': candidateFilter },
      {
        '$lookup': {
          from: 'subqualifications',
          localField: 'candidate.0.qualifications.0.subQualification',
          foreignField: '_id',
          as: 'subQual'
        }
      },
      {
        '$lookup': {
          from: 'vacancies',
          localField: 'job',
          foreignField: '_id',
          as: 'jobDocs'
        }
      },
      {
        '$lookup': {
          from: 'vacancies',
          localField: 'candidate.0.appliedJobs',
          foreignField: '_id',
          as: 'appliedJobs'
        }
      },
      {
        '$project': {
          'appliedJobs': {
            '$filter': {
              input: "$appliedJobs",
              as: "item",
              cond: { $eq: ["$$item._company", company._id] }
            }
          },
          'job': { $arrayElemAt: ['$jobDocs', 0] },
          'candidate': 1,
          'status': 1,
          'subQual': 1,
          'createdAt': 1
        }
      },
      {
        '$facet': {
          metadata: [{ '$count': "total" }],
          data: [{ $skip: perPage * page - perPage }, { $limit: perPage }]
        }
      }
    ])

    let count = countCandidates[0].metadata[0]?.total
    if (!count) {
      count = 0
    }
    const totalPages = Math.ceil(count / perPage);

    const qualification = await Qualification.find({ status: true }).select('_id name').sort({ level: 1, name: 1 })
    res.render(`${req.vPath}/app/corporate/shortlistedCandidates`, {
      menu,
      candidates: countCandidates[0].data,
      qualification,
      countCandidates,
      filterType,
      totalPages,
      page,
      data
    });
  } catch (err) {
    console.log("================>err  ", err);
  }
});

router
  .route("/register")
  .get(async (req, res) => {
    res.render(`${req.vPath}/app/corporate/register`);
  })
  .post(async (req, res) => {
    try {
      const { value, error } = await CompanyValidators.register(req.body)
      if (error) {
        console.log('====== register error ', error, value)
        return res.send({ status: "failure", error: "Something went wrong!" });
      }
      const { firstName, lastName, email, phoneNumber, companyName} = value;
      // const { firstName, lastName, email, phoneNumber, companyName, password,
      //   confirmPassword } = value;
      // if (!password || !confirmPassword || password !== confirmPassword) {
      //   return res.send({ status: "failure", error: "Passwords do not match!" });
      // }
      let checkEmail = await users.findOne({
        email: email,
        isDeleted: false,
        role: "1",
      });
      let checkNumber = await users.findOne({
        mobile: phoneNumber,
        isDeleted: false,
        role: "1",
      });
      if (checkNumber || checkEmail) {
        return res.send({
          status: "failure",
          error: "Number and Email already exists!",
        });
      }
      // const hashedPassword = await bcrypt.hash(password, 10);
      const name = firstName + " " + lastName;
      if (!checkEmail && !checkNumber) {
        const user = await User.create({
          name,
          email,
          mobile: phoneNumber,
          role: 1,
          permissions: {
            permission_type: 'Admin',
            custom_permissions: {}
          },
          // password: hashedPassword,
        });
        if (!user) {
          return res.send({
            status: "failure",
            error: "Company user not created!",
          });
        }
        let coins = await CoinsAlgo.findOne()
        let company = await Company.create({
          _concernPerson: user._id,
          companyUsers: [{ _id: user._id, defaultAdmin: true }],
          name: companyName,
          availableCredit: coins?.companyCoins,
          creditLeft: coins?.companyCoins
        });
        if (!company) {
          return res.send({ status: "failure", error: "Company not created!" });
        }
        let notificationData = {
          title: 'Signup',
          message: `Complete your profile.`,
          _company: company._id,
          source: 'System'
        }
        await sendNotification(notificationData)
        return res.send({
          status: "success",
          message: "Company registered successfully",
        });
      }
    } catch (err) {
      req.flash("error", err.message || "Something went wrong!");
      return res.send({ status: "failure", error: "Something went wrong!" });
    }
  });
router.get("/login", async (req, res) => {
  let user = req.session.user
  if (user && user.role == 1) {
    return res.redirect(`${process.env.MIPIE_BACKEND_URL}/company/dashboard`);
  }
  console.log('req.vPath',req.vPath)
  return res.render(`${req.vPath}/app/corporate/login`);
});
router.get("/get-all-candidates", [isCompany], async (req, res) => {
  const candidates = await CandidateRegister.find({});
  const candidateArray = [];
  for (let i = 0; i < candidates.length; i++) {
    if (
      candidates[i].candidate_Qualification.length !== 0 &&
      candidates[i].candidate_Experiences.length !== 0
    ) {
      candidateArray.push({
        Id: candidates[i]._id,
        qualification: candidates[i].candidate_Qualification[0].Qualificaton,
        subQualification:
          candidates[i].candidate_Qualification[0].subQualification,
        Experience: candidates[i].candidate_Experiences[0].Experience,
      });
    }
  }
  res.send({ status: 200, candidates: JSON.stringify(candidateArray) });
});
router.get(
  "/get-candidate-details",
  [isCompany, authenti],
  async (req, res) => {
    try {
      let { userId } = req.query;
      if (!userId || !mongoose.Types.ObjectId.isValid(userId)) {
        return res.status(400).send({ status: false, msg: 'Invalid candidate.' });
      }
      const candidateObjectId = new mongoose.Types.ObjectId(userId);
      const candidates = await CandidateProfile.findOne({ _id: candidateObjectId })
        || await Candidate.findOne({ _id: candidateObjectId });
      if (!candidates) {
        return res.status(404).send({ status: false, msg: 'Candidate not found!' });
      }

      const companyUserId = req.companyUser || req.user._id;
      const companyDetails = await Company.findOne({
        ...companyUserMatch(companyUserId),
        status: true,
        isDeleted: false,
      });
      if (!companyDetails) {
        return res.status(404).send({ status: false, msg: 'Company not found!' });
      }

      const alreadyUnmasked = (companyDetails.unmasked || []).some(
        (id) => String(id) === String(candidateObjectId)
      );
      const existingHiring = await HiringStatus.findOne({
        candidate: candidateObjectId,
        company: companyDetails._id,
        isDeleted: false,
      }).select('_id');

      // Already unlocked: sync flags if needed, never charge again.
      if (alreadyUnmasked || existingHiring) {
        if (!alreadyUnmasked) {
          await Company.findOneAndUpdate(
            { _id: companyDetails._id },
            { $addToSet: { unmasked: candidateObjectId } }
          );
        }
        if (!existingHiring) {
          await HiringStatus.findOneAndUpdate(
            { candidate: candidateObjectId, company: companyDetails._id, isDeleted: false },
            {
              $setOnInsert: {
                candidate: candidateObjectId,
                company: companyDetails._id,
                status: 'shortlisted',
                isDeleted: false,
              },
            },
            { upsert: true, new: true }
          );
        }
        return res.status(200).send({
          status: true,
          alreadyUnmasked: true,
          name: candidates.name,
          email: candidates.email,
          mobile: candidates.mobile,
        });
      }

      const coins = await CoinsAlgo.findOne({});
      if (!coins || companyDetails.creditLeft < coins.shortlist) {
        return res
          .status(400)
          .send({ status: false, msg: 'Please Subscribe to Unmask More!' });
      }

      const shortlist = await Company.findOneAndUpdate(
        {
          _id: companyDetails._id,
          creditLeft: { $gte: coins.shortlist },
        },
        {
          $addToSet: { unmasked: candidateObjectId },
          $inc: { creditLeft: -coins.shortlist },
        },
        { new: true }
      );
      if (!shortlist) {
        return res.status(400).send({ status: false, msg: 'Unmasking Failed!' });
      }

      await HiringStatus.findOneAndUpdate(
        { candidate: candidateObjectId, company: companyDetails._id, isDeleted: false },
        {
          $setOnInsert: {
            candidate: candidateObjectId,
            company: companyDetails._id,
            status: 'shortlisted',
            isDeleted: false,
          },
        },
        { upsert: true, new: true }
      );

      await checkCandidateCashBack(candidates);
      await candidateHiringStatusCashBack(candidates, candidateCashbackEventName.shortlisted);

      if (candidates.mobile) {
        const phone = '91' + String(candidates.mobile);
        const num = parseInt(phone, 10);
        if (Number.isFinite(num)) {
          sendSms({
            flow_id: msg91ShortlistedTemplate,
            recipients: [
              {
                mobiles: num,
                candidatename: candidates.name,
                companyname: companyDetails.name,
              },
            ],
          });
        }
      }

      await sendNotification({
        title: 'Shortlisting',
        message: `Congratulations! ${companyDetails.name} has shortlisted your profile.__बधाई हो! आपको ${companyDetails.name} कंपनी ने शॉर्टलिस्ट किया है`,
        _candidate: candidateObjectId,
        source: 'System',
      });
      await sendNotification({
        title: 'Candidate Status Update',
        message: `You have shortlisted ${candidates.name}`,
        _company: companyDetails._id,
        source: 'System',
      });

      return res.status(200).send({
        status: true,
        name: candidates.name,
        email: candidates.email,
        mobile: candidates.mobile,
      });
    } catch (error) {
      console.log('get-candidate-details error', error);
      return res.status(500).send({ status: false, msg: 'Unmasking Failed!' });
    }
  }
);
router.get('/candidate/:candidateId/card-details', [isCompany], require('./candidateCardDetails'));
router.get('/application/:applicationId/history', isCompany, require('./candidateApplicationHistory'));
const companyFollowups = require('./companyFollowups');
router.get('/candidate/:candidateId/followups', [isCompany], companyFollowups.list);
router.post('/candidate/:candidateId/followups', [isCompany], companyFollowups.create);
router.patch('/candidate/:candidateId/followups/:followupId', [isCompany], companyFollowups.complete);

router.get("/candidate/:candidateId", [isCompany], async (req, res) => {
  let menu
  let { src } = req.query
  if (src == 'onGoing') { menu = "ongoing-candidates"; }
  else if (src == 'shortlisted') { menu = "shortlisted-candidates"; }
  else { menu = "list-candidates"; }
  const user = req.companyUser;
  let company = await Company.findOne({ ...companyUserMatch(user) }).select('companyExecutives _id unmasked availableCredit creditLeft');

  const populate = [
    {
      path: "techSkills.id",
      select: "name",
    },
    {
      path: "nonTechSkills.id",
      select: "name",
    },
    {
      path: "experiences.Industry_Name",
      select: "name",
    },
    {
      path: "experiences.SubIndustry_Name",
      select: "name",
    },
    {
      path: "qualifications.Qualification",
      select: "name",
    },
    {
      path: "qualifications.subQualification",
      select: "name",
    },
    {
      path: "qualifications.University",
      select: "name",
    },
    { path: "locationPreferences.state", select: ["name"] },
    { path: "locationPreferences.city", select: ["name"] },
    { path: "state", select: ["name", "stateId"] },
    { path: "city", select: ["name"] },
    {
      path: "appliedJobs",
      match: { '_company': company._id },
      select: "_id",
    }
  ];

  const candidateId = req.params.candidateId;

  const candidate = await Candidate.findOne({
    _id: candidateId,
  }).populate(populate);


  let hiringStatus = await HiringStatus.findOne({ candidate: candidateId, company: company._id, isDeleted: false }, 'status createdAt updatedAt comment job eventDate concernedPerson')
    .populate({ path: 'job', select: 'title' })

  if (!hiringStatus) {
    candidate.mobile = "0";
    candidate.email = "XXXXXXXXXX";
    masked = true;
  } else {
    masked = false;
  }

  const qualification = await Qualification.find({ status: true }).sort({ level: 1, name: 1 })
  const jobs = await Vacancy.find({ _company: company._id, status: true })
  let coins = await CoinsAlgo.findOne({})
  res.render(`${req.vPath}/app/corporate/candidateProfile`, {
    candidate,
    menu,
    masked,
    jobs,
    hiringStatus,
    qualification,
    company,
    coins
  });
});
router.get("/newcandidate/:candidateId", [isCompany], async (req, res) => {
  let menu
  let { src } = req.query
  if (src == 'onGoing') { menu = "ongoing-candidates"; }
  else if (src == 'shortlisted') { menu = "shortlisted-candidates"; }
  else { menu = "list-candidates"; }
  const user = req.companyUser;
  let company = await Company.findOne({ ...companyUserMatch(user) }).select('companyExecutives _id unmasked availableCredit creditLeft');

  const populate = [
    {
      path: "appliedJobs",
      match: { '_company': company._id },
      select: "_id",
    }
  ];

  const candidateId = req.params.candidateId;

  const candidate = await CandidateProfile.findOne({
    _id: candidateId,
  }).populate(populate);


  console.log('Candidate Details:', candidate);
  // console.log('candidate.personalInfo.certifications', candidate.personalInfo.certifications);
  // console.log('candidate.personalInfo.languages', candidate.personalInfo.languages);

  let hiringStatus = await HiringStatus.findOne({ candidate: candidateId, company: company._id, isDeleted: false }, 'status createdAt updatedAt comment job eventDate concernedPerson')
    .populate({ path: 'job', select: 'title' })

  if (!hiringStatus) {
    candidate.mobile = "0";
    candidate.email = "XXXXXXXXXX";
    masked = true;
  } else {
    masked = false;
  }

  console.log('masked', masked)

  const qualification = await Qualification.find({ status: true }).sort({ level: 1, name: 1 })
  const jobs = await Vacancy.find({ _company: company._id, status: true })
  let coins = await CoinsAlgo.findOne({})
  res.render(`${req.vPath}/app/corporate/candidateProfile_copy`, {
    candidate,
    menu,
    masked,
    jobs,
    hiringStatus,
    qualification,
    company,
    coins,
    moment
  });
});
router.post("/removeimage", isCompany, async (req, res) => {
  const company = await Company.findOne({ ...companyUserMatch(req.session.user._id),
  });
  if (!company) throw req.ykError("Company doesn't exist!");

  let gallery = company.mediaGallery.filter((i) => i !== req.body.key);
  const companyUpdate = await Company.findOneAndUpdate(
    { ...companyUserMatch(req.session.user._id) },
    { mediaGallery: gallery }
  );
  if (!companyUpdate) throw req.ykError("Candidate not updated!");
  req.flash("success", "Company updated successfully!");
  res.send({ status: 200, message: "Profile Updated Successfully" });
});

router.post("/removevideo", isCompany, async (req, res) => {
  const company = await Company.findOne({ ...companyUserMatch(req.session.user._id),
  });
  if (!company) throw req.ykError("Company doesn't exist!");

  const companyUpdate = await Company.findOneAndUpdate(
    { ...companyUserMatch(req.session.user._id) },
    { mediaGalaryVideo: '' }
  );
  if (!companyUpdate) throw req.ykError("Candidate not updated!");
  req.flash("success", "Company updated successfully!");
  res.send({ status: 200, message: "Profile Updated Successfully" });
});


router.post("/removelogo", isCompany, async (req, res) => {
  const company = await Company.findOne({ ...companyUserMatch(req.session.user._id),
  });
  if (!company) throw req.ykError("Company doesn't exist!");

  const companyUpdate = await Company.findOneAndUpdate(
    { ...companyUserMatch(req.session.user._id) },
    { logo: "" }
  );
  if (!companyUpdate) throw req.ykError("Candidate not updated!");
  req.flash("success", "Company updated successfully!");
  res.send({ status: 200, message: "Profile Updated Successfully" });
});
router.post("/removeVideoJd/:_id", isCompany, async (req, res) => {
  const vacancy = await Vacancy.findOne({
    _id: req.params._id,
  });
  if (!vacancy) throw req.ykError("Vacancy doesn't exist!");

  const vacancyUpdate = await Vacancy.findOneAndUpdate(
    { _id: req.params._id },
    { jobVideo: "" }
  );
  if (!vacancyUpdate) throw req.ykError("Vacancy not updated!");
  req.flash("success", "Vacancy updated successfully!");
  res.send({ status: 200, message: "Vacancy Updated Successfully" });
});

router.post("/removeVideoThuumbnailJd/:_id", isCompany, async (req, res) => {
  try {
    const vacancy = await Vacancy.findById(req.params._id);
    if (!vacancy) throw req.ykError("Vacancy doesn't exist!");

    if (!vacancy.jobVideoThumbnail) {
      return res.status(400).json({ status: false, message: "No thumbnail to delete." });
    }

    // Optional: Delete file from S3
    // await deleteSingleFile(vacancy.jobVideoThumbnail);

    vacancy.jobVideoThumbnail = "";
    await vacancy.save();

    req.flash("success", "Vacancy updated successfully!");
    return res.status(200).json({ status: true, message: "Vacancy Updated Successfully" });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ status: false, message: err.message || "Something went wrong" });
  }
});

router.get("/list/jobs", isCompany, async (req, res) => {
  try {
    const menu = "jobList";
    const userId = req.session.user._id;
    const user = await User.findOne({ _id: userId })
    const company = await Company.findOne({ ...companyUserMatch(userId), status: true })
    let shortlistedCandCount;
    let canAdd = false;
    let perPage = 20;
    let p = parseInt(req.query.page);
    let page = p || 1;
    let count;
    let jd;
    let totalPages;
    const showExpired = req.query.expired === "1";
    if (!company) {
      res.render(`${req.vPath}/app/corporate/all-jd`, { menu, jd, totalPages, page, shortlistedCandCount, canAdd, company, isExist: false, showExpired });
    }
    shortlistedCandCount = await HiringStatus.aggregate([
      {
        $match: {
          job: { $ne: null },
          isDeleted: false
        }
      },
      {
        $group:
        {
          _id: { job: '$job' },
          count: { $sum: 1 }
        }
      }
    ])
    populate = [
      {
        path: "_qualification",
        select: "name",
      },
    ];
    canAdd = false
    if (company.name && user.email && user.mobile && company.cityId && company.stateId && user.whatsapp
      && user.designation && user.name && company._industry) {
      canAdd = true
    }

    const todayStart = moment().utcOffset("+05:30").startOf("day").toDate();
    const jobFilter = showExpired
      ? { _company: company, validity: { $lt: todayStart } }
      : { _company: company, validity: { $gte: todayStart } };
    count = await Vacancy.find(jobFilter).countDocuments()
    jd = await Vacancy.find(jobFilter).select("title experience _qualification createdAt status validity displayCompanyName")
      .populate(populate)
      .sort({ createdAt: -1 })
      .skip(perPage * page - perPage)
      .limit(perPage);

    if (!jd) {
      return res.send({ status: false, message: "No job description yet" });
    }
    totalPages = Math.ceil(count / perPage);
    res.render(`${req.vPath}/app/corporate/all-jd`, { menu, jd, totalPages, page, shortlistedCandCount, canAdd, company, isExist: true, showExpired });
  }
  catch (err) {
    console.log(err)
    return res.status(500).send({ status: false, message: err })
  }
});

router.get("/getcities", async (req, res) => {
  const { stateId } = req.query;
  const cities = await City.find({ stateId: stateId });
  res.send({ cities });
});
router.get("/getcitiesbyId", async (req, res) => {
  const { stateId } = req.query;
  const state = await State.findOne({ _id: stateId, status: { $ne: false } });
  const cityValues = await City.find({ stateId: state.stateId, status: { $ne: false } });
  res.status(200).send({ cityValues });
});

router.get("/getTemplateByCategory", async (req, res) => {
  const { value } = req.query;
  const template = await templates.find({ categories: value })
  return res.status(200).send({ template });

})
router.get("/checkCompany", async (req, res) => {
  const { userMail } = req.query;
  let user = await users.findOne({ email: userMail });
  const company = await Company.findOne({ ...companyUserMatch(user._id) });
  res.send({ status: 200, companyName: company.name, userName: user.name });
});
router.get("/jobs/:id", isCompany, async (req, res) => {
  let menu = "view-jd";
  const populate = [
    {
      path: "_industry",
      select: "name",
    },
    {
      path: "_jobCategory",
      select: "name",
    },
    {
      path: "_qualification",
      select: "name",
    },
    {
      path: "_subQualification",
      select: "name",
    },
    {
      path: "state",
      select: "name",
    },
    {
      path: "city",
      select: "name",
    },
    {
      path: "_techSkills",
      select: "name",
    },
    {
      path: "_nonTechSkills",
      select: "name",
    },
  ];
  const jd = await Vacancy.findOne({
    _id: req.params.id,
  }).populate(populate);
  console.log(jd)
  const populateForCandidate = [
    {
      path: '_candidate',
      select: 'name mobile whatsapp sex isExperienced highestQualification creditLeft personalInfo.totalExperience qualifications',
      populate: [
        {
          path: 'highestQualification',
          select: 'name'
        },
        {
          path: 'qualifications.education',
          select: 'name'
        },
        {
          path: 'qualifications.course',
          select: 'name'
        }
      ]
    }
  ];

  await backfillCompanyLeadOwners(req.company._id);
  let appliedCandidates = await AppliedJobs.find({ _job: req.params.id, _company: req.company._id, ...(await leadScopeFor(req)) }).populate(populateForCandidate)
  let qualifications = await Qualification.find({ status: true }).select('_id name').sort({ level: 1, name: 1 });
  console.log('appliedCandidates', appliedCandidates)
  res.render(`${req.vPath}/app/corporate/view-jd`, { menu, jd, appliedCandidates, qualifications });
});
async function getUploadedURL() {
  const rawBytes = await randomBytes(16);
  const imageName = rawBytes.toString("hex");
  const params = {
    Bucket: bucketName,
    Key: imageName,
    Expires: 60,
  };
  const uploadURL = await s3.getSignedUrlPromise("putObject", params);
  return uploadURL;
}
router.get("/upload-on-s3", isCompany, async (req, res) => {
  const { type, ext, email } = req.query;
  const user = await users.findOne({ email: email });
  const key = `uploads/${user._id}/${uuid()}.${ext}`;
  const params = {
    Bucket: bucketName,
    ContentType: type,
    Key: key,
  };
  return s3.getSignedUrl("putObject", params, (err, url) => {
    if (err) throw err;
    if (!url) throw req.ykError();
    return res.status(200).send({ status: true, data: { url, key } });
  });
});

router.get('/editJobs/:id', isCompany, async (req, res) => {
  try {
    let company = await Company.findOne({ ...companyUserMatch(req.companyUser) }).select('name creditLeft availableCredit')
    let menu = "edit-jd"
    const state = await State.find({ countryId: "101", status: { $ne: false }, });
    const industry = await Industry.find({ status: true });
    const coinsRequired = await CoinsAlgo.findOne().select("contactcoins")
    const jobCategory = await JobCategory.find({ status: true });
    const qualification = await Qualification.find({ status: true }).sort({ level: 1, name: 1 });
    const techskills = await Skill.find({ type: 'technical', status: true });
    const nontechskills = await Skill.find({ type: 'non technical', status: true });
    const subQualification = await SubQualification.find({ status: true });
    const jd = await Vacancy.findOne({ _id: req.params.id, status: true });
    console.log('=====================> JD is ', jd)
    let hasState = false;
    let st = {};
    if (jd?.state) {
      hasState = true;
      st = await State.findOne({ _id: jd?.state });
    } else {
      hasState = false;
    }
    const city = hasState
      ? await City.find({ stateId: st.stateId })
      : [];
    console.log('jd', jd)
    res.render(`${req.vPath}/app/corporate/editJob`, {
      menu,
      jd,
      industry,
      qualification,
      subQualification,
      jobCategory,
      state,
      techskills,
      nontechskills,
      city,
      hasState,
      company,
      coinsRequired,
      shiftTimingFrom: jd?.shiftTimingFrom,
      shiftTimingTo: jd?.shiftTimingTo,
    })
  } catch (err) {
    console.log(err);
    return res.status(500).send({ status: false, message: err })
  }
})
router.post('/editJobs/:jobId', isCompany, async (req, res) => {
  try {
    const coinsRequired = await CoinsAlgo.findOne().select("contactcoins");
    const updatedJob = {}
    if (req.body) {
      Object.keys(req.body).forEach(key => {
        if (req.body[key] !== '') {
          updatedJob[key] = req.body[key];
        }
      });
      if (req.body.latitude && req.body.longitude) {
        updatedJob['loc'] = {
          type: 'Point',
          coordinates: [req.body.longitude, req.body.latitude]
        }
      }
      if (req.body.shiftTimingFrom && req.body.shiftTimingTo) {
        updatedJob['shiftTimingFrom'] = req.body.shiftTimingFrom
        updatedJob['shiftTimingTo'] = req.body.shiftTimingTo
      }
    }
    const company = await Company.findOne({ ...companyUserMatch(req.session.user._id) })
    updatedJob._company = company._id
    const industryValue = await Industry.findOne({
      _id: updatedJob.industry
    })
    const job = await Vacancy.findOne({ _id: req.params.jobId })
    if (!job) {
      return res.status(400).send({ status: 'false', message: "Job not found" })
    }
    if (job?.isedited) {
      updatedJob['isedited'] = true
    }

    const isPublic = req.body.isPublic === 'true' || req.body.isPublic === true;
    
    if (!isPublic) {
      // Private job - requires college account numbers
      updatedJob['postingType'] = 'Private';
      // Handle collegeAcNo as array - check both 'collegeAcNo' and 'collegeAcNo[]' (FormData array notation)
      let collegeAcNoData = req.body.collegeAcNo || req.body['collegeAcNo[]'];
      
      
      let collegeAcNos = [];
      if (collegeAcNoData) {
        collegeAcNos = Array.isArray(collegeAcNoData) 
          ? collegeAcNoData.map(no => no.trim()).filter(no => no !== '')
          : [collegeAcNoData.trim()].filter(no => no !== '');
      }
      
      // Validate: Private jobs must have at least one college account number
      if (collegeAcNos.length === 0) {
        return res.status(400).send({ 
          status: false, 
          error: 'Private jobs require at least one College Account Number. Please add college account numbers or make the job public.' 
        });
      }
      
      updatedJob['collegeAcNo'] = collegeAcNos;
    } else {
      // Public job
      updatedJob['postingType'] = 'Public';
      updatedJob['collegeAcNo'] = [];
    }
    
    // Handle contact info separately (independent of postingType)
    if (req.body.isContact == true || req.body.isContact === "true") {
      updatedJob['nameof'] = req.body.nameof;
      console.log("here>>>>>>>>>> inside is contact")
      updatedJob['phoneNumberof'] = req.body.phoneNumberof;
      updatedJob['whatsappNumberof'] = req.body.whatsappNumberof;
      updatedJob['emailof'] = req.body.emailof;
      updatedJob['isedited'] = true;
    } else {
      updatedJob['nameof'] = "";
      updatedJob['phoneNumberof'] = "";
      updatedJob['whatsappNumberof'] = "";
      updatedJob['emailof'] = "";
    }
    if (updatedJob["isEdit"] == "true") {
      updatedJob["_subQualification"] = []
    }
    if (industryValue) {
      updatedJob['_industry'] = industryValue._id
    }


    const coins = +(coinsRequired.contactcoins)
    if (updatedJob.isContact == true && updatedJob.isedited == true && job?.isedited == false) {
      let jobDetails = await Company.findOneAndUpdate(
        { ...companyUserMatch(req.session.user._id) },
        {
          $inc: { creditLeft: -coins },
        },
        { new: true, upsert: true }
      );



    }
    if (req.body.docsRequired !== undefined && req.body.docsRequired !== '') {
      try {
        const parsed = typeof req.body.docsRequired === 'string'
          ? JSON.parse(req.body.docsRequired)
          : req.body.docsRequired;
        updatedJob.docsRequired = (Array.isArray(parsed) ? parsed : [])
          .map((item) => {
            const doc = {
              Name: String(item?.Name || item?.name || '').trim(),
              mandatory: item?.mandatory === true || item?.mandatory === 'true',
              status: item?.status === undefined ? true : (item.status === true || item.status === 'true'),
            };
            if (item?._id && mongoose.Types.ObjectId.isValid(item._id)) doc._id = item._id;
            return doc;
          })
          .filter((item) => item.Name);
      } catch (err) {
        console.warn('Unable to parse docsRequired:', err.message);
        delete updatedJob.docsRequired;
      }
    }

    const companyId = company._id;
    const jobTitle = req.body.title

    let files = req.files?.jobVideo; // Ensure correct key from FormData
    const filesArray = Array.isArray(files) ? files : [files]; // Convert to array if single file



    if (files) {

      // ✅ Upload Files to S3
      const uploadedFiles = [];
      const uploadPromises = [];

      filesArray.forEach((item) => {
        const { name, mimetype } = item;
        const ext = name?.split('.').pop().toLowerCase();

        console.log(`Processing File: ${name}, Extension: ${ext}`);

        if (!allowedImageExtensions.includes(ext) && !allowedVideoExtensions.includes(ext)) {
          throw new Error(`File type not supported: ${ext}`);
        }

        // Determine fileType
        const fileType = allowedImageExtensions.includes(ext) ? "image" : "video";

        // Generate unique S3 key
        const key = `Jobs/${companyId}/${jobTitle}/${fileType}s/${uuid()}.${ext}`;
        const params = {
          Bucket: bucketName,
          Key: key,
          Body: item.data,
          ContentType: mimetype,
        };

        // Upload to S3
        uploadPromises.push(
          s3.upload(params).promise().then(() => {
            uploadedFiles.push({
              fileURL: key,
              fileType,
            });
          })
        );
      });

      // ✅ Wait for all uploads to complete
      await Promise.all(uploadPromises);
      console.log("Upload Files", uploadedFiles[0].fileURL)
      updatedJob['jobVideo'] = uploadedFiles[0].fileURL;
    }

    let thumbnailfiles = req.files?.jobVideoThumbnail; // Ensure correct key from FormData
    const thumbnailfilesArray = Array.isArray(thumbnailfiles) ? thumbnailfiles : [thumbnailfiles]; // Convert to array if single file
    console.log("thumbnailfiles", thumbnailfiles)


    if (thumbnailfiles) {
      // ✅ Upload Files to S3
      const uploadedThumbnailFiles = [];
      const uploadThumbnailPromises = [];

      thumbnailfilesArray.forEach((item) => {
        const { name, mimetype } = item;
        const ext = name?.split('.').pop().toLowerCase();

        console.log(`Processing File: ${name}, Extension: ${ext}`);

        if (!allowedImageExtensions.includes(ext) && !allowedVideoExtensions.includes(ext)) {
          throw new Error(`File type not supported: ${ext}`);
        }

        // Determine fileType
        const fileType = allowedImageExtensions.includes(ext) ? "image" : "video";

        // Generate unique S3 key
        const key = `Jobs/${companyId}/${jobTitle}/${fileType}s/${uuid()}.${ext}`;
        const params = {
          Bucket: bucketName,
          Key: key,
          Body: item.data,
          ContentType: mimetype,
        };

        // Upload to S3
        uploadThumbnailPromises.push(
          s3.upload(params).promise().then(() => {
            uploadedThumbnailFiles.push({
              fileURL: key,
              fileType,
            });
          })
        );
      });

      // ✅ Wait for all uploads to complete
      await Promise.all(uploadThumbnailPromises);
      console.log("Upload Files", uploadedThumbnailFiles[0].fileURL)
      updatedJob['jobVideoThumbnail'] = uploadedThumbnailFiles[0].fileURL;
    };


    updatedJob.postedFrom = "company";
    const jd = await Vacancy.findOneAndUpdate({ _id: req.params.jobId, _company: company._id }, updatedJob);
    if (!jd) {
      return res.send({ status: 'false', error: 'job updation failed' });
    } else {
      const { resolveWinningHr, writeHrOntoVacancy } = require('../../../helpers/jobRuleMatch');
      const vacancy = await Vacancy.findById(req.params.jobId)
        .select('_id title hr _jobCategory collegeAcNo _company postedFrom center')
        .lean();
      if (vacancy) {
        const selected = await resolveWinningHr(vacancy);
        if (selected.hrId) await writeHrOntoVacancy(vacancy._id, selected.hrId, selected.hrName);
      }
      return res.send({ status: true, message: "job updated" })
    }
  } catch (e) {
    console.log("errr", e)
    res.status(500).send({ status: false, msg: e.message })
  }
});


router
  .get("/addjobs/:id?", isCompany, async (req, res) => {
    try {
      const { id } = req.params;
      let vacancy, city;
      if (id) {
        vacancy = await Vacancy.findOne({ _id: id, status: true });
      }
      if (vacancy) {
        let st = {};
        if (vacancy?.state) {
          st = await State.findOne({ _id: vacancy?.state, status: { $ne: false } });
        }
        city = await City.find({ stateId: st.stateId, status: { $ne: false } })
      }
      let company = await Company.findOne({ ...companyUserMatch(req.companyUser) }).select('name creditLeft availableCredit')
      const menu = "addjobs";
      const coinsRequired = await CoinsAlgo.findOne().select("contactcoins")
      const industry = await Industry.find({ status: true });
      const jobCategory = await JobCategory.find({ status: true });
      const qualification = await Qualification.find({ status: true }).sort({ level: 1, name: 1 });
      const subQualification = await SubQualification.find({ status: true });
      const state = await State.find({ countryId: "101" });
      const techskills = await Skill.find({ type: "technical", status: true });
      const nontechskills = await Skill.find({ type: "non technical", status: true });
      res.render(`${req.vPath}/app/corporate/add-jd`, {
        menu,
        industry,
        jobCategory,
        qualification,
        state,
        techskills,
        nontechskills,
        subQualification,
        vacancy,
        city,
        company,
        coinsRequired,
      });
    } catch (err) {
      req.flash("error", err.message || "Something went wrong!");
      return res.redirect("/company/list/jobs");
    }
  })
  .post("/addjd", async (req, res) => {
    try {
      const coinsRequired = await CoinsAlgo.findOne().select("contactcoins")
      const jobDetails = {};
      const company = await Company.findOne({ ...companyUserMatch(req.session.user._id),
        status: true
      });
      const jobTitle = req.body.title
      if (!company) {
        req.flash('error', 'Your company is deactivated')
        return res.redirect("/company/list/jobs");
      }
      console.log(req.body, "+++++>")
      if (req.body) {
        Object.keys(req.body).forEach((key) => {
          if (req.body[key] !== "") {
            
            if (key === 'isContact') {
              const value = Array.isArray(req.body[key]) ? req.body[key][req.body[key].length - 1] : req.body[key];
              jobDetails[key] = value === 'true' || value === true;
            } else {
              jobDetails[key] = req.body[key];
            }
          }
        });
        if (req.body.latitude && req.body.longitude) {
          jobDetails['location'] = {
            type: 'Point',
            coordinates: [req.body.longitude, req.body.latitude]
          }
        }
        if (req.body.shiftTimingFrom && req.body.shiftTimingTo) {
          jobDetails['shiftTimingFrom'] = req.body.shiftTimingFrom
          jobDetails['shiftTimingTo'] = req.body.shiftTimingTo
        }
      }
      const companyId = company._id

      let files = req.files?.jobVideo; // Ensure correct key from FormData
      const filesArray = Array.isArray(files) ? files : [files]; // Convert to array if single file


      if (files) {
        // ✅ Upload Files to S3
        const uploadedFiles = [];
        const uploadPromises = [];

        filesArray.forEach((item) => {
          const { name, mimetype } = item;
          const ext = name?.split('.').pop().toLowerCase();

          console.log(`Processing File: ${name}, Extension: ${ext}`);

          if (!allowedImageExtensions.includes(ext) && !allowedVideoExtensions.includes(ext)) {
            throw new Error(`File type not supported: ${ext}`);
          }

          // Determine fileType
          const fileType = allowedImageExtensions.includes(ext) ? "image" : "video";

          // Generate unique S3 key
          const key = `Jobs/${companyId}/${jobTitle}/${fileType}s/${uuid()}.${ext}`;
          const params = {
            Bucket: bucketName,
            Key: key,
            Body: item.data,
            ContentType: mimetype,
          };

          // Upload to S3
          uploadPromises.push(
            s3.upload(params).promise().then(() => {
              uploadedFiles.push({
                fileURL: key,
                fileType,
              });
            })
          );
        });

        // ✅ Wait for all uploads to complete
        await Promise.all(uploadPromises);
        console.log("Upload Files", uploadedFiles[0].fileURL)
        jobDetails['jobVideo'] = uploadedFiles[0].fileURL;
      };

      let thumbnailfiles = req.files?.jobVideoThumbnail; // Ensure correct key from FormData
      const thumbnailfilesArray = Array.isArray(thumbnailfiles) ? thumbnailfiles : [thumbnailfiles]; // Convert to array if single file
      console.log("thumbnailfiles", thumbnailfiles)


      if (thumbnailfiles) {
        // ✅ Upload Files to S3
        const uploadedThumbnailFiles = [];
        const uploadThumbnailPromises = [];

        thumbnailfilesArray.forEach((item) => {
          const { name, mimetype } = item;
          const ext = name?.split('.').pop().toLowerCase();

          console.log(`Processing File: ${name}, Extension: ${ext}`);

          if (!allowedImageExtensions.includes(ext) && !allowedVideoExtensions.includes(ext)) {
            throw new Error(`File type not supported: ${ext}`);
          }

          // Determine fileType
          const fileType = allowedImageExtensions.includes(ext) ? "image" : "video";

          // Generate unique S3 key
          const key = `Jobs/${companyId}/${jobTitle}/${fileType}s/${uuid()}.${ext}`;
          const params = {
            Bucket: bucketName,
            Key: key,
            Body: item.data,
            ContentType: mimetype,
          };

          // Upload to S3
          uploadThumbnailPromises.push(
            s3.upload(params).promise().then(() => {
              uploadedThumbnailFiles.push({
                fileURL: key,
                fileType,
              });
            })
          );
        });

        // ✅ Wait for all uploads to complete
        await Promise.all(uploadThumbnailPromises);
        console.log("Upload Files", uploadedThumbnailFiles[0].fileURL)
        jobDetails['jobVideoThumbnail'] = uploadedThumbnailFiles[0].fileURL;
      };


      jobDetails._company = companyId;
      jobDetails.postedFrom = "company";
      if (jobDetails['isEdit'] == "true") {
        jobDetails['_subQualification'] = []
      }
      
      // Determine postingType from isPublic field (not isContact)
      // isPublic = "true" → Public job
      // isPublic = "false" → Private job (requires collegeAcNo)
      const isPublic = req.body.isPublic === 'true' || req.body.isPublic === true;
      
      if (!isPublic) {
        // Private job - requires college account numbers
        jobDetails['postingType'] = 'Private';
        // Handle collegeAcNo as array - check both 'collegeAcNo' and 'collegeAcNo[]' (FormData array notation)
        let collegeAcNoData = req.body.collegeAcNo || req.body['collegeAcNo[]'];
        console.log('Creating Private Job - req.body.collegeAcNo:', req.body.collegeAcNo);
        console.log('Creating Private Job - req.body["collegeAcNo[]"]:', req.body['collegeAcNo[]']);
        console.log('Creating Private Job - collegeAcNoData:', collegeAcNoData);
        
        let collegeAcNos = [];
        if (collegeAcNoData) {
          collegeAcNos = Array.isArray(collegeAcNoData) 
            ? collegeAcNoData.map(no => no.trim()).filter(no => no !== '')
            : [collegeAcNoData.trim()].filter(no => no !== '');
        }
        
        // Validate: Private jobs must have at least one college account number
        if (collegeAcNos.length === 0) {
          console.log('ERROR: Private job created without collegeAcNo');
          return res.status(400).send({ 
            status: false, 
            error: 'Private jobs require at least one College Account Number. Please add college account numbers or make the job public.' 
          });
        }
        
        jobDetails['collegeAcNo'] = collegeAcNos;
        console.log('Private Job - collegeAcNo saved:', jobDetails['collegeAcNo']);
      } else {
        // Public job
        jobDetails['postingType'] = 'Public';
        jobDetails['collegeAcNo'] = [];
      }
      
      // Handle contact info separately (independent of postingType)
      if (jobDetails.isContact == true || jobDetails.isContact === "true") {
        jobDetails['nameof'] = req.body.nameof;
        jobDetails['phoneNumberof'] = req.body.phoneNumberof;
        jobDetails['whatsappNumberof'] = req.body.whatsappNumberof;
        jobDetails['emailof'] = req.body.emailof;
        jobDetails['isedited'] = true;
      } else {
        jobDetails['nameof'] = "";
        jobDetails['phoneNumberof'] = "";
        jobDetails['whatsappNumberof'] = "";
        jobDetails['emailof'] = "";
      }

      if (req.body.docsRequired !== undefined && req.body.docsRequired !== '') {
        try {
          const parsed = typeof req.body.docsRequired === 'string'
            ? JSON.parse(req.body.docsRequired)
            : req.body.docsRequired;
          jobDetails.docsRequired = (Array.isArray(parsed) ? parsed : [])
            .map((item) => ({
              Name: String(item?.Name || item?.name || '').trim(),
              mandatory: item?.mandatory === true || item?.mandatory === 'true',
              status: item?.status === undefined ? true : (item.status === true || item.status === 'true'),
            }))
            .filter((item) => item.Name);
        } catch (err) {
          console.warn('Unable to parse docsRequired:', err.message);
          delete jobDetails.docsRequired;
        }
      }

      const jd = await Vacancy.create(jobDetails);

      console.log("jd", jd)

      const coins = +(coinsRequired.contactcoins)
      if (jobDetails.isContact === true || jobDetails.isContact === "true") {
        if (company.creditLeft >= coins) {
          let jobDetails = await Company.findOneAndUpdate(
            { ...companyUserMatch(req.session.user._id) },
            {
              $inc: { creditLeft: -coins },
            },
            { new: true, upsert: true }
          );
        }
      }
      let data = {
        title: 'Job Posted',
        message: `You have posted job for ${jd.title}.`,
        _company: companyId._id
        , source: 'System'
      }
      await sendNotification(data)
      if (!jd) {
        return res.send({ status: "false", error: "job description failed" });
      } else {
        return res.send({ status: true, message: "job added" })
      }
    } catch (e) {
      console.log(e)
      res.status(500).send({ status: false, msg: e.message });
    }
  });

router.post('/candidate/hiring-stage', isCompany, async (req, res) => {
  const stages = ['shortlisted', 'interview due', 'interviewed', 'on hold', 'offer letter rollout', 'hiring on hold', 'hired', 'rejected'];
  const status = String(req.body.status || '').trim().toLowerCase();
  const candidateId = String(req.body.candidate || '');
  if (!stages.includes(status) || !mongoose.Types.ObjectId.isValid(candidateId)) {
    return res.status(400).json({ message: 'Select a hiring status.' });
  }
  try {
    const company = await Company.findOne({ ...companyUserMatch(req.companyUser), isDeleted: { $ne: true } }).select('_id name');
    if (!company) return res.status(404).json({ message: 'Company not found.' });
    let person = await Candidate.findOne({ _id: candidateId, isDeleted: false }).select('name mobile');
    if (!person) person = await CandidateProfile.findOne({ _id: candidateId }).select('name mobile');
    if (!person) return res.status(404).json({ message: 'Candidate not found.' });
    const jobId = mongoose.Types.ObjectId.isValid(req.body.job) ? req.body.job : '';
    if (jobId) {
      const job = await Vacancy.findOne({ _id: jobId, _company: company._id }).select('_id');
      if (!job) return res.status(400).json({ message: 'Select one of your jobs.' });
    }
    const eventDate = req.body.eventDate ? new Date(req.body.eventDate) : null;
    const update = {
      status,
      isDeleted: false,
      isRejected: status === 'rejected',
      comment: String(req.body.comment || '').trim().slice(0, 2000),
      concernedPerson: String(req.body.concernedPerson || '').trim().slice(0, 120),
    };
    if (jobId) update.job = jobId;
    if (eventDate && !Number.isNaN(eventDate.getTime())) update.eventDate = eventDate;
    await HiringStatus.findOneAndUpdate(
      { company: company._id, candidate: candidateId, isDeleted: false },
      {
        $set: update,
        $setOnInsert: { candidate: candidateId, company: company._id },
        $push: { stageHistory: { status, comment: update.comment, changedAt: new Date() } },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    await sendNotification({
      title: 'Candidate Status Update',
      message: `You have ${status} for ${person.name || 'a candidate'}`,
      _company: company._id,
      source: 'System',
    });
    return res.json({ ok: true, status });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: 'Unable to update hiring status.' });
  }
});

router.post("/candidate/statusUpdate", [isCompany, authenti], async (req, res) => {
  const user = req.companyUser;
  const { candidate, status, job, comment, eventDate, concernedPerson } = req.body;
  if (!candidate || !status) {
    return res
      .status(400)
      .send({ status: false, msg: "Status has to be selected !" });
  }
  const company = await Company.findOne({ ...companyUserMatch(user), status: true, isDeleted: false });
  if (!company) {
    return res.status(400).send({ status: false, msg: "No such Company Found!" })
  }
  let hiringDetails = {
    candidate,
    company: company._id,
    status,
    isDeleted: false
  }
  if (status == 'rejected') {
    hiringDetails['isRejected'] = true
  }
  if (job) {
    hiringDetails["job"] = job
  }
  if (comment) {
    hiringDetails["comment"] = comment
  }
  if (eventDate) {
    hiringDetails['eventDate'] = eventDate
  }
  if (concernedPerson) {
    hiringDetails['concernedPerson'] = concernedPerson
  }
  const candidateDetails = await Candidate.findOne({ _id: candidate, isDeleted: false, status: true }).select("name mobile")
  if (!candidateDetails) {
    return res.status(404).send({ status: false, message: "Candidate doesn't exist" })
  }
  const candidateStatus = await HiringStatus.findOneAndUpdate(
    { company: company._id, candidate, isDeleted: false },
    {
      $set: hiringDetails,
      $push: { stageHistory: { status, comment: hiringDetails.comment || '', changedAt: new Date() } },
    },
    { upsert: true }
  )
  if (candidateStatus && status == 'interviewed') {
    let data = {
      title: 'Interview Scheduling',
      message: `Congratulations! ${company.name} has shortlisted your profile for the interview.`,
      _candidate: candidate
      , source: 'System'
    }
    await sendNotification(data)
  }
  if (!candidateStatus) {
    return res.status(400).send({ status: false, message: "Can't Update Candidate Hiring Status" })
  }
  if (status == 'hired') {
    await checkCandidateCashBack(candidateDetails)
    await candidateHiringStatusCashBack(candidateDetails, candidateCashbackEventName.hired)
  }
  let phone = '91' + candidateDetails.mobile.toString();
  let num = parseInt(phone)
  let body = {
    recipients: [
      {
        mobiles: num,
        candidatename: candidateDetails.name,
        companyname: company.name
      }
    ]
  }
  if (status == 'shortlisted') {
    body["flow_id"] = msg91ShortlistedTemplate
  }
  else if (status == 'rejected') {
    body["flow_id"] = msg91Rejected
  }
  else if (status == 'hired') {
    body["flow_id"] = msg91Hired
  }
  else if (status == 'on hold') {
    body["flow_id"] = msg91OnHoldTemplate
  }
  const data = sendSms(body);
  let dataNew = {
    title: 'Candidate Status Update',
    message: `You have ${status} for ${candidateDetails.name}`,
    _company: company._id,
    source: 'System'
  }
  await sendNotification(dataNew)
  return res.status(200).send({ status: true, msg: data.type });
});

// router.route("/createResume/:id").get(isCompany, authenti, async (req, res) => {
//   try {

//     let url = `${req.protocol}://${req.get("host")}/candidateForm/${req.session.user._id}/${req.params.id}`
//     console.log(url)

//     const candidate = await Candidate.findById(req.params.id);

//     if (!candidate || !candidate._id) throw req.ykError("No candidate found!");
//     console.log(candidate)

//     let params = {};
//     console.log(process.env.NODE_ENV )
//     if (process.env.NODE_ENV !== "development") {
//       params = {
//         executablePath: "/usr/bin/chromium-browser",
//       };
//     }
//     console.log("params",params)
//     const logo = fs.readFileSync(path.join(__dirname, '../../../public/images/elements/mipie-footer.png'), { encoding: 'base64' });
//     const browser = await puppeteer.launch(params);
//     const page = await browser.newPage();
//     await page.goto(url, { waitUntil: "networkidle2" });
//     if (!fs.existsSync(path.join(__dirname, '../../../public/documents'))) {
//       fs.mkdirSync(path.join(__dirname, '../../../public/documents'));
//       console.log("directory created")
//     }
//     console.log("directory found")
//     const data = await page.pdf({

//       path: path.join(__dirname, `../../../public/documents/output${req.params.id}.pdf`),
//       format: 'A4',
//       displayHeaderFooter: true,
//       preferCSSPageSize: true,
//       headerTemplate: `
//      <div style="display:flex;width:90%;font-size: 10px;padding: 5px 0;margin:auto;">
//        <div style="width:25%;text-align:right"></div>
//      </div>`,
//       footerTemplate: `<footer style="margin: auto; width: 100%; border-top:1px solid #666;">
//      <a href = "${baseUrl}">
//      <img width="70%" height="auto" style="float: right; padding-right: 20px; padding-left: 36px; width: 25%" src="data:image/png;base64,${logo}" alt="Pivohub" />
//      </a>
//      </footer>`,
//       margin: {
//         top: '30px',
//         bottom: '50px',
//         right: '30px',
//         left: '30px',
//       },
//     });
//     await browser.close();

//     if (!data) {
//       throw req.ykError("Unable to create pdf1");
//     }

//     req.flash("success", "Create pdf successfully!");

//     res.send({
//       status: 200,
//       uploadData: `${req.protocol}://${req.get("host")}/documents/output${req.params.id
//         }.pdf`,
//     });
//   } catch (err) {
//     console.log(err.message);
//     req.flash("error", err.message || "Something went wrong!");
//     return res.send({ status: false, err });
//   }
// });

router.route("/createResume/:id").get(isCompany, authenti, async (req, res) => {
  try {

    let url = `${req.protocol}://${req.get("host")}/candidateForm/${req.session.user._id}/${req.params.id}`
    console.log(url)

    const candidate = await Candidate.findById(req.params.id);

    if (!candidate || !candidate._id) throw req.ykError("No candidate found!");
    console.log(candidate)

    // Modify your code to use bundled Chromium in development
    let params = {};
    if (process.env.NODE_ENV !== "development") {
      params = {
        executablePath: "/usr/bin/google-chrome-stable",
        args: ['--no-sandbox', '--disable-setuid-sandbox']
      };
    } else {
      // For local development, let Puppeteer use its bundled Chromium
      params = {
        headless: "new" // Use the new headless mode
      };
    }
    const browser = await puppeteer.launch(params);
    console.log("params", params)
    const logo = fs.readFileSync(path.join(__dirname, '../../../public/images/elements/mipie-footer.png'), { encoding: 'base64' });
    const page = await browser.newPage();
    await page.goto(url, { waitUntil: "networkidle2" });
    if (!fs.existsSync(path.join(__dirname, '../../../public/documents'))) {
      fs.mkdirSync(path.join(__dirname, '../../../public/documents'));
      console.log("directory created")
    }
    console.log("directory found")
    const data = await page.pdf({

      path: path.join(__dirname, `../../../public/documents/output${req.params.id}.pdf`),
      format: 'A4',
      displayHeaderFooter: true,
      preferCSSPageSize: true,
      headerTemplate: `
     <div style="display:flex;width:90%;font-size: 10px;padding: 5px 0;margin:auto;">
       <div style="width:25%;text-align:right"></div>
     </div>`,
      footerTemplate: `<footer style="margin: auto; width: 100%; border-top:1px solid #666;">
     <a href = "${baseUrl}">
     <img width="70%" height="auto" style="float: right; padding-right: 20px; padding-left: 36px; width: 25%" src="data:image/png;base64,${logo}" alt="Pivohub" />
     </a>
     </footer>`,
      margin: {
        top: '30px',
        bottom: '50px',
        right: '30px',
        left: '30px',
      },
    });
    await browser.close();

    if (!data) {
      throw req.ykError("Unable to create pdf1");
    }

    req.flash("success", "Create pdf successfully!");

    res.send({
      status: 200,
      uploadData: `${req.protocol}://${req.get("host")}/documents/output${req.params.id
        }.pdf`,
    });
  } catch (err) {
    console.log(err.message);
    req.flash("error", err.message || "Something went wrong!");
    return res.send({ status: false, err });
  }
});
router.route("/changeStatus").patch(isCompany, async (req, res) => {
  try {
    const updata = { $set: { status: req.body.status } };

    const data = await Vacancy.findByIdAndUpdate(req.body.id, updata);

    if (!data) {
      return res.status(500).send({
        status: false,
        message: "Can't update status of this job post",
      });
    }

    return res.status(200).send({ status: true, data: data });
  } catch (err) {
    console.log(err.message);
    req.flash("error", err.message || "Something went wrong!");
    return res.status(500).send({ status: false, message: err.message });
  }
});

router.get('/getCreditCount', [isCompany, authenti], async (req, res) => {
  let user = req.companyUser
  let company = await Company.findOne({ ...companyUserMatch(user), status: true, isDeleted: false })
  if (!company) {
    return res.status(400).send({ status: false, msg: "Company not found!" })
  }
  res.status(200).send({ status: true, credit: company.creditLeft })
})

router.get('/onGoingHiring', [isCompany], async (req, res) => {
  try {
    let menu = 'ongoing-candidates'
    let { status } = req.query
    let data = req.query
    let filter = {
      '$and': [{ status: { $nin: ['shortlisted', 'Shortlisted', 'rejected'] } }]
    }
    if (status) {
      filter['status'] = status,
        filter['isDeleted'] = false
    }
    let user = req.companyUser
    let company = await Company.findOne({ ...companyUserMatch(user), status: true, isDeleted: false })
    if (!company) {
      throw req.ykError("Company is disabled!");
    }
    filter['company'] = company._id

    let numberCheck = isNaN(data?.name)
    let candidateFilter = {}
    let candName = ''

    var format = `/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]+/;`;
    data?.name?.split('').some(char => {
      if (!format.includes(char))
        candName += char
    })

    if (candName && numberCheck) {
      candidateFilter["$or"] = [
        { "candidate.0.name": { "$regex": candName, "$options": "i" } },
      ]
    }
    if (candName && !numberCheck) {
      candidateFilter["$or"] = [
        { "candidate.0.name": { "$regex": candName, "$options": "i" } },
        { "candidate.0.mobile": Number(candName) },
        { "candidate.0.whatsapp": Number(candName) }
      ]
    }
    let ongoingCandidates = await HiringStatus.aggregate([
      { '$match': filter },
      {
        '$addFields': {
          _candidateId: {
            $convert: {
              input: '$candidate',
              to: 'objectId',
              onError: '$candidate',
              onNull: null,
            },
          },
        },
      },
      {
        '$lookup': {
          from: 'candidates',
          localField: '_candidateId',
          foreignField: '_id',
          as: 'candidate'
        }
      },
      { '$match': { 'candidate.0': { $exists: true } } },
      { '$match': candidateFilter },
      {
        '$lookup': {
          from: 'subqualifications',
          localField: 'candidate.0.qualifications.0.subQualification',
          foreignField: '_id',
          as: 'subQual'
        }
      },
      {
        '$lookup': {
          from: 'vacancies',
          localField: 'candidate.0.appliedJobs',
          foreignField: '_id',
          as: 'appliedJobs'
        }
      },
      {
        '$project': {
          'appliedJobs': {
            '$filter': {
              input: "$appliedJobs",
              as: "item",
              cond: { $eq: ["$$item._company", company._id] }
            }
          },
          'candidate': 1,
          'status': 1
        }
      }
    ])

    let qualifications = await Qualification.find({ status: true }).select('_id name').sort({ level: 1, name: 1 })
    res.render(`${req.vPath}/app/corporate/onGoingHiring`, {
      menu,
      ongoingCandidates,
      qualifications,
      status,
      data
    });
  }
  catch (err) {
    console.log(err)
    req.flash("error", err.message || "Something went wrong!");
    res.render(`${req.vPath}/app/corporate/onGoingHiring`, {
      menu: 'ongoing-candidates',
      ongoingCandidates: [],
      qualifications: [],
      status: '',
      error: err.message
    });
  }

})

router.get('/getCoinOffers', [isCompany, authenti], async (req, res) => {
  let offers = await coinsOffers.find({ forCandidate: false, status: true, isDeleted: false, activeTill: { $gte: moment().startOf('day') } }).select('displayOffer payAmount').sort({ payAmount: -1 }).limit(3)
  res.status(200).send(offers)
})

router.post('/payment', [isCompany, authenti], async (req, res) => {
  let { offerId, amount } = req.body
  console.log(offerId, "company's offerId for the coins")

  let company = await Company.findOne({ ...companyUserMatch(req.companyUser), status: true, isDeleted: false }).populate({ path: '_concernPerson', select: 'mobile' }).select('name _concernPerson email')
  let instance = new Razorpay({
    key_id: apiKey,
    key_secret: razorSecretKey
  })
  let options = {
    amount: amount * 100,
    currency: "INR",
    notes: { 'company': `${company._id}`, 'offer': `${offerId}`, 'name': `${company.name}`, 'mobile': `${req.session.user.mobile}` }
  };
  console.log(options.notes, 'notes to be saved in the razorpay details')
  console.log(options, 'options to be saved in the razorpay details')

  instance.orders.create(options, async function (err, order) {
    if (err) {
      console.log('Error>>>>>>>>>>>>>>>>', err)
      return res.send({ status: false, message: err.description })
    }
    console.log(order, '<<<<<<<<<<<<<<<< order details')
    res.send({ order: order, company: company })
  });
})

router.post('/paymentStatus', [isCompany, authenti], async (req, res) => {
  let { paymentId, _company, _offer, orderId, amount, code } = req.body
  console.log(_offer, '<<<<<<<< offerId in the payment status')

  let offerDetails = await coinsOffers.findOne({ _id: _offer })
  console.log(offerDetails, '<<<<<<<<<<<<<<<<< offerDetails')

  let addPayment = {
    paymentId,
    orderId,
    amount,
    coins: offerDetails.getCoins,
    _company,
    _offer
  }
  let alreadyAllocated = await PaymentDetails.findOne({ paymentId, _company })
  if (alreadyAllocated) {
    return res.status(400).send({ status: false, msg: 'Already Allocated!' })
  }
  console.log('coins allocation start', addPayment)
  let instance = new Razorpay({
    key_id: apiKey,
    key_secret: razorSecretKey
  })
  instance.payments.fetch(paymentId, { "expand[]": "offers" }).then(
    async (data) => {
      await PaymentDetails.create({ ...addPayment, paymentStatus: data.status })
      if (data.status == 'captured') {
        await Company.findOneAndUpdate({ _id: _company },
          { $inc: { availableCredit: offerDetails.getCoins, creditLeft: offerDetails.getCoins } })
        await coinsOffers.findOneAndUpdate({ _id: _offer }, { $inc: { availedCount: 1 } })
        const voucher = await Vouchers.findOne({ code, status: true, isDeleted: false, activeTill: { $gte: moment().utcOffset('+05:30') }, activationDate: { $lte: moment().utcOffset('+05:30') } })
        if (voucher) {
          const voucherUse = await VoucherUses.create({
            _company: _company,
            _voucher: voucher._id
          })
          let updateVoucher = await Vouchers.findOneAndUpdate({ _id: voucher._id, status: true, isDeleted: false }, { $inc: { availedCount: 1 } }, { new: true })
        }
        res.send({ status: true, msg: 'Success' })
      } else {
        res.send({ status: false, msg: 'Failed' })
      }
    })
})

router.get('/Coins', [isCompany], async (req, res) => {
  let company = await Company.findOne({ ...companyUserMatch(req.companyUser), status: true, isDeleted: false }).select('_id')
  let populate = {
    path: '_offer',
    select: 'displayOffer'
  }
  let latestTransactions = await PaymentDetails.find({ _company: company._id }).populate(populate).sort({ createdAt: -1 })
  let coinOffers = await coinsOffers.find({ forCandidate: false, isDeleted: false, status: true, activeTill: { $gte: moment().startOf('day') } })
  res.render(`${req.vPath}/app/corporate/miPieCoins`, {
    menu: 'miPieCoins', latestTransactions, coinOffers
  })
})

router.post("/candidate/bulkStatusUpdate", [isCompany, authenti], async (req, res) => {
  const user = req.companyUser;
  let smsCount;
  if (env.toLowerCase() != 'production') {
    smsCount = 2
  }
  const { status, job, comment, concernedPerson, candidateIds, count } = req.body;

  if (!status) {
    return res.status(400).send({ status: false, message: "Status has to be selected" });
  }
  const company = await Company.findOne({ ...companyUserMatch(user), status: true, isDeleted: false });
  if (!company) {
    return res.status(400).send({ status: false, message: "No such Company Found!" })
  }

  let hiringDetails = {
    company: company._id,
    status,
  }
  if (status == 'rejected') {
    hiringDetails['isRejected'] = true
  }
  if (job) {
    hiringDetails["job"] = job
  }
  if (comment) {
    hiringDetails["comment"] = comment
  }
  if (concernedPerson) {
    hiringDetails['concernedPerson'] = concernedPerson
  }

  let obj, newData = [];
  candidateIds.forEach((i) => {
    obj = { ...hiringDetails }
    obj["candidate"] = i
    newData.push(obj)
  })

  let coins = await CoinsAlgo.findOne({})
  if (!company.creditLeft || company.creditLeft < coins.shortlist * count) {
    return res
      .send({ status: false, message: "Insufficent Coins!" });
  }
  else {
    let shortlist = await Company.findOneAndUpdate(
      { _concernPerson: user },
      { $addToSet: { unmasked: candidateIds }, $inc: { creditLeft: - coins.shortlist * count } },
      { upsert: true, new: true }
    );
    if (!shortlist) {
      return res
        .status(400)
        .send({ status: false, message: "Unmasking Failed!" });
    } else {
      const result = await HiringStatus.insertMany(newData)
      if (!result) {
        return res.status(400).send({ status: false, message: "Can't Update status" })
      }
      const candidates = await Candidate.find({ _id: { $in: candidateIds } }).select('mobile name').limit(smsCount)

      let recipients = []
      candidates.forEach((i) => {
        let data = {}
        let phone = '91' + i.mobile.toString();
        let num = parseInt(phone)
        data["mobiles"] = num
        data["candidatename"] = i.name
        data["companyname"] = company.name

        recipients.push(data)
      })
      let body = { recipients }

      if (status == 'shortlisted') {
        body["flow_id"] = msg91ShortlistedTemplate
      }
      else if (status == 'rejected') {
        body["flow_id"] = msg91Rejected
      }
      else if (status == 'hired') {
        body["flow_id"] = msg91Hired
      }
      else if (status == 'on hold') {
        body["flow_id"] = msg91OnHoldTemplate
      }
      const data = sendSms(body);
      return res.status(200).send({ status: true, message: data.type });
    }
  }
});
router.put("/checkvoucher", [isCompany, authenti], async (req, res) => {
  try {
    let { code, amount, offerId } = req.body
    const voucher = await Vouchers.findOne({ code, status: true, isDeleted: false, forCandidates: false, activeTill: { $gte: moment().utcOffset('+05:30') }, activationDate: { $lte: moment().utcOffset('+05:30') } });
    if (voucher) {
      const type = voucher.voucherType;
      const company = await Company.findOne({ ...companyUserMatch(req.session.user._id), status: true, isDeleted: false })
      const voucherUse = await VoucherUses.findOne({ _voucher: voucher._id, _company: company._id, status: true, isDeleted: false })
      if (voucherUse || !company) {
        return res.send({ status: false, message: `Voucher does not exist!` })
      }
      if (type == 'Percentage') {
        const value = voucher.value;
        const moneyDeducted = (amount * value) / 100;
        amount = amount - moneyDeducted
      } else {
        const value = voucher.value;
        amount = amount - value
      }
      if (amount > 0) {
        return res.send({ status: true, message: `Code successfully applied`, amount })
      }
      if (amount == 0) {
        let offerDetails = await coinsOffers.findOne({ _id: offerId });
        let companyUpdate = await Company.findByIdAndUpdate(
          { _id: company._id },
          {
            $inc: {
              availableCredit: offerDetails.getCoins,
              creditLeft: offerDetails.getCoins,
            },
          }
        );
        await PaymentDetails.create({
          paymentId: new ObjectId(),
          orderId: new ObjectId(),
          amount,
          coins: offerDetails.getCoins,
          _company: company._id,
          _offer: offerId,
          comments: "free offer availed",
          paymentStatus: 'captured',
        });
        await coinsOffers.findOneAndUpdate(
          { _id: offerId },
          { $inc: { availedCount: 1 } }
        );
        if (voucher._id) {
          const voucherUsed = await VoucherUses.create({ _company: company._id, _voucher: voucher._id })
          if (!voucherUsed) {
            return res.send({ status: false, message: "Unable to apply Voucher" })
          }
          let updateVoucher = await Vouchers.findOneAndUpdate({ _id: voucher._id, status: true, isDeleted: false }, { $inc: { availedCount: 1 } }, { new: true })
          res.status(200).send({ status: true, message: 'Voucher Applied', amount })
        }
      }
    } else {
      return res.send({ status: false, message: `Voucher does not exist!` })
    }
  } catch (err) {
    console.log("error", err);
    return res.send({ status: false, message: err.message })
  }
})
router.get('/nearbyCandidates', [isCompany], async (req, res) => {
  try {
    let qualification = await Qualification.find({ status: true }).sort({ level: 1, name: 1 });
    let subQualification = await SubQualification.find({ status: true })
    let skills = await Skill.find({ status: true })
    let state = await State.find({ countryId: "101", status: { $ne: false } });
    let company = await Company.findOne({ ...companyUserMatch(req.companyUser) }).select('_id')
    let today = moment().startOf('day').toDate()
    let vacancies = await Vacancy.find({ _company: company._id, location: { $exists: true }, status: true, validity: { $gte: today } }).select('location title')
    res.render(`${req.vPath}/app/corporate/nearbyCandidates`, {
      menu: "nearbyCandidates", skills, state, subQualification, qualification, jdLocation: vacancies
    });
  } catch (err) {
    console.log(err.message);
    req.flash("error", err.message || "Something went wrong!");
    return res.send({ status: "failure", error: "Something went wrong!" });
  }
})

router.get(
  "/getNearbyCandidatesForMap",
  [isCompany],
  async (req, res) => {
    try {
      const user = req.companyUser;
      const company = await Company.findOne({ ...companyUserMatch(user) });
      if (!company.latitude || !company.longitude) {
        req.flash("error", "Add Your Current Location!");
        return res.send({ candidates: [], nearest: {}, status: false })
      }
      let lat = Number(company.latitude);
      let long = Number(company.longitude);
      const { highestQualification, subQualification, experience, gender, state, city, techSkills, nonTechSkills, jdLocation } = req.query
      let filter = {}
      if (highestQualification) {
        filter['highestQualification'] = highestQualification
      }
      if (state) {
        filter["locationPreferences"] = { $elemMatch: { state: new mongoose.Types.ObjectId(state) } }
      }
      if (city) {
        filter["locationPreferences"] = { $elemMatch: { city: new mongoose.Types.ObjectId(city) } }
      }
      if (experience) {
        filter['totalExperience'] = { $gte: Number(experience) }
      }
      if (gender) {
        filter['sex'] = gender
      }
      if (techSkills) {
        filter["techSkills"] = { $elemMatch: { id: new mongoose.Types.ObjectId(techSkills) } }
      }
      if (nonTechSkills) {
        filter["nonTechSkills"] = { $elemMatch: { id: new mongoose.Types.ObjectId(nonTechSkills) } }
      }
      if (subQualification) {
        filter["qualifications"] = { $elemMatch: { subQualification: new mongoose.Types.ObjectId(subQualification) } }
      }
      if (jdLocation) {
        let loc = jdLocation.split(',')
        long = Number(loc[0])
        lat = Number(loc[1])
      }
      let candidates;
      try {
        candidates = await Candidate.aggregate([
          {
            $geoNear: {
              near: { type: "Point", coordinates: [long, lat] },
              distanceField: "distance",
              maxDistance: Infinity,
              query: { location: { $exists: true } },
              key: "location",
            },
          },
          { $match: filter },
          {
            $lookup: {
              from: 'qualifications',
              localField: 'highestQualification',
              foreignField: '_id',
              as: 'highestQualification'
            }
          }
        ]);
      } catch (geoError) {
        console.warn('getNearbyCandidatesForMap geoNear failed, falling back:', geoError.message);
        try {
          await Candidate.collection.createIndex({ location: '2dsphere' });
        } catch (indexError) {
          console.warn('Could not create candidates location 2dsphere index:', indexError.message);
        }
        candidates = await Candidate.aggregate([
          { $match: { location: { $exists: true }, ...filter } },
          { $addFields: { distance: null } },
          {
            $lookup: {
              from: 'qualifications',
              localField: 'highestQualification',
              foreignField: '_id',
              as: 'highestQualification'
            }
          }
        ]);
      }
      let nearest = candidates[0]
      if (candidates.length < 1) {
        nearest = {
          location: {
            coordinates: [long, lat]
          }
        }
      }
      res.send({ candidates, nearest });
    } catch (error) {
      console.error('getNearbyCandidatesForMap error:', error);
      res.status(500).send({ candidates: [], nearest: {}, status: false, message: error.message });
    }
  }
)
router.route('/notifications').get([isCompany], async (req, res) => {
  try {
    const menu = 'Notifications'
    const company = await Company.findOne({ ...companyUserMatch(req.session.user._id),
    })
    if (!company) {
      req.flash("error", "Company doesn't exists!");
      return res.status(404).send({ status: false, message: "Company doesn't exists!" })
    }
    const notificationsms = await Notification.find({ _company: company._id });
    const notificationsUpdate = await Notification.updateMany({ _company: company._id, isRead: false }, { $set: { isRead: true } })
    return res.render(`${req.vPath}/app/corporate/Notifications`, { menu, notificationsms })
  }
  catch (err) {
    console.log("err", err)
    return res.status(500).send({ status: false, message: err.message })
  }
})

router.get('/notificationCount', [isCompany, authenti], async (req, res) => {
  try {
    const company = await Company.findOne({ ...companyUserMatch(req.session.user._id),
    })
    if (!company) {
      return res.status(404).send({ status: false, message: "Company doesn't exists!" })
    }
    const notifications = await Notification.find({ _company: company._id, isRead: false }).countDocuments();

    res.send({ status: true, count: notifications })
  }
  catch (err) {
    console.log(err);
    return res.status(500).send({ status: false, message: err.message })
  }
})

router.get('/interested-candidates', isCompany, async (req, res) => {
  try {
    const company = await Company.findOne({ ...companyUserMatch(req.session.user._id),
    }).select("_id name companyExecutives")

    let menu = 'interested-candidates'
    let populate = [
      {
        path: '_job',
        select: 'title displayCompanyName'
      },
      {
        path: '_candidate',
        model: 'CandidateProfile',
        select: 'name mobile email sex dob totalExperience highestQualification qualifications',
        populate: [
          {
            path: 'highestQualification',
            select: 'name',
            model: 'Qualification'
          }]
      },
      {
        path: 'leadStatus',
        select: 'title milestone substatuses',
        model: 'CompanyStatus',
        populate: { path: 'milestone', select: 'title', model: 'CompanyMilestone' },
      },
      {
        path: 'leadMilestone',
        select: 'title submilestones',
        model: 'CompanyMilestone',
      },
      {
        path: 'leadOwner',
        select: 'name',
      }
    ];

    const p = parseInt(req.query.page);
    const page = p || 1;
    const perPage = 20;

    await backfillCompanyLeadOwners(company._id);
    const leadScope = await leadScopeFor(req);

    // Unique students (one card each), newest application first.
    const uniqueCandidates = await AppliedJobs.aggregate([
      { $match: { _company: company._id, isDeleted: { $ne: true }, ...leadScope } },
      ...withExistingCandidateStages,
      { $sort: { createdAt: -1 } },
      {
        $group: {
          _id: '$_candidate',
          latestAt: { $first: '$createdAt' },
          applicationIds: { $push: '$_id' },
        },
      },
      { $sort: { latestAt: -1 } },
    ]);
    const count = uniqueCandidates.length;
    const totalPages = Math.ceil(count / perPage) || 1;
    const pageSlice = uniqueCandidates.slice(perPage * page - perPage, perPage * page);
    const pageApplicationIds = pageSlice.flatMap((row) => row.applicationIds || []);

    let appliedCandidates = pageApplicationIds.length
      ? await AppliedJobs.find({ _id: { $in: pageApplicationIds } })
        .populate(populate)
        .sort({ createdAt: -1 })
      : [];

    // अब हर candidate के लिए hiringStatus और masked flag जोड़ें
    const appliedCandidatesWithMasked = await Promise.all(
      appliedCandidates.map(async (applied) => {
        const candidate = applied._candidate;
        let masked = false;
        let hiringStatus = null;

        if (!candidate) {
          masked = true;
        } else {
          const candidateId = mongoose.Types.ObjectId.isValid(candidate._id)
            ? new mongoose.Types.ObjectId(candidate._id)
            : candidate._id;

          const companyId = mongoose.Types.ObjectId.isValid(company._id)
            ? new mongoose.Types.ObjectId(company._id)
            : company._id;

          hiringStatus = await HiringStatus.findOne({
            candidate: candidateId,
            company: companyId,
            isDeleted: false
          });

          if (!hiringStatus) {
            masked = true;
          }
        }

        const plain = applied.toObject ? applied.toObject() : applied;
        const statusDoc = plain.leadStatus && plain.leadStatus.title ? plain.leadStatus : null;
        const subStatus = statusDoc && plain.leadSubstatus
          ? (statusDoc.substatuses || []).find((item) => String(item._id) === String(plain.leadSubstatus))
          : null;
        return {
          ...plain,
          leadOwnerName: plain.leadOwner && plain.leadOwner.name ? plain.leadOwner.name : '',
          masked,
          hiringStatus: hiringStatus || null,
          performance: {
            statusId: statusDoc ? String(statusDoc._id) : '',
            status: statusDoc ? statusDoc.title : 'Not set',
            aiStatus: 'N/A',
            subStatusId: subStatus ? String(subStatus._id) : '',
            subStatus: subStatus ? subStatus.title : 'N/A',
            ...leadMilestonePerformance(plain, statusDoc),
          },
        };
      })
    );

    appliedCandidates = groupApplicationsByCandidate(appliedCandidatesWithMasked, {
      companyFallbackName: company.name,
    });

    return res.render(`${req.vPath}/app/corporate/interestedCandidates.ejs`, {
      menu,
      appliedCandidates,
      company,
      totalPages,
      page
    })
  }
  catch (err) {
    console.log(err)
    req.flash(err.message)
    return res.redirect("back")
  }
})

// router.post("/candidate/rejectedCand", [isCompany, authenti], async (req, res) => {
//   const user = req.companyUser;
//   const { candidate, status, job, comment, eventDate, concernedPerson } = req.body;
//   if (!candidate || !status) {
//     return res
//       .status(400)
//       .send({ status: false, msg: "Status has to be selected !" });
//   }
//   const company = await Company.findOne({ ...companyUserMatch(user), status: true, isDeleted: false });
//   if (!company) {
//     return res.status(400).send({ status: false, msg: "No such Company Found!" })
//   }
//   let hiringDetails = {
//     candidate,
//     company: company._id,
//     status,
//     isDeleted: false,
//     isRejected : true
//   }
//   if (job) {
//     hiringDetails["job"] = job
//   }
//   if (comment) {
//     hiringDetails["comment"] = comment
//   }
//   if (eventDate) {
//     hiringDetails['eventDate'] = eventDate
//   }
//   if (concernedPerson) {
//     hiringDetails['concernedPerson'] = concernedPerson
//   }
//   const candidateDetails = await Candidate.findOne({ _id: candidate, isDeleted: false, status: true }).select("name mobile")
//   if (!candidateDetails) {
//     return res.status(404).send({ status: false, message: "Candidate doesn't exist" })
//   }
//   const candidateStatus = await HiringStatus.create(hiringDetails)

//   if (!candidateStatus) {
//     return res.status(400).send({ status: false, message: "Can't Update Candidate Hiring Status" })
//   }

//   let phone = '91' + candidateDetails.mobile.toString();
//   let num = parseInt(phone)
//   let body = {
//     recipients: [
//       {
//         mobiles: num,
//         candidatename: candidateDetails.name,
//         companyname: company.name
//       }
//     ]
//   }
//   if (status == 'rejected') {
//     body["flow_id"] = msg91Rejected
//   }

//   const data = sendSms(body);
//   let dataNew = {
//     title: 'Candidate Status Update',
//     message: `You have ${status} for ${candidateDetails.name}`,
//     _company: company._id,
//     source: 'System'
//   }
//   await sendNotification(dataNew)
//   return res.status(200).send({ status: true, msg: data.type });
// });


router.use(require('./companyCatalog'));
router.use('/users', require('./companyUsers'));
router.use(require('./companyAccessManagementPages'));
router.use(require('./companyJobAssignmentRule'));

module.exports = router;
