const mongoose = require('mongoose');
const { Company, AppliedJobs, User } = require('../../models');
const { createGoogleCalendarEvent } = require('../services/googleservice');
const { companyUserMatch } = require('../../../helpers');
const { leadScopeFor } = require('../../../helpers/companyLeadScope');

function serializeApplication(application) {
  return {
    id: String(application._id), jobTitle: application._job?.title || 'Job unavailable',
    followups: (application.companyFollowups || []).map(item => ({
      id: String(item._id), type: item.type, followupDate: item.followupDate,
      remarks: item.remarks || '',
      status: item.status === 'planned' && new Date(item.followupDate) < new Date() ? 'missed' : item.status,
      createdAt: item.createdAt, completedAt: item.completedAt || null,
      googleCalendarEventId: item.googleCalendarEventId || '',
    })),
  };
}

async function companyFor(req) {
  if (req.company?._id) {
    return { _id: req.company._id };
  }
  return Company.findOne({
    ...companyUserMatch(req.companyUser),
    status: { $ne: false },
    isDeleted: { $ne: true },
  }).select('_id').lean();
}
function validId(value) { return typeof value === 'string' && mongoose.isValidObjectId(value); }

async function attachCompanyFollowupCalendar({ reqUser, application, followupId, type, followupDate, remarks }) {
  if (!reqUser?.googleAuthToken?.accessToken) {
    return { eventId: '', error: '' };
  }
  try {
    const candidate = application?._candidate || {};
    const name = candidate.name || 'Candidate';
    const jobTitle = application?._job?.title || 'Job';
    const scheduledDateTime = new Date(followupDate);
    const googleEvent = await createGoogleCalendarEvent({
      user: reqUser,
      event: {
        summary: `Company Follow-up: ${name}`,
        description: [
          `${type || 'Call'} follow-up with ${name}`,
          '',
          `Mobile: ${candidate.mobile || 'N/A'}`,
          `Email: ${candidate.email || 'N/A'}`,
          `Job: ${jobTitle}`,
          '',
          `Remarks: ${remarks || 'No remarks'}`,
        ].join('\n'),
        start: {
          dateTime: scheduledDateTime.toISOString(),
          timeZone: 'Asia/Kolkata',
        },
        end: {
          dateTime: new Date(scheduledDateTime.getTime() + 30 * 60000).toISOString(),
          timeZone: 'Asia/Kolkata',
        },
        reminders: {
          useDefault: false,
          overrides: [
            { method: 'email', minutes: 60 },
            { method: 'popup', minutes: 60 },
            { method: 'popup', minutes: 20 },
          ],
        },
      },
    });
    if (googleEvent?.error) return { eventId: '', error: googleEvent.error };
    const eventId = googleEvent?.event?.id || '';
    if (eventId) {
      await AppliedJobs.updateOne(
        { _id: application._id, 'companyFollowups._id': followupId },
        { $set: { 'companyFollowups.$.googleCalendarEventId': eventId } }
      );
    }
    return { eventId, error: '' };
  } catch (error) {
    console.error('[Company followup] calendar error:', error);
    return { eventId: '', error: error.message || 'Failed to create calendar event' };
  }
}

exports.list = async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  if (!validId(req.params.candidateId)) return res.status(400).json({ message: 'Invalid candidate.' });
  try {
    const company = await companyFor(req);
    if (!company) return res.status(404).json({ message: 'Company not found.' });
    const applications = await AppliedJobs.find({ _company: company._id, _candidate: req.params.candidateId, isDeleted: { $ne: true }, ...(await leadScopeFor(req)) })
      .select('_id _job companyFollowups')
      .populate({ path: '_job', match: { _company: company._id }, select: 'title' }).lean();
    return res.json({ applications: applications.filter(application => application._job).map(serializeApplication) });
  } catch (_) { return res.status(500).json({ message: 'Unable to load follow-ups. Please try again.' }); }
};

exports.create = async (req, res) => {
  const { candidateId } = req.params;
  const { applicationId, type, followupDate, remarks = '', googleCalendarEvent = false } = req.body || {};
  if (!validId(candidateId) || !validId(applicationId) || !['Call', 'Visit'].includes(type)
    || typeof remarks !== 'string' || remarks.length > 2000
    || typeof followupDate !== 'string' || !/(?:Z|[+-]\d{2}:\d{2})$/.test(followupDate)) {
    return res.status(400).json({ message: 'Choose an application, follow-up type and valid date.' });
  }
  const date = new Date(followupDate);
  if (!Number.isFinite(date.getTime()) || date <= new Date()) return res.status(400).json({ message: 'Choose a future follow-up date and time.' });
  try {
    const company = await companyFor(req);
    if (!company) return res.status(404).json({ message: 'Company not found.' });
    const followupId = new mongoose.Types.ObjectId();
    const application = await AppliedJobs.findOneAndUpdate(
      { _id: applicationId, _company: company._id, _candidate: candidateId, isDeleted: { $ne: true }, ...(await leadScopeFor(req)) },
      {
        $push: {
          companyFollowups: {
            _id: followupId,
            type,
            followupDate: date,
            remarks: remarks.trim(),
            status: 'planned',
            createdBy: req.companyUser,
            createdAt: new Date(),
          },
        },
      },
      { new: true, runValidators: true }
    )
      .select('_id _job _candidate companyFollowups')
      .populate({ path: '_job', match: { _company: company._id }, select: 'title' })
      .populate({ path: '_candidate', select: 'name mobile email' })
      .lean();
    if (!application) return res.status(404).json({ message: 'Application not found.' });

    let calendarError = '';
    if (googleCalendarEvent) {
      const reqUser = req.user?.googleAuthToken
        ? req.user
        : await User.findById(req.companyUser).select('googleAuthToken').lean();
      const calendar = await attachCompanyFollowupCalendar({
        reqUser,
        application,
        followupId,
        type,
        followupDate: date,
        remarks: remarks.trim(),
      });
      calendarError = calendar.error || '';
      if (calendar.eventId) {
        const row = (application.companyFollowups || []).find((item) => String(item._id) === String(followupId));
        if (row) row.googleCalendarEventId = calendar.eventId;
      }
    }

    return res.status(201).json({
      application: serializeApplication(application),
      calendarError,
    });
  } catch (_) { return res.status(500).json({ message: 'Unable to save follow-up. Please try again.' }); }
};

exports.complete = async (req, res) => {
  const { candidateId, followupId } = req.params;
  const { applicationId } = req.body || {};
  if (!validId(candidateId) || !validId(applicationId) || !validId(followupId)) return res.status(400).json({ message: 'Invalid follow-up.' });
  try {
    const company = await companyFor(req);
    if (!company) return res.status(404).json({ message: 'Company not found.' });
    const application = await AppliedJobs.findOneAndUpdate({
      _id: applicationId, _company: company._id, _candidate: candidateId, isDeleted: { $ne: true }, ...(await leadScopeFor(req)),
      companyFollowups: { $elemMatch: { _id: followupId, status: { $in: ['planned', 'missed'] } } },
    }, { $set: { 'companyFollowups.$.status': 'done', 'companyFollowups.$.completedAt': new Date(), 'companyFollowups.$.completedBy': req.companyUser } },
    { new: true, runValidators: true }).select('_id _job companyFollowups')
      .populate({ path: '_job', match: { _company: company._id }, select: 'title' }).lean();
    if (!application) return res.status(409).json({ message: 'Follow-up is unavailable or already completed. Reopen the panel to refresh.' });
    return res.json({ application: serializeApplication(application) });
  } catch (_) { return res.status(500).json({ message: 'Unable to complete follow-up. Please try again.' }); }
};
