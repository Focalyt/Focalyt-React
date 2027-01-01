const mongoose = require('mongoose');

require('../controllers/models/users');
require('../controllers/models/company');
require('../controllers/models/appliedJobs');

const OWNER_FIELDS = ['leadOwner', 'assignedTo', 'leadCoOwner', 'leadCoOwner2'];

const toObjectId = (value) => {
  const id = value && (value._id || value);
  return id && mongoose.Types.ObjectId.isValid(String(id)) ? new mongoose.Types.ObjectId(String(id)) : null;
};

const normalizeEmail = (value) => String(value || '').trim().toLowerCase();

const companyMemberIds = (company) => {
  const ids = new Map();
  const add = (value) => {
    const id = toObjectId(value);
    if (id) ids.set(String(id), id);
  };
  add(company?._concernPerson);
  (company?.companyUsers || []).forEach((entry) => add(entry?._id));
  return [...ids.values()];
};

const buildCollegeToCompanyOwnerMap = (companyMembers, collegeUsers) => {
  const companyByEmail = new Map();
  (companyMembers || []).forEach((member) => {
    const email = normalizeEmail(member?.email);
    const id = toObjectId(member?._id);
    if (email && id) companyByEmail.set(email, id);
  });

  const map = new Map();
  (collegeUsers || []).forEach((user) => {
    const email = normalizeEmail(user?.email);
    const collegeId = toObjectId(user?._id);
    const companyId = email ? companyByEmail.get(email) : null;
    if (collegeId && companyId && String(collegeId) !== String(companyId)) {
      map.set(String(collegeId), companyId);
    }
  });
  return map;
};

const loadCollegeToCompanyOwnerMap = async (company) => {
  const memberIds = companyMemberIds(company);
  if (!memberIds.length) return new Map();

  const User = mongoose.model('User');
  const members = await User.find({
    _id: { $in: memberIds },
    role: 1,
    isDeleted: { $ne: true },
  }).select('_id email').lean();

  const emails = [...new Set(members.map((member) => normalizeEmail(member.email)).filter(Boolean))];
  if (!emails.length) return new Map();

  const collegeUsers = await User.find({
    role: 2,
    email: { $in: emails },
    isDeleted: { $ne: true },
  }).select('_id email').lean();

  return buildCollegeToCompanyOwnerMap(members, collegeUsers);
};

const mapCollegeOwnerToCompanyMember = async (companyId, ownerId) => {
  const companyOid = toObjectId(companyId);
  const ownerOid = toObjectId(ownerId);
  if (!companyOid || !ownerOid) return ownerOid;

  const Company = mongoose.model('Company');
  const company = await Company.findById(companyOid).select('_concernPerson companyUsers').lean();
  if (!company) return ownerOid;

  const map = await loadCollegeToCompanyOwnerMap(company);
  return map.get(String(ownerOid)) || ownerOid;
};

const remapCollegeLeadOwners = async (companyId) => {
  if (mongoose.connection.readyState !== 1) return 0;
  const companyOid = toObjectId(companyId);
  if (!companyOid) return 0;

  const Company = mongoose.model('Company');
  const AppliedJobs = mongoose.model('AppliedJobs');
  const company = await Company.findById(companyOid).select('_concernPerson companyUsers').lean();
  if (!company) return 0;

  const map = await loadCollegeToCompanyOwnerMap(company);
  if (!map.size) return 0;

  let updated = 0;
  for (const [collegeId, companyUserId] of map.entries()) {
    const collegeOid = toObjectId(collegeId);
    for (const field of OWNER_FIELDS) {
      const result = await AppliedJobs.updateMany(
        { _company: companyOid, isDeleted: { $ne: true }, [field]: collegeOid },
        { $set: { [field]: companyUserId } },
        { timestamps: false }
      );
      updated += result.modifiedCount ?? result.nModified ?? 0;
    }
  }
  return updated;
};

module.exports = {
  OWNER_FIELDS,
  buildCollegeToCompanyOwnerMap,
  loadCollegeToCompanyOwnerMap,
  mapCollegeOwnerToCompanyMember,
  remapCollegeLeadOwners,
};
