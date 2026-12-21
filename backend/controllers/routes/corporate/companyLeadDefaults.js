const CompanyStatus = require('../../models/companyStatus');
const CompanyMilestone = require('../../models/companyMilestone');


async function getDefaultCompanyLeadStatus(companyId) {
  if (!companyId) return { leadStatus: null, leadSubstatus: null };

  const marked = await CompanyStatus.findOne({
    company: companyId,
    'substatuses.isDefault': true,
  }).select('_id substatuses').lean()
    || await CompanyStatus.findOne({
      companies: companyId,
      'substatuses.isDefault': true,
    }).select('_id substatuses').lean();

  if (marked) {
    const sub = (marked.substatuses || []).find((item) => item.isDefault);
    if (sub?._id) {
      return {
        leadStatus: marked._id,
        leadSubstatus: sub._id,
      };
    }
  }

  const first = await CompanyStatus.findOne(CompanyStatus.visibleToCompany(companyId))
    .sort({ index: 1, createdAt: 1 })
    .select('_id substatuses')
    .lean();

  if (!first) return { leadStatus: null, leadSubstatus: null };

  return {
    leadStatus: first._id,
    leadSubstatus: first.substatuses?.[0]?._id || null,
  };
}

async function getDefaultCompanyLeadMilestone(companyId) {
  if (!companyId) return { leadMilestone: null, leadSubmilestone: null };
  const first = await CompanyMilestone.findOne(CompanyMilestone.visibleToCompany(companyId))
    .sort({ index: 1, createdAt: 1 })
    .select('_id submilestones')
    .lean();
  if (!first) return { leadMilestone: null, leadSubmilestone: null };
  return {
    leadMilestone: first._id,
    leadSubmilestone: first.submilestones?.[0]?._id || null,
  };
}

async function clearCompanyDefaultSubstatuses(companyId) {
  const statuses = await CompanyStatus.find({ company: companyId });
  await Promise.all(statuses.map((status) => {
    let changed = false;
    (status.substatuses || []).forEach((sub) => {
      if (sub.isDefault) {
        sub.isDefault = false;
        changed = true;
      }
    });
    return changed ? status.save() : null;
  }));
}

module.exports = {
  getDefaultCompanyLeadStatus,
  getDefaultCompanyLeadMilestone,
  clearCompanyDefaultSubstatuses,
};
