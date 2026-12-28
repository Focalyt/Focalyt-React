const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const {
  isCompany,
  hasCompanyPermission,
  findCompanyByUserId,
} = require('../../../helpers');
const JobAssignmentRule = require('../../models/jobAssignmentRule');
const Vacancy = require('../../models/vacancy');
const JobCategory = require('../../models/jobCategory');
const User = require('../../models/users');
const Company = require('../../models/company');
const { applyRuleScope, reapplyCompanyJobRules } = require('../../../helpers/jobRuleMatch');

const pagePath = (suffix = '') =>
  `${process.env.MIPIE_BACKEND_URL || ''}/company/jobAssignmentRule${suffix}`;

function companyMemberIds(company) {
  const ids = new Set();
  if (company?._concernPerson) ids.add(String(company._concernPerson));
  (company?.companyUsers || []).forEach((entry) => {
    if (entry?._id) ids.add(String(entry._id));
  });
  return [...ids];
}

function asArray(value) {
  if (value == null || value === '') return [];
  return Array.isArray(value) ? value : [value];
}

function normalizeCriteria(type, values, defaultType) {
  const nextType = type === 'any' ? 'any' : (type === 'includes' ? 'includes' : defaultType);
  return {
    type: nextType,
    values: nextType === 'includes'
      ? asArray(values).map(String).filter((id) => mongoose.Types.ObjectId.isValid(id))
      : [],
  };
}

function populateRule(query) {
  return query
    .populate('jobCategory.values', 'name')
    .populate('jobName.values', 'title')
    .populate('assignedHrs', 'name email')
    .populate('createdBy', 'name email')
    .populate('modifiedBy', 'name email');
}

async function loadCompanyContext(req) {
  const company = req.company || (await findCompanyByUserId(req.user._id));
  if (!company?._id) return null;
  return Company.findById(company._id).select('_id name _concernPerson companyUsers').lean();
}

async function loadCompanyHrs(company) {
  const ids = companyMemberIds(company);
  if (!ids.length) return [];
  return User.find({
    _id: { $in: ids },
    role: 1,
    isDeleted: { $ne: true },
    status: { $ne: false },
  })
    .select('name email')
    .sort({ name: 1 })
    .lean();
}

async function loadCompanyJobs(companyId, categoryIds = []) {
  const filter = {
    _company: companyId,
    status: true,
    postedFrom: { $ne: 'college' },
  };
  if (categoryIds.length) filter._jobCategory = { $in: categoryIds };
  return Vacancy.find(filter)
    .select('_id title _jobCategory')
    .sort({ title: 1 })
    .lean();
}

function parseRuleBody(body) {
  const jobCategory = normalizeCriteria(body.jobCategoryType, body.jobCategory, 'includes');
  const jobName = normalizeCriteria(body.jobNameType, body.jobName, 'any');
  const assignedHrs = asArray(body.assignedHrs)
    .map(String)
    .filter((id) => mongoose.Types.ObjectId.isValid(id));
  return {
    ruleName: String(body.ruleName || '').trim(),
    jobCategory,
    jobName,
    assignedHrs,
  };
}

