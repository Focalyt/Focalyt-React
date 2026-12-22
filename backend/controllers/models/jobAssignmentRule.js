const mongoose = require('mongoose');

const jobAssignmentRuleSchema = new mongoose.Schema({
  company: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Company',
    index: true,
    default: null
  },

  ruleName: {
    type: String,
    required: true,
    trim: true,
    maxLength: 100
  },

  jobCategory: {
    type: {
      type: String,
      enum: ['includes', 'any'],
      default: 'includes'
    },
    values: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: 'JobCategory'
    }]
  },

  jobName: {
    type: {
      type: String,
      enum: ['includes', 'any'],
      default: 'any'
    },
    values: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Vacancy'
    }]
  },

  assignedHrs: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  }],

  status: {
    type: String,
    enum: ['Active', 'Inactive'],
    default: 'Active'
  },

  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },

  modifiedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }
}, {
  timestamps: true
});

jobAssignmentRuleSchema.index({ status: 1, 'jobCategory.values': 1 });
jobAssignmentRuleSchema.index({ status: 1, 'jobName.values': 1 });
jobAssignmentRuleSchema.index({ assignedHrs: 1 });
jobAssignmentRuleSchema.index({ company: 1, status: 1 });
jobAssignmentRuleSchema.index({ company: 1, ruleName: 1 });

module.exports = mongoose.model('JobAssignmentRule', jobAssignmentRuleSchema);
