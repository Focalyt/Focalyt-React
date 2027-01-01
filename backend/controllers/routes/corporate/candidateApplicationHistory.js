const mongoose = require('mongoose');
const { AppliedJobs, Company, HiringStatus } = require('../../models');
const { leadScopeFor } = require('../../../helpers/companyLeadScope');

const followupDate = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata',
});

module.exports = async function candidateApplicationHistory(req, res) {
  res.set('Cache-Control', 'private, no-store');
  const { applicationId } = req.params;
  if (!mongoose.isValidObjectId(applicationId)) {
    return res.status(404).json({ message: 'Application not found.' });
  }
  try {

    const { companyUserMatch } = require('../../../helpers');
    const company = req.company?._id
      ? { _id: req.company._id }
      : await Company.findOne({
          ...companyUserMatch(req.companyUser),
          status: { $ne: false },
          isDeleted: { $ne: true },
        }).select('_id').lean();
    if (!company) return res.status(404).json({ message: 'Application not found.' });

    const application = await AppliedJobs.findOne({
      _id: applicationId, _company: company._id, isDeleted: { $ne: true }, ...(await leadScopeFor(req)),
    }).select('_candidate _job createdAt logs companyFollowups')
      .populate({ path: '_job', match: { _company: company._id }, select: 'title' }).lean();
    if (!application || !application._candidate) {
      return res.status(404).json({ message: 'Application not found.' });
    }

    const hiring = await HiringStatus.findOne({
      company: company._id, candidate: application._candidate, isDeleted: false,
    }).select('status comment updatedAt +stageHistory').lean();

    const activities = [];
    if (application.createdAt) {
      activities.push({
        type: 'Application', title: 'Application received', date: application.createdAt,
      });
    }
    for (const log of application.logs || []) {
      if (String(log.user) !== String(req.companyUser) || !log.action?.startsWith('Status changed to ')) continue;
      activities.push({ type: 'Performance', title: log.action, detail: log.remarks, date: log.timestamp });
    }
    if (hiring) {
      const changes = hiring.stageHistory?.length ? hiring.stageHistory : [{
        status: hiring.status, comment: hiring.comment, changedAt: hiring.updatedAt,
      }];
      for (const change of changes) {
        if (!change.status) continue;
        activities.push({
          type: 'Hiring', title: 'Hiring stage: ' + change.status,
          detail: change.comment, date: change.changedAt,
        });
      }
    }
    for (const followup of application.companyFollowups || []) {
      const scheduled = new Date(followup.followupDate);
      activities.push({
        type: 'Follow-up', title: followup.type + ' follow-up scheduled', date: followup.createdAt,
        detail: [followup.followupDate && !Number.isNaN(scheduled.getTime()) && followupDate.format(scheduled) + ' IST', followup.remarks]
          .filter(Boolean).join('\n'),
      });
      if (followup.completedAt) {
        activities.push({
          type: 'Follow-up', title: followup.type + ' follow-up completed', date: followup.completedAt,
        });
      }
    }
    activities.sort((first, second) => new Date(second.date || 0) - new Date(first.date || 0));
    return res.json({ jobTitle: application._job?.title || 'Job unavailable', activities });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: 'Unable to load candidate history.' });
  }
};
