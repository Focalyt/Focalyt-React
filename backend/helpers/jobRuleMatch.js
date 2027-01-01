const mongoose = require('mongoose');
const { mapCollegeOwnerToCompanyMember } = require('./companyLeadOwnerMap');

require('../controllers/models/jobAssignmentRule');
require('../controllers/models/vacancy');
require('../controllers/models/users');
require('../controllers/models/college');
require('../controllers/models/company');
require('../controllers/models/appliedJobs');

const MATCH_FIELDS = '_id title hr _jobCategory collegeAcNo _company postedFrom center';

const toIdString = (value) => {
  if (value == null || value === '') return null;
  const id = typeof value === 'object' ? (value._id || value.id) : value;
  if (!id || !mongoose.Types.ObjectId.isValid(String(id))) return null;
  return String(id);
};

const idList = (values) => (values || []).map(toIdString).filter(Boolean);

const collegeRuleFilter = () => ({
  $or: [{ company: { $exists: false } }, { company: null }],
});

const companyRuleFilter = (companyId) => ({
  company: companyId,
});

// 3 = this job id, 2 = this category, 1 = any job. 0 = rule does not apply.
const ruleScore = (rule, vacancy) => {
  if (!rule || rule.status === 'Inactive') return 0;

  const vacancyId = toIdString(vacancy?._id);
  const categoryId = toIdString(vacancy?._jobCategory);
  const jobNameType = rule.jobName?.type || 'any';
  const categoryType = rule.jobCategory?.type || 'includes';
  const nameIds = idList(rule.jobName?.values);
  const categoryIds = idList(rule.jobCategory?.values);

  const nameOk = jobNameType === 'includes'
    ? Boolean(vacancyId && nameIds.includes(vacancyId))
    : true;
  const categoryOk = categoryType === 'includes'
    ? Boolean(categoryId && categoryIds.includes(categoryId))
    : true;

  if (!nameOk || !categoryOk) return 0;
  if (jobNameType === 'includes') return 3;
  if (categoryType === 'includes') return 2;
  return 1;
};

const pickWinningRule = (rules, vacancy) => {
  let best = null;
  let bestScore = 0;
  let bestTime = 0;

  (rules || []).forEach((rule) => {
    const score = ruleScore(rule, vacancy);
    if (!score) return;
    const time = new Date(rule.updatedAt || rule.createdAt || 0).getTime();
    if (score > bestScore || (score === bestScore && time >= bestTime)) {
      best = rule;
      bestScore = score;
      bestTime = time;
    }
  });

  return best;
};

const loadCollegeActiveRules = async () => {
  const JobAssignmentRule = mongoose.model('JobAssignmentRule');
  return JobAssignmentRule.find({ status: 'Active', ...collegeRuleFilter() }).lean();
};

const loadCompanyActiveRules = async (companyId) => {
  if (!companyId) return [];
  const JobAssignmentRule = mongoose.model('JobAssignmentRule');
  return JobAssignmentRule.find({ status: 'Active', company: companyId }).lean();
};

const companyHasRules = async (companyId) => {
  if (!companyId) return false;
  const JobAssignmentRule = mongoose.model('JobAssignmentRule');
  const count = await JobAssignmentRule.countDocuments({ company: companyId });
  return count > 0;
};

const missingPostedFromClause = () => ({
  $or: [{ postedFrom: { $exists: false } }, { postedFrom: null }, { postedFrom: '' }],
});

const isCompanyVacancy = (vacancy) => {
  const companyId = toIdString(vacancy?._company);
  if (!companyId) return false;
  if (vacancy?.postedFrom === 'college') return false;
  if (vacancy?.postedFrom === 'company') return true;
  if (vacancy?.center) return false;
  return true;
};

const collegeVacancyFilter = () => ({
  postedFrom: { $ne: 'company' },
});

const companyVacancyFilter = (companyId) => ({
  _company: companyId,
  postedFrom: { $ne: 'college' },
});

