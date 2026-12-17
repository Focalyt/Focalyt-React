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

const CompanyStatus = mongoose.model('CompanyStatus', CompanyStatusSchema);
CompanyStatus.visibleToCompany = visibleToCompany;

module.exports = CompanyStatus;
