const mongoose = require('mongoose');

const CompanySubmilestoneSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true },
  description: { type: String, trim: true, default: '' },
}, { timestamps: true });

const CompanyMilestoneSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true },
  description: { type: String, trim: true, default: '' },
  index: { type: Number, default: 0 },
  submilestones: { type: [CompanySubmilestoneSchema], default: [] },
  company: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null, index: true },
  companies: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Company' }], default: [] },
}, { timestamps: true });

CompanyMilestoneSchema.index({ company: 1, title: 1 });
CompanyMilestoneSchema.index({ companies: 1 });

function visibleToCompany(companyId) {
  return { $or: [{ company: companyId }, { companies: companyId }] };
}

function collapseByTitle(milestones) {
  const groups = new Map();
  (milestones || []).forEach((milestone) => {
    const key = String(milestone.title || '').trim().toLowerCase();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(milestone);
  });
  return [...groups.values()].map((group) => {
    const representative = group.find((item) => item.company) || group[0];
    return {
      ...representative,
      matchIds: group.map((item) => item._id),
    };
  });
}

const CompanyMilestone = mongoose.model('CompanyMilestone', CompanyMilestoneSchema);
CompanyMilestone.visibleToCompany = visibleToCompany;
CompanyMilestone.collapseByTitle = collapseByTitle;

module.exports = CompanyMilestone;