const backfillVacancyPostedFrom = async () => {
  const Vacancy = mongoose.model('Vacancy');
  const User = mongoose.model('User');
  const JobAssignmentRule = mongoose.model('JobAssignmentRule');

  const missing = await Vacancy.find(missingPostedFromClause())
    .select('_id _company center hr')
    .lean();
  if (!missing.length) return { college: 0, company: 0 };

  const collegeHrIds = new Set(
    (await User.find({ role: 2 }).select('_id').lean()).map((user) => String(user._id))
  );
  const collegeRules = await JobAssignmentRule.find(collegeRuleFilter()).select('jobName.values').lean();
  const collegeRuledJobIds = new Set(collegeRules.flatMap((rule) => idList(rule.jobName?.values)));

  const collegeIds = [];
  const companyIds = [];
  missing.forEach((job) => {
    const hrId = toIdString(job.hr);
    const isCollege = Boolean(job.center)
      || Boolean(hrId && collegeHrIds.has(hrId))
      || collegeRuledJobIds.has(String(job._id))
      || !toIdString(job._company);
    if (isCollege) collegeIds.push(job._id);
    else companyIds.push(job._id);
  });

  if (collegeIds.length) {
    await Vacancy.updateMany({ _id: { $in: collegeIds } }, { $set: { postedFrom: 'college' } });
  }
  if (companyIds.length) {
    await Vacancy.updateMany({ _id: { $in: companyIds } }, { $set: { postedFrom: 'company' } });
  }

  console.log('[JobRule] backfilled postedFrom', {
    college: collegeIds.length,
    company: companyIds.length,
  });
  return { college: collegeIds.length, company: companyIds.length };
};

let postedFromBackfill = null;
const ensureVacancyPostedFromOnce = () => {
  if (!postedFromBackfill) {
    postedFromBackfill = backfillVacancyPostedFrom().catch((error) => {
      postedFromBackfill = null;
      console.error('[JobRule] postedFrom backfill failed:', error);
      return { college: 0, company: 0, error };
    });
  }
  return postedFromBackfill;
};

const usesCompanyRules = async (vacancy) => {
  await ensureVacancyPostedFromOnce();
  if (vacancy?._id && !vacancy.postedFrom) {
    const Vacancy = mongoose.model('Vacancy');
    const fresh = await Vacancy.findById(vacancy._id).select('postedFrom center _company').lean();
    if (fresh) {
      vacancy.postedFrom = fresh.postedFrom;
      vacancy.center = vacancy.center || fresh.center;
      vacancy._company = vacancy._company || fresh._company;
    }
  }
  return isCompanyVacancy(vacancy);
};

const loadActiveRulesForVacancy = async (vacancy) => {
  if (await usesCompanyRules(vacancy)) {
    return loadCompanyActiveRules(toIdString(vacancy._company));
  }
  return loadCollegeActiveRules();
};

const loadActiveRules = async () => loadCollegeActiveRules();

const pickRoundRobinHr = async (hrIds, usage) => {
  const unique = [...new Set((hrIds || []).map(toIdString).filter(Boolean))];
  if (unique.length === 0) return null;
  if (unique.length === 1) return unique[0];

  const Vacancy = mongoose.model('Vacancy');
  let best = unique[0];
  let bestScore = Infinity;

  for (const hrId of unique) {
    const used = usage?.get(hrId) || 0;
    const lastAssignment = await Vacancy.findOne({ 'hrAssignment._hr': hrId })
      .sort({ createdAt: -1 })
      .select('createdAt')
      .lean();
    const stamp = lastAssignment?.createdAt ? new Date(lastAssignment.createdAt).getTime() : 0;
    const score = used * 1e15 + stamp;
    if (score < bestScore) {
      best = hrId;
      bestScore = score;
    }
  }

  return best;
};

const collegeFallbackHr = async (vacancy) => {
  const collegeId = Array.isArray(vacancy?.collegeAcNo) && vacancy.collegeAcNo.length
    ? toIdString(vacancy.collegeAcNo[0])
    : null;
  if (!collegeId) return null;

  const College = mongoose.model('College');
  const college = await College.findById(collegeId).select('_concernPerson').lean();
  if (!college?._concernPerson?.length) return null;

  const defaultAdmin = college._concernPerson.find((person) => person.defaultAdmin === true);
  const fallback = defaultAdmin || college._concernPerson[0];
  return toIdString(fallback?._id);
};

