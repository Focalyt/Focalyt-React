const mongoose = require('mongoose');
const { remapCollegeLeadOwners } = require('./companyLeadOwnerMap');

const toObjectId = (value) => {
  const id = value && (value._id || value);
  return id && mongoose.Types.ObjectId.isValid(String(id)) ? new mongoose.Types.ObjectId(String(id)) : null;
};

const companyMembers = (company) => {
  const ids = new Map();
  const add = (value) => {
    const id = toObjectId(value);
    if (id) ids.set(String(id), id);
  };
  add(company?._concernPerson);
  (company?.companyUsers || []).forEach((entry) => add(entry?._id));
  return [...ids.values()];
};

const companyDefaultAdmin = (company) => {
  const member = (company?.companyUsers || []).find((entry) => entry?.defaultAdmin === true);
  return toObjectId(member?._id || company?._concernPerson);
};

// Every company user sees the leads they own.
// The Default Admin also sees leads that no company member owns, such as college-posted job leads.
const companyLeadScope = (userId, company) => {
  const owner = toObjectId(userId);
  if (!owner) return { leadOwner: { $in: [] } };
  const admin = companyDefaultAdmin(company);
  if (!admin || String(admin) !== String(owner)) return { leadOwner: owner };
  const others = companyMembers(company).filter((id) => String(id) !== String(owner));
  return others.length ? { leadOwner: { $nin: others } } : {};
};

const leadScopeFor = async (req) => {
  const userId = req.companyUser || req.user?._id || req.session?.user?._id;
  let company = req.company;
  if (company && company._concernPerson === undefined && company.companyUsers === undefined) {
    company = await mongoose.model('Company').findById(company._id).select('_id _concernPerson companyUsers').lean();
  }
  if (company?._id && mongoose.connection.readyState === 1) {
    try {
      await remapCollegeLeadOwners(company._id);
    } catch (error) {
      console.error('[Company leads] college owner remap failed:', error);
    }
  }
  return companyLeadScope(userId, company);
};

const backfillCompanyLeadOwners = async (companyId) => {
  try {
    const { assignUnownedCompanyLeads } = require('./jobRuleMatch');
    await assignUnownedCompanyLeads(companyId);
    await remapCollegeLeadOwners(companyId);
  } catch (error) {
    console.error('[Company leads] owner backfill failed:', error);
  }
};

module.exports = { companyLeadScope, leadScopeFor, backfillCompanyLeadOwners };
