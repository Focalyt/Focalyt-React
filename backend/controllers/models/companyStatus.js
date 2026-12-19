const mongoose = require('mongoose');

const CompanySubstatusSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true },
  description: { type: String, trim: true, default: '' },
  hasRemarks: { type: Boolean, default: false },
  hasFollowup: { type: Boolean, default: false },
  hasAttachment: { type: Boolean, default: false },
  isDefault: { type: Boolean, default: false },
}, { timestamps: true });

const CompanyStatusSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true },
  description: { type: String, trim: true, default: '' },
  index: { type: Number, default: 0 },
  milestone: { type: mongoose.Schema.Types.ObjectId, ref: 'CompanyMilestone', default: null },
  substatuses: { type: [CompanySubstatusSchema], default: [] },
  company: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null, index: true },
  companies: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Company' }], default: [] },
}, { timestamps: true });

CompanyStatusSchema.index({ company: 1, title: 1 });
CompanyStatusSchema.index({ companies: 1 });

function visibleToCompany(companyId) {
  return { $or: [{ company: companyId }, { companies: companyId }] };
}

function statusTitleKey(title) {
  const key = String(title || '').trim().toLowerCase();
  // The shared catalog row was saved as "Propect". It is the Prospect status.
  if (key === 'propect') return 'prospect';
  return key;
}

// A company can match its own status and the same-named admin catalog status.
// Keep one row per name. Prefer the company-owned row; keep every id for counts.
function collapseByTitle(statuses) {
  const groups = new Map();
  (statuses || []).forEach((status) => {
    const key = statusTitleKey(status.title);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(status);
  });
  return [...groups.values()].map((group) => {
    const representative = group.find((item) => item.company) || group[0];
    const storedTitle = String(representative.title || '').trim();
    return {
      ...representative,
      title: storedTitle.toLowerCase() === 'propect' ? 'Prospect' : representative.title,
      matchIds: group.map((item) => item._id),
    };
  });
}

const CompanyStatus = mongoose.model('CompanyStatus', CompanyStatusSchema);
CompanyStatus.visibleToCompany = visibleToCompany;
CompanyStatus.collapseByTitle = collapseByTitle;

module.exports = CompanyStatus;