const companyMemberIds = async (companyId) => {
  if (!companyId) return new Set();
  const Company = mongoose.model('Company');
  const company = await Company.findById(companyId).select('_concernPerson companyUsers').lean();
  const ids = new Set();
  if (company?._concernPerson) ids.add(String(company._concernPerson));
  (company?.companyUsers || []).forEach((entry) => {
    if (entry?._id) ids.add(String(entry._id));
  });
  return ids;
};

const companyFallbackHr = async (vacancy) => {
  const companyId = toIdString(vacancy?._company);
  if (!companyId) return null;

  const Company = mongoose.model('Company');
  const company = await Company.findById(companyId).select('_concernPerson companyUsers').lean();
  if (!company) return null;

  const defaultMember = (company.companyUsers || []).find((entry) => entry.defaultAdmin === true);
  return toIdString(defaultMember?._id || company._concernPerson);
};

const hrNameFor = async (hrId) => {
  if (!hrId) return null;
  const User = mongoose.model('User');
  const hrDetails = await User.findById(hrId).select('name').lean();
  return hrDetails?.name || 'Unknown';
};

const resolveWinningHr = async (vacancy, rules, usage = new Map()) => {
  const activeRules = rules || await loadActiveRulesForVacancy(vacancy);
  const winner = pickWinningRule(activeRules, vacancy);

  if (winner) {
    const hrIds = idList(winner.assignedHrs);
    const current = toIdString(vacancy?.hr);
    const hrId = current && hrIds.includes(current)
      ? current
      : await pickRoundRobinHr(hrIds, usage);

    if (hrId) usage.set(hrId, (usage.get(hrId) || 0) + 1);

    return {
      hrId,
      hrName: await hrNameFor(hrId),
      source: 'rule',
      ruleId: winner._id ? String(winner._id) : null,
    };
  }

  const companyScoped = await usesCompanyRules(vacancy);
  const stored = toIdString(vacancy?.hr);
  if (stored) {
    const keepStored = !companyScoped
      || (await companyMemberIds(toIdString(vacancy._company))).has(stored);
    if (keepStored) {
      return {
        hrId: stored,
        hrName: await hrNameFor(stored),
        source: 'vacancy',
        ruleId: null,
      };
    }
  }
  const fallback = companyScoped
    ? await companyFallbackHr(vacancy)
    : await collegeFallbackHr(vacancy);
  if (fallback) {
    return {
      hrId: fallback,
      hrName: await hrNameFor(fallback),
      source: 'defaultAdmin',
      ruleId: null,
    };
  }

  return { hrId: null, hrName: null, source: 'none', ruleId: null };
};

const syncApplicationOwners = async (vacancyId, hrId, previousHr) => {
  if (!vacancyId || !hrId) return;
  const AppliedJobs = mongoose.model('AppliedJobs');
  const ownerMatch = [
    { leadOwner: { $exists: false } },
    { leadOwner: null },
  ];
  if (previousHr) ownerMatch.push({ leadOwner: previousHr });
  await AppliedJobs.updateMany(
    { _job: vacancyId, $or: ownerMatch },
    { $set: { leadOwner: hrId, assignedTo: hrId } }
  );
};

const writeHrOntoVacancy = async (vacancyId, hrId, name) => {
  if (!vacancyId || !hrId) return;
  const Vacancy = mongoose.model('Vacancy');
  const existing = await Vacancy.findById(vacancyId).select('hr').lean();
  const previousHr = toIdString(existing?.hr);
  const hrName = name || await hrNameFor(hrId);
  if (previousHr !== String(hrId)) {
    await Vacancy.updateOne(
      { _id: vacancyId },
      {
        $set: {
          hr: hrId,
          hrAssignmentStatus: 1,
        },
        $push: {
          hrAssignment: {
            _hr: hrId,
            hrName,
            assignDate: new Date(),
          },
        },
      }
    );
  }
  await syncApplicationOwners(vacancyId, hrId, previousHr);
};