async function validateCompanyRule({ company, payload, ruleId }) {
  if (!payload.ruleName) return 'Rule name is required';
  if (payload.jobCategory.type === 'includes' && !payload.jobCategory.values.length) {
    return 'Select at least one job category';
  }
  if (payload.jobName.type === 'includes' && !payload.jobName.values.length) {
    return 'Select at least one job name';
  }
  if (!payload.assignedHrs.length) return 'Select at least one HR';

  const allowedHrIds = new Set(companyMemberIds(company));
  if (payload.assignedHrs.some((id) => !allowedHrIds.has(String(id)))) {
    return 'HR must belong to this company';
  }

  if (payload.jobName.type === 'includes') {
    const jobs = await Vacancy.find({
      _id: { $in: payload.jobName.values },
      _company: company._id,
      postedFrom: { $ne: 'college' },
    }).select('_id').lean();
    if (jobs.length !== payload.jobName.values.length) {
      return 'Job names must belong to this company';
    }
  }

  const duplicate = await JobAssignmentRule.findOne({
    company: company._id,
    ...(ruleId ? { _id: { $ne: ruleId } } : {}),
    ruleName: { $regex: new RegExp(`^${payload.ruleName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
  }).select('_id').lean();
  if (duplicate) return 'Rule with this name already exists';
  return '';
}

router.get('/jobAssignmentRule', isCompany, async (req, res) => {
  try {
    if (!hasCompanyPermission(req.user, 'can_view_jobs')) {
      req.flash('error', 'Insufficient permissions');
      return res.redirect(`${process.env.MIPIE_BACKEND_URL}/company/dashboard`);
    }

    const company = await loadCompanyContext(req);
    if (!company) {
      req.flash('error', 'Company not found');
      return res.redirect(`${process.env.MIPIE_BACKEND_URL}/company/dashboard`);
    }

    await reapplyCompanyJobRules(company._id);

    const [rules, categories, jobs, hrs] = await Promise.all([
      populateRule(JobAssignmentRule.find({ company: company._id })).sort({ createdAt: -1 }).lean(),
      JobCategory.find({ status: true }).select('name').sort({ name: 1 }).lean(),
      loadCompanyJobs(company._id),
      loadCompanyHrs(company),
    ]);

    return res.render(`${req.vPath}/app/corporate/jobAssignmentRule`, {
      menu: 'jobAssignmentRule',
      company,
      rules,
      categories,
      jobs,
      hrs,
      canManage: hasCompanyPermission(req.user, 'can_add_jobs') || hasCompanyPermission(req.user, 'can_edit_jobs'),
      notice: req.query.notice || req.flash('success')?.[0] || '',
      error: req.query.error || req.flash('error')?.[0] || '',
    });
  } catch (error) {
    console.error('[Company JobRule] page error:', error);
    req.flash('error', 'Unable to load job assignment rules');
    return res.redirect(`${process.env.MIPIE_BACKEND_URL}/company/dashboard`);
  }
});

router.get('/jobAssignmentRule/job-names', isCompany, async (req, res) => {
  try {
    const company = await loadCompanyContext(req);
    if (!company) return res.status(404).json({ status: false, message: 'Company not found' });

    const categoryIds = String(req.query.categoryIds || '')
      .split(',')
      .map((id) => id.trim())
      .filter((id) => mongoose.Types.ObjectId.isValid(id));
    const jobs = await loadCompanyJobs(company._id, categoryIds);
    return res.json({
      status: true,
      data: jobs.map((job) => ({
        _id: job._id,
        title: job.title,
        _jobCategory: job._jobCategory,
      })),
    });
  } catch (error) {
    console.error('[Company JobRule] job names error:', error);
    return res.status(500).json({ status: false, message: 'Failed to fetch job names' });
  }
});

router.post('/jobAssignmentRule', isCompany, async (req, res) => {
  try {
    if (!hasCompanyPermission(req.user, 'can_add_jobs') && !hasCompanyPermission(req.user, 'can_edit_jobs')) {
      return res.redirect(pagePath('?error=' + encodeURIComponent('Insufficient permissions')));
    }
    const company = await loadCompanyContext(req);
    if (!company) return res.redirect(pagePath('?error=' + encodeURIComponent('Company not found')));

    const payload = parseRuleBody(req.body);
    const invalid = await validateCompanyRule({ company, payload });
    if (invalid) return res.redirect(pagePath('?error=' + encodeURIComponent(invalid)));

    const rule = await JobAssignmentRule.create({
      company: company._id,
      ruleName: payload.ruleName,
      jobCategory: payload.jobCategory,
      jobName: payload.jobName,
      assignedHrs: payload.assignedHrs,
      status: 'Active',
      createdBy: req.user._id,
    });
    await applyRuleScope(rule);
    return res.redirect(pagePath('?notice=' + encodeURIComponent('Job assignment rule created')));
  } catch (error) {
    console.error('[Company JobRule] create error:', error);
    return res.redirect(pagePath('?error=' + encodeURIComponent('Failed to create rule')));
  }
});

router.post('/jobAssignmentRule/:id', isCompany, async (req, res) => {
  try {
    if (!hasCompanyPermission(req.user, 'can_edit_jobs') && !hasCompanyPermission(req.user, 'can_add_jobs')) {
      return res.redirect(pagePath('?error=' + encodeURIComponent('Insufficient permissions')));
    }
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.redirect(pagePath('?error=' + encodeURIComponent('Invalid rule')));
    }
    const company = await loadCompanyContext(req);
    if (!company) return res.redirect(pagePath('?error=' + encodeURIComponent('Company not found')));

    const existing = await JobAssignmentRule.findOne({ _id: req.params.id, company: company._id });
    if (!existing) return res.redirect(pagePath('?error=' + encodeURIComponent('Rule not found')));

    const payload = parseRuleBody(req.body);
    const invalid = await validateCompanyRule({ company, payload, ruleId: existing._id });
    if (invalid) return res.redirect(pagePath('?error=' + encodeURIComponent(invalid)));

    existing.ruleName = payload.ruleName;
    existing.jobCategory = payload.jobCategory;
    existing.jobName = payload.jobName;
    existing.assignedHrs = payload.assignedHrs;
    existing.modifiedBy = req.user._id;
    await existing.save();
    await applyRuleScope(existing);
    return res.redirect(pagePath('?notice=' + encodeURIComponent('Job assignment rule updated')));
  } catch (error) {
    console.error('[Company JobRule] update error:', error);
    return res.redirect(pagePath('?error=' + encodeURIComponent('Failed to update rule')));
  }
});

router.post('/jobAssignmentRule/:id/status', isCompany, async (req, res) => {
  try {
    if (!hasCompanyPermission(req.user, 'can_edit_jobs') && !hasCompanyPermission(req.user, 'can_add_jobs')) {
      return res.redirect(pagePath('?error=' + encodeURIComponent('Insufficient permissions')));
    }
    const company = await loadCompanyContext(req);
    const status = req.body.status === 'Inactive' ? 'Inactive' : 'Active';
    const rule = await JobAssignmentRule.findOneAndUpdate(
      { _id: req.params.id, company: company._id },
      { status, modifiedBy: req.user._id },
      { new: true }
    );
    if (!rule) return res.redirect(pagePath('?error=' + encodeURIComponent('Rule not found')));
    await applyRuleScope(rule);
    return res.redirect(pagePath('?notice=' + encodeURIComponent(`Rule ${status.toLowerCase()}`)));
  } catch (error) {
    console.error('[Company JobRule] status error:', error);
    return res.redirect(pagePath('?error=' + encodeURIComponent('Failed to update status')));
  }
});

router.post('/jobAssignmentRule/:id/delete', isCompany, async (req, res) => {
  try {
    if (!hasCompanyPermission(req.user, 'can_edit_jobs') && !hasCompanyPermission(req.user, 'can_delete_jobs')) {
      return res.redirect(pagePath('?error=' + encodeURIComponent('Insufficient permissions')));
    }
    const company = await loadCompanyContext(req);
    const rule = await JobAssignmentRule.findOneAndDelete({ _id: req.params.id, company: company._id });
    if (!rule) return res.redirect(pagePath('?error=' + encodeURIComponent('Rule not found')));
    await applyRuleScope(rule);
    return res.redirect(pagePath('?notice=' + encodeURIComponent('Job assignment rule deleted')));
  } catch (error) {
    console.error('[Company JobRule] delete error:', error);
    return res.redirect(pagePath('?error=' + encodeURIComponent('Failed to delete rule')));
  }
});

module.exports = router;