// Give unowned applications on company-posted jobs the HR chosen by the job rules.
const assignUnownedCompanyLeads = async (companyId) => {
  if (!companyId) return 0;
  const AppliedJobs = mongoose.model('AppliedJobs');
  const Vacancy = mongoose.model('Vacancy');
  const unowned = { _company: companyId, leadOwner: null, isDeleted: { $ne: true } };
  const jobIds = (await AppliedJobs.distinct('_job', unowned)).filter(Boolean);
  if (!jobIds.length) return 0;

  await ensureVacancyPostedFromOnce();
  const vacancies = (await Vacancy.find({ _id: { $in: jobIds }, ...companyVacancyFilter(companyId) })
    .select(MATCH_FIELDS)
    .lean()).filter(isCompanyVacancy);
  if (!vacancies.length) return 0;

  const rules = await loadCompanyActiveRules(companyId);
  const usage = new Map();
  let assigned = 0;
  for (const vacancy of vacancies) {
    const selected = await resolveWinningHr(vacancy, rules, usage);
    if (!selected.hrId) continue;
    if (!toIdString(vacancy.hr)) {
      await Vacancy.updateOne(
        { _id: vacancy._id },
        {
          $set: { hr: selected.hrId, hrAssignmentStatus: 1 },
          $push: { hrAssignment: { _hr: selected.hrId, hrName: selected.hrName, assignDate: new Date() } },
        }
      );
    }
    const companyOwnerId = await mapCollegeOwnerToCompanyMember(companyId, selected.hrId);
    const result = await AppliedJobs.updateMany(
      { ...unowned, _job: vacancy._id },
      { $set: { leadOwner: companyOwnerId, assignedTo: companyOwnerId } },
      { timestamps: false }
    );
    assigned += result.modifiedCount ?? result.nModified ?? 0;
  }
  return assigned;
};

const vacancyFilterForRule = (rule) => {
  const jobNameType = rule?.jobName?.type || 'any';
  const jobNameIds = idList(rule?.jobName?.values);
  const categoryIds = idList(rule?.jobCategory?.values);
  const companyId = toIdString(rule?.company);

  let filter = null;
  if (jobNameType === 'includes') {
    if (jobNameIds.length === 0) return null;
    filter = { _id: { $in: jobNameIds } };
  } else if (rule?.jobCategory?.type === 'includes') {
    if (categoryIds.length === 0) return null;
    filter = { _jobCategory: { $in: categoryIds }, status: true };
  } else {
    filter = { status: true };
  }

  if (companyId) {
    Object.assign(filter, companyVacancyFilter(companyId));
  } else {
    Object.assign(filter, collegeVacancyFilter());
  }

  return filter;
};

const applyRulesToVacancies = async (vacancies, rules) => {
  const usage = new Map();
  let updated = 0;

  for (const vacancy of vacancies) {
    const activeRules = rules || await loadActiveRulesForVacancy(vacancy);
    const selected = await resolveWinningHr(vacancy, activeRules, usage);
    if (!selected.hrId) continue;
    const changed = toIdString(vacancy.hr) !== selected.hrId;
    await writeHrOntoVacancy(vacancy._id, selected.hrId, selected.hrName);
    if (!changed) continue;
    vacancy.hr = selected.hrId;
    updated += 1;
  }

  return updated;
};

const applyRuleScope = async (rule) => {
  if (!rule) return { updated: 0, checked: 0 };

  await ensureVacancyPostedFromOnce();
  const filter = vacancyFilterForRule(rule);
  if (!filter) return { updated: 0, checked: 0 };

  const Vacancy = mongoose.model('Vacancy');
  const companyId = toIdString(rule.company);
  const rules = companyId
    ? await loadCompanyActiveRules(companyId)
    : await loadCollegeActiveRules();
  const vacancies = await Vacancy.find(filter)
    .select(MATCH_FIELDS)
    .lean();
  const updated = await applyRulesToVacancies(vacancies, rules);

  console.log('[JobRule] assigned HR onto vacancies', {
    ruleId: String(rule._id || ''),
    company: companyId,
    status: rule.status,
    checked: vacancies.length,
    updated,
  });

  return { updated, checked: vacancies.length };
};

const reapplyCompanyJobRules = async (companyId) => {
  if (!companyId) return { updated: 0, checked: 0 };
  await ensureVacancyPostedFromOnce();

  const Vacancy = mongoose.model('Vacancy');
  const rules = await loadCompanyActiveRules(companyId);
  const vacancies = await Vacancy.find({
    ...companyVacancyFilter(companyId),
    status: true,
  })
    .select(MATCH_FIELDS)
    .lean();
  const updated = await applyRulesToVacancies(vacancies, rules);

  console.log('[JobRule] reapplied company rules', {
    company: String(companyId),
    rules: rules.length,
    checked: vacancies.length,
    updated,
  });

  return { updated, checked: vacancies.length };
};

const reapplyActiveJobRules = async () => {
  await ensureVacancyPostedFromOnce();
  const rules = await loadCollegeActiveRules();
  if (!rules.length) return { updated: 0, checked: 0 };

  const Vacancy = mongoose.model('Vacancy');
  const hasCatchAll = rules.some((rule) => ruleScore(rule, { _id: null, _jobCategory: null }) === 1);
  let filter;

  if (hasCatchAll) {
    filter = { status: true, ...collegeVacancyFilter() };
  } else {
    const ids = [];
    const categories = [];
    rules.forEach((rule) => {
      if ((rule.jobName?.type || 'any') === 'includes') {
        ids.push(...idList(rule.jobName?.values));
      } else if (rule.jobCategory?.type === 'includes') {
        categories.push(...idList(rule.jobCategory?.values));
      }
    });
    const or = [];
    if (ids.length) or.push({ _id: { $in: ids } });
    if (categories.length) or.push({ _jobCategory: { $in: categories }, status: true });
    if (!or.length) return { updated: 0, checked: 0 };
    filter = {
      ...collegeVacancyFilter(),
      ...(or.length === 1 ? or[0] : { $or: or }),
    };
  }

  const vacancies = await Vacancy.find(filter)
    .select(MATCH_FIELDS)
    .lean();
  const updated = await applyRulesToVacancies(vacancies, rules);

  console.log('[JobRule] reapplied active rules', {
    rules: rules.length,
    checked: vacancies.length,
    updated,
  });

  return { updated, checked: vacancies.length };
};

let reapplyOnce = null;

const reapplyActiveJobRulesOnce = () => {
  if (!reapplyOnce) {
    reapplyOnce = reapplyActiveJobRules().catch((error) => {
      reapplyOnce = null;
      console.error('[JobRule] reapply failed:', error);
      return { updated: 0, checked: 0, error };
    });
  }
  return reapplyOnce;
};

const leadOwnerFromVacancy = (vacancy) => {
  const hrId = toIdString(vacancy?.hr);
  if (!hrId) return {};
  return { leadOwner: hrId, assignedTo: hrId };
};

const ensureLeadOwnerOnApply = async (vacancy) => {
  if (!vacancy?._id) return {};
  await ensureVacancyPostedFromOnce();

  const Vacancy = mongoose.model('Vacancy');
  const full = await Vacancy.findById(vacancy._id).select(MATCH_FIELDS).lean();
  if (!full) return {};

  const selected = await resolveWinningHr(full);
  if (selected.hrId) {
    await writeHrOntoVacancy(full._id, selected.hrId, selected.hrName);
    vacancy.hr = selected.hrId;
  }
  if (!selected.hrId) return {};
  const companyOwnerId = full._company
    ? await mapCollegeOwnerToCompanyMember(full._company, selected.hrId)
    : selected.hrId;
  return { leadOwner: companyOwnerId, assignedTo: companyOwnerId };
};

module.exports = {
  toIdString,
  collegeRuleFilter,
  companyRuleFilter,
  isCompanyVacancy,
  resolveWinningHr,
  writeHrOntoVacancy,
  applyRuleScope,
  reapplyActiveJobRules,
  reapplyActiveJobRulesOnce,
  reapplyCompanyJobRules,
  ensureVacancyPostedFromOnce,
  leadOwnerFromVacancy,
  ensureLeadOwnerOnApply,
  assignUnownedCompanyLeads,
};
