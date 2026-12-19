const express = require("express");
const uuid = require('uuid/v1');
const cron = require('node-cron');
const { Parser } = require("json2csv");

const { isCollege, isTrainer, auth1, authenti, getAllTeamMembers, sendMail } = require("../../../helpers");
const { presentClubPermissions } = require("../../../helpers/clubAssignablePermissions");
const { extraEdgeAuthToken, extraEdgeUrl, env, baseUrl } = require("../../../config");
const axios = require("axios");
const mongoose = require('mongoose');

const { ObjectId } = require('mongoose').Types.ObjectId;
const puppeteer = require("puppeteer");
const { CollegeValidators } = require('../../../helpers/validators')
const { statusLogHelper } = require("../../../helpers/college");
const { applyHumanRemarksToDoc, humanRemarksSetPayload } = require("../../../helpers/aiRemark");
const { assertCourseMembers, toIdString, TrainingTeamError, applyBatchListScope, isSeniorTrainer, seesAllTrainingBatches } = require("../../../helpers/trainingTeam");
const { findLeadsBlockedForStatus } = require("../../../helpers/b2cStatusAssignment");
const { ensureMilestonePositions } = require("../../../helpers/b2cMilestoneAssignment");
const { AppliedCourses, StatusLogs, User, College, State, University, City, Qualification, Industry, Vacancy, CandidateImport,
	Skill, CollegeDocuments, CandidateProfile, SubQualification, Import, CoinsAlgo, AppliedJobs, HiringStatus, Company, Vertical, Project, Batch, Status, StatusB2b, Center, Courses, B2cFollowup, B2cMilestone, B2cMilestoneAssignment, TrainerTimeTable, Curriculum, DailyDiary, AssignmentQuestions, AssignmentSubmission, WhatsAppMessage, UploadCandidates, Placement, PlacementStatus, BatchMonitor, Source } = require("../../models");
const { ReEnquire } = require("../../models");
const bcrypt = require("bcryptjs");
let fs = require("fs");
let path = require("path");
const candidateRoutes = require("./candidate");
const digitalLeadRoutes = require('./digitalLead');
const hrRoutes = require("./hr");
const leadAssignmentRuleRoutes = require("./leadAssingmentRule");
const jobAssignmentRuleRoutes = require("./jobAssignmentRule");
const qualificationSettingRoutes = require("./qualificationSetting");
const jobRoutes = require("./job");
const attendanceRoutes = require("./attendance");
const classroomMediaRoutes = require("./classroomMedia");
const whatsappRoutes = require("./whatsapp");


const batchRoutes = require("./batches");
const batchMonitoringRoutes = require('./batchMonitoring');
const attendanceConfigurationRoutes = require('./attendanceConfiguration');
const statusRoutes = require("./status");
const milestoneRoutes = require("./milestone");
const skillTestRoutes = require("./skillTest");
const careerObjectiveRoutes = require("../college/careerObjective");
const todoRoutes = require("./todo");
const userRoutes = require("./users");
const smsRoutes = require("./sms");
const roleManagementRoutes = require("./roleManagement");
const coverLetterRoutes = require("./coverLetter");
const mockInterviewRoutes = require("./mockInterview");
const coursesRoutes = require("./courses");
const dripmarketingRoutes = require("./dripmarketing");
const lrpRoutes = require("./lrp");
const videoTimestampRoutes = require("./videoTimestamp");

//Trainer route 
const trainerRoutes = require('./trainer');
const sessionPlanRoutes = require('./sessionPlan');
const timetableRoutes = require('./timetable');
const courseActivityRoutes = require('./courseActivity');
const courseTotRoutes = require('./courseTot');
const b2cCatalogRoutes = require('./b2cCatalog');

//b2b routes
const b2bRoutes = require("./b2b/b2b");
const leadRankingRoutes = require("./b2b/leadRankingRoutes");
const b2bCopyRoutes = require("./b2b/b2b_copy");
const androidAppRoutes = require("./androidApp");
const statusB2bRoutes = require("./b2b/statusB2b");
const milestoneB2bRoutes = require("./b2b/milestoneB2b");
const placementRoutes = require("./placement");
const router = express.Router();
const moment = require('moment')

function toAccessIdString(value) {
	if (value == null) return '';
	if (typeof value === 'object') return String(value._id || value.id || '');
	return String(value);
}

function getB2cAccessScope(user) {
	const isAdmin = user?.permissions?.permission_type === 'Admin';
	const verticalIds = (user?.verticals_access || []).map(toAccessIdString).filter(Boolean);
	const projectIds = (user?.b2c_projects_access || []).map(toAccessIdString).filter(Boolean);
	return {
		isAdmin,
		verticalIds: isAdmin && verticalIds.length === 0 ? [] : verticalIds,
		projectIds: isAdmin && projectIds.length === 0 ? [] : projectIds,
	};
}

function applyB2cAccessToFilters(user, verticalsArray = [], projectsArray = []) {
	const access = getB2cAccessScope(user);
	let nextVerticals = Array.isArray(verticalsArray) ? [...verticalsArray] : [];
	let nextProjects = Array.isArray(projectsArray) ? [...projectsArray] : [];

	if (access.verticalIds.length) {
		if (!nextVerticals.length) {
			nextVerticals = [...access.verticalIds];
		} else {
			nextVerticals = nextVerticals.filter((id) => access.verticalIds.includes(String(id)));
			if (!nextVerticals.length) nextVerticals = [...access.verticalIds];
		}
	}
	if (access.projectIds.length) {
		if (!nextProjects.length) {
			nextProjects = [...access.projectIds];
		} else {
			nextProjects = nextProjects.filter((id) => access.projectIds.includes(String(id)));
			if (!nextProjects.length) nextProjects = [...access.projectIds];
		}
	}
	return { verticalsArray: nextVerticals, projectsArray: nextProjects };
}

function parseB2cFilterIdArray(value) {
	if (!value) return [];
	try {
		const parsed = JSON.parse(value);
		if (Array.isArray(parsed)) return parsed.filter(Boolean);
	} catch (_) { }
	if (Array.isArray(value)) return value.filter(Boolean);
	return String(value).split(',').map((id) => id.trim()).filter(Boolean);
}

function toB2cObjectIdList(ids = []) {
	return (ids || [])
		.filter(Boolean)
		.map((id) => (id instanceof mongoose.Types.ObjectId ? id : new mongoose.Types.ObjectId(id)));
}

/**
 * Owner filter = counsellor field only (not co-owner).
 * Counsellor filter = owner OR co-owner 1/2.
 * Without a person filter, team scope keeps registeredBy + owner + co-owners.
 */
function applyB2cLeadOwnershipMatch(baseMatch, { teamMemberIds, registeredByMe, ownerIds, counselorIds } = {}) {
	const ownerObjectIds = toB2cObjectIdList(ownerIds);
	if (ownerObjectIds.length > 0) {
		delete baseMatch.$or;
		baseMatch.counsellor = { $in: ownerObjectIds };
	}
	if (registeredByMe) {
		baseMatch.registeredBy = new mongoose.Types.ObjectId(registeredByMe);
		return;
	}
	if (ownerObjectIds.length > 0) {
		return;
	}

	const counselorObjectIds = toB2cObjectIdList(counselorIds);
	if (counselorObjectIds.length > 0) {
		delete baseMatch.counsellor;
		baseMatch.$or = [
			{ counsellor: { $in: counselorObjectIds } },
			{ leadCoOwner: { $in: counselorObjectIds } },
			{ leadCoOwner2: { $in: counselorObjectIds } }
		];
		return;
	}

	if (teamMemberIds && teamMemberIds.length > 0) {
		baseMatch.$or = [
			{ registeredBy: { $in: teamMemberIds } },
			{ counsellor: { $in: teamMemberIds } },
			{ leadCoOwner: { $in: teamMemberIds } },
			{ leadCoOwner2: { $in: teamMemberIds } }
		];
	}
}

/** Apply person Owner/Counsellor match on a raw $match object (counts/KYC/admission). */
function applyB2cLeadOwnershipToMatch(match, { teamMemberIds, ownerIds, counselorIds } = {}) {
	applyB2cLeadOwnershipMatch(match, { teamMemberIds, ownerIds, counselorIds });
}

const DIGITAL_LEAD_REGISTERED_BY = new mongoose.Types.ObjectId('68c16764eeda1e3f36a329d9');

function escapeRegex(value) {
	return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function resolveB2cLeadSourceFilter(leadSourceIds) {
	const ids = toB2cObjectIdList(leadSourceIds).filter((id) => mongoose.Types.ObjectId.isValid(String(id)));
	if (!ids.length) return { registeredByIds: [], candidateIds: [] };

	const sourceDocs = await Source.find({ _id: { $in: ids } }).select('_id name').lean();
	const names = [...new Set(sourceDocs.map((doc) => String(doc.name || '').trim()).filter(Boolean))];
	const registeredByIds = [...ids];
	const isDigitalLead = names.some((name) => /^digital\s*lead$/i.test(name));
	if (isDigitalLead && !registeredByIds.some((id) => String(id) === String(DIGITAL_LEAD_REGISTERED_BY))) {
		registeredByIds.push(DIGITAL_LEAD_REGISTERED_BY);
	}

	let candidateIds = [];
	if (names.length) {
		const sourceNameMatch = names.map((name) => ({
			source: { $regex: new RegExp(`^${escapeRegex(name)}$`, 'i') },
		}));
		if (isDigitalLead) {
			sourceNameMatch.push({ source: { $regex: /^fb\s*form$/i } });
		}
		const candidates = await CandidateProfile.find({ $or: sourceNameMatch }).select('_id').lean();
		candidateIds = candidates.map((candidate) => candidate._id);
	}

	return { registeredByIds, candidateIds };
}

function applyB2cLeadSourceMatch(baseMatch, leadSourceFilter, fieldPrefix = '') {
	if (!baseMatch) return;
	const registeredByIds = toB2cObjectIdList(
		Array.isArray(leadSourceFilter) ? leadSourceFilter : leadSourceFilter?.registeredByIds
	).filter((id) => mongoose.Types.ObjectId.isValid(String(id)));
	const candidateIds = toB2cObjectIdList(
		Array.isArray(leadSourceFilter) ? [] : leadSourceFilter?.candidateIds
	).filter((id) => mongoose.Types.ObjectId.isValid(String(id)));
	if (!registeredByIds.length && !candidateIds.length) return;

	const or = [];
	if (registeredByIds.length) or.push({ [`${fieldPrefix}registeredBy`]: { $in: registeredByIds } });
	if (candidateIds.length) or.push({ [`${fieldPrefix}_candidate`]: { $in: candidateIds } });
	const sourceClause = or.length === 1 ? or[0] : { $or: or };

	if (fieldPrefix) {
		baseMatch.$and = [...(baseMatch.$and || []), sourceClause];
		return;
	}

	const pushAnd = (clause) => {
		baseMatch.$and = [...(baseMatch.$and || []), clause];
	};

	if (baseMatch.registeredBy) {
		const existing = baseMatch.registeredBy;
		delete baseMatch.registeredBy;
		pushAnd({ registeredBy: existing });
		pushAnd(sourceClause);
		return;
	}

	if (baseMatch.$or && sourceClause.$or) {
		pushAnd({ $or: baseMatch.$or });
		delete baseMatch.$or;
		pushAnd(sourceClause);
		return;
	}

	if (Array.isArray(baseMatch.$and)) {
		pushAnd(sourceClause);
		return;
	}

	if (sourceClause.$or) {
		baseMatch.$or = sourceClause.$or;
		return;
	}

	Object.assign(baseMatch, sourceClause);
}

function buildB2cCreatedDateRange(fromDate, toDate) {
	const range = {};
	if (fromDate) range.$gte = new Date(fromDate);
	if (toDate) {
		const to = new Date(toDate);
		// Match appliedCandidates: cover the full selected day regardless of timezone.
		to.setDate(to.getDate() + 1);
		range.$lte = to;
	}
	return range;
}

function andB2cMatchClause(match, clause) {
	if (!match || !clause || !Object.keys(clause).length) return;
	if (Array.isArray(match.$and)) {
		match.$and.push(clause);
		return;
	}
	if (match.$or) {
		const existingOr = match.$or;
		delete match.$or;
		match.$and = [{ $or: existingOr }, clause];
		return;
	}
	Object.assign(match, clause);
}

/** Admission card should match lead created date OR the date it was moved to admission. */
function applyAdmissionDateFilterToMatch(match, createdFromDate, createdToDate) {
	if (!createdFromDate && !createdToDate) return;
	const range = buildB2cCreatedDateRange(createdFromDate, createdToDate);
	andB2cMatchClause(match, {
		$or: [
			{ admissionDate: range },
			{ createdAt: range },
			{
				logs: {
					$elemMatch: {
						action: 'Moved to Admission List',
						timestamp: range,
					},
				},
			},
		],
	});
}

/** Admission Creation filter: only the date the profile was moved to admission. */
function applyAdmissionCreationDateFilterToMatch(match, fromDate, toDate) {
	if (!match || (!fromDate && !toDate)) return;
	const range = buildB2cCreatedDateRange(fromDate, toDate);
	andB2cMatchClause(match, {
		$or: [
			{ admissionDate: range },
			{
				logs: {
					$elemMatch: {
						action: 'Moved to Admission List',
						timestamp: range,
					},
				},
			},
		],
	});
}

function isB2cQuickSearch(name) {
	return Boolean(name && String(name).trim());
}

/** Dept/project/course/center/batch/name selection widens any user from own leads to matching leads. */
function hasB2cUserSelectedWideningFilter({
	projectsArray,
	verticalsArray,
	courseArray,
	centerArray,
	batchArray,
	name,
} = {}) {
	return Boolean(
		(Array.isArray(projectsArray) && projectsArray.length) ||
		(Array.isArray(verticalsArray) && verticalsArray.length) ||
		(Array.isArray(courseArray) && courseArray.length) ||
		(Array.isArray(centerArray) && centerArray.length) ||
		(Array.isArray(batchArray) && batchArray.length) ||
		isB2cQuickSearch(name)
	);
}

function applyB2cAccessKeepingUserWidening(user, {
	projectsArray = [],
	verticalsArray = [],
	courseArray = [],
	centerArray = [],
	batchArray = [],
	name,
} = {}) {
	const userSelectedWideningFilter = hasB2cUserSelectedWideningFilter({
		projectsArray,
		verticalsArray,
		courseArray,
		centerArray,
		batchArray,
		name,
	});
	// Default view is owner/co-owner only. Do not auto-fill access verticals/projects
	// into the query — that hid own leads and zeroed dashboard counts.
	if (!userSelectedWideningFilter) {
		return {
			verticalsArray: [],
			projectsArray: [],
			userSelectedWideningFilter: false,
		};
	}
	const scoped = applyB2cAccessToFilters(user, verticalsArray, projectsArray);
	return {
		verticalsArray: scoped.verticalsArray,
		projectsArray: scoped.projectsArray,
		userSelectedWideningFilter,
	};
}

async function resolveB2cOwnershipTeamMembers(user, counselorArray = [], options = {}) {
	// Quick search looks across all B2C leads, not only owned/assigned ones.
	if (options.searchAllLeads) {
		return [];
	}

	if (Array.isArray(counselorArray) && counselorArray.length > 0) {
		return counselorArray;
	}

	const isAdmin = user?.permissions?.permission_type === 'Admin';
	// Default is own/associated leads. A dept, project, course, center, or batch filter shows every matching lead.
	if (options.userSelectedWideningFilter) {
		return [];
	}
	if (isAdmin) {
		return user?._id ? [user._id] : [];
	}

	const teamMembers = await getAllTeamMembers(user._id);
	if (Array.isArray(teamMembers) && teamMembers.length > 0) {
		return teamMembers;
	}
	return user?._id ? [user._id] : [];
}

const createB2cGoogleCalendarFollowup = async ({ reqUser, appliedCourseId, followupDate, remarks }) => {
	const { createGoogleCalendarEvent } = require('../services/googleservice');
	const appliedCourse = await AppliedCourses.findById(appliedCourseId)
		.populate('_candidate', 'name mobile email')
		.populate('_course', 'name')
		.populate('_center', 'name');

	if (!appliedCourse) {
		return { error: 'Applied course not found for follow-up calendar event' };
	}

	const scheduledDateTime = new Date(followupDate);
	const event = {
		summary: `B2C Follow-up: ${appliedCourse?._candidate?.name || 'Unknown'}`,
		description: [
			`Follow-up with ${appliedCourse?._candidate?.name || 'Unknown'}`,
			'',
			`Mobile: ${appliedCourse?._candidate?.mobile || 'N/A'}`,
			`Email: ${appliedCourse?._candidate?.email || 'N/A'}`,
			`Course: ${appliedCourse?._course?.name || 'N/A'}`,
			`Center: ${appliedCourse?._center?.name || 'N/A'}`,
			'',
			`Remarks: ${remarks || 'No remarks'}`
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
				{ method: 'email', minutes: 24 * 60 },
				{ method: 'popup', minutes: 60 },
			],
		},
	};

	return createGoogleCalendarEvent({
		user: reqUser,
		event
	});
};

/**
 * Email B2C lead owner (counsellor) and up to 2 optional co-owners when a lead is updated.
 * Failures are logged only — they must not block the API response.
 */
const escapeHtmlB2cNotify = (value) =>
	String(value ?? '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');

const loadB2cLeadForEmailNotify = (leadId) =>
	AppliedCourses.findById(leadId)
		.select('counsellor leadCoOwner leadCoOwner2 _candidate _course')
		.populate('counsellor', 'name email')
		.populate('leadCoOwner', 'name email')
		.populate('leadCoOwner2', 'name email')
		.populate('_candidate', 'name mobile email')
		.populate('_course', 'name');

const notifyB2cLeadOwnerAndCoOwner = async ({ lead, changedBy, changeType, changeDetails }) => {
	try {
		if (!lead) return;

		const resolveUser = async (ref) => {
			if (!ref) return null;
			if (typeof ref === 'object' && (ref.email || ref.name)) {
				return { name: ref.name || 'User', email: ref.email || '' };
			}
			const id = typeof ref === 'object' ? ref._id : ref;
			if (!id || !mongoose.Types.ObjectId.isValid(String(id))) return null;
			const user = await User.findById(id).select('name email').lean();
			return user ? { name: user.name || 'User', email: user.email || '' } : null;
		};

		const [owner, coOwner1, coOwner2] = await Promise.all([
			resolveUser(lead.counsellor),
			resolveUser(lead.leadCoOwner),
			resolveUser(lead.leadCoOwner2),
		]);

		console.log('[B2C Email Notify] ========== START ==========');
		console.log('[B2C Email Notify] Lead ID:', String(lead._id || ''));
		console.log('[B2C Email Notify] Candidate:', lead._candidate?.name || 'N/A');
		console.log('[B2C Email Notify] Course:', lead._course?.name || 'N/A');
		console.log('[B2C Email Notify] Changed by:', changedBy?.name || changedBy?._id || 'Unknown');
		console.log('[B2C Email Notify] Change:', changeDetails || changeType || 'Lead updated');
		console.log('[B2C Email Notify] Owner (counsellor):', owner ? `${owner.name} <${owner.email || 'NO EMAIL'}>` : 'N/A');
		console.log('[B2C Email Notify] Co-owner 1:', coOwner1 ? `${coOwner1.name} <${coOwner1.email || 'NO EMAIL'}>` : 'N/A');
		console.log('[B2C Email Notify] Co-owner 2:', coOwner2 ? `${coOwner2.name} <${coOwner2.email || 'NO EMAIL'}>` : 'N/A');

		const recipientMap = new Map();
		for (const person of [owner, coOwner1, coOwner2]) {
			const email = String(person?.email || '').trim().toLowerCase();
			if (email) recipientMap.set(email, person.email.trim());
		}

		const recipients = [...recipientMap.values()];
		if (!recipients.length) {
			console.log('[B2C Email Notify] SKIPPED — no owner/co-owner email found');
			console.log('[B2C Email Notify] ========== END ==========');
			return;
		}

		console.log('[B2C Email Notify] Recipients:', recipients.join(', '));

		const candidateName = lead._candidate?.name || 'B2C Lead';
		const courseName = lead._course?.name || 'N/A';
		const changedByName = changedBy?.name || 'A user';
		const subject = `B2C Lead Updated: ${candidateName}`;
		const detailsText = changeDetails || changeType || 'Lead details were updated';

		const message = `
			<div style="font-family: Arial, sans-serif; color: #222; line-height: 1.5;">
				<p>Hello,</p>
				<p>
					<strong>${escapeHtmlB2cNotify(changedByName)}</strong> updated a B2C lead
					<strong>${escapeHtmlB2cNotify(candidateName)}</strong>.
				</p>
				<p><strong>Change:</strong> ${escapeHtmlB2cNotify(detailsText)}</p>
				<ul>
					<li><strong>Course:</strong> ${escapeHtmlB2cNotify(courseName)}</li>
					<li><strong>Mobile:</strong> ${escapeHtmlB2cNotify(lead._candidate?.mobile || 'N/A')}</li>
					<li><strong>Email:</strong> ${escapeHtmlB2cNotify(lead._candidate?.email || 'N/A')}</li>
					<li><strong>Owner (Counsellor):</strong> ${escapeHtmlB2cNotify(owner?.name || 'N/A')}</li>
					<li><strong>Co-owner 1:</strong> ${escapeHtmlB2cNotify(coOwner1?.name || 'N/A')}</li>
					<li><strong>Co-owner 2:</strong> ${escapeHtmlB2cNotify(coOwner2?.name || 'N/A')}</li>
				</ul>
				<p style="color:#666;font-size:12px;">This is an automated notification from Focalyt Portal.</p>
			</div>
		`;

		await Promise.all(
			recipients.map(async (email) => {
				try {
					console.log('[B2C Email Notify] Sending to:', email);
					await sendMail(subject, message, email);
					console.log('[B2C Email Notify] Sent OK to:', email);
				} catch (err) {
					console.error('[B2C Email Notify] FAILED for:', email, err?.message || err);
				}
			})
		);
		console.log('[B2C Email Notify] ========== END ==========');
	} catch (error) {
		console.error('[B2C Email Notify] ERROR:', error?.message || error);
	}
};

router.use("/b2b", isCollege, leadRankingRoutes);
router.use("/b2b", isCollege, b2bRoutes);
router.use("/b2b_copy", isCollege, b2bCopyRoutes);
router.use("/statusB2b", statusB2bRoutes);
router.use("/milestoneB2b", milestoneB2bRoutes);
router.use("/placementStatus", placementRoutes);
router.use("/androidApp", androidAppRoutes);

router.use("/todo", isCollege, todoRoutes);
router.use("/attendance", isCollege, attendanceRoutes);
router.use("/classroom-media", isCollege, classroomMediaRoutes);
router.use("/whatsapp", whatsappRoutes);

router.use("/digitalLead", digitalLeadRoutes);
router.use("/hr", hrRoutes);
router.use("/leadAssignmentRule", isCollege, leadAssignmentRuleRoutes);
router.use("/jobAssignmentRule", isCollege, jobAssignmentRuleRoutes);
router.use("/qualification", isCollege, qualificationSettingRoutes);
router.use("/job", jobRoutes);
router.use("/users", userRoutes);
router.use("/batches", isCollege, batchRoutes);
router.use('/batch-monitoring', isCollege, batchMonitoringRoutes);
router.use('/attendance-configurations', isCollege, attendanceConfigurationRoutes);
router.use("/sms", isCollege, smsRoutes);
router.use("/roles", isCollege, roleManagementRoutes);
router.use("/candidate", isCollege, candidateRoutes);
router.use("/skillTest", isCollege, skillTestRoutes);
router.use("/careerObjective", isCollege, careerObjectiveRoutes);
// router.use(isCollege);
router.use("/coverLetter", isCollege, coverLetterRoutes);
router.use("/mockInterview", isCollege, mockInterviewRoutes);
router.use("/courses", isCollege, coursesRoutes);
router.use("/status", statusRoutes);
router.use("/milestone", milestoneRoutes);
router.use("/dripmarketing", isCollege, dripmarketingRoutes);
router.use("/lrp", isCollege, lrpRoutes);
router.use("/video-timestamp", videoTimestampRoutes);
router.use("/trainer", trainerRoutes)
router.use("/session-plans", isCollege, sessionPlanRoutes)
router.use("/timetable", isCollege, timetableRoutes)
router.use("/course-activities", isCollege, courseActivityRoutes)
router.use("/course-tots", isCollege, courseTotRoutes)
router.use("/b2c", b2cCatalogRoutes)
const readXlsxFile = require("read-excel-file/node");
const appliedCourses = require("../../models/appliedCourses");


const AWS = require("aws-sdk");
const multer = require('multer');
const crypto = require("crypto");

const {
	accessKeyId,
	secretAccessKey,
	bucketName,
	region,
	authKey,
	msg91WelcomeTemplate,
} = require("../../../config");

AWS.config.update({
	accessKeyId,
	secretAccessKey,
	region,
});
// Define the custom error
class InvalidParameterError extends Error {
	constructor(message) {
		super(message);
		this.name = 'InvalidParameterError';
	}
}

const s3 = new AWS.S3({ region, signatureVersion: 'v4' });
const objectStorage = require('../../../helpers/objectStorage');
const { normalizeStorageKey, resolvePublicUrl } = require('../../../helpers/s3Storage');
const { buildCourseDocumentKey } = require('../../../helpers/storagePaths');
const allowedVideoExtensions = ['mp4', 'mkv', 'mov', 'avi', 'wmv'];
const allowedImageExtensions = ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp'];
const allowedDocumentExtensions = ['pdf', 'doc', 'docx']; // ✅ PDF aur DOC types allow karein

const allowedExtensions = [...allowedVideoExtensions, ...allowedImageExtensions, ...allowedDocumentExtensions];

const WHATSAPP_API_URL = process.env.WHATSAPP_API_URL || 'https://graph.facebook.com/v21.0';
const WHATSAPP_PHONE_NUMBER_ID = process.env.WHATSAPP_PHONE_ID;
const WHATSAPP_ACCESS_TOKEN = process.env.WHATSAPP_ACCESS_TOKEN;

const formatWhatsappPhoneNumber = (phoneNumber) => {
	if (!phoneNumber && phoneNumber !== 0) {
		return null;
	}

	let cleaned = String(phoneNumber).trim();
	cleaned = cleaned.replace(/[\s\-()]/g, '');

	if (cleaned.startsWith('+')) {
		cleaned = cleaned.slice(1);
	}

	if (/^\d+$/.test(cleaned) === false) {
		return null;
	}

	if (cleaned.length === 10 && /^[6-9]\d{9}$/.test(cleaned)) {
		return `+91${cleaned}`;
	}

	if (cleaned.length === 12 && cleaned.startsWith('91')) {
		return `+${cleaned}`;
	}

	if (cleaned.length >= 8 && cleaned.length <= 15) {
		return `+${cleaned}`;
	}

	return null;
};

const clampWhatsappBody = (body) => {
	if (!body) return '';
	const limit = 4000;
	if (body.length <= limit) return body;
	return `${body.slice(0, limit - 3)}...`;
};

const buildDailyDiaryWhatsappMessage = ({
	candidateName,
	trainerName,
	batchName,
	courseName,
	assignmentDetail,
	studyMaterials = [],
	projectVideos = []
}) => {
	const parts = [];
	const firstName = candidateName ? candidateName.split(' ')[0] : 'Student';
	parts.push(`Hi ${firstName},`);

	const contextSegments = [];
	if (batchName) contextSegments.push(batchName);
	if (courseName) contextSegments.push(courseName);
	const contextText = contextSegments.length > 0 ? ` for ${contextSegments.join(' - ')}` : '';

	if (trainerName) {
		parts.push(`Here is today's daily diary update${contextText} from ${trainerName}.`);
	} else {
		parts.push(`Here is today's daily diary update${contextText}.`);
	}

	if (assignmentDetail) {
		parts.push(`Assignment:\n${assignmentDetail}`);
	}

	const appendAttachmentList = (files, label) => {
		if (!files || files.length === 0) return;
		const maxItems = 5;
		const displayFiles = files.slice(0, maxItems);
		const rows = displayFiles.map((file, index) => {
			const name = file?.fileName || `File ${index + 1}`;
			const url = file?.fileUrl ? ` - ${file.fileUrl}` : '';
			return `${index + 1}. ${name}${url}`;
		});
		parts.push(`${label}:\n${rows.join('\n')}`);
		if (files.length > maxItems) {
			parts.push(`...and ${files.length - maxItems} more ${label.toLowerCase()}.`);
		}
	};

	appendAttachmentList(studyMaterials, 'Study Materials');
	appendAttachmentList(projectVideos, 'Project Videos');

	if (trainerName) {
		parts.push(`Regards,\n${trainerName}`);
	}

	return clampWhatsappBody(parts.join('\n\n'));
};

const sendDailyDiaryWhatsappNotifications = async ({
	dailyDiaryId,
	batchId,
	courseId,
	sendTo,
	selectedStudentIds = [],
	assignmentDetail,
	studyMaterials,
	projectVideos,
	trainerName,
	collegeId
}) => {
	try {
		if (!WHATSAPP_PHONE_NUMBER_ID || !WHATSAPP_ACCESS_TOKEN) {
			console.warn('WhatsApp credentials missing. Skipping Daily Diary notifications.');
			return;
		}

		const query = {
			batch: batchId,
			admissionDone: { $in: [true] },
			dropout: { $ne: true }
		};

		if (sendTo === 'individual') {
			const filteredIds = (selectedStudentIds || [])
				.filter(Boolean)
				.map((id) => (id instanceof mongoose.Types.ObjectId ? id : new mongoose.Types.ObjectId(id)));

			if (filteredIds.length === 0) {
				console.warn('No students selected for individual Daily Diary WhatsApp notification.');
				return;
			}

			query._id = { $in: filteredIds };
		}

		const [batchDoc, courseDoc, appliedCoursesDocs] = await Promise.all([
			Batch.findById(batchId).select('name').lean(),
			Courses.findById(courseId).select('name').lean(),
			AppliedCourses.find(query)
				.populate('_candidate', 'name mobile whatsapp')
				.select('_candidate')
				.lean()
		]);

		if (!appliedCoursesDocs || appliedCoursesDocs.length === 0) {
			console.warn('No recipients found for Daily Diary WhatsApp notification.');
			return;
		}

		const deliveryStatus = [];
		const url = `${WHATSAPP_API_URL}/${WHATSAPP_PHONE_NUMBER_ID}/messages`;
		const headers = {
			Authorization: `Bearer ${WHATSAPP_ACCESS_TOKEN}`,
			'Content-Type': 'application/json'
		};

		for (const appliedCourse of appliedCoursesDocs) {
			const candidate = appliedCourse._candidate;
			const candidateName = candidate?.name || 'Student';
			const rawPhone = candidate?.whatsapp || candidate?.mobile;
			const formattedPhone = formatWhatsappPhoneNumber(rawPhone);

			if (!formattedPhone) {
				console.warn(`Skipping WhatsApp notification. Invalid phone number for ${candidateName}.`);
				deliveryStatus.push({
					student: appliedCourse._id,
					delivered: false
				});
				continue;
			}

			const body = buildDailyDiaryWhatsappMessage({
				candidateName,
				trainerName,
				batchName: batchDoc?.name,
				courseName: courseDoc?.name,
				assignmentDetail,
				studyMaterials,
				projectVideos
			});

			const payload = {
				messaging_product: 'whatsapp',
				to: formattedPhone,
				type: 'text',
				text: {
					preview_url: false,
					body
				}
			};

			try {
				const response = await axios.post(url, payload, { headers });
				const whatsappMessageId = response.data?.messages?.[0]?.id || null;

				if (collegeId && WhatsAppMessage) {
					await WhatsAppMessage.create({
						collegeId,
						to: formattedPhone,
						message: body,
						messageType: 'text',
						status: 'sent',
						direction: 'outgoing',
						whatsappMessageId,
						candidateName
					});
				}

				deliveryStatus.push({
					student: appliedCourse._id,
					delivered: true
				});
			} catch (error) {
				const errorMessage = error.response?.data?.error?.message || error.message;
				console.error('Failed to send Daily Diary WhatsApp notification:', errorMessage);
				deliveryStatus.push({
					student: appliedCourse._id,
					delivered: false
				});
			}
		}

		if (dailyDiaryId && deliveryStatus.length > 0) {
			await DailyDiary.findByIdAndUpdate(
				dailyDiaryId,
				{ deliveryStatus },
				{ new: true }
			);
		}
	} catch (notificationError) {
		console.error('Unexpected error while sending Daily Diary WhatsApp notifications:', notificationError);
	}
};


const destination = path.resolve(__dirname, '..', '..', '..', 'public', 'temp');
if (!fs.existsSync(destination)) fs.mkdirSync(destination);

const storage = multer.diskStorage({
	destination,
	filename: (req, file, cb) => {
		const ext = path.extname(file.originalname);
		const basename = path.basename(file.originalname, ext);
		cb(null, `${basename}-${Date.now()}${ext}`);
	},
});

const upload = multer({ storage }).single('file');

// Utility function to check and convert string to ObjectId
const validateAndConvertId = (id) => {
	try {
		// If it's already an ObjectId, return it
		if (id instanceof mongoose.Types.ObjectId) {
			return id;
		}

		// If it's a string, check if it's a valid ObjectId
		if (typeof id === 'string') {
			if (!mongoose.Types.ObjectId.isValid(id)) {
				throw new Error('Invalid ObjectId format');
			}
			return new mongoose.Types.ObjectId(id);
		}

		throw new Error('Invalid ID type');
	} catch (error) {
		throw new Error(`ID validation failed: ${error.message}`);
	}
};

// Function to update followups at 11:55 PM IST
const updateFollowupsToMissed = async () => {
	try {
		// Get current time in IST (UTC+5:30)
		const now = new Date();
		const istTime = new Date(now.getTime() + (5.5 * 60 * 60 * 1000));
		const hours = istTime.getUTCHours();
		const minutes = istTime.getUTCMinutes();

		// Check if current time is exactly 11:55 PM IST
		if (hours === 23 && minutes === 55) {
			// Fetch all profiles with 'Planned' followups
			const profiles = await AppliedCourses.find({
				'followups.status': 'Planned',
				'followups.date': { $lte: new Date() }  // Ensure followup date is in the past or current
			});

			// Loop through profiles to update 'Planned' followups to 'Missed'
			for (const profile of profiles) {
				// Map through followups array and update status
				const updatedFollowups = profile.followups.map(followup => {
					if (followup.status === 'Planned') {
						followup.status = 'Missed';  // Change status to 'Missed'
					}
					return followup;
				});

				// Update the followups array and save the changes
				profile.followups = updatedFollowups;

				// Add log entry for the status change
				profile.logs.push({
					user: new mongoose.Types.ObjectId('64ab1234abcd5678ef901234'), // System user ID
					timestamp: new Date(),
					action: 'Followup Status Changed',
					remarks: `Followup status automatically changed from 'Planned' to 'Missed' for date ${followup.date}`
				});

				await profile.save();
			}
		}
	} catch (error) {
		console.error('Error updating followups to missed:', error);
	}
};

// Schedule the cron job to run at 11:55 PM every day
cron.schedule('55 23 * * *', updateFollowupsToMissed);  // This will run at 11:55 PM every day

router.route('/')
	.get(async (req, res) => {
		let user = req.session.user
		if (!user) {
			res.redirect("/college/login");
		}
		else {
			res.redirect("/college/dashboard");
		}
	})
router.route("/login")

	.post(async (req, res) => {
		try {
			const { userInput, password } = req.body;
			const rawInput = String(userInput || '').trim();
			const rawPassword = String(password || '');

			if (!rawInput) {
				return res.json({ status: false, error: 'Please enter mobile number or email' });
			}
			if (!rawPassword) {
				return res.json({ status: false, error: 'Please enter your password' });
			}

			const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawInput);
			let query;

			if (isEmail) {
				query = { email: rawInput.toLowerCase(), role: 2 };
			} else {
				const digits = rawInput.replace(/\D/g, '');
				const mobileNumber = Number(digits.slice(-10));
				if (!/^\d{10}$/.test(digits.slice(-10)) || Number.isNaN(mobileNumber)) {
					return res.json({
						status: false,
						error: 'Enter a valid 10-digit mobile number or email',
					});
				}
				// Match both number and string mobile storage shapes.
				query = {
					role: 2,
					$or: [{ mobile: mobileNumber }, { mobile: String(mobileNumber) }],
				};
			}

			const user = await User.findOne(query);

			if (!user) {
				return res.json({ status: false, error: 'User not found' });
			}

			const isMatch = user.validPassword(rawPassword);
			if (!isMatch) {
				return res.json({ status: false, error: 'Wrong password' });
			}

			const userId = new mongoose.Types.ObjectId(user._id);
			const college = await College.findOne(
				{ _concernPerson: { $elemMatch: { _id: userId } } },
				'name _concernPerson'
			);

			if (!college) {
				return res.json({
					status: false,
					error: 'No college is linked to this account. Contact your admin.',
				});
			}

			const concernPersonData = (college._concernPerson || []).find(
				(p) => p?._id && String(p._id) === String(userId)
			);
			const isDefaultAdmin = Boolean(concernPersonData?.isDefaultAdmin);
			const token = await user.generateAuthToken();

			const userData = {
				_id: user._id,
				name: user.name,
				role: 2,
				email: user.email,
				mobile: user.mobile,
				collegeName: college.name,
				collegeId: college._id,
				token,
				isDefaultAdmin,
				googleAuthToken: user.googleAuthToken,
				permissions: user.permissions,
			};

			return res.json({ status: true, message: 'Login successful', userData });
		} catch (err) {
			console.log('====================>!err ', err.message);
			return res.json({ status: false, error: err.message || 'Login failed' });
		}
	});

router.route('/permission')
	.get(isCollege, async (req, res) => {
		try {
			const user = req.user;
			const permissions = user.permissions;
			const departments_access = user.departments_access || [];
			const projects_access = user.projects_access || [];
			const verticals_access = user.verticals_access || [];
			const b2c_projects_access = user.b2c_projects_access || [];
			const presented = permissions?.toObject ? permissions.toObject() : permissions;
			if (presented?.custom_permissions) {
				presented.custom_permissions = presentClubPermissions(presented.custom_permissions);
			}
			return res.send({
				status: true,
				message: "Permission fetched successfully",
				permissions: presented,
				departments_access,
				projects_access,
				verticals_access,
				b2c_projects_access
			});
		} catch (err) {
			return res.send({ status: false, error: err.message });
		}
	});

router.route("/register")
	.post(async (req, res) => {
		try {
			const { collegeName, concernedPerson, email, mobile, type, password, confirmPassword, location } = req.body;


			const { value, error } = await CollegeValidators.register(req.body)
			if (error) {
				console.log('====== register error ', error, value)
				return res.send({ status: false, error: error.message });
			}
			let checkEmail = await User.findOne({
				email: email,
				isDeleted: false,
				role: 2,
			});
			let checkNumber = await User.findOne({
				mobile,
				isDeleted: false,
				role: 2,
			});
			if (checkNumber || checkEmail) {
				return res.send({
					status: "failure",
					error: "Number Or Email already exists!",
				});
			}

			if (!checkEmail && !checkNumber) {
				if (password === confirmPassword) {
					const user = await User.create({
						name: concernedPerson,
						email,
						mobile,
						role: 2,
						password,
						permissions: {
							permission_type: 'Admin',
						}
					});
					if (!user) {
						return res.send({
							status: "failure",
							error: "College user not created!",
						});
					}
					// Prepare college data
					const collegeData = {
						_concernPerson: [{ _id: user._id, defaultAdmin: true }],
						name: collegeName,
						type: type,
						location
					};

					// If type is "Private University", set the concerned person as default trainer
					if (type === 'Private University') {
						collegeData.defaultTrainer = user._id;
					}

					let college = await College.create(collegeData);
					if (!college) {
						return res.send({ status: "failure", error: "College not created!" });
					}


					const statusData = {
						title: "Untouch Lead",
						description: "This is the default status for all new leads",
						index: 0,
						milestone: '',
						substatuses: [],
						college: college._id
					}

					const newSubstatus = {
						title: "Untouch Lead",
						description: "This is the default status for all new leads",
						hasRemarks: false,
						hasFollowup: false,
						hasAttachment: false
					}

					const newStatus = await new Status(statusData).save();
					newStatus.substatuses.push(newSubstatus);
					const newSubStatusData = await newStatus.save();

					const newStatusB2B = await new StatusB2b(statusData).save();
					newStatusB2B.substatuses.push(newSubstatus);
					const newSubStatusB2BData = await newStatusB2B.save();

					return res.send({
						status: "success",
						message: "College registered successfully",
					})
				}
				else {
					return res.send({ status: false, error: "Password and Confirm Password not matched" });

				}
			}
		} catch (err) {
			console.log('====================>!err ', err.message)
			return res.send({ status: false, error: err.message });
		}
	});


// router.route("/appliedCandidates").get(isCollege, async (req, res) => {
// 		try {
// 			const user = req.user;
// 			let teamMembers = await getAllTeamMembers(user._id);

// 			const college = await College.findOne({
// 				'_concernPerson._id': user._id
// 			});

// 			const page = parseInt(req.query.page) || 1;
// 			const limit = parseInt(req.query.limit) || 50;
// 			const skip = (page - 1) * limit;

// 			// Extract ALL filter parameters from query
// 			const {
// 				name,
// 				courseType,
// 				status,
// 				leadStatus,
// 				sector,
// 				createdFromDate,
// 				createdToDate,
// 				modifiedFromDate,
// 				modifiedToDate,
// 				nextActionFromDate,
// 				nextActionToDate,
// 				// Multi-select filters (these come as JSON strings)
// 				projects,
// 				verticals,
// 				course,
// 				center,
// 				counselor
// 			} = req.query;

// 			// Parse multi-select filter values
// 			let projectsArray = [];
// 			let verticalsArray = [];
// 			let courseArray = [];
// 			let centerArray = [];
// 			let counselorArray = [];

// 			try {
// 				if (projects) projectsArray = JSON.parse(projects);
// 				if (verticals) verticalsArray = JSON.parse(verticals);
// 				if (course) courseArray = JSON.parse(course);
// 				if (center) centerArray = JSON.parse(center);
// 				if (counselor) counselorArray = JSON.parse(counselor);
// 			} catch (parseError) {
// 				console.error('Error parsing filter arrays:', parseError);
// 			}

// 			if (counselorArray.length > 0) {
// 				teamMembers = counselorArray
// 			}




// 			let allFilteredResults = [];

// 			for (let member of teamMembers) {
// 				// Build aggregation pipeline
// 				let aggregationPipeline = [];

// 				if (typeof member === 'string') {
// 					member = new mongoose.Types.ObjectId(member)

// 				}


// 				// Base match stage
// 				let baseMatchStage = {
// 					kycStage: { $nin: [true] },
// 					kyc: { $nin: [true] },
// 					admissionDone: { $nin: [true] },
// 					$or: [
// 						{ registeredBy: member },
// 						{
// 							$expr: {
// 								$eq: [
// 									{ $arrayElemAt: ["$leadAssignment._counsellor", -1] },
// 									member
// 								]
// 							}
// 						}
// 					]
// 				};

// 				// Add date filters to base match
// 				if (createdFromDate || createdToDate) {
// 					baseMatchStage.createdAt = {};
// 					if (createdFromDate) {
// 						baseMatchStage.createdAt.$gte = new Date(createdFromDate);
// 					}
// 					if (createdToDate) {
// 						const toDate = new Date(createdToDate);
// 						toDate.setHours(23, 59, 59, 999);
// 						baseMatchStage.createdAt.$lte = toDate;
// 					}
// 				}

// 				if (modifiedFromDate || modifiedToDate) {
// 					baseMatchStage.updatedAt = {};
// 					if (modifiedFromDate) {
// 						baseMatchStage.updatedAt.$gte = new Date(modifiedFromDate);
// 					}
// 					if (modifiedToDate) {
// 						const toDate = new Date(modifiedToDate);
// 						toDate.setHours(23, 59, 59, 999);
// 						baseMatchStage.updatedAt.$lte = toDate;
// 					}
// 				}

// 				if (nextActionFromDate || nextActionToDate) {
// 					baseMatchStage.followupDate = {};
// 					if (nextActionFromDate) {
// 						baseMatchStage.followupDate.$gte = new Date(nextActionFromDate);
// 					}
// 					if (nextActionToDate) {
// 						const toDate = new Date(nextActionToDate);
// 						toDate.setHours(23, 59, 59, 999);
// 						baseMatchStage.followupDate.$lte = toDate;
// 					}
// 				}

// 				// Status filters
// 				if (status && status !== 'true') {
// 					baseMatchStage._leadStatus = new mongoose.Types.ObjectId(status);
// 				}
// 				if (leadStatus) {
// 					baseMatchStage._leadStatus = new mongoose.Types.ObjectId(leadStatus);
// 				}

// 				// Add base match stage
// 				aggregationPipeline.push({ $match: baseMatchStage });

// 				// Lookup stages for all related collections
// 				aggregationPipeline.push(
// 					// Course lookup with sectors, vertical, project population
// 					{
// 						$lookup: {
// 							from: 'courses',
// 							localField: '_course',
// 							foreignField: '_id',
// 							as: '_course',
// 							pipeline: [
// 								{
// 									$lookup: {
// 										from: 'sectors',
// 										localField: 'sectors',
// 										foreignField: '_id',
// 										as: 'sectors'
// 									}
// 								},
// 								{
// 									$lookup: {
// 										from: 'verticals',
// 										localField: 'vertical',
// 										foreignField: '_id',
// 										as: 'verticalData'
// 									}
// 								},
// 								{
// 									$lookup: {
// 										from: 'projects',
// 										localField: 'project',
// 										foreignField: '_id',
// 										as: 'projectData'  // ← Different name
// 									}
// 								},
// 								{
// 									$addFields: {
// 										projectInfo: { $arrayElemAt: ['$projectData', 0] },  // ← Single object
// 										// Keep original 'project' field as ObjectId
// 										verticalInfo: { $arrayElemAt: ['$verticalData', 0] },
// 									}
// 								}
// 							]
// 						}
// 					},
// 					{ $unwind: '$_course' },

// 					// Lead Status lookup
// 					{
// 						$lookup: {
// 							from: 'status',
// 							localField: '_leadStatus',
// 							foreignField: '_id',
// 							as: '_leadStatus'
// 						}
// 					},
// 					{ $unwind: { path: '$_leadStatus', preserveNullAndEmptyArrays: true } },

// 					// Center lookup
// 					{
// 						$lookup: {
// 							from: 'centers',
// 							localField: '_center',
// 							foreignField: '_id',
// 							as: '_center'
// 						}
// 					},
// 					{ $unwind: { path: '$_center', preserveNullAndEmptyArrays: true } },

// 					// Registered By lookup
// 					{
// 						$lookup: {
// 							from: 'users',
// 							localField: 'registeredBy',
// 							foreignField: '_id',
// 							as: 'registeredBy'
// 						}
// 					},
// 					{ $unwind: { path: '$registeredBy', preserveNullAndEmptyArrays: true } },

// 					// Candidate lookup with applied courses
// 					{
// 						$lookup: {
// 							from: 'candidateprofiles',
// 							localField: '_candidate',
// 							foreignField: '_id',
// 							as: '_candidate',
// 							pipeline: [
// 								{
// 									$lookup: {
// 										from: 'appliedcourses',
// 										localField: '_appliedCourses',
// 										foreignField: '_id',
// 										as: '_appliedCourses',
// 										pipeline: [
// 											{
// 												$lookup: {
// 													from: 'courses',
// 													localField: '_course',
// 													foreignField: '_id',
// 													as: '_course'
// 												}
// 											},
// 											{
// 												$lookup: {
// 													from: 'users',
// 													localField: 'registeredBy',
// 													foreignField: '_id',
// 													as: 'registeredBy'
// 												}
// 											},
// 											{
// 												$lookup: {
// 													from: 'centers',
// 													localField: '_center',
// 													foreignField: '_id',
// 													as: '_center'
// 												}
// 											},
// 											{
// 												$lookup: {
// 													from: 'status',
// 													localField: '_leadStatus',
// 													foreignField: '_id',
// 													as: '_leadStatus'
// 												}
// 											}
// 										]
// 									}
// 								}
// 							]
// 						}
// 					},
// 					{ $unwind: { path: '$_candidate', preserveNullAndEmptyArrays: true } },

// 					// Logs lookup

// 					{
// 						$lookup: {
// 							from: 'users',
// 							localField: 'logs.user',
// 							foreignField: '_id',
// 							as: 'logUsers'
// 						}
// 					},
// 					{
// 						$addFields: {
// 							logs: {
// 								$map: {
// 									input: "$logs",
// 									as: "log",
// 									in: {
// 										$mergeObjects: [
// 											"$$log",
// 											{
// 												user: {
// 													$arrayElemAt: [
// 														{
// 															$filter: {
// 																input: "$logUsers",
// 																cond: { $eq: ["$$this._id", "$$log.user"] }
// 															}
// 														},
// 														0
// 													]
// 												}
// 											}
// 										]
// 									}
// 								}
// 							}
// 						}
// 					}

// 				);

// 				// Filter by college
// 				aggregationPipeline.push({
// 					$match: {
// 						'_course.college': college._id
// 					}
// 				});

// 				// Apply additional filters based on populated data
// 				let additionalMatches = {};

// 				// Course type filter
// 				if (courseType) {
// 					additionalMatches['_course.courseFeeType'] = { $regex: new RegExp(courseType, 'i') };
// 				}

// 				// Sector filter (multi-select)
// 				if (projectsArray.length > 0) {
// 					additionalMatches['_course.project'] = {
// 						$in: projectsArray.map(id => new mongoose.Types.ObjectId(id))
// 					};
// 				}

// 				// Verticals filter (multi-select)
// 				if (verticalsArray.length > 0) {
// 					additionalMatches['_course.vertical'] = { $in: verticalsArray.map(id => new mongoose.Types.ObjectId(id)) };
// 				}

// 				// Course filter (multi-select)
// 				if (courseArray.length > 0) {
// 					additionalMatches['_course._id'] = { $in: courseArray.map(id => new mongoose.Types.ObjectId(id)) };
// 				}

// 				// Center filter (multi-select)
// 				if (centerArray.length > 0) {
// 					additionalMatches['_center._id'] = { $in: centerArray.map(id => new mongoose.Types.ObjectId(id)) };
// 				}


// 				// Name search filter
// 				if (name && name.trim()) {
// 					const searchTerm = name.trim();
// 					const searchRegex = new RegExp(searchTerm, 'i');



// 					additionalMatches.$or = additionalMatches.$or ? [
// 						...additionalMatches.$or,
// 						{ '_candidate.name': searchRegex },
// 						{ '_candidate.mobile': searchRegex },
// 						{ '_candidate.mobile': parseInt(searchTerm) || searchTerm }, // Try both number and string
// 						{ '_candidate.email': searchRegex }
// 					] : [
// 						{ '_candidate.name': searchRegex },
// 						{ '_candidate.mobile': searchRegex },
// 						{ '_candidate.mobile': parseInt(searchTerm) || searchTerm },
// 						{ '_candidate.email': searchRegex }
// 					];
// 				}

// 				// Add additional match stage if any filters are applied
// 				if (Object.keys(additionalMatches).length > 0) {
// 					aggregationPipeline.push({ $match: additionalMatches });
// 				}

// 				// Sort by creation date
// 				aggregationPipeline.push({
// 					$sort: { updatedAt: -1 }
// 				});

// 				// Execute aggregation
// 				const response = await AppliedCourses.aggregate(aggregationPipeline);

// 				// Add unique results to the main array
// 				response.forEach(doc => {
// 					if (!allFilteredResults.some(existingDoc => existingDoc._id.toString() === doc._id.toString())) {
// 						allFilteredResults.push(doc);
// 					}
// 				});
// 			}

// 			// Process results for document counts and other formatting
// 			const results = allFilteredResults.map(doc => {
// 				let selectedSubstatus = null;

// 				if (doc._leadStatus && doc._leadStatus.substatuses && doc._leadSubStatus) {
// 					selectedSubstatus = doc._leadStatus.substatuses.find(
// 						sub => sub._id.toString() === doc._leadSubStatus.toString()
// 					);
// 				}

// 				// Process sectors to show first sector name
// 				const firstSectorName = doc._course?.sectors?.[0]?.name || 'N/A';
// 				if (doc._course) {
// 					doc._course.sectors = firstSectorName;
// 				}

// 				const requiredDocs = doc._course?.docsRequired || [];
// 				const uploadedDocs = doc.uploadedDocs || [];

// 				// Map uploaded docs by docsId for quick lookup
// 				const uploadedDocsMap = {};
// 				uploadedDocs.forEach(d => {
// 					if (d.docsId) uploadedDocsMap[d.docsId.toString()] = d;
// 				});

// 				let combinedDocs = [];

// 				if (requiredDocs) {
// 					// Create a merged array with both required docs and uploaded docs info
// 					combinedDocs = requiredDocs.map(reqDoc => {
// 						// Convert Mongoose document to plain object
// 						const docObj = reqDoc.toObject ? reqDoc.toObject() : reqDoc;

// 						// Find matching uploaded docs for this required doc
// 						const matchingUploads = uploadedDocs.filter(
// 							uploadDoc => uploadDoc.docsId.toString() === docObj._id.toString()
// 						);

// 						return {
// 							_id: docObj._id,
// 							Name: docObj.Name || 'Document',
// 							mandatory: docObj.mandatory,
// 							description: docObj.description || '',
// 							uploads: matchingUploads || []
// 						};
// 					});
// 				}

// 				// Prepare combined docs array for legacy compatibility
// 				const allDocs = requiredDocs.map(reqDoc => {
// 					const uploadedDoc = uploadedDocsMap[reqDoc._id.toString()];
// 					if (uploadedDoc) {
// 						return {
// 							...uploadedDoc,
// 							Name: reqDoc.Name,
// 							mandatory: reqDoc.mandatory,
// 							_id: reqDoc._id
// 						};
// 					} else {
// 						return {
// 							docsId: reqDoc._id,
// 							Name: reqDoc.Name,
// 							mandatory: reqDoc.mandatory,
// 							status: "Not Uploaded",
// 							fileUrl: null,
// 							reason: null,
// 							verifiedBy: null,
// 							verifiedDate: null,
// 							uploadedAt: null
// 						};
// 					}
// 				});

// 				// Count calculations
// 				let verifiedCount = 0;
// 				let RejectedCount = 0;
// 				let pendingVerificationCount = 0;
// 				let notUploadedCount = 0;

// 				allDocs.forEach(doc => {
// 					if (doc.status === "Verified") verifiedCount++;
// 					else if (doc.status === "Rejected") RejectedCount++;
// 					else if (doc.status === "Pending") pendingVerificationCount++;
// 					else if (doc.status === "Not Uploaded") notUploadedCount++;
// 				});

// 				const totalRequired = allDocs.length;
// 				const uploadedCount = allDocs.filter(doc => doc.status !== "Not Uploaded").length;
// 				const uploadPercentage = totalRequired > 0
// 					? Math.round((uploadedCount / totalRequired) * 100)
// 					: 0;

// 				return {
// 					...doc,
// 					selectedSubstatus,
// 					uploadedDocs: combinedDocs,
// 					docCounts: {
// 						totalRequired,
// 						RejectedCount,
// 						uploadedCount,
// 						verifiedCount,
// 						pendingVerificationCount,
// 						notUploadedCount,
// 						uploadPercentage
// 					}
// 				};
// 			});

// 			// Calculate CRM filter counts
// 			const crmFilterCounts = await calculateCrmFilterCounts(teamMembers, college._id, {
// 				name,
// 				courseType,
// 				sector,
// 				createdFromDate,
// 				createdToDate,
// 				modifiedFromDate,
// 				modifiedToDate,
// 				nextActionFromDate,
// 				nextActionToDate,
// 				projectsArray,
// 				verticalsArray,
// 				courseArray,
// 				centerArray,
// 				counselorArray
// 			});

// 			// Apply pagination
// 			const totalCount = results.length;
// 			const paginatedResult = results.slice(skip, skip + limit);


// 			res.status(200).json({
// 				success: true,
// 				count: paginatedResult.length,
// 				page,
// 				limit,
// 				totalCount,
// 				totalPages: Math.ceil(totalCount / limit),
// 				data: paginatedResult,
// 				allData: results,
// 				crmFilterCounts
// 			});

// 		} catch (err) {
// 			console.error(err);
// 			res.status(500).json({
// 				success: false,
// 				message: "Server Error"
// 			});
// 		}
// 	});

// Helper function to calculate CRM filter counts with applied filters
// async function calculateCrmFilterCounts(teamMembers, collegeId, appliedFilters = {}) {
// 	const counts = { all: 0 };

// 	try {
// 		const allStatuses = await Status.find({}).select('_id title milestone');

// 		// Initialize counts for each status
// 		allStatuses.forEach(status => {
// 			counts[status._id.toString()] = {
// 				_id: status._id,
// 				name: status.title,
// 				milestone: status.milestone,
// 				count: 0
// 			};
// 		});

// 		for (let member of teamMembers) {
// 			// Build base aggregation pipeline
// 			let basePipeline = [];

// 			if (typeof member === 'string') {
// 				member = new mongoose.Types.ObjectId(member)
// 			}

// 			// Base match stage
// 			let baseMatchStage = {
// 				kycStage: { $nin: [true] },
// 				kyc: { $nin: [true] },
// 				admissionDone: { $nin: [true] },
// 				$or: [
// 					{ registeredBy: member },
// 					{
// 						$expr: {
// 							$eq: [
// 								{ $arrayElemAt: ["$leadAssignment._counsellor", -1] },
// 								member
// 							]
// 						}
// 					}
// 				]
// 			};

// 			// Add date filters
// 			if (appliedFilters.createdFromDate || appliedFilters.createdToDate) {
// 				baseMatchStage.createdAt = {};
// 				if (appliedFilters.createdFromDate) {
// 					baseMatchStage.createdAt.$gte = new Date(appliedFilters.createdFromDate);
// 				}
// 				if (appliedFilters.createdToDate) {
// 					const toDate = new Date(appliedFilters.createdToDate);
// 					toDate.setHours(23, 59, 59, 999);
// 					baseMatchStage.createdAt.$lte = toDate;
// 				}
// 			}

// 			if (appliedFilters.modifiedFromDate || appliedFilters.modifiedToDate) {
// 				baseMatchStage.updatedAt = {};
// 				if (appliedFilters.modifiedFromDate) {
// 					baseMatchStage.updatedAt.$gte = new Date(appliedFilters.modifiedFromDate);
// 				}
// 				if (appliedFilters.modifiedToDate) {
// 					const toDate = new Date(appliedFilters.modifiedToDate);
// 					toDate.setHours(23, 59, 59, 999);
// 					baseMatchStage.updatedAt.$lte = toDate;
// 				}
// 			}

// 			if (appliedFilters.nextActionFromDate || appliedFilters.nextActionToDate) {
// 				baseMatchStage.followupDate = {};
// 				if (appliedFilters.nextActionFromDate) {
// 					baseMatchStage.followupDate.$gte = new Date(appliedFilters.nextActionFromDate);
// 				}
// 				if (appliedFilters.nextActionToDate) {
// 					const toDate = new Date(appliedFilters.nextActionToDate);
// 					toDate.setHours(23, 59, 59, 999);
// 					baseMatchStage.followupDate.$lte = toDate;
// 				}
// 			}

// 			basePipeline.push({ $match: baseMatchStage });

// 			// Add lookups
// 			basePipeline.push(
// 				{
// 					$lookup: {
// 						from: 'courses',
// 						localField: '_course',
// 						foreignField: '_id',
// 						as: '_course',
// 						pipeline: [
// 							{
// 								$lookup: {
// 									from: 'sectors',
// 									localField: 'sectors',
// 									foreignField: '_id',
// 									as: 'sectors'
// 								}
// 							},
// 							{
// 								$lookup: {
// 									from: 'verticals',
// 									localField: 'vertical',
// 									foreignField: '_id',
// 									as: 'verticalData'
// 								}
// 							},
// 							{
// 								$lookup: {
// 									from: 'projects',
// 									localField: 'project',
// 									foreignField: '_id',
// 									as: 'projectData'  // ← Changed from 'project' to 'projectData'
// 								}
// 							},
// 							{
// 								$addFields: {
// 									projectInfo: { $arrayElemAt: ['$projectData', 0] },  // ← Single object
// 									// Keep original 'project' field as ObjectId
// 									verticalInfo: { $arrayElemAt: ['$verticalData', 0] },
// 								}
// 							}
// 						]
// 					}
// 				},
// 				{ $unwind: '$_course' },
// 				{
// 					$lookup: {
// 						from: 'centers',
// 						localField: '_center',
// 						foreignField: '_id',
// 						as: '_center'
// 					}
// 				},
// 				{ $unwind: { path: '$_center', preserveNullAndEmptyArrays: true } },

// 				{
// 					$lookup: {
// 						from: 'users',
// 						localField: 'registeredBy',
// 						foreignField: '_id',
// 						as: 'registeredBy'
// 					}
// 				},
// 				{ $unwind: { path: '$registeredBy', preserveNullAndEmptyArrays: true } },
// 				{
// 					$lookup: {
// 						from: 'candidateprofiles',
// 						localField: '_candidate',
// 						foreignField: '_id',
// 						as: '_candidate'
// 					}
// 				},
// 				{ $unwind: { path: '$_candidate', preserveNullAndEmptyArrays: true } },

// 			);

// 			// Filter by college FIRST
// 			basePipeline.push({
// 				$match: {
// 					'_course.college': collegeId
// 				}
// 			});

// 			// Apply additional filters
// 			let additionalMatches = {};

// 			if (appliedFilters.courseType) {
// 				additionalMatches['_course.courseFeeType'] = { $regex: new RegExp(appliedFilters.courseType, 'i') };
// 			}

// 			if (appliedFilters.projectsArray.length > 0) {
// 				additionalMatches['_course.project'] = {
// 					$in: appliedFilters.projectsArray.map(id => new mongoose.Types.ObjectId(id))
// 				};
// 			}

// 			if (appliedFilters.verticalsArray && appliedFilters.verticalsArray.length > 0) {
// 				additionalMatches['_course.vertical'] = { $in: appliedFilters.verticalsArray.map(id => new mongoose.Types.ObjectId(id)) };
// 			}

// 			if (appliedFilters.courseArray && appliedFilters.courseArray.length > 0) {
// 				additionalMatches['_course._id'] = { $in: appliedFilters.courseArray.map(id => new mongoose.Types.ObjectId(id)) };
// 			}

// 			if (appliedFilters.centerArray && appliedFilters.centerArray.length > 0) {
// 				additionalMatches['_center._id'] = { $in: appliedFilters.centerArray.map(id => new mongoose.Types.ObjectId(id)) };
// 			}



// 			if (appliedFilters.name && appliedFilters.name.trim()) {
// 				const searchRegex = new RegExp(appliedFilters.name.trim(), 'i');
// 				additionalMatches.$or = additionalMatches.$or ? [
// 					...additionalMatches.$or,
// 					{ '_candidate.name': searchRegex },
// 					{ '_candidate.mobile': searchRegex },
// 					{ '_candidate.email': searchRegex }
// 				] : [
// 					{ '_candidate.name': searchRegex },
// 					{ '_candidate.mobile': searchRegex },
// 					{ '_candidate.email': searchRegex }
// 				];
// 			}

// 			if (Object.keys(additionalMatches).length > 0) {
// 				basePipeline.push({ $match: additionalMatches });
// 			}

// 			// Get all leads count (without status filter)
// 			const allLeadsAggregation = await AppliedCourses.aggregate([
// 				...basePipeline,
// 				{ $count: "total" }
// 			]);

// 			const allLeadsCount = allLeadsAggregation[0]?.total || 0;
// 			counts.all += allLeadsCount;

// 			// Get status-wise counts with proper grouping
// 			const statusCountsAggregation = await AppliedCourses.aggregate([
// 				...basePipeline,
// 				// Add a stage to handle null leadStatus
// 				{
// 					$addFields: {
// 						leadStatusId: {
// 							$ifNull: ["$_leadStatus", null]
// 						}
// 					}
// 				},
// 				// Group by leadStatusId
// 				{
// 					$group: {
// 						_id: "$leadStatusId",
// 						count: { $sum: 1 }
// 					}
// 				}
// 			]);


// 			// Update counts
// 			statusCountsAggregation.forEach(statusGroup => {
// 				const statusId = statusGroup._id;
// 				const count = statusGroup.count;

// 				if (statusId) {
// 					const statusKey = statusId.toString();
// 					if (counts[statusKey]) {
// 						counts[statusKey].count += count;
// 					}
// 				} else {
// 					// Handle null status
// 					if (!counts['null']) {
// 						counts['null'] = {
// 							_id: null,
// 							name: 'No Status',
// 							milestone: null,
// 							count: 0
// 						};
// 					}
// 					counts['null'].count += count;
// 				}
// 			});
// 		}

// 		// Remove statuses with 0 count (optional)
// 		const finalCounts = {};
// 		Object.keys(counts).forEach(key => {
// 			if (key === 'all' || (counts[key].count && counts[key].count > 0)) {
// 				finalCounts[key] = counts[key];
// 			}
// 		});

// 		return finalCounts;

// 	} catch (error) {
// 		console.error('Error calculating CRM filter counts:', error);
// 		return { all: 0 };
// 	}
// }

router.route("/appliedCandidatesDetails").get(isCollege, async (req, res) => {
	try {
		const user = req.user;

		// Get the specific lead ID from request body
		let { leadId } = req.query;

		// console.log("leadId", leadId)

		if (!leadId) {
			return res.status(400).json({
				success: false,
				message: "Lead ID is required in request body"
			});
		}

		if (typeof leadId === 'string') {
			leadId = new mongoose.Types.ObjectId(leadId);
		}

		const college = await College.findOne({
			'_concernPerson._id': user._id
		});

		// Build aggregation pipeline
		let aggregationPipeline = [];

		// Base match stage - ONLY filter by specific leadId
		let baseMatchStage = {
			_id: new mongoose.Types.ObjectId(leadId)
		};

		// Add base match stage
		aggregationPipeline.push({ $match: baseMatchStage });

		// Lookup stages for all related collections
		aggregationPipeline.push(
			// Course lookup with sectors, vertical, project population
			{
				$lookup: {
					from: 'courses',
					localField: '_course',
					foreignField: '_id',
					as: '_course',
					pipeline: [
						{
							$lookup: {
								from: 'sectors',
								localField: 'sectors',
								foreignField: '_id',
								as: 'sectors'
							}
						},
						{
							$lookup: {
								from: 'verticals',
								localField: 'vertical',
								foreignField: '_id',
								as: 'verticalData'
							}
						},
						{
							$lookup: {
								from: 'projects',
								localField: 'project',
								foreignField: '_id',
								as: 'projectData'
							}
						},
						{
							$addFields: {
								projectInfo: { $arrayElemAt: ['$projectData', 0] },
								verticalInfo: { $arrayElemAt: ['$verticalData', 0] },
							}
						}
					]
				}
			},
			{ $unwind: '$_course' },

			// Lead Status lookup
			{
				$lookup: {
					from: 'status',
					localField: '_leadStatus',
					foreignField: '_id',
					as: '_leadStatus'
				}
			},
			{ $unwind: { path: '$_leadStatus', preserveNullAndEmptyArrays: true } },
			{
				$lookup: {
					from: 'status',
					localField: '_aiLeadStatus',
					foreignField: '_id',
					as: '_aiLeadStatus'
				}
			},
			{ $unwind: { path: '$_aiLeadStatus', preserveNullAndEmptyArrays: true } },
			// Counsellor lookup
			{
				$lookup: {
					from: 'users',
					localField: 'counsellor',
					foreignField: '_id',
					as: 'counsellor'
				}
			},
			{ $unwind: { path: '$counsellor', preserveNullAndEmptyArrays: true } },

			// Lead Co-owner lookup
			{
				$lookup: {
					from: 'users',
					localField: 'leadCoOwner',
					foreignField: '_id',
					as: 'leadCoOwner'
				}
			},
			{ $unwind: { path: '$leadCoOwner', preserveNullAndEmptyArrays: true } },

			// Lead Co-owner 2 lookup
			{
				$lookup: {
					from: 'users',
					localField: 'leadCoOwner2',
					foreignField: '_id',
					as: 'leadCoOwner2'
				}
			},
			{ $unwind: { path: '$leadCoOwner2', preserveNullAndEmptyArrays: true } },

			// Center lookup
			{
				$lookup: {
					from: 'centers',
					localField: '_center',
					foreignField: '_id',
					as: '_center'
				}
			},
			{ $unwind: { path: '$_center', preserveNullAndEmptyArrays: true } },
			{
				$lookup: {
					from: "users",         // First lookup for User
					localField: "registeredBy",
					foreignField: "_id",
					as: "registeredByUser"
				}
			},
			{
				$lookup: {
					from: "sources",       // Second lookup for Source
					localField: "registeredBy",
					foreignField: "_id",
					as: "registeredBySource"
				}
			},
			{
				$addFields: {
					// We merge the results, prefer User data if available
					registeredBy: {
						$ifNull: [{ $arrayElemAt: ["$registeredByUser", 0] }, { $arrayElemAt: ["$registeredBySource", 0] }]
					}
				}
			},
			{
				$project: {
					registeredByUser: 0,  // Removing intermediate fields
					registeredBySource: 0
				}
			},

			// Registered By lookup
			// {
			// 	$lookup: {
			// 		from: 'users',
			// 		localField: 'registeredBy',
			// 		foreignField: '_id',
			// 		as: 'registeredBy'
			// 	}
			// },
			// { $unwind: { path: '$registeredBy', preserveNullAndEmptyArrays: true } },

			// Candidate lookup with applied courses
			{
				$lookup: {
					from: 'candidateprofiles',
					localField: '_candidate',
					foreignField: '_id',
					as: '_candidate',
					pipeline: [
						{
							$lookup: {
								from: 'appliedcourses',
								localField: '_appliedCourses',
								foreignField: '_id',
								as: '_appliedCourses',
								pipeline: [
									{
										$lookup: {
											from: 'courses',
											localField: '_course',
											foreignField: '_id',
											as: '_course'
										}
									},
									// {
									// 	$lookup: {
									// 		from: 'users',
									// 		localField: 'registeredBy',
									// 		foreignField: '_id',
									// 		as: 'registeredBy'
									// 	}
									// },
									{
										$lookup: {
											from: "users",         // First lookup for User
											localField: "registeredBy",
											foreignField: "_id",
											as: "registeredByUser"
										}
									},
									{
										$lookup: {
											from: "sources",       // Second lookup for Source
											localField: "registeredBy",
											foreignField: "_id",
											as: "registeredBySource"
										}
									},
									{
										$addFields: {
											// We merge the results, prefer User data if available
											registeredBy: {
												$ifNull: [{ $arrayElemAt: ["$registeredByUser", 0] }, { $arrayElemAt: ["$registeredBySource", 0] }]
											}
										}
									},
									{
										$project: {
											registeredByUser: 0,  // Removing intermediate fields
											registeredBySource: 0
										}
									}
									,
									{
										$lookup: {
											from: 'centers',
											localField: '_center',
											foreignField: '_id',
											as: '_center'
										}
									},
									{
										$lookup: {
											from: 'status',
											localField: '_leadStatus',
											foreignField: '_id',
											as: '_leadStatus'
										}
									}
								]
							}
						}
					]
				}
			},
			{ $unwind: { path: '$_candidate', preserveNullAndEmptyArrays: true } },

			// Logs lookup
			{
				$lookup: {
					from: 'users',
					localField: 'logs.user',
					foreignField: '_id',
					as: 'logUsers'
				}
			},
			{
				$addFields: {
					logs: {
						$map: {
							input: "$logs",
							as: "log",
							in: {
								$mergeObjects: [
									"$$log",
									{
										user: {
											$arrayElemAt: [
												{
													$filter: {
														input: "$logUsers",
														cond: { $eq: ["$$this._id", "$$log.user"] }
													}
												},
												0
											]
										}
									}
								]
							}
						}
					}
				}
			}
		);

		// Filter by college
		aggregationPipeline.push({
			$match: {
				'_course.college': college._id
			}
		});

		// Sort by creation date
		aggregationPipeline.push({
			$sort: { updatedAt: -1 }
		});

		// Execute aggregation
		const response = await AppliedCourses.aggregate(aggregationPipeline);

		for (let doc of response) {
			if (doc._candidate && doc._candidate.personalInfo) {
				if (doc._candidate.personalInfo.currentAddress && doc._candidate.personalInfo.currentAddress.state) {
					if (typeof doc._candidate.personalInfo.currentAddress.state === 'object' || mongoose.Types.ObjectId.isValid(doc._candidate.personalInfo.currentAddress.state)) {
						try {
							const state = await State.findById(doc._candidate.personalInfo.currentAddress.state);
							if (state) {
								doc._candidate.personalInfo.currentAddress.state = state.name;
							}
						} catch (err) {
						}
					}
				}
				if (doc._candidate.personalInfo.currentAddress && doc._candidate.personalInfo.currentAddress.city) {
					if (typeof doc._candidate.personalInfo.currentAddress.city === 'object' || mongoose.Types.ObjectId.isValid(doc._candidate.personalInfo.currentAddress.city)) {
						try {
							const city = await City.findById(doc._candidate.personalInfo.currentAddress.city);
							if (city) {
								doc._candidate.personalInfo.currentAddress.city = city.name;
							}
						} catch (err) {
						}
					}
				}
				if (doc._candidate.personalInfo.permanentAddress && doc._candidate.personalInfo.permanentAddress.state) {
					if (typeof doc._candidate.personalInfo.permanentAddress.state === 'object' || mongoose.Types.ObjectId.isValid(doc._candidate.personalInfo.permanentAddress.state)) {
						try {
							const state = await State.findById(doc._candidate.personalInfo.permanentAddress.state);
							if (state) {
								doc._candidate.personalInfo.permanentAddress.state = state.name;
							}
						} catch (err) {
						}
					}
				}
				if (doc._candidate.personalInfo.permanentAddress && doc._candidate.personalInfo.permanentAddress.city) {
					if (typeof doc._candidate.personalInfo.permanentAddress.city === 'object' || mongoose.Types.ObjectId.isValid(doc._candidate.personalInfo.permanentAddress.city)) {
						try {
							const city = await City.findById(doc._candidate.personalInfo.permanentAddress.city);
							if (city) {
								doc._candidate.personalInfo.permanentAddress.city = city.name;
							}
						} catch (err) {
						}
					}
				}
			}
		}
		// Process results for document counts and other formatting
		const results = response.map(doc => {
			let selectedSubstatus = null;

			if (doc._leadStatus && doc._leadStatus.substatuses && doc._leadSubStatus) {
				selectedSubstatus = doc._leadStatus.substatuses.find(
					sub => sub._id.toString() === doc._leadSubStatus.toString()
				);
			}

			// Process sectors to show first sector name
			const firstSectorName = doc._course?.sectors?.[0]?.name || 'N/A';
			if (doc._course) {
				doc._course.sectors = firstSectorName;
			}

			const requiredDocs = doc._course?.docsRequired || [];
			const uploadedDocs = doc.uploadedDocs || [];

			// Map uploaded docs by docsId for quick lookup
			const uploadedDocsMap = {};
			uploadedDocs.forEach(d => {
				if (d.docsId) uploadedDocsMap[d.docsId.toString()] = d;
			});

			let combinedDocs = [];

			if (requiredDocs) {
				// Create a merged array with both required docs and uploaded docs info
				combinedDocs = requiredDocs.map(reqDoc => {
					// Convert Mongoose document to plain object
					const docObj = reqDoc.toObject ? reqDoc.toObject() : reqDoc;

					// Find matching uploaded docs for this required doc
					const matchingUploads = uploadedDocs.filter(
						uploadDoc => uploadDoc.docsId.toString() === docObj._id.toString()
					);

					return {
						_id: docObj._id,
						Name: docObj.Name || 'Document',
						mandatory: docObj.mandatory,
						description: docObj.description || '',
						uploads: matchingUploads || []
					};
				});
			}

			// Prepare combined docs array for legacy compatibility
			const allDocs = requiredDocs.map(reqDoc => {
				const uploadedDoc = uploadedDocsMap[reqDoc._id.toString()];
				if (uploadedDoc) {
					return {
						...uploadedDoc,
						Name: reqDoc.Name,
						mandatory: reqDoc.mandatory,
						_id: reqDoc._id
					};
				} else {
					return {
						docsId: reqDoc._id,
						Name: reqDoc.Name,
						mandatory: reqDoc.mandatory,
						status: "Not Uploaded",
						fileUrl: null,
						reason: null,
						verifiedBy: null,
						verifiedDate: null,
						uploadedAt: null
					};
				}
			});

			// Count calculations
			let verifiedCount = 0;
			let RejectedCount = 0;
			let pendingVerificationCount = 0;
			let notUploadedCount = 0;

			allDocs.forEach(doc => {
				if (doc.status === "Verified") verifiedCount++;
				else if (doc.status === "Rejected") RejectedCount++;
				else if (doc.status === "Pending") pendingVerificationCount++;
				else if (doc.status === "Not Uploaded") notUploadedCount++;
			});

			const totalRequired = allDocs.length;
			const uploadedCount = allDocs.filter(doc => doc.status !== "Not Uploaded").length;
			const uploadPercentage = totalRequired > 0
				? Math.round((uploadedCount / totalRequired) * 100)
				: 0;

			return {
				...doc,
				selectedSubstatus,
				uploadedDocs: combinedDocs,
				docCounts: {
					totalRequired,
					RejectedCount,
					uploadedCount,
					verifiedCount,
					pendingVerificationCount,
					notUploadedCount,
					uploadPercentage
				}
			};
		});


		const data = results[0]

		const mapFollowupSlot = (f) => (f ? {
			_id: f._id,
			followupDate: f.followupDate,
			scheduledDate: f.followupDate,
			remarks: f.remarks,
			status: f.status,
			followUpType: f.followUpType || 'Call',
		} : null);

		const courseSlots = await AppliedCourses.findById(data._id)
			.select('followUpCall followUpVisit')
			.populate('followUpCall')
			.populate('followUpVisit')
			.lean();

		const isPlannedSlot = (f) => String(f?.status || '').toLowerCase() === 'planned';
		let followUpCall = isPlannedSlot(courseSlots?.followUpCall)
			? mapFollowupSlot(courseSlots.followUpCall)
			: null;
		let followUpVisit = isPlannedSlot(courseSlots?.followUpVisit)
			? mapFollowupSlot(courseSlots.followUpVisit)
			: null;

		if (!followUpCall || !followUpVisit) {
			const plannedFollowups = await B2cFollowup.find({
				appliedCourseId: data._id,
				status: 'planned',
			}).sort({ followupDate: -1, createdAt: -1 }).lean();

			plannedFollowups.forEach((f) => {
				const type = String(f.followUpType || 'Call').toLowerCase();
				if (type === 'visit') {
					if (!followUpVisit) followUpVisit = mapFollowupSlot(f);
				} else if (!followUpCall) {
					followUpCall = mapFollowupSlot(f);
				}
			});
		}

		if (!followUpCall) followUpCall = mapFollowupSlot(courseSlots?.followUpCall);
		if (!followUpVisit) followUpVisit = mapFollowupSlot(courseSlots?.followUpVisit);

		const followup = followUpCall || followUpVisit || await B2cFollowup.findOne({
			appliedCourseId: data._id,
			status: 'planned',
		}).lean();

		data.followup = mapFollowupSlot(followup) || followup;
		data.followUpCall = followUpCall;
		data.followUpVisit = followUpVisit;

		const followupStatRows = await B2cFollowup.aggregate([
			{ $match: { appliedCourseId: data._id } },
			{
				$group: {
					_id: {
						$cond: [
							{ $eq: [{ $toLower: { $ifNull: ['$followUpType', 'Call'] } }, 'visit'] },
							'visit',
							'call',
						],
					},
					done: {
						$sum: {
							$cond: [{ $eq: [{ $toLower: { $ifNull: ['$status', ''] } }, 'done'] }, 1, 0],
						},
					},
					missed: {
						$sum: {
							$cond: [{ $eq: [{ $toLower: { $ifNull: ['$status', ''] } }, 'missed'] }, 1, 0],
						},
					},
					planned: {
						$sum: {
							$cond: [{ $eq: [{ $toLower: { $ifNull: ['$status', ''] } }, 'planned'] }, 1, 0],
						},
					},
				},
			},
		]);
		data.followupStats = {
			call: { done: 0, missed: 0, planned: 0 },
			visit: { done: 0, missed: 0, planned: 0 },
		};
		(followupStatRows || []).forEach((row) => {
			const type = row?._id === 'visit' ? 'visit' : 'call';
			data.followupStats[type] = {
				done: row.done || 0,
				missed: row.missed || 0,
				planned: row.planned || 0,
			};
		});

		// console.log("data", data)


		res.status(200).json({
			success: true,
			data: data || null, // Single object instead of array
		});

	} catch (err) {
		console.error(err);
		res.status(500).json({
			success: false,
			message: "Server Error"
		});
	}
});

router.route("/appliedCandidates").get(isCollege, async (req, res) => {
	try {
		const user = req.user;
		const college = (user.college && user.college._id)
			? user.college
			: await College.findOne({
				'_concernPerson._id': user._id
			});

		const page = parseInt(req.query.page) || 1;
		const limit = parseInt(req.query.limit) || 20;
		const skip = (page - 1) * limit;
		const countOnly = req.query.countOnly === 'true' || req.query.countsOnly === 'true';

		if (!college?._id) {
			return res.status(200).json({
				success: true,
				data: [],
				totalCount: 0,
				totalPages: 0,
				page,
				limit,
			});
		}

		// Extract filter parameters
		const {
			name, courseType, status, leadStatus, aiLeadStatus,
			createdFromDate, createdToDate, modifiedFromDate, modifiedToDate,
			nextActionFromDate, nextActionToDate,
			projects, verticals, course, center, counselor, owner, subStatuses, batch, registeredByMe,
			followupStatus, approvalStatus,
			hasFollowUpCall, hasFollowUpVisit, leadSource, includeKyc,
			aiCalled, aiCallFromDate, aiCallToDate, statusDiff, statusNear,
		} = req.query;

		// console.log("substautes", subStatuses)
		// Parse multi-select filters
		let projectsArray = [];
		let verticalsArray = [];
		let courseArray = [];
		let centerArray = [];
		let counselorArray = [];
		let batchArray = [];

		try {
			if (projects) projectsArray = JSON.parse(projects);
			if (verticals) verticalsArray = JSON.parse(verticals);
			if (course) courseArray = JSON.parse(course);
			if (center) centerArray = JSON.parse(center);
			if (counselor) counselorArray = JSON.parse(counselor);
			if (batch) batchArray = JSON.parse(batch);
		} catch (parseError) {
			console.error('Error parsing filter arrays:', parseError);
		}
		const ownerArray = parseB2cFilterIdArray(owner);
		const leadSourceArray = parseB2cFilterIdArray(leadSource);
		const leadSourceFilter = await resolveB2cLeadSourceFilter(leadSourceArray);
		const hasPersonFilter = ownerArray.length > 0 || counselorArray.length > 0;

		let userSelectedWideningFilter;
		({ verticalsArray, projectsArray, userSelectedWideningFilter } = applyB2cAccessKeepingUserWidening(user, {
			projectsArray, verticalsArray, courseArray, centerArray, batchArray, name
		}));

		// Person Owner/Counsellor filters use dedicated ownership match.
		// No filter: own/co-owned only. Dept, project, course, center, batch, or quick search: every matching lead.
		let teamMembers = hasPersonFilter
			? []
			: await resolveB2cOwnershipTeamMembers(user, counselorArray, {
				userSelectedWideningFilter,
				searchAllLeads: isB2cQuickSearch(name),
			});

		let teamMemberIds = [];
		if (teamMembers?.length > 0) {
			teamMemberIds = teamMembers.map(member =>
				typeof member === 'string' ? new mongoose.Types.ObjectId(member) : member
			);
		}

		let followupAppliedIds = null;
		if (followupStatus) {
			const followupMatch = { status: followupStatus };
			const followupPersonIds = ownerArray.length > 0 ? ownerArray : counselorArray;
			if (followupPersonIds.length > 0) {
				followupMatch.$or = [
					{ counsellorId: { $in: toB2cObjectIdList(followupPersonIds) } },
					{ counsellorId: { $exists: false }, createdBy: { $in: toB2cObjectIdList(followupPersonIds) } },
					{ counsellorId: null, createdBy: { $in: toB2cObjectIdList(followupPersonIds) } },
				];
			} else if (teamMemberIds.length > 0) {
				followupMatch.createdBy = { $in: teamMemberIds };
			}
			const followupRows = await B2cFollowup.find(followupMatch).select('appliedCourseId').lean();
			followupAppliedIds = followupRows.map((r) => r.appliedCourseId).filter(Boolean);
			if (followupAppliedIds.length === 0) {
				return res.status(200).json({
					success: true,
					data: [],
					totalCount: 0,
					totalPages: 0,
					page,
					limit,
				});
			}
		}

		if (nextActionFromDate || nextActionToDate) {
			await syncAppliedCourseFollowupDates();
		}

		const [collegeCourseIds, candidateIds] = await Promise.all([
			resolveB2cCollegeCourseIds(college._id, {
				courseArray,
				projectsArray,
				verticalsArray,
				courseType,
			}),
			name ? resolveB2cCandidateSearchIds(name) : Promise.resolve(null),
		]);

		if ((!collegeCourseIds.length && !verticalsArray.length) || (Array.isArray(candidateIds) && candidateIds.length === 0)) {
			return res.status(200).json({
				success: true,
				count: 0,
				totalCount: 0,
				page,
				limit,
				totalPages: 0,
				data: [],
			});
		}

		const pipelineFilters = {
			name, courseType, status, leadStatus, aiLeadStatus,
			createdFromDate, createdToDate,
			modifiedFromDate, modifiedToDate,
			nextActionFromDate, nextActionToDate,
			projectsArray, verticalsArray, courseArray, centerArray, batchArray, subStatuses,
			registeredByMe: registeredByMe || null,
			ownerIds: ownerArray,
			counselorIds: ownerArray.length > 0 ? [] : counselorArray,
			followupAppliedIds,
			approvalStatus,
			hasFollowUpCall,
			hasFollowUpVisit,
			leadSourceFilter,
			includeKyc,
			collegeCourseIds,
			candidateIds: candidateIds || undefined,
			aiCalled,
			aiCallFromDate,
			aiCallToDate,
			statusDiff,
			statusNear,
		};

		const countPipeline = buildSimplifiedPipeline({
			teamMemberIds,
			college,
			filters: pipelineFilters,
			pagination: { skip: 0, limit: 1 },
			forCount: true,
		});
		const countMatch = countPipeline[0]?.$match || {};

		if (countOnly) {
			const totalCount = await AppliedCourses.countDocuments(countMatch);
			return res.status(200).json({
				success: true,
				count: 0,
				totalCount,
				page,
				limit,
				totalPages: Math.ceil(totalCount / limit),
				data: [],
			});
		}

		const pipeline = buildSimplifiedPipeline({
			teamMemberIds,
			college,
			filters: pipelineFilters,
			pagination: { skip, limit }
		});

		const compareMode = aiCompareRequested(pipelineFilters);
		const [results, countResult] = await Promise.all([
			AppliedCourses.aggregate(pipeline),
			compareMode
				? AppliedCourses.aggregate(countPipeline).then((rows) => rows[0] || {})
				: AppliedCourses.countDocuments(countMatch),
		]);
		const facetCount = (key) => Number(countResult?.[key]?.[0]?.n || 0);
		const totalCount = compareMode ? facetCount('total') : countResult;
		const compare = compareMode
			? { aiCalled: facetCount('aiCalled'), changed: facetCount('changed'), same: facetCount('same'), nearly: facetCount('nearly') }
			: null;


		const appliedIds = results.map(r => r._id);
		const mapFollowupSlot = (f) => (f ? {
			_id: f._id,
			followupDate: f.followupDate,
			scheduledDate: f.followupDate,
			remarks: f.remarks,
			status: f.status,
			followUpType: f.followUpType || 'Call',
		} : null);

		const [slotDocs, followups, followupStatRows] = await Promise.all([
			AppliedCourses.find({ _id: { $in: appliedIds } })
				.select('followUpCall followUpVisit aiVoice')
				.lean(),
			B2cFollowup
				.find({ appliedCourseId: { $in: appliedIds }, status: 'planned' })
				.sort({ followupDate: -1, createdAt: -1 })
				.lean(),
			appliedIds.length
				? B2cFollowup.aggregate([
					{ $match: { appliedCourseId: { $in: appliedIds } } },
					{
						$group: {
							_id: {
								appliedCourseId: '$appliedCourseId',
								type: {
									$cond: [
										{ $eq: [{ $toLower: { $ifNull: ['$followUpType', 'Call'] } }, 'visit'] },
										'visit',
										'call',
									],
								},
							},
							done: {
								$sum: {
									$cond: [{ $eq: [{ $toLower: { $ifNull: ['$status', ''] } }, 'done'] }, 1, 0],
								},
							},
							missed: {
								$sum: {
									$cond: [{ $eq: [{ $toLower: { $ifNull: ['$status', ''] } }, 'missed'] }, 1, 0],
								},
							},
							planned: {
								$sum: {
									$cond: [{ $eq: [{ $toLower: { $ifNull: ['$status', ''] } }, 'planned'] }, 1, 0],
								},
							},
						},
					},
				])
				: Promise.resolve([]),
		]);

		const followupStatsByCourse = {};
		(followupStatRows || []).forEach((row) => {
			const courseId = String(row?._id?.appliedCourseId || '');
			const type = row?._id?.type === 'visit' ? 'visit' : 'call';
			if (!courseId) return;
			if (!followupStatsByCourse[courseId]) {
				followupStatsByCourse[courseId] = {
					call: { done: 0, missed: 0, planned: 0 },
					visit: { done: 0, missed: 0, planned: 0 },
				};
			}
			followupStatsByCourse[courseId][type] = {
				done: row.done || 0,
				missed: row.missed || 0,
				planned: row.planned || 0,
			};
		});

		const slotIdSet = new Set();
		const courseSlotIds = new Map();
		const aiVoiceByCourse = new Map();
		(slotDocs || []).forEach((doc) => {
			const key = String(doc._id);
			courseSlotIds.set(key, {
				callId: doc.followUpCall ? String(doc.followUpCall) : null,
				visitId: doc.followUpVisit ? String(doc.followUpVisit) : null,
			});
			if (doc.followUpCall) slotIdSet.add(String(doc.followUpCall));
			if (doc.followUpVisit) slotIdSet.add(String(doc.followUpVisit));
			if (doc.aiVoice) aiVoiceByCourse.set(key, doc.aiVoice);
		});

		const slotRows = slotIdSet.size
			? await B2cFollowup.find({ _id: { $in: [...slotIdSet] } }).lean()
			: [];
		const slotById = new Map((slotRows || []).map((f) => [String(f._id), f]));

		const followupByCourse = new Map();
		const callByCourse = new Map();
		const visitByCourse = new Map();
		followups.forEach(f => {
			const key = f.appliedCourseId.toString();
			const type = String(f.followUpType || 'Call').toLowerCase();
			if (type === 'visit') {
				if (!visitByCourse.has(key)) visitByCourse.set(key, f);
			} else if (!callByCourse.has(key)) {
				callByCourse.set(key, f);
			}
			if (!followupByCourse.has(key)) {
				followupByCourse.set(key, mapFollowupSlot(f));
			}
		});

		// Process results - sirf essential fields return karenge
		const processedResults = results.map(doc => {
			// Calculate doc counts
			const docCounts = calculateSimpleDocCounts(
				doc._course?.docsRequired || [],
				doc.uploadedDocs || []
			);

			// Get substatus
			let selectedSubstatus = null;
			if (doc._leadStatus && doc._leadStatus.substatuses && doc._leadSubStatus) {
				selectedSubstatus = doc._leadStatus.substatuses.find(
					sub => sub._id.toString() === doc._leadSubStatus.toString()
				);
			}

			const courseKey = doc._id.toString();
			const slotIds = courseSlotIds.get(courseKey) || {};
			const slottedCall = slotIds.callId ? slotById.get(slotIds.callId) : null;
			const slottedVisit = slotIds.visitId ? slotById.get(slotIds.visitId) : null;
			const followUpCall = mapFollowupSlot(
				callByCourse.get(courseKey) || slottedCall || null
			);
			const followUpVisit = mapFollowupSlot(
				visitByCourse.get(courseKey) || slottedVisit || null
			);
			const followup = followUpCall || followUpVisit || followupByCourse.get(courseKey) || null;
			// Prefer direct DB read — aggregate projection can drop nested aiVoice in some paths
			const aiVoiceDoc = aiVoiceByCourse.get(courseKey) || doc.aiVoice || {};

			return {
				_id: doc._id,
				_candidate: {
					_id: (doc._candidate && doc._candidate._id) ? doc._candidate._id : null,
					mobile: (doc._candidate && doc._candidate.mobile) ? doc._candidate.mobile : 'N/A',
					name: (doc._candidate && doc._candidate.name) ? doc._candidate.name : 'N/A',
					email: (doc._candidate && doc._candidate.email) ? doc._candidate.email : 'N/A',
					source: (doc._candidate && doc._candidate.source) ? doc._candidate.source : ''
				},
				_course: doc._course ? {
					_id: doc._course._id || null,
					name: doc._course.name || null,
					project: doc._course.project || null,
					docsRequired: doc._course.docsRequired || [],
					placementDocs: (doc._course.placementDocs || []).filter((item) => item && item.status !== false),
				} : null,
				_center: doc._center ? {
					_id: doc._center._id || null,
					name: doc._center.name || null,
				} : null,
				crossSaleRootId: doc.crossSaleRootId || null,
				parentAppliedCourseId: doc.parentAppliedCourseId || null,
				_leadStatus: {
					_id: doc._leadStatus?._id || null,
					title: doc._leadStatus?.title || 'No Status',
					substatuses: Array.isArray(doc._leadStatus?.substatuses)
						? doc._leadStatus.substatuses.map((sub) => ({
							_id: sub._id,
							title: sub.title,
							name: sub.name,
						}))
						: [],
				},
				_aiLeadStatus: {
					_id: doc._aiLeadStatus?._id || null,
					title: doc._aiLeadStatus?.title || 'Untouch',
				},
				statusMatched: statusesMatch(doc._leadStatus, doc._aiLeadStatus),
				nearlyMatched: statusesNearlyMatch(doc._leadStatus, doc._aiLeadStatus),
				_leadSubStatus: selectedSubstatus ? selectedSubstatus._id : doc._leadSubStatus || null,
				selectedSubstatus: {
					_id: selectedSubstatus ? selectedSubstatus._id : null,
					title: selectedSubstatus ? selectedSubstatus.title : 'No Sub Status',
					hasAttachment: selectedSubstatus ? selectedSubstatus.hasAttachment : false,
					hasFollowup: selectedSubstatus ? selectedSubstatus.hasFollowup : false,
					hasFollowup: selectedSubstatus ? selectedSubstatus.hasFollowup : false,
				},
				docCounts: {
					totalRequired: docCounts.totalRequired,
					uploadedCount: docCounts.uploaded,
					verifiedCount: docCounts.verified,
					pendingVerificationCount: docCounts.pending,
					RejectedCount: docCounts.rejected,
					notUploadedCount: docCounts.notUploaded,
					uploadPercentage: docCounts.uploadPercentage,
				},
				uploadedDocs: doc.uploadedDocs || [],
				placementUploadedDocs: doc.placementUploadedDocs || [],
				kyc: doc.kyc === true,
				kycDoneAt: doc.kycDoneAt || null,
				kycDoneBy: doc.kycDoneBy || null,
				_milestone: doc._milestone || null,
				milestoneHistory: Array.isArray(doc.milestoneHistory)
					? doc.milestoneHistory.map((row) => ({
						milestone: row.milestone,
						title: row.title || '',
						reachedAt: row.reachedAt || null,
						droppedOut: row.droppedOut === true,
						droppedAt: row.droppedAt || null,
					}))
					: [],
				followup,
				followUpCall,
				followUpVisit,
				followupStats: followupStatsByCourse[courseKey] || {
					call: { done: 0, missed: 0, planned: 0 },
					visit: { done: 0, missed: 0, planned: 0 },
				},
				createdAt: doc.createdAt,
				updatedAt: doc.updatedAt,
				approval: doc.approval,
				leadAssignment: doc.leadAssignment,
				aiVoice: {
					lastEvent: aiVoiceDoc.lastEvent || '',
					lastDisposition: aiVoiceDoc.lastDisposition || '',
					lastSummary: aiVoiceDoc.lastSummary || '',
					lastMakeCallStatus: aiVoiceDoc.lastMakeCallStatus || '',
					lastCallHistoryId: aiVoiceDoc.lastCallHistoryId || '',
					lastWebhookAt: aiVoiceDoc.lastWebhookAt || null,
					lastCallStatus: aiVoiceDoc.lastCallStatus || '',
					lastCancelAt: aiVoiceDoc.lastCancelAt || null,
					lastFailureReason: aiVoiceDoc.lastFailureReason || '',
					recordingUrl: aiVoiceDoc.recordingUrl || '',
					lifetimeCallCount: Number(aiVoiceDoc.lifetimeCallCount || 0),
					lifetimeCallField: aiVoiceDoc.lifetimeCallField || '',
				},
				remarks: doc.remarks,
				aiRemark: doc.aiRemark || '',
				counsellor: doc.counsellor
					? {
						_id: doc.counsellor._id || doc.counsellor,
						name: doc.counsellor.name || null,
						email: doc.counsellor.email || null,
					}
					: null,
				leadCoOwner: doc.leadCoOwner
					? {
						_id: doc.leadCoOwner._id || doc.leadCoOwner,
						name: doc.leadCoOwner.name || null,
						email: doc.leadCoOwner.email || null,
					}
					: null,
				leadCoOwner2: doc.leadCoOwner2
					? {
						_id: doc.leadCoOwner2._id || doc.leadCoOwner2,
						name: doc.leadCoOwner2.name || null,
						email: doc.leadCoOwner2.email || null,
					}
					: null,
				registeredBy: doc.registeredBy?.name
					? {
						_id: doc.registeredBy._id || null,
						name: doc.registeredBy.name,
					}
					: null,
			};
		});

		res.status(200).json({
			success: true,
			count: processedResults.length,
			totalCount,
			page,
			limit,
			totalPages: Math.ceil(totalCount / limit),
			data: processedResults,
			...(compare ? { compare } : {}),
		});

	} catch (err) {
		console.error('API Error:', err);
		res.status(500).json({
			success: false,
			message: "Server Error"
		});
	}
});

router.put('/appliedCandidates/:id/approval', isCollege, async (req, res) => {
	try {
		if (!canApproveB2cLeads(req.user)) {
			return res.status(403).json({
				success: false,
				message: 'You do not have permission to approve or reject leads',
			});
		}

		const college = await College.findOne({ '_concernPerson._id': req.user._id });
		if (!college) {
			return res.status(404).json({ success: false, message: 'College not found' });
		}

		const { status, rejectionReason } = req.body || {};
		const normalized = String(status || '').toUpperCase();
		if (!['APPROVED', 'REJECTED'].includes(normalized)) {
			return res.status(400).json({
				success: false,
				message: 'status must be APPROVED or REJECTED',
			});
		}

		let { id } = req.params;
		if (!mongoose.Types.ObjectId.isValid(id)) {
			return res.status(400).json({ success: false, message: 'Invalid registration id' });
		}
		id = new mongoose.Types.ObjectId(id);

		const appliedCourse = await AppliedCourses.findById(id).populate({
			path: '_course',
			select: 'college name',
		});
		if (!appliedCourse) {
			return res.status(404).json({ success: false, message: 'Registration not found' });
		}
		if (String(appliedCourse._course?.college) !== String(college._id)) {
			return res.status(403).json({ success: false, message: 'Unauthorized for this registration' });
		}

		const now = new Date();
		if (normalized === 'APPROVED') {
			appliedCourse.approval = {
				...(appliedCourse.approval || {}),
				status: 'APPROVED',
				approvedBy: req.user._id,
				approvedAt: now,
				rejectedBy: undefined,
				rejectedAt: undefined,
				rejectionReason: undefined,
			};
		} else {
			appliedCourse.approval = {
				...(appliedCourse.approval || {}),
				status: 'REJECTED',
				rejectedBy: req.user._id,
				rejectedAt: now,
				rejectionReason: rejectionReason ? String(rejectionReason).trim() : '',
				approvedBy: undefined,
				approvedAt: undefined,
			};
		}

		appliedCourse.logs = appliedCourse.logs || [];
		appliedCourse.logs.push({
			user: req.user._id,
			timestamp: now,
			action: `Lead approval set to ${appliedCourse.approval.status}`,
			remarks: normalized === 'REJECTED' ? (appliedCourse.approval.rejectionReason || '') : '',
		});

		await appliedCourse.save();

		const notifyLead = await loadB2cLeadForEmailNotify(id);
		notifyB2cLeadOwnerAndCoOwner({
			lead: notifyLead || appliedCourse,
			changedBy: req.user,
			changeType: 'Lead approval updated',
			changeDetails: normalized === 'REJECTED'
				? `Lead approval set to REJECTED${appliedCourse.approval.rejectionReason ? ` | Reason: ${appliedCourse.approval.rejectionReason}` : ''}`
				: 'Lead approval set to APPROVED',
		});

		return res.status(200).json({
			success: true,
			data: { approval: appliedCourse.approval },
			message: 'Lead approval updated successfully',
		});
	} catch (error) {
		console.error('Error updating B2C lead approval:', error);
		return res.status(500).json({
			success: false,
			message: 'Failed to update lead approval',
			error: error.message,
		});
	}
});

const getB2cCrossSaleRootId = (doc) => {
	if (!doc) return null;
	if (doc.crossSaleRootId) return String(doc.crossSaleRootId);
	if (doc.parentAppliedCourseId) return String(doc.parentAppliedCourseId);
	return String(doc._id);
};

const buildB2cCrossSaleGroupQuery = (rootId) => ({
	$or: [
		{ _id: rootId },
		{ crossSaleRootId: rootId },
		{ parentAppliedCourseId: rootId },
	],
});


router.get('/applied-courses/:id/cross-sales', isCollege, async (req, res) => {
	try {
		const source = await AppliedCourses.findById(req.params.id).select('_id _candidate parentAppliedCourseId crossSaleRootId');
		if (!source) {
			return res.status(404).json({ success: false, message: 'Registration not found' });
		}

		const rootId = getB2cCrossSaleRootId(source);
		const groupLeads = await AppliedCourses.find(buildB2cCrossSaleGroupQuery(rootId))
			.populate('_candidate', 'name mobile email source')
			.populate('_course', 'name project vertical')
			.populate('_center', 'name')
			.populate('_leadStatus', 'title substatuses')
			.sort({ createdAt: 1 })
			.lean();

		const registeredByIds = [...new Set(
			groupLeads
				.map((doc) => String(doc.registeredBy?._id || doc.registeredBy || ''))
				.filter((id) => mongoose.Types.ObjectId.isValid(id))
		)].map((id) => new mongoose.Types.ObjectId(id));
		const [registeredByUsers, registeredBySources] = registeredByIds.length
			? await Promise.all([
				User.find({ _id: { $in: registeredByIds } }).select('name email').lean(),
				Source.find({ _id: { $in: registeredByIds } }).select('name').lean(),
			])
			: [[], []];
		const registeredByById = new Map();
		registeredBySources.forEach((source) => {
			registeredByById.set(String(source._id), { _id: source._id, name: source.name });
		});
		registeredByUsers.forEach((user) => {
			registeredByById.set(String(user._id), { _id: user._id, name: user.name, email: user.email });
		});

		const processedLeads = groupLeads.map((doc) => {
			let selectedSubstatus = null;
			if (doc._leadStatus?.substatuses && doc._leadSubStatus) {
				selectedSubstatus = doc._leadStatus.substatuses.find(
					(sub) => String(sub._id) === String(doc._leadSubStatus),
				);
			}
			const registeredById = String(doc.registeredBy?._id || doc.registeredBy || '');
			return {
				...doc,
				registeredBy: registeredByById.get(registeredById) || null,
				selectedSubstatus: selectedSubstatus
					? {
						_id: selectedSubstatus._id,
						title: selectedSubstatus.title || selectedSubstatus.name,
					}
					: null,
			};
		});

		return res.json({
			success: true,
			data: { rootId, leads: processedLeads },
			message: 'Cross-sale registrations retrieved successfully',
		});
	} catch (error) {
		console.error('Error getting B2C cross-sales:', error);
		return res.status(500).json({
			success: false,
			message: 'Failed to retrieve cross-sale registrations',
			error: error.message,
		});
	}
});

router.get('/applied-courses/:id/reapply-history', isCollege, async (req, res) => {
	try {
		const source = await AppliedCourses.findById(req.params.id)
			.select('_id _candidate _course _center')
			.populate('_course', 'name')
			.populate('_center', 'name')
			.lean();
		if (!source) {
			return res.status(404).json({ success: false, message: 'Registration not found' });
		}

		const candidateId = source._candidate;
		const courseId = source._course?._id || source._course;
		if (!candidateId || !courseId) {
			return res.json({
				success: true,
				data: {
					courseName: source._course?.name || '',
					centerName: source._center?.name || '',
					reEnquiries: [],
				},
			});
		}

		const reEnquiries = await ReEnquire.find({
			candidate: candidateId,
			course: courseId,
		})
			.populate('course', 'name')
			.populate({
				path: 'appliedCourse',
				select: '_course _center _leadStatus createdAt',
				populate: [
					{ path: '_course', select: 'name' },
					{ path: '_center', select: 'name' },
					{ path: '_leadStatus', select: 'title' },
				],
			})
			.populate('counselorName', 'name email')
			.sort({ reEnquireDate: -1, createdAt: -1 })
			.lean();

		return res.json({
			success: true,
			data: {
				courseName: source._course?.name || '',
				centerName: source._center?.name || '',
				reEnquiries,
			},
			message: 'ReApply history retrieved successfully',
		});
	} catch (error) {
		console.error('Error getting B2C reapply history:', error);
		return res.status(500).json({
			success: false,
			message: 'Failed to retrieve reapply history',
			error: error.message,
		});
	}
});

router.post('/applied-courses/:id/cross-sale', isCollege, async (req, res) => {
	try {
		const user = req.user;
		const {
			course,
			center,
			leadStatus,
			leadSubStatus,
			counsellor,
			remark,
		} = req.body 

		const source = await AppliedCourses.findById(req.params.id)
			.populate('_candidate', 'name mobile')
			.populate('_course', 'name');
		if (!source) {
			return res.status(404).json({ success: false, message: 'Registration not found' });
		}
		if (!source._candidate) {
			return res.status(400).json({ success: false, message: 'Candidate not found on source registration' });
		}

		if (!course || !mongoose.Types.ObjectId.isValid(course)) {
			return res.status(400).json({ success: false, message: 'Valid course is required' });
		}
		if (!center || !mongoose.Types.ObjectId.isValid(center)) {
			return res.status(400).json({ success: false, message: 'Valid center is required' });
		}
		if (!leadStatus || !mongoose.Types.ObjectId.isValid(leadStatus)) {
			return res.status(400).json({ success: false, message: 'Valid lead status is required' });
		}
		if (!leadSubStatus || !mongoose.Types.ObjectId.isValid(leadSubStatus)) {
			return res.status(400).json({ success: false, message: 'Valid sub-status is required' });
		}

		const courseDoc = await Courses.findById(course).select('name college');
		if (!courseDoc) {
			return res.status(400).json({ success: false, message: 'Course not found' });
		}
		const centerDoc = await Center.findById(center).select('name');
		if (!centerDoc) {
			return res.status(400).json({ success: false, message: 'Center not found' });
		}

		const rootId = getB2cCrossSaleRootId(source);
		const existingInCourse = await AppliedCourses.findOne({
			...buildB2cCrossSaleGroupQuery(rootId),
			_course: course,
		}).select('_id');

		if (existingInCourse) {
			return res.status(400).json({
				success: false,
				message: 'This candidate is already registered for the selected course in this group',
			});
		}

		if (!source.crossSaleRootId) {
			source.crossSaleRootId = source._id;
			await source.save();
		}

		let counsellorId = null;
		let counsellorName = '';
		if (counsellor && mongoose.Types.ObjectId.isValid(counsellor)) {
			const counsellorUser = await User.findById(counsellor).select('name');
			if (counsellorUser) {
				counsellorId = counsellorUser._id;
				counsellorName = counsellorUser.name || '';
			}
		}
		if (!counsellorId) {
			return res.status(400).json({ success: false, message: 'Valid counsellor is required' });
		}

		const statusDoc = await Status.findById(leadStatus).select('title substatuses');
		if (!statusDoc) {
			return res.status(400).json({ success: false, message: 'Invalid lead status' });
		}
		const subMatch = (statusDoc.substatuses || []).find((s) => String(s._id) === String(leadSubStatus));
		if (!subMatch) {
			return res.status(400).json({ success: false, message: 'Invalid sub-status for selected status' });
		}

		const crossSaleDoc = new AppliedCourses({
			_candidate: source._candidate._id || source._candidate,
			_course: course,
			_center: center,
			_leadStatus: leadStatus,
			_leadSubStatus: leadSubStatus,
			registeredBy: user._id,
			counsellor: counsellorId,
			parentAppliedCourseId: rootId,
			crossSaleRootId: rootId,
			remarks: remark || '',
			approval: { status: 'PENDING' },
			leadAssignment: [{
				_counsellor: counsellorId,
				counsellorName,
				assignDate: new Date(),
				assignedBy: user._id,
			}],
			logs: [{
				user: user._id,
				timestamp: new Date(),
				action: `Cross-sale added to course "${courseDoc.name}"`,
				remarks: remark || `Linked from registration ${source._id}`,
			}],
		});

		const saved = await crossSaleDoc.save();

		await CandidateProfile.findByIdAndUpdate(
			source._candidate._id || source._candidate,
			{ $addToSet: { _appliedCourses: saved._id } }
		);

		source.logs = source.logs || [];
		source.logs.push({
			user: user._id,
			timestamp: new Date(),
			action: `Cross-sale created for course "${courseDoc.name}"`,
			remarks: `New registration id ${saved._id}`,
		});
		await source.save();

		const populated = await AppliedCourses.findById(saved._id)
			.populate('_candidate', 'name mobile email')
			.populate('_course', 'name')
			.populate('_center', 'name')
			.populate('_leadStatus', 'title substatuses')
			.lean();

		return res.status(201).json({
			success: true,
			data: populated,
			message: 'Cross-sale registration added successfully',
		});
	} catch (error) {
		console.error('Error creating B2C cross-sale:', error);
		return res.status(500).json({
			success: false,
			message: 'Failed to create cross-sale registration',
			error: error.message,
		});
	}
});

// New API endpoint for WhatsApp chat page with unread message counts
router.route("/appliedCandidatesWithWhatsApp").get(isCollege, async (req, res) => {
	try {
		const user = req.user;
		const college = await College.findOne({
			'_concernPerson._id': user._id
		});

		const page = parseInt(req.query.page) || 1;
		const limit = parseInt(req.query.limit) || 20;
		const skip = (page - 1) * limit;

		// Extract filter parameters
		const {
			name, courseType, status, leadStatus, aiLeadStatus,
			createdFromDate, createdToDate, modifiedFromDate, modifiedToDate,
			nextActionFromDate, nextActionToDate,
			projects, verticals, course, center, counselor, owner, subStatuses, leadSource
		} = req.query;

		// Parse multi-select filters
		let projectsArray = [];
		let verticalsArray = [];
		let courseArray = [];
		let centerArray = [];
		let counselorArray = [];

		try {
			if (projects) projectsArray = JSON.parse(projects);
			if (verticals) verticalsArray = JSON.parse(verticals);
			if (course) courseArray = JSON.parse(course);
			if (center) centerArray = JSON.parse(center);
			if (counselor) counselorArray = JSON.parse(counselor);
		} catch (parseError) {
			console.error('Error parsing filter arrays:', parseError);
		}
		const ownerArray = parseB2cFilterIdArray(owner);
		const leadSourceArray = parseB2cFilterIdArray(leadSource);
		const leadSourceFilter = await resolveB2cLeadSourceFilter(leadSourceArray);
		const hasPersonFilter = ownerArray.length > 0 || counselorArray.length > 0;

		let userSelectedWideningFilter;
		({ verticalsArray, projectsArray, userSelectedWideningFilter } = applyB2cAccessKeepingUserWidening(user, {
			projectsArray, verticalsArray, courseArray, centerArray, name
		}));

		let teamMembers = hasPersonFilter
			? []
			: await resolveB2cOwnershipTeamMembers(user, counselorArray, {
				userSelectedWideningFilter,
				searchAllLeads: isB2cQuickSearch(name),
			});

		let teamMemberIds = [];
		if (teamMembers?.length > 0) {
			teamMemberIds = teamMembers.map(member =>
				typeof member === 'string' ? new mongoose.Types.ObjectId(member) : member
			);
		}


		// Build optimized pipeline with WhatsApp message counts
		const pipeline = buildSimplifiedPipelineWithWhatsApp({
			teamMemberIds,
			college,
			filters: {
				name, courseType, status, leadStatus, aiLeadStatus,
				createdFromDate, createdToDate,
				modifiedFromDate, modifiedToDate,
				nextActionFromDate, nextActionToDate,
				projectsArray, verticalsArray, courseArray, centerArray, subStatuses,
				ownerIds: ownerArray,
				counselorIds: ownerArray.length > 0 ? [] : counselorArray,
				leadSourceFilter,
			},
			pagination: { skip, limit }
		});


		// Execute queries in parallel
		const [results, totalCountResult] = await Promise.all([
			AppliedCourses.aggregate(pipeline),
			AppliedCourses.aggregate([
				...pipeline.slice(0, -2), // Remove sort and pagination
				{ $count: "total" }
			])
		]);

		const totalCount = totalCountResult[0]?.total || 0;

		// Process results with WhatsApp message counts
		const processedResults = results.map(doc => {
			// Calculate doc counts
			const docCounts = calculateSimpleDocCounts(
				doc._course?.docsRequired || [],
				doc.uploadedDocs || []
			);

			// Get substatus
			let selectedSubstatus = null;
			if (doc._leadStatus && doc._leadStatus.substatuses && doc._leadSubStatus) {
				selectedSubstatus = doc._leadStatus.substatuses.find(
					sub => sub._id.toString() === doc._leadSubStatus.toString()
				);
			}

			return {
				_id: doc._id,
				_candidate: {
					_id: (doc._candidate && doc._candidate._id) ? doc._candidate._id : null,
					mobile: (doc._candidate && doc._candidate.mobile) ? doc._candidate.mobile : 'N/A',
					name: (doc._candidate && doc._candidate.name) ? doc._candidate.name : 'N/A',
					email: (doc._candidate && doc._candidate.email) ? doc._candidate.email : 'N/A'
				},
				_leadStatus: {
					_id: doc._leadStatus?._id || null,
					title: doc._leadStatus?.title || 'No Status'
				},
				_leadSubStatus: selectedSubstatus ? selectedSubstatus._id : null,
				selectedSubstatus: {
					_id: selectedSubstatus ? selectedSubstatus._id : null,
					title: selectedSubstatus ? selectedSubstatus.title : 'No Sub Status',
					hasAttachment: selectedSubstatus ? selectedSubstatus.hasAttachment : false,
					hasFollowup: selectedSubstatus ? selectedSubstatus.hasFollowup : false,
					hasFollowup: selectedSubstatus ? selectedSubstatus.hasFollowup : false,
				},
				docCounts,
				unreadMessageCount: doc.unreadMessageCount || 0,
				lastMessageTime: doc.lastMessageTime || null
			};
		});

		res.status(200).json({
			success: true,
			count: processedResults.length,
			totalCount,
			page,
			limit,
			totalPages: Math.ceil(totalCount / limit),
			data: processedResults,
		});

	} catch (err) {
		console.error('API Error:', err);
		res.status(500).json({
			success: false,
			message: "Server Error"
		});
	}
});

// API endpoint to get count of unique candidates who have replied (sent messages) on WhatsApp
router.route("/whatsappUnreadCount").get(isCollege, async (req, res) => {
	try {
		const user = req.user;
		const college = await College.findOne({
			'_concernPerson._id': user._id
		});

		if (!college) {
			return res.status(404).json({
				success: false,
				message: "College not found"
			});
		}

		// Get all applied courses for this college
		const appliedCourses = await AppliedCourses.find({
			$or: [
				{ registeredBy: user._id },
				{ counsellor: user._id }
			]
		}).populate('_candidate', 'mobile').select('_candidate').lean();

		// Extract all candidate mobile numbers
		const candidateMobiles = appliedCourses
			.map(ac => ac._candidate?.mobile)
			.filter(Boolean)
			.map(mobile => String(mobile));

		if (candidateMobiles.length === 0) {
			return res.status(200).json({
				success: true,
				totalUnreadCount: 0
			});
		}

		// Create phone number patterns for matching
		const phoneMatches = candidateMobiles.flatMap(mobile => {
			const cleanMobile = String(mobile).replace(/^\+?91?/, '');
			return [
				mobile,
				`+91${cleanMobile}`,
				`91${cleanMobile}`,
				`+${cleanMobile}`,
				cleanMobile
			];
		});

		// Get distinct phone numbers (candidates) who have sent unread messages
		const uniqueCandidates = await WhatsAppMessage.distinct('from', {
			collegeId: college._id,
			direction: 'incoming',
			$and: [
				{
					$or: [
						{ readAt: null },
						{ readAt: { $exists: false } }
					]
				},
				{
					from: { $in: phoneMatches }
				}
			]
		});

		// Count unique candidates
		const candidateCount = uniqueCandidates.length || 0;

		res.status(200).json({
			success: true,
			totalUnreadCount: candidateCount
		});

	} catch (err) {
		console.error('Error fetching unread count:', err);
		res.status(500).json({
			success: false,
			message: "Server Error",
			totalUnreadCount: 0
		});
	}
});

// API endpoint to mark WhatsApp messages as read for a specific phone number
router.route("/markWhatsAppMessagesAsRead").post(isCollege, async (req, res) => {
	try {
		const user = req.user;
		const college = await College.findOne({
			'_concernPerson._id': user._id
		});

		if (!college) {
			return res.status(404).json({
				success: false,
				message: "College not found"
			});
		}

		const { phoneNumber } = req.body;

		if (!phoneNumber) {
			return res.status(400).json({
				success: false,
				message: "Phone number is required"
			});
		}

		// Normalize phone number for matching (remove +91, 91, keep only digits)
		const cleanPhone = String(phoneNumber).replace(/^\+?91?/, '').replace(/\s/g, '');
		const phoneMatches = [
			phoneNumber,
			cleanPhone,
			`+91${cleanPhone}`,
			`91${cleanPhone}`,
			`+${cleanPhone}`
		];

		// Mark all unread incoming messages as read for this phone number
		const result = await WhatsAppMessage.updateMany(
			{
				collegeId: college._id,
				direction: 'incoming',
				from: { $in: phoneMatches },
				$or: [
					{ readAt: null },
					{ readAt: { $exists: false } }
				]
			},
			{
				$set: {
					readAt: new Date()
				}
			}
		);

		res.status(200).json({
			success: true,
			message: "Messages marked as read",
			updatedCount: result.modifiedCount || 0
		});

	} catch (err) {
		console.error('Error marking messages as read:', err);
		res.status(500).json({
			success: false,
			message: "Server Error"
		});
	}
});

function buildApprovalStatusClause(approvalStatus) {
	const normalized = String(approvalStatus || '').toUpperCase();
	if (normalized === 'APPROVED') {
		return { 'approval.status': 'APPROVED' };
	}
	if (normalized === 'REJECTED') {
		return { 'approval.status': 'REJECTED' };
	}
	if (normalized === 'PENDING') {
		return {
			$or: [
				{ 'approval.status': 'PENDING' },
				{ 'approval.status': { $exists: false } },
				{ approval: { $exists: false } },
				{ approval: null },
			],
		};
	}
	return null;
}

function canApproveB2cLeads(user) {
	if (!user) return false;
	if (user.permissions?.permission_type === 'Admin') return true;
	return user.permissions?.permission_type === 'Custom'
		&& user.permissions?.custom_permissions?.can_approve_leads === true;
}

async function syncAppliedCourseFollowupDates() {
	const plannedFollowups = await B2cFollowup.find({ status: 'planned' })
		.sort({ followupDate: -1, createdAt: -1 })
		.select('appliedCourseId followupDate')
		.lean();

	if (!plannedFollowups.length) return;

	const latestByCourse = new Map();
	for (const followup of plannedFollowups) {
		const key = followup.appliedCourseId.toString();
		if (!latestByCourse.has(key)) {
			latestByCourse.set(key, followup.followupDate);
		}
	}

	const bulkOps = [...latestByCourse.entries()].map(([appliedCourseId, followupDate]) => ({
		updateOne: {
			filter: { _id: new mongoose.Types.ObjectId(appliedCourseId) },
			update: { $set: { followupDate } }
		}
	}));

	await AppliedCourses.bulkWrite(bulkOps, { ordered: false });
}

const UNTOUCH_LEAD_STATUS_ID = '64ab1234abcd5678ef901234';
const MOVED_IN_KYC_STATUS_ID = '6894825c9fc1425f4d5e2fc5';
const WON_LEAD_STATUS_ID = '6a4b97bfd668a7671551cdef';

function applyStudentDepartmentStages() {
	return [
		{
			$lookup: {
				from: 'verticals',
				localField: 'department',
				foreignField: '_id',
				as: '_studentDepartment',
			},
		},
		{
			$addFields: {
				'_course.vertical': {
					$cond: [
						{ $gt: [{ $size: { $ifNull: ['$_studentDepartment', []] } }, 0] },
						'$_studentDepartment',
						'$_course.vertical',
					],
				},
			},
		},
		{ $unset: '_studentDepartment' },
	];
}

function stripShiftedStudentGates(match) {
	if (!match || typeof match !== 'object') return match;
	if (Array.isArray(match.$and)) {
		return {
			...match,
			$and: match.$and.map((part) => stripShiftedStudentGates(part)),
		};
	}
	const next = { ...match };
	delete next.admissionDone;
	delete next.kyc;
	delete next.kycStage;
	delete next._course;
	return next;
}

function attachShiftedDepartmentMatch(match, verticalsArray) {
	const departmentIds = toB2cObjectIdList(verticalsArray);
	if (!departmentIds.length || !match) return match;
	const shifted = stripShiftedStudentGates(match);
	shifted.department = { $in: departmentIds };
	return { $or: [match, shifted] };
}

function isIncludeMovedToKyc(value) {
	return value === true || value === 'true';
}

function buildB2cListStageMatch(leadStatus, options = {}) {
	const status = String(leadStatus || '');
	if (status === MOVED_IN_KYC_STATUS_ID) {
		return { kycStage: { $in: [true] } };
	}
	// if (status === WON_LEAD_STATUS_ID) {
	// 	return {
	// 		// kyc: { $ne: true },
	// 		// admissionDone: { $ne: true },
	// 		kycStage: { $in: [true] },
	// 	};
	// }

	if (status === MOVED_IN_KYC_STATUS_ID) {
        return { kycStage: { $in: [true] } };
    }

	// KYC filter shows only leads already moved to KYC. Other filters still apply.
	if (isIncludeMovedToKyc(options.includeKyc)) {
		return { kycStage: { $in: [true] } };
	}

    if (status === WON_LEAD_STATUS_ID) {
        return {};
    }
	return {
		kycStage: { $ne: true },
		kyc: { $ne: true },
		admissionDone: { $ne: true },
	};
}

function applyAiLeadStatusMatch(baseMatch, aiLeadStatus) {
	if (!aiLeadStatus || aiLeadStatus === 'undefined') return baseMatch;
	if (!mongoose.Types.ObjectId.isValid(aiLeadStatus)) return baseMatch;
	const id = new mongoose.Types.ObjectId(aiLeadStatus);
	const clause = String(aiLeadStatus) === UNTOUCH_LEAD_STATUS_ID
		? { $or: [{ _aiLeadStatus: id }, { _aiLeadStatus: { $exists: false } }, { _aiLeadStatus: null }] }
		: { _aiLeadStatus: id };
	return { $and: [baseMatch, clause] };
}

async function resolveB2cCollegeCourseIds(collegeId, filters = {}) {
	if (!collegeId) return [];
	const courseMatch = { college: collegeId };
	if (filters.courseArray?.length > 0) {
		courseMatch._id = { $in: filters.courseArray.map((id) => new mongoose.Types.ObjectId(id)) };
	}
	if (filters.projectsArray?.length > 0) {
		courseMatch.project = { $in: filters.projectsArray.map((id) => new mongoose.Types.ObjectId(id)) };
	}
	if (filters.verticalsArray?.length > 0) {
		courseMatch.vertical = { $in: filters.verticalsArray.map((id) => new mongoose.Types.ObjectId(id)) };
	}
	if (filters.courseType) {
		courseMatch.courseFeeType = { $regex: new RegExp(filters.courseType, 'i') };
	}
	const rows = await Courses.find(courseMatch).select('_id').lean();
	return rows.map((row) => row._id);
}

function escapeRegexLiteral(value) {
	return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isB2cPhoneSearchTerm(searchTerm) {
	const trimmed = String(searchTerm || '').trim();
	if (!trimmed)
	 return false;
	const digits = trimmed.replace(/\D/g, '');
	return digits.length >= 10 && digits.length <= 15 && /^[\d+\s\-()]+$/.test(trimmed);
}

function buildB2cPhoneValueVariants(searchTerm) {
	const digits = String(searchTerm || '').replace(/\D/g, '');
	const last10 = digits.slice(-10);
	const values = new Set();
	[last10, digits, `91${last10}`].forEach((value) => {
		if (!value) return;
		values.add(value);
		const asNumber = Number(value);
		if (Number.isFinite(asNumber) && asNumber <= Number.MAX_SAFE_INTEGER) {
			values.add(asNumber);
		}
	});
	return [...values];
}

function buildB2cCandidateSearchOr(searchTerm, fieldPrefix = '') {
	const trimmed = String(searchTerm || '').trim();
	if (!trimmed) return null;
	const nameField = `${fieldPrefix}name`;
	const emailField = `${fieldPrefix}email`;
	const mobileField = `${fieldPrefix}mobile`;
	const whatsappField = `${fieldPrefix}whatsapp`;

	if (isB2cPhoneSearchTerm(trimmed)) {
		const or = [];
		buildB2cPhoneValueVariants(trimmed).forEach((value) => {
			or.push({ [mobileField]: value });
			or.push({ [whatsappField]: value });
		});
		return or;
	}

	const searchRegex = new RegExp(escapeRegexLiteral(trimmed), 'i');
	return [
		{ [nameField]: searchRegex },
		{ [emailField]: searchRegex },
		{ [mobileField]: trimmed },
	];
}

async function resolveB2cCandidateSearchIds(name) {
	const searchTerm = String(name || '').trim();
	if (!searchTerm) return null;
	const or = buildB2cCandidateSearchOr(searchTerm);
	if (!or?.length) return [];
	const rows = await CandidateProfile.find({ $or: or }).select('_id').lean();
	return rows.map((row) => row._id);
}

function comparableStatusTitle(status) {
	const title = String(status?.title || '').trim().toLowerCase();
	if (!title || title === 'no status') return 'untouch';
	return title;
}

const NEARLY_MATCH_STATUSES = new Set(['hot', 'warm', 'won']);

function statusesMatch(humanStatus, aiStatus) {
	return comparableStatusTitle(humanStatus) === comparableStatusTitle(aiStatus);
}

function statusesNearlyMatch(humanStatus, aiStatus) {
	const human = comparableStatusTitle(humanStatus);
	const ai = comparableStatusTitle(aiStatus);
	return human !== ai && NEARLY_MATCH_STATUSES.has(human) && NEARLY_MATCH_STATUSES.has(ai);
}

function aiCompareRequested(filters = {}) {
	return String(filters.aiCalled) === 'true'
		|| Boolean(filters.aiCallFromDate)
		|| Boolean(filters.aiCallToDate)
		|| filters.statusDiff === 'true'
		|| filters.statusDiff === 'false'
		|| filters.statusNear === 'true'
		|| filters.statusNear === 'false';
}

function appendAiCompare(pipeline, filters = {}, { forCount = false } = {}) {
	if (!aiCompareRequested(filters)) return false;

	const eventMatch = {};
	if (String(filters.aiCalled) === 'true') {
		eventMatch['aiVoice.lastEvent'] = 'CALL_COMPLETED';
	}
	if (filters.aiCallFromDate || filters.aiCallToDate) {
		eventMatch['aiVoice.lastWebhookAt'] = {};
		if (filters.aiCallFromDate) eventMatch['aiVoice.lastWebhookAt'].$gte = new Date(filters.aiCallFromDate);
		if (filters.aiCallToDate) {
			const toDate = new Date(filters.aiCallToDate);
			toDate.setDate(toDate.getDate() + 1);
			eventMatch['aiVoice.lastWebhookAt'].$lte = toDate;
		}
	}
	if (Object.keys(eventMatch).length) pipeline.push({ $match: eventMatch });

	pipeline.push(
		{
			$lookup: {
				from: 'status',
				localField: '_leadStatus',
				foreignField: '_id',
				as: '_cmpHumanDoc',
				pipeline: [{ $project: { title: 1 } }],
			},
		},
		{
			$lookup: {
				from: 'status',
				localField: '_aiLeadStatus',
				foreignField: '_id',
				as: '_cmpAiDoc',
				pipeline: [{ $project: { title: 1 } }],
			},
		},
		{
			$addFields: {
				_cmpHuman: { $toLower: { $ifNull: [{ $arrayElemAt: ['$_cmpHumanDoc.title', 0] }, 'untouch'] } },
				_cmpAi: { $toLower: { $ifNull: [{ $arrayElemAt: ['$_cmpAiDoc.title', 0] }, 'untouch'] } },
			},
		},
		{
			$addFields: {
				_cmpHuman: { $cond: [{ $in: ['$_cmpHuman', ['', 'no status']] }, 'untouch', '$_cmpHuman'] },
				_cmpAi: { $cond: [{ $in: ['$_cmpAi', ['', 'no status']] }, 'untouch', '$_cmpAi'] },
			},
		}
	);

	const sameMatch = { $expr: { $eq: ['$_cmpAi', '$_cmpHuman'] } };
	const changedMatch = { $expr: { $ne: ['$_cmpAi', '$_cmpHuman'] } };
	const nearlyMatch = {
		$expr: {
			$and: [
				{ $ne: ['$_cmpAi', '$_cmpHuman'] },
				{ $in: ['$_cmpAi', ['hot', 'warm', 'won']] },
				{ $in: ['$_cmpHuman', ['hot', 'warm', 'won']] },
			],
		},
	};
	const notNearlyMatch = {
		$expr: {
			$or: [
				{ $eq: ['$_cmpAi', '$_cmpHuman'] },
				{ $not: { $in: ['$_cmpAi', ['hot', 'warm', 'won']] } },
				{ $not: { $in: ['$_cmpHuman', ['hot', 'warm', 'won']] } },
			],
		},
	};
	const compareClauses = [];
	if (filters.statusDiff === 'false') compareClauses.push(sameMatch);
	else if (filters.statusDiff === 'true') compareClauses.push(changedMatch);
	if (filters.statusNear === 'true') compareClauses.push(nearlyMatch);
	else if (filters.statusNear === 'false') compareClauses.push(notNearlyMatch);
	const narrowed = compareClauses.length > 1
		? { $and: compareClauses }
		: (compareClauses[0] || null);

	if (forCount) {
		pipeline.push({
			$facet: {
				total: narrowed ? [{ $match: narrowed }, { $count: 'n' }] : [{ $count: 'n' }],
				aiCalled: [{ $match: { 'aiVoice.lastEvent': 'CALL_COMPLETED' } }, { $count: 'n' }],
				same: [{ $match: sameMatch }, { $count: 'n' }],
				changed: [{ $match: changedMatch }, { $count: 'n' }],
				nearly: [{ $match: nearlyMatch }, { $count: 'n' }],
			},
		});
		return true;
	}

	if (narrowed) pipeline.push({ $match: narrowed });

	pipeline.push({ $project: { _cmpHumanDoc: 0, _cmpAiDoc: 0, _cmpHuman: 0, _cmpAi: 0 } });
	return false;
}

function buildSimplifiedPipeline({ teamMemberIds, college, filters, pagination, forCount = false }) {
	const pipeline = [];
	filters.leadStatus = String(filters.leadStatus);
	let baseMatch = buildB2cListStageMatch(filters.leadStatus, { includeKyc: filters.includeKyc });

	applyB2cLeadOwnershipMatch(baseMatch, {
		teamMemberIds,
		registeredByMe: filters.registeredByMe,
		ownerIds: filters.ownerIds,
		counselorIds: filters.counselorIds,
	});
	applyB2cLeadSourceMatch(baseMatch, filters.leadSourceFilter);

	if (filters.followupAppliedIds && filters.followupAppliedIds.length > 0) {
		baseMatch._id = { $in: filters.followupAppliedIds };
	}

	// Add date filters
	if (filters.createdFromDate || filters.createdToDate) {
		baseMatch.createdAt = {};
		if (filters.createdFromDate) baseMatch.createdAt.$gte = new Date(filters.createdFromDate);
		if (filters.createdToDate) {
			const toDate = new Date(filters.createdToDate);
			// Add 1 day (24 hours) to the date
			toDate.setDate(toDate.getDate() + 1);
			// Set time to 18:30:00.000 (6:30 PM)
			// Use this modified 'toDate' as the upper limit in the filter
			baseMatch.createdAt.$lte = toDate;
		}
	}

	if (filters.modifiedFromDate || filters.modifiedToDate) {
		baseMatch.updatedAt = {};
		if (filters.modifiedFromDate) baseMatch.updatedAt.$gte = new Date(filters.modifiedFromDate);
		if (filters.modifiedToDate) {
			const toDate = new Date(filters.modifiedToDate);
			toDate.setDate(toDate.getDate() + 1);

			baseMatch.updatedAt.$lte = toDate;
		}
	}

	if (filters.nextActionFromDate || filters.nextActionToDate) {
		baseMatch.followupDate = {};
		if (filters.nextActionFromDate) baseMatch.followupDate.$gte = new Date(filters.nextActionFromDate);
		if (filters.nextActionToDate) {
			const toDate = new Date(filters.nextActionToDate);
			toDate.setDate(toDate.getDate() + 1);

			baseMatch.followupDate.$lte = toDate;
		}
	}


	if (filters.leadStatus && filters.leadStatus !== 'undefined' && filters.leadStatus !== '6894825c9fc1425f4d5e2fc5') {
		// Only set _leadStatus if it's a valid ObjectId string
		if (mongoose.Types.ObjectId.isValid(filters.leadStatus)) {
			baseMatch._leadStatus = new mongoose.Types.ObjectId(filters.leadStatus);
		} else {
			console.log('Invalid leadStatus:', filters.leadStatus);
		}
	}
	baseMatch = applyAiLeadStatusMatch(baseMatch, filters.aiLeadStatus);
	if (filters.subStatuses && filters.subStatuses !== 'undefined') {

		baseMatch._leadSubStatus = new mongoose.Types.ObjectId(filters.subStatuses);

	}

	const approvalClause = buildApprovalStatusClause(filters.approvalStatus);
	if (approvalClause) {
		baseMatch = { $and: [baseMatch, approvalClause] };
	}

	const followupSlotFilters = [];
	if (String(filters.hasFollowUpCall).toLowerCase() === 'true') {
		followupSlotFilters.push({ followUpCall: { $exists: true, $ne: null } });
	} else if (String(filters.hasFollowUpCall).toLowerCase() === 'false') {
		followupSlotFilters.push({
			$or: [
				{ followUpCall: { $exists: false } },
				{ followUpCall: null },
			],
		});
	}
	if (String(filters.hasFollowUpVisit).toLowerCase() === 'true') {
		followupSlotFilters.push({ followUpVisit: { $exists: true, $ne: null } });
	} else if (String(filters.hasFollowUpVisit).toLowerCase() === 'false') {
		followupSlotFilters.push({
			$or: [
				{ followUpVisit: { $exists: false } },
				{ followUpVisit: null },
			],
		});
	}
	if (followupSlotFilters.length > 0) {
		baseMatch = { $and: [baseMatch, ...followupSlotFilters] };
	}

	if (filters.centerArray && filters.centerArray.length > 0) {
		baseMatch._center = { $in: filters.centerArray.map(id => new mongoose.Types.ObjectId(id)) };
	}
	if (filters.batchArray && filters.batchArray.length > 0) {
		baseMatch.batch = { $in: filters.batchArray.map(id => new mongoose.Types.ObjectId(id)) };
	}
	if (Array.isArray(filters.collegeCourseIds)) {
		baseMatch._course = { $in: filters.collegeCourseIds };
	}
	if (Array.isArray(filters.candidateIds)) {
		baseMatch._candidate = { $in: filters.candidateIds };
	}

	baseMatch = attachShiftedDepartmentMatch(baseMatch, filters.verticalsArray);

	pipeline.push({ $match: baseMatch });
	const compareCounted = appendAiCompare(pipeline, filters, { forCount });

	if (forCount) {
		if (!compareCounted) pipeline.push({ $count: 'total' });
		return pipeline;
	}

	pipeline.push(
		{ $sort: { updatedAt: -1 } },
		{ $skip: pagination.skip },
		{ $limit: pagination.limit }
	);

	pipeline.push(
		{
			$lookup: {
				from: 'courses',
				localField: '_course',
				foreignField: '_id',
				as: '_course',
				pipeline: [
					{
						$project: {
							name: 1,
							courseFeeType: 1,
							college: 1,
							project: 1,
							vertical: 1,
							docsRequired: 1,
							placementDocs: 1
						}
					}
				]
			}
		},
		{ $unwind: { path: '$_course', preserveNullAndEmptyArrays: true } },
		{
			$lookup: {
				from: 'candidateprofiles',
				localField: '_candidate',
				foreignField: '_id',
				as: '_candidate',
				pipeline: [
					{
						$project: {
							_id: 1,
							name: 1,
							email: 1,
							mobile: 1,
							whatsapp: 1,
							source: 1
						}
					}
				]
			}
		},
		{ $unwind: { path: '$_candidate', preserveNullAndEmptyArrays: !Array.isArray(filters.candidateIds) } },

		// Status lookup - only title and milestone
		{
			$lookup: {
				from: 'status',
				localField: '_leadStatus',
				foreignField: '_id',
				as: '_leadStatus',
				pipeline: [
					{
						$project: {
							title: 1,
							milestone: 1,
							substatuses: 1
						}
					}
				]
			}
		},
		{ $unwind: { path: '$_leadStatus', preserveNullAndEmptyArrays: true } },

		{
			$lookup: {
				from: 'status',
				localField: '_aiLeadStatus',
				foreignField: '_id',
				as: '_aiLeadStatus',
				pipeline: [
					{
						$project: {
							title: 1,
							milestone: 1,
							substatuses: 1
						}
					}
				]
			}
		},
		{ $unwind: { path: '$_aiLeadStatus', preserveNullAndEmptyArrays: true } },

		{
			$lookup: {
				from: 'centers',
				localField: '_center',
				foreignField: '_id',
				as: '_center',
				pipeline: [{ $project: { name: 1 } }]
			}
		},
		{ $unwind: { path: '$_center', preserveNullAndEmptyArrays: true } },

		{
			$lookup: {
				from: 'users',
				localField: 'counsellor',
				foreignField: '_id',
				as: 'counsellor',
				pipeline: [{ $project: { name: 1, email: 1 } }]
			}
		},
		{ $unwind: { path: '$counsellor', preserveNullAndEmptyArrays: true } },

		{
			$lookup: {
				from: 'users',
				localField: 'leadCoOwner',
				foreignField: '_id',
				as: 'leadCoOwner',
				pipeline: [{ $project: { name: 1, email: 1 } }]
			}
		},
		{ $unwind: { path: '$leadCoOwner', preserveNullAndEmptyArrays: true } },

		{
			$lookup: {
				from: 'users',
				localField: 'leadCoOwner2',
				foreignField: '_id',
				as: 'leadCoOwner2',
				pipeline: [{ $project: { name: 1, email: 1 } }]
			}
		},
		{ $unwind: { path: '$leadCoOwner2', preserveNullAndEmptyArrays: true } },

		// Same resolution as appliedCandidatesDetails: user first, then lead source.
		{
			$lookup: {
				from: 'users',
				localField: 'registeredBy',
				foreignField: '_id',
				as: 'registeredByUser',
				pipeline: [{ $project: { name: 1 } }]
			}
		},
		{
			$lookup: {
				from: 'sources',
				localField: 'registeredBy',
				foreignField: '_id',
				as: 'registeredBySource',
				pipeline: [{ $project: { name: 1 } }]
			}
		},
		{
			$addFields: {
				registeredBy: {
					$ifNull: [
						{ $arrayElemAt: ['$registeredByUser', 0] },
						{ $arrayElemAt: ['$registeredBySource', 0] }
					]
				}
			}
		}
	);

	pipeline.push({
		$project: {
			_id: 1,
			_candidate: 1,
			_course: 1,
			_center: 1,
			registeredBy: 1,
			crossSaleRootId: 1,
			parentAppliedCourseId: 1,
			_leadStatus: 1,
			_leadSubStatus: 1,
			_aiLeadStatus: 1,
			_aiLeadSubStatus: 1,
			uploadedDocs: 1,
			placementUploadedDocs: 1,
			kyc: 1,
			kycDoneAt: 1,
			kycDoneBy: 1,
			createdAt: 1,
			updatedAt: 1,
			approval: 1,
			leadAssignment: 1,
			counsellor: 1,
			leadCoOwner: 1,
			leadCoOwner2: 1,
			remarks: 1,
			aiRemark: 1,
			followup: 1,
			followUpCall: 1,
			followUpVisit: 1,
			aiVoice: 1,
			_milestone: 1,
			milestoneHistory: 1,
		}
	});

	return pipeline;
}

// New pipeline function with WhatsApp message lookups
function buildSimplifiedPipelineWithWhatsApp({ teamMemberIds, college, filters, pagination }) {
	const pipeline = [];
	filters.leadStatus = String(filters.leadStatus);
	let baseMatch = buildB2cListStageMatch(filters.leadStatus, { includeKyc: filters.includeKyc });



	applyB2cLeadOwnershipMatch(baseMatch, {
		teamMemberIds,
		registeredByMe: filters.registeredByMe,
		ownerIds: filters.ownerIds,
		counselorIds: filters.counselorIds,
	});
	applyB2cLeadSourceMatch(baseMatch, filters.leadSourceFilter);


	// Add date filters
	if (filters.createdFromDate || filters.createdToDate) {
		baseMatch.createdAt = {};
		if (filters.createdFromDate) baseMatch.createdAt.$gte = new Date(filters.createdFromDate);
		if (filters.createdToDate) {
			const toDate = new Date(filters.createdToDate);
			// Add 1 day (24 hours) to the date
			toDate.setDate(toDate.getDate() + 1);
			// Set time to 18:30:00.000 (6:30 PM)
			// Use this modified 'toDate' as the upper limit in the filter
			baseMatch.createdAt.$lte = toDate;
		}
	}

	if (filters.modifiedFromDate || filters.modifiedToDate) {
		baseMatch.updatedAt = {};
		if (filters.modifiedFromDate) baseMatch.updatedAt.$gte = new Date(filters.modifiedFromDate);
		if (filters.modifiedToDate) {
			const toDate = new Date(filters.modifiedToDate);
			toDate.setDate(toDate.getDate() + 1);

			baseMatch.updatedAt.$lte = toDate;
		}
	}

	if (filters.nextActionFromDate || filters.nextActionToDate) {
		baseMatch.followupDate = {};
		if (filters.nextActionFromDate) baseMatch.followupDate.$gte = new Date(filters.nextActionFromDate);
		if (filters.nextActionToDate) {
			const toDate = new Date(filters.nextActionToDate);
			toDate.setDate(toDate.getDate() + 1);

			baseMatch.followupDate.$lte = toDate;
		}
	}


	if (filters.leadStatus && filters.leadStatus !== 'undefined' && filters.leadStatus !== '6894825c9fc1425f4d5e2fc5') {
		// Only set _leadStatus if it's a valid ObjectId string
		if (mongoose.Types.ObjectId.isValid(filters.leadStatus)) {
			baseMatch._leadStatus = new mongoose.Types.ObjectId(filters.leadStatus);
		} else {
			console.log('Invalid leadStatus:', filters.leadStatus);
		}
	}
	baseMatch = applyAiLeadStatusMatch(baseMatch, filters.aiLeadStatus);
	if (filters.subStatuses && filters.subStatuses !== 'undefined') {

		baseMatch._leadSubStatus = new mongoose.Types.ObjectId(filters.subStatuses);

	}

	pipeline.push({ $match: baseMatch });

	// Essential lookups only - get minimal required data
	pipeline.push(
		// Course lookup with college filter
		{
			$lookup: {
				from: 'courses',
				localField: '_course',
				foreignField: '_id',
				as: '_course',
				pipeline: [
					{ $match: { college: college._id } },
					{
						$project: {
							courseFeeType: 1,
							college: 1,
							project: 1,
							vertical: 1,
							docsRequired: 1 // Only for doc counts
						}
					}
				]
			}
		},
		{ $unwind: '$_course' },

		// Candidate lookup - only essential fields
		{
			$lookup: {
				from: 'candidateprofiles',
				localField: '_candidate',
				foreignField: '_id',
				as: '_candidate',
				pipeline: [
					{
						$project: {
							_id: 1,
							name: 1,
							email: 1,
							mobile: 1
						}
					}
				]
			}
		},
		{ $unwind: { path: '$_candidate', preserveNullAndEmptyArrays: true } },

		// Status lookup - only title and milestone
		{
			$lookup: {
				from: 'status',
				localField: '_leadStatus',
				foreignField: '_id',
				as: '_leadStatus',
				pipeline: [
					{
						$project: {
							title: 1,
							milestone: 1,
							substatuses: 1
						}
					}
				]
			}
		},
		{ $unwind: { path: '$_leadStatus', preserveNullAndEmptyArrays: true } }
	);

	// Apply additional filters
	const additionalFilters = {};

	if (filters.courseType) {
		additionalFilters['_course.courseFeeType'] = { $regex: new RegExp(filters.courseType, 'i') };
	}
	if (filters.projectsArray.length > 0) {
		additionalFilters['_course.project'] = { $in: filters.projectsArray.map(id => new mongoose.Types.ObjectId(id)) };
	}
	if (filters.verticalsArray.length > 0) {
		additionalFilters['_course.vertical'] = { $in: filters.verticalsArray.map(id => new mongoose.Types.ObjectId(id)) };
	}
	if (filters.courseArray.length > 0) {
		additionalFilters['_course._id'] = { $in: filters.courseArray.map(id => new mongoose.Types.ObjectId(id)) };
	}
	if (filters.centerArray && filters.centerArray.length > 0) {
		additionalFilters['_center._id'] = { $in: filters.centerArray.map(id => new mongoose.Types.ObjectId(id)) };
	}
	if (filters.batchArray && filters.batchArray.length > 0) {
		additionalFilters['batch'] = { $in: filters.batchArray.map(id => new mongoose.Types.ObjectId(id)) };
	}

	// Name search — phone queries match mobile/whatsapp only, not name/email regex
	if (filters.name && filters.name.trim()) {
		const searchOr = buildB2cCandidateSearchOr(filters.name.trim(), '_candidate.');
		if (searchOr?.length) additionalFilters.$or = searchOr;
	}

	if (Object.keys(additionalFilters).length > 0) {
		pipeline.push({ $match: additionalFilters });
	}

	// Add lookup for unread message count and last message time
	// Match phone numbers in different formats: +91XXXXXXXXXX, 91XXXXXXXXXX, XXXXXXXXXX
	pipeline.push({
		$lookup: {
			from: 'whatsappmessages',
			let: {
				candidateMobile: { $ifNull: ['$_candidate.mobile', ''] },
				candidateMobileStr: { $toString: { $ifNull: ['$_candidate.mobile', ''] } },
				collegeId: college._id
			},
			pipeline: [
				{
					$match: {
						$expr: {
							$and: [
								{ $eq: ['$direction', 'incoming'] },
								{ $eq: ['$collegeId', '$$collegeId'] },
								{
									$or: [
										{ $eq: ['$from', '$$candidateMobileStr'] },
										{ $eq: ['$from', { $concat: ['+91', '$$candidateMobileStr'] }] },
										{ $eq: ['$from', { $concat: ['91', '$$candidateMobileStr'] }] },
										{ $eq: ['$from', { $concat: ['+', '$$candidateMobileStr'] }] },
										{ $eq: [{ $toString: '$from' }, '$$candidateMobileStr'] },
										{ $eq: [{ $toString: '$from' }, { $concat: ['+91', '$$candidateMobileStr'] }] },
										{ $eq: [{ $toString: '$from' }, { $concat: ['91', '$$candidateMobileStr'] }] }
									]
								},
								{ $or: [{ $eq: ['$readAt', null] }, { $eq: [{ $type: '$readAt' }, 'missing'] }] }
							]
						}
					}
				},
				{
					$group: {
						_id: null,
						unreadCount: { $sum: 1 },
						lastMessageTime: { $max: '$sentAt' }
					}
				}
			],
			as: 'whatsappStats'
		}
	});

	// Add lookup for last message time (including read messages for sorting)
	pipeline.push({
		$lookup: {
			from: 'whatsappmessages',
			let: {
				candidateMobileStr: { $toString: { $ifNull: ['$_candidate.mobile', ''] } },
				collegeId: college._id
			},
			pipeline: [
				{
					$match: {
						$expr: {
							$and: [
								{ $eq: ['$direction', 'incoming'] },
								{ $eq: ['$collegeId', '$$collegeId'] },
								{
									$or: [
										{ $eq: ['$from', '$$candidateMobileStr'] },
										{ $eq: ['$from', { $concat: ['+91', '$$candidateMobileStr'] }] },
										{ $eq: ['$from', { $concat: ['91', '$$candidateMobileStr'] }] },
										{ $eq: ['$from', { $concat: ['+', '$$candidateMobileStr'] }] },
										{ $eq: [{ $toString: '$from' }, '$$candidateMobileStr'] },
										{ $eq: [{ $toString: '$from' }, { $concat: ['+91', '$$candidateMobileStr'] }] },
										{ $eq: [{ $toString: '$from' }, { $concat: ['91', '$$candidateMobileStr'] }] }
									]
								}
							]
						}
					}
				},
				{
					$sort: { sentAt: -1 }
				},
				{
					$limit: 1
				},
				{
					$project: {
						sentAt: 1
					}
				}
			],
			as: 'lastMessage'
		}
	});

	// Add fields for unread count and last message time
	pipeline.push({
		$addFields: {
			unreadMessageCount: {
				$ifNull: [{ $arrayElemAt: ['$whatsappStats.unreadCount', 0] }, 0]
			},
			lastMessageTime: {
				$ifNull: [
					{ $arrayElemAt: ['$lastMessage.sentAt', 0] },
					{ $arrayElemAt: ['$whatsappStats.lastMessageTime', 0] }
				]
			}
		}
	});

	// Project only essential fields
	pipeline.push({
		$project: {
			_id: 1,
			_candidate: 1,
			_leadStatus: 1,
			_leadSubStatus: 1,
			'_course.docsRequired': 1,
			uploadedDocs: 1,
			createdAt: 1,
			updatedAt: 1,
			unreadMessageCount: 1,
			lastMessageTime: 1
		}
	});

	// Sort by last message time (most recent first), then by updatedAt
	pipeline.push({
		$sort: {
			lastMessageTime: -1,
			updatedAt: -1
		}
	});

	// Pagination
	pipeline.push(
		{ $skip: pagination.skip },
		{ $limit: pagination.limit }
	);

	return pipeline;
}

function calculateSimpleDocCounts(requiredDocs, uploadedDocs) {
	if (!requiredDocs.length) {
		return {
			totalRequired: 0,
			uploaded: 0,
			verified: 0,
			pending: 0,
			rejected: 0,
			notUploaded: 0,
			uploadPercentage: 0
		};
	}

	const uploadedDocsMap = new Map();
	uploadedDocs.forEach(doc => {
		if (doc.docsId) {
			uploadedDocsMap.set(doc.docsId.toString(), doc.status);
		}
	});

	let verified = 0;
	let rejected = 0;
	let pending = 0;
	let notUploaded = 0;

	requiredDocs.forEach(reqDoc => {
		const uploadStatus = uploadedDocsMap.get(reqDoc._id.toString());

		switch (uploadStatus) {
			case "Verified":
				verified++;
				break;
			case "Rejected":
				rejected++;
				break;
			case "Pending":
				pending++;
				break;
			default:
				notUploaded++;
				break;
		}
	});

	const totalRequired = requiredDocs.length;
	const uploaded = totalRequired - notUploaded;
	const uploadPercentage = totalRequired > 0 ? Math.round((uploaded / totalRequired) * 100) : 0;

	return {
		totalRequired,
		uploaded,
		verified,
		pending,
		rejected,
		notUploaded,
		uploadPercentage
	};
}

router.route("/downloadleads").get(isCollege, async (req, res) => {
	try {
		const user = req.user;
		const college = await College.findOne({
			'_concernPerson._id': user._id
		});


		// Extract filter parameters
		const {
			name, courseType, status, leadStatus, aiLeadStatus,
			createdFromDate, createdToDate, modifiedFromDate, modifiedToDate,
			nextActionFromDate, nextActionToDate,
			projects, verticals, course, center, counselor, owner, subStatuses, leadSource, includeKyc
		} = req.query;

		// Parse multi-select filters
		let projectsArray = [];
		let verticalsArray = [];
		let courseArray = [];
		let centerArray = [];
		let counselorArray = [];

		try {
			if (projects) projectsArray = JSON.parse(projects);
			if (verticals) verticalsArray = JSON.parse(verticals);
			if (course) courseArray = JSON.parse(course);
			if (center) centerArray = JSON.parse(center);
			if (counselor) counselorArray = JSON.parse(counselor);
		} catch (parseError) {
			console.error('Error parsing filter arrays:', parseError);
		}
		const ownerArray = parseB2cFilterIdArray(owner);
		const leadSourceArray = parseB2cFilterIdArray(leadSource);
		const leadSourceFilter = await resolveB2cLeadSourceFilter(leadSourceArray);
		const hasPersonFilter = ownerArray.length > 0 || counselorArray.length > 0;

		let userSelectedWideningFilter;
		({ verticalsArray, projectsArray, userSelectedWideningFilter } = applyB2cAccessKeepingUserWidening(user, {
			projectsArray, verticalsArray, courseArray, centerArray, name
		}));

		let teamMembers = hasPersonFilter
			? []
			: await resolveB2cOwnershipTeamMembers(user, counselorArray, {
				userSelectedWideningFilter,
				searchAllLeads: isB2cQuickSearch(name),
			});

		let teamMemberIds = [];
		if (teamMembers?.length > 0) {
			teamMemberIds = teamMembers.map(member =>
				typeof member === 'string' ? new mongoose.Types.ObjectId(member) : member
			);
		}


		// Build optimized pipeline with only essential fields
		const pipeline = downloadPipeline({
			teamMemberIds,
			college,
			filters: {
				name, courseType, status, leadStatus, aiLeadStatus,
				createdFromDate, createdToDate,
				modifiedFromDate, modifiedToDate,
				nextActionFromDate, nextActionToDate,
				projectsArray, verticalsArray, courseArray, centerArray, subStatuses,
				ownerIds: ownerArray,
				counselorIds: ownerArray.length > 0 ? [] : counselorArray,
				leadSourceFilter,
				includeKyc,
			}
		});


		// Execute queries in parallel
		const results = await AppliedCourses.aggregate(pipeline)

		// console.log("results", results.length)

		// ✅ CSV fields define karo
		const fields = [
			{ label: "Candidate Name", value: "_candidate.name" },
			{ label: "Email", value: "_candidate.email" },
			{ label: "Mobile", value: "_candidate.mobile" },
			{ label: "Course", value: "_course.name" },
			{ label: "Center", value: "_center.name" },

			{ label: "Status", value: "_leadStatus.title" },
			{ label: "AI Status", value: "_aiLeadStatus.title" },
			{ label: "Sub Status", value: "leadSubStatusTitle" },
			{ label: "Counsellor", value: "counsellor.name" },
			{ label: "Registered By", value: "registeredByName" },
			{ label: "Created At", value: "createdAt" },
			{ label: "Updated At", value: "updatedAt" }
		];

		const opts = { fields };
		const parser = new Parser(opts);

		// ✅ CSV banayo
		const csv = parser.parse(results);

		// ✅ Response headers set karo
		res.setHeader("Content-Type", "text/csv");
		res.setHeader("Content-Disposition", "attachment; filename=leads.csv");

		res.status(200).end(csv);




	} catch (err) {
		console.error('API Error:', err);
		res.status(500).json({
			success: false,
			message: "Server Error"
		});
	}
});

function downloadPipeline({ teamMemberIds, college, filters }) {
	const pipeline = [];
	filters.leadStatus = String(filters.leadStatus);
	let baseMatch = buildB2cListStageMatch(filters.leadStatus, { includeKyc: filters.includeKyc });





	applyB2cLeadOwnershipMatch(baseMatch, {
		teamMemberIds,
		registeredByMe: filters.registeredByMe,
		ownerIds: filters.ownerIds,
		counselorIds: filters.counselorIds,
	});
	applyB2cLeadSourceMatch(baseMatch, filters.leadSourceFilter);


	// Add date filters
	if (filters.createdFromDate || filters.createdToDate) {
		baseMatch.createdAt = {};
		if (filters.createdFromDate) baseMatch.createdAt.$gte = new Date(filters.createdFromDate);
		if (filters.createdToDate) {
			const toDate = new Date(filters.createdToDate);
			// Add 1 day (24 hours) to the date
			toDate.setDate(toDate.getDate() + 1);
			// Set time to 18:30:00.000 (6:30 PM)
			// Use this modified 'toDate' as the upper limit in the filter
			baseMatch.createdAt.$lte = toDate;
		}
	}

	if (filters.modifiedFromDate || filters.modifiedToDate) {
		baseMatch.updatedAt = {};
		if (filters.modifiedFromDate) baseMatch.updatedAt.$gte = new Date(filters.modifiedFromDate);
		if (filters.modifiedToDate) {
			const toDate = new Date(filters.modifiedToDate);
			toDate.setDate(toDate.getDate() + 1);

			baseMatch.updatedAt.$lte = toDate;
		}
	}

	if (filters.nextActionFromDate || filters.nextActionToDate) {
		baseMatch.followupDate = {};
		if (filters.nextActionFromDate) baseMatch.followupDate.$gte = new Date(filters.nextActionFromDate);
		if (filters.nextActionToDate) {
			const toDate = new Date(filters.nextActionToDate);
			toDate.setDate(toDate.getDate() + 1);

			baseMatch.followupDate.$lte = toDate;
		}
	}


	if (filters.leadStatus && filters.leadStatus !== 'undefined' && filters.leadStatus !== '6894825c9fc1425f4d5e2fc5') {
		// Only set _leadStatus if it's a valid ObjectId string
		if (mongoose.Types.ObjectId.isValid(filters.leadStatus)) {
			baseMatch._leadStatus = new mongoose.Types.ObjectId(filters.leadStatus);
		} else {
			console.log('Invalid leadStatus:', filters.leadStatus);
		}
	}
	baseMatch = applyAiLeadStatusMatch(baseMatch, filters.aiLeadStatus);
	if (filters.subStatuses && filters.subStatuses !== 'undefined') {

		baseMatch._leadSubStatus = new mongoose.Types.ObjectId(filters.subStatuses);

	}

	pipeline.push({ $match: baseMatch });

	// Essential lookups only - get minimal required data
	pipeline.push(
		{
			$lookup: {
				from: 'centers',
				localField: '_center',
				foreignField: '_id',
				as: '_center',
				pipeline: [
					{ $match: { college: college._id } },
					{
						$project: {
							name: 1
						}
					}
				]
			}
		},
		{ $unwind: { path: '$_center', preserveNullAndEmptyArrays: true } },

		//counselor lookup
		{
			$lookup: {
				from: 'users',
				localField: 'counsellor',
				foreignField: '_id',
				as: 'counsellor',
				pipeline: [
					{
						$project: {
							name: 1
						}
					}
				]
			}
		},
		{ $unwind: '$counsellor' },

		//registeredBy lookup
		// Lookup from users
		{
			$lookup: {
				from: 'users',
				localField: 'registeredBy',
				foreignField: '_id',
				as: 'registeredUser',
				pipeline: [
					{ $project: { name: 1 } }
				]
			}
		},
		// Lookup from sources
		{
			$lookup: {
				from: 'sources',
				localField: 'registeredBy',
				foreignField: '_id',
				as: 'registeredSource',
				pipeline: [
					{ $project: { name: 1 } }
				]
			}
		},
		// Add a common field "registeredByName"
		{
			$addFields: {
				registeredByName: {
					$cond: {
						if: { $gt: [{ $size: "$registeredUser" }, 0] },
						then: { $arrayElemAt: ["$registeredUser.name", 0] },
						else: { $arrayElemAt: ["$registeredSource.name", 0] }
					}
				}
			}
		},
		// Optionally remove extra arrays
		{
			$project: {
				registeredUser: 0,
				registeredSource: 0
			}
		},


		// Course lookup with college filter
		{
			$lookup: {
				from: 'courses',
				localField: '_course',
				foreignField: '_id',
				as: '_course',
				pipeline: [
					{ $match: { college: college._id } },
					{
						$project: {
							name: 1
						}
					}
				]
			}
		},
		{ $unwind: '$_course' },

		// Candidate lookup - only essential fields
		{
			$lookup: {
				from: 'candidateprofiles',
				localField: '_candidate',
				foreignField: '_id',
				as: '_candidate',
				pipeline: [
					{
						$project: {
							_id: 1,
							name: 1,
							email: 1,
							mobile: 1
						}
					}
				]
			}
		},
		{ $unwind: { path: '$_candidate', preserveNullAndEmptyArrays: true } },

		// Status lookup - only title and milestone
		{
			$lookup: {
				from: 'status',
				localField: '_leadStatus',
				foreignField: '_id',
				as: '_leadStatus',
				pipeline: [
					{
						$project: {
							title: 1,
							substatuses: 1
						}
					}
				]
			}
		},
		{ $unwind: { path: '$_leadStatus', preserveNullAndEmptyArrays: true } },
		{
			$lookup: {
				from: 'status',
				localField: '_aiLeadStatus',
				foreignField: '_id',
				as: '_aiLeadStatus',
				pipeline: [
					{
						$project: {
							title: 1
						}
					}
				]
			}
		},
		{ $unwind: { path: '$_aiLeadStatus', preserveNullAndEmptyArrays: true } }
	);

	// Apply additional filters
	const additionalFilters = {};

	if (filters.courseType) {
		additionalFilters['_course.courseFeeType'] = { $regex: new RegExp(filters.courseType, 'i') };
	}
	if (filters.projectsArray.length > 0) {
		additionalFilters['_course.project'] = { $in: filters.projectsArray.map(id => new mongoose.Types.ObjectId(id)) };
	}
	if (filters.verticalsArray.length > 0) {
		additionalFilters['_course.vertical'] = { $in: filters.verticalsArray.map(id => new mongoose.Types.ObjectId(id)) };
	}
	if (filters.courseArray.length > 0) {
		additionalFilters['_course._id'] = { $in: filters.courseArray.map(id => new mongoose.Types.ObjectId(id)) };
	}
	if (filters.centerArray && filters.centerArray.length > 0) {
		additionalFilters['_center._id'] = { $in: filters.centerArray.map(id => new mongoose.Types.ObjectId(id)) };
	}

	// Name search — phone queries match mobile/whatsapp only, not name/email regex
	if (filters.name && filters.name.trim()) {
		const searchOr = buildB2cCandidateSearchOr(filters.name.trim(), '_candidate.');
		if (searchOr?.length) additionalFilters.$or = searchOr;
	}

	if (Object.keys(additionalFilters).length > 0) {
		pipeline.push({ $match: additionalFilters });
	}

	pipeline.push({
		$addFields: {
			leadSubStatusTitle: {
				$let: {
					vars: {
						matched: {
							$first: {
								$filter: {
									input: "$_leadStatus.substatuses",
									cond: { $eq: ["$$this._id", "$_leadSubStatus"] }
								}
							}
						}
					},
					in: "$$matched.title"
				}
			}
		}
	});


	pipeline.push({
		$addFields: {
			leadSubStatusTitle: {
				$let: {
					vars: {
						matched: {
							$first: {
								$filter: {
									input: "$_leadStatus.substatuses",
									cond: { $eq: ["$$this._id", "$_leadSubStatus"] }
								}
							}
						}
					},
					in: "$$matched.title"
				}
			}
		}
	});


	// Project only essential fields
	pipeline.push({
		$project: {
			_id: 1,
			_candidate: 1,
			createdAt: 1,
			updatedAt: 1,
			_course: 1,
			_leadStatus: 1,
			_aiLeadStatus: 1,
			_center: 1,
			registeredBy: 1,
			counsellor: 1,
			leadSubStatusTitle: 1,
			registeredByName: 1,
		}
	});

	return pipeline;
}





router.route('/registrationCrmFilterCounts').get(isCollege, async (req, res) => {
	try {

		const user = req.user;
		const collegeId = user.college._id;
		const {
			name, courseType, status, leadStatus, aiLeadStatus,
			createdFromDate, createdToDate, modifiedFromDate, modifiedToDate,
			nextActionFromDate, nextActionToDate,
			projects, verticals, course, center, counselor, owner,
			subStatuses, leadSource, includeKyc
		} = req.query;


		// Parse multi-select filters
		let projectsArray = [];
		let verticalsArray = [];
		let courseArray = [];
		let centerArray = [];
		let counselorArray = [];

		try {
			if (projects) projectsArray = JSON.parse(projects);
			if (verticals) verticalsArray = JSON.parse(verticals);
			if (course) courseArray = JSON.parse(course);
			if (center) centerArray = JSON.parse(center);
			if (counselor) counselorArray = JSON.parse(counselor);
		} catch (parseError) {
			console.error('Error parsing filter arrays:', parseError);
		}
		const ownerArray = parseB2cFilterIdArray(owner);
		const leadSourceArray = parseB2cFilterIdArray(leadSource);
		const leadSourceFilter = await resolveB2cLeadSourceFilter(leadSourceArray);
		const hasPersonFilter = ownerArray.length > 0 || counselorArray.length > 0;

		let userSelectedWideningFilter;
		({ verticalsArray, projectsArray, userSelectedWideningFilter } = applyB2cAccessKeepingUserWidening(user, {
			projectsArray, verticalsArray, courseArray, centerArray, name
		}));

		const teamMembers = hasPersonFilter
			? []
			: await resolveB2cOwnershipTeamMembers(user, counselorArray, {
				userSelectedWideningFilter,
				searchAllLeads: isB2cQuickSearch(name),
			});

		const appliedFilters = {
			name, courseType, status, leadStatus,
			createdFromDate, createdToDate,
			modifiedFromDate, modifiedToDate,
			nextActionFromDate, nextActionToDate,
			projectsArray, verticalsArray, courseArray, centerArray,
			subStatuses
		};

		let teamMemberIds = [];
		if (teamMembers?.length > 0) {
			teamMemberIds = teamMembers.map(member =>
				typeof member === 'string' ? new mongoose.Types.ObjectId(member) : member
			);
		}

		if (appliedFilters.nextActionFromDate || appliedFilters.nextActionToDate) {
			await syncAppliedCourseFollowupDates();
		}

		const [collegeCourseIds, candidateIds] = await Promise.all([
			resolveB2cCollegeCourseIds(collegeId, appliedFilters),
			appliedFilters.name ? resolveB2cCandidateSearchIds(appliedFilters.name) : Promise.resolve(null),
		]);

		if ((!collegeCourseIds.length && !(appliedFilters.verticalsArray || []).length) || (Array.isArray(candidateIds) && candidateIds.length === 0)) {
			return res.status(200).json({
				success: true,
				crmFilterCount: { all: 0 },
				aiCrmFilterCount: { all: 0 },
				approvalCounts: { total: 0, approved: 0, pending: 0, rejected: 0 },
			});
		}

		const allStatuses = await Status.find({}).select('_id title milestone').lean();
		const includeMovedToKyc = isIncludeMovedToKyc(includeKyc);

		const baseMatch = includeMovedToKyc
			? {
				kycStage: { $in: [true] },
				_course: { $in: collegeCourseIds },
			}
			: {
				kycStage: { $ne: true },
				kyc: { $ne: true },
				admissionDone: { $ne: true },
				_course: { $in: collegeCourseIds },
			};
		const kycMatch = {
			kycStage: { $in: [true] },
			_course: { $in: collegeCourseIds },
		};
		const wonKeptInKycMatch = {
			_leadStatus: new mongoose.Types.ObjectId(WON_LEAD_STATUS_ID),
			kycStage: true,
			// kyc: { $ne: true },
			// admissionDone: { $ne: true },
			_course: { $in: collegeCourseIds },
		};
		if (Array.isArray(candidateIds)) {
			baseMatch._candidate = { $in: candidateIds };
			kycMatch._candidate = { $in: candidateIds };
			wonKeptInKycMatch._candidate = { $in: candidateIds };
		}

		let basePipeline = [{ $match: baseMatch }];
		let movedInKYCPipeline = [{ $match: kycMatch }];
		let wonKeptInKycPipeline = [{ $match: wonKeptInKycMatch }];

		// if (appliedFilters.leadStatus === '6894825c9fc1425f4d5e2fc5') {
		// 	basePipeline[0].$match.kycStage = { $in: [true] };
		// }

		applyB2cLeadOwnershipToMatch(basePipeline[0].$match, {
			teamMemberIds,
			ownerIds: ownerArray,
			counselorIds: ownerArray.length > 0 ? [] : counselorArray,
		});
		applyB2cLeadSourceMatch(basePipeline[0].$match, leadSourceFilter);
		applyB2cLeadOwnershipToMatch(movedInKYCPipeline[0].$match, {
			teamMemberIds,
			ownerIds: ownerArray,
			counselorIds: ownerArray.length > 0 ? [] : counselorArray,
		});
		applyB2cLeadSourceMatch(movedInKYCPipeline[0].$match, leadSourceFilter);
		applyB2cLeadOwnershipToMatch(wonKeptInKycPipeline[0].$match, {
			teamMemberIds,
			ownerIds: ownerArray,
			counselorIds: ownerArray.length > 0 ? [] : counselorArray,
		});
		applyB2cLeadSourceMatch(wonKeptInKycPipeline[0].$match, leadSourceFilter);

		// Add date filters to base pipeline
		const dateFilters = {};

		if (appliedFilters.createdFromDate || appliedFilters.createdToDate) {
			dateFilters.createdAt = {};
			if (appliedFilters.createdFromDate) {
				dateFilters.createdAt.$gte = new Date(appliedFilters.createdFromDate);
			}
			if (appliedFilters.createdToDate) {
				const toDate = new Date(appliedFilters.createdToDate);
				toDate.setDate(toDate.getDate() + 1);
				// Set time to 18:30:00.000 (6:30 PM)
				// Use this modified 'toDate' as the upper limit in the filter
				dateFilters.createdAt.$lte = toDate;
			}
		}

		if (appliedFilters.modifiedFromDate || appliedFilters.modifiedToDate) {
			dateFilters.updatedAt = {};
			if (appliedFilters.modifiedFromDate) {
				dateFilters.updatedAt.$gte = new Date(appliedFilters.modifiedFromDate);
			}
			if (appliedFilters.modifiedToDate) {
				const toDate = new Date(appliedFilters.modifiedToDate);
				toDate.setDate(toDate.getDate() + 1);

				dateFilters.updatedAt.$lte = toDate;
			}
		}

		if (appliedFilters.nextActionFromDate || appliedFilters.nextActionToDate) {
			dateFilters.followupDate = {};
			if (appliedFilters.nextActionFromDate) {
				dateFilters.followupDate.$gte = new Date(appliedFilters.nextActionFromDate);
			}
			if (appliedFilters.nextActionToDate) {
				const toDate = new Date(appliedFilters.nextActionToDate);
				toDate.setDate(toDate.getDate() + 1);
				dateFilters.followupDate.$lte = toDate;
			}
		}

		if (appliedFilters.subStatuses && appliedFilters.subStatuses !== 'undefined') {
			basePipeline[0].$match._leadSubStatus = new mongoose.Types.ObjectId(appliedFilters.subStatuses);
			movedInKYCPipeline[0].$match._leadSubStatus = new mongoose.Types.ObjectId(appliedFilters.subStatuses);
			wonKeptInKycPipeline[0].$match._leadSubStatus = new mongoose.Types.ObjectId(appliedFilters.subStatuses);
		}

		if (Object.keys(dateFilters).length > 0) {
			basePipeline[0].$match = { ...basePipeline[0].$match, ...dateFilters };
			movedInKYCPipeline[0].$match = { ...movedInKYCPipeline[0].$match, ...dateFilters };
			wonKeptInKycPipeline[0].$match = { ...wonKeptInKycPipeline[0].$match, ...dateFilters };
		}

		if (appliedFilters.centerArray?.length > 0) {
			const centerIds = appliedFilters.centerArray.map(id => new mongoose.Types.ObjectId(id));
			basePipeline[0].$match._center = { $in: centerIds };
			movedInKYCPipeline[0].$match._center = { $in: centerIds };
			wonKeptInKycPipeline[0].$match._center = { $in: centerIds };
		}

		basePipeline[0].$match = attachShiftedDepartmentMatch(
			basePipeline[0].$match,
			appliedFilters.verticalsArray
		);

		basePipeline[0].$match = applyAiLeadStatusMatch(basePipeline[0].$match, aiLeadStatus);
		movedInKYCPipeline[0].$match = applyAiLeadStatusMatch(movedInKYCPipeline[0].$match, aiLeadStatus);
		wonKeptInKycPipeline[0].$match = applyAiLeadStatusMatch(wonKeptInKycPipeline[0].$match, aiLeadStatus);







		const [facetResult, movedInKYCCount, wonKeptInKycCount] = await Promise.all([
			AppliedCourses.aggregate([
				...basePipeline,
				{
					$facet: {
						allCount: [{ $count: 'total' }],
						statusCounts: [{
							$group: {
								_id: '$_leadStatus',
								count: { $sum: 1 }
							}
						}],
						approvalStatusCounts: [
							{
								$addFields: {
									effectiveApprovalStatus: {
										$switch: {
											branches: [
												{ case: { $eq: ['$approval.status', 'APPROVED'] }, then: 'approved' },
												{ case: { $eq: ['$approval.status', 'REJECTED'] }, then: 'rejected' },
											],
											default: 'pending',
										},
									},
								},
							},
							{
								$group: {
									_id: '$effectiveApprovalStatus',
									count: { $sum: 1 },
								},
							},
						],
						aiStatusCounts: [{
							$group: {
								_id: { $ifNull: ['$_aiLeadStatus', new mongoose.Types.ObjectId(UNTOUCH_LEAD_STATUS_ID)] },
								count: { $sum: 1 }
							}
						}],
					}
				}
			]),
			AppliedCourses.aggregate([...movedInKYCPipeline, { $count: 'total' }]),
			AppliedCourses.aggregate([...wonKeptInKycPipeline, { $count: 'total' }]),
		]);
		const faceted = facetResult[0] || {};
		const allCount = faceted.allCount || [];
		const statusCounts = faceted.statusCounts || [];
		const approvalStatusCounts = faceted.approvalStatusCounts || [];
		const aiStatusCounts = faceted.aiStatusCounts || [];

		// Process results
		const counts = { all: allCount[0]?.total || 0 };


		allStatuses.forEach(status => {
			if (status._id.toString() === '6894825c9fc1425f4d5e2fc5') {
				counts[status._id.toString()] = {
					_id: status._id,
					name: status.title,
					milestone: status.milestone,
					count: movedInKYCCount[0]?.total || 0
				};
			} else {
				counts[status._id.toString()] = {
					_id: status._id,
					name: status.title,
					milestone: status.milestone,
					count: 0
				};
			}
		});

		statusCounts.forEach(({ _id, count }) => {
			if (_id) {
				const statusKey = _id.toString();
				if (counts[statusKey]) {
					counts[statusKey].count = count;
				}
			} else {
				counts['null'] = {
					_id: null,
					name: 'No Status',
					milestone: null,
					count
				};
			}
		});

		if (counts[WON_LEAD_STATUS_ID] && !includeMovedToKyc) {
			counts[WON_LEAD_STATUS_ID].count += wonKeptInKycCount[0]?.total || 0;
		}

		const aiCounts = { all: allCount[0]?.total || 0 };
		allStatuses.forEach((status) => {
			aiCounts[status._id.toString()] = {
				_id: status._id,
				name: status.title,
				milestone: status.milestone,
				count: 0,
			};
		});
		aiStatusCounts.forEach(({ _id, count }) => {
			if (_id) {
				const statusKey = _id.toString();
				if (aiCounts[statusKey]) {
					aiCounts[statusKey].count = count;
				}
			}
		});

		const approvalCounts = {
			total: allCount[0]?.total || 0,
			approved: 0,
			pending: 0,
			rejected: 0,
		};
		approvalStatusCounts.forEach(({ _id, count }) => {
			if (_id === 'approved') approvalCounts.approved += count;
			else if (_id === 'rejected') approvalCounts.rejected += count;
			else approvalCounts.pending += count;
		});

		// console.log('[registrationCrmFilterCounts]', JSON.stringify({
		// 	url: req.originalUrl,
		// 	query: req.query,
		// 	all: counts.all,
		// 	won: counts[WON_LEAD_STATUS_ID] || null,
		// 	movedInKyc: counts[MOVED_IN_KYC_STATUS_ID] || null,
		// 	wonKeptInKyc: wonKeptInKycCount[0]?.total || 0,
		// }, null, 2));

		res.status(200).json({ success: true, crmFilterCount: counts, aiCrmFilterCount: aiCounts, approvalCounts });

	} catch (error) {
		console.error('Error calculating filter counts:', error);
		return res.status(500).json({
			success: false,
			message: error.message || 'Failed to calculate filter counts',
			crmFilterCount: { all: 0 },
			aiCrmFilterCount: { all: 0 },
			approvalCounts: { total: 0, approved: 0, pending: 0, rejected: 0 },
		});
	}
})

router.route('/dashboard').get(isCollege, async (req, res) => {
	let college = await College.findOne({ _concernPerson: { $elemMatch: { _id: req.user._id } }, status: true })

	let totalShortlisted
	let monthShortlisted
	let weekShortlisted
	let dayShortlisted
	let totalHired
	let monthHired
	let weekHired
	let dayHired
	let totalAppliedJobs
	let monthAppliedJobs
	let weekAppliedJobs
	let dayAppliedJobs
	let totalCandidates
	let monthCandidates
	let weekCandidates
	let dayCandidates
	if (college.place) {
		// Candidates

		// signups
		totalCandidates = await Candidate.find({ status: true, qualifications: { $elemMatch: { collegePlace: college.place } } }).countDocuments()
		monthCandidates = await Candidate.find({
			status: true, qualifications: { $elemMatch: { collegePlace: college.place } },
			createdAt: {
				$gte: moment().utcOffset('+05:30').startOf('month').toDate(),
				$lte: moment().utcOffset('+05:30').endOf('month').toDate()
			}
		}
		).countDocuments()
		weekCandidates = await Candidate.find({
			status: true, qualifications: { $elemMatch: { collegePlace: college.place } },
			createdAt: {
				$gte: moment().utcOffset('+05:30').startOf('week').toDate(),
				$lte: moment().utcOffset('+05:30').endOf('week').toDate()
			}
		}
		).countDocuments()
		dayCandidates = await Candidate.find({
			status: true, qualifications: { $elemMatch: { collegePlace: college.place } },
			createdAt: {
				$gte: moment().utcOffset('+05:30').startOf('day').toDate(),
				$lte: moment().utcOffset('+05:30').endOf('day').toDate()
			}
		}
		).countDocuments()



		// Shortlisted
		totalShortlisted = await HiringStatus.aggregate([
			{ $match: { status: { '$ne': 'rejected' }, isDeleted: false } },
			{
				$lookup: {
					from: 'companies',
					localField: 'company',
					foreignField: '_id',
					as: 'company'
				}
			},
			{ $match: { 'company.0.status': true, 'company.0.isDeleted': false } },
			{
				$lookup: {
					from: 'candidates',
					localField: 'candidate',
					foreignField: '_id',
					as: 'candidate'
				}
			},

			{
				$unwind: {
					path: '$candidate.0.qualifications',
					preserveNullAndEmptyArrays: true
				}
			},
			{
				$match: {
					'candidate.0.qualifications.collegePlace': college.place
				}
			}
		])
		monthShortlisted = await HiringStatus.aggregate([
			{
				$match: {
					status: { '$ne': 'rejected' }, createdAt: {
						$gte: moment().utcOffset('+05:30').startOf('month').toDate(),
						$lte: moment().utcOffset('+05:30').endOf('month').toDate()
					}, isDeleted: false
				}
			},
			{
				$lookup: {
					from: 'companies',
					localField: 'company',
					foreignField: '_id',
					as: 'company'
				}
			},
			{ $match: { 'company.0.status': true, 'company.0.isDeleted': false } },
			{
				$lookup: {
					from: 'candidates',
					localField: 'candidate',
					foreignField: '_id',
					as: 'candidate'
				}
			},

			{
				$unwind: {
					path: '$candidate.0.qualifications',
					preserveNullAndEmptyArrays: true
				}
			},
			{
				$match: {
					'candidate.0.qualifications.collegePlace': college.place
				}
			}

		])
		weekShortlisted = await HiringStatus.aggregate([
			{
				$match: {
					status: { '$ne': 'rejected' }, createdAt: {
						$gte: moment().utcOffset('+05:30').startOf('week').toDate(),
						$lte: moment().utcOffset('+05:30').endOf('week').toDate()
					}, isDeleted: false
				}
			},
			{
				$lookup: {
					from: 'companies',
					localField: 'company',
					foreignField: '_id',
					as: 'company'
				}
			},
			{ $match: { 'company.0.status': true, 'company.0.isDeleted': false } },
			{
				$lookup: {
					from: 'candidates',
					localField: 'candidate',
					foreignField: '_id',
					as: 'candidate'
				}
			},

			{
				$unwind: {
					path: '$candidate.0.qualifications',
					preserveNullAndEmptyArrays: true
				}
			},
			{
				$match: {
					'candidate.0.qualifications.collegePlace': college.place
				}
			}

		])
		dayShortlisted = await HiringStatus.aggregate([
			{
				$match: {
					status: { '$ne': 'rejected' }, createdAt: {
						$gte: moment().utcOffset('+05:30').startOf('day').toDate(),
						$lte: moment().utcOffset('+05:30').endOf('day').toDate()
					}, isDeleted: false
				}
			},
			{
				$lookup: {
					from: 'companies',
					localField: 'company',
					foreignField: '_id',
					as: 'company'
				}
			},
			{ $match: { 'company.0.status': true, 'company.0.isDeleted': false } },
			{
				$lookup: {
					from: 'candidates',
					localField: 'candidate',
					foreignField: '_id',
					as: 'candidate'
				}
			},

			{
				$unwind: {
					path: '$candidate.0.qualifications',
					preserveNullAndEmptyArrays: true
				}
			},
			{
				$match: {
					'candidate.0.qualifications.collegePlace': college.place
				}
			}

		])


		// Hired

		totalHired = await HiringStatus.aggregate([
			{ $match: { status: 'hired', isDeleted: false } },
			{
				$lookup: {
					from: 'companies',
					localField: 'company',
					foreignField: '_id',
					as: 'company'
				}
			},
			{ $match: { 'company.0.status': true, 'company.0.isDeleted': false } },
			{
				$lookup: {
					from: 'candidates',
					localField: 'candidate',
					foreignField: '_id',
					as: 'candidate'
				}
			},

			{
				$unwind: {
					path: '$candidate.0.qualifications',
					preserveNullAndEmptyArrays: true
				}
			},
			{
				$match: {
					'candidate.0.qualifications.collegePlace': college.place
				}
			}
		])
		monthHired = await HiringStatus.aggregate([
			{
				$match: {
					status: 'hired', createdAt: {
						$gte: moment().utcOffset('+05:30').startOf('month').toDate(),
						$lte: moment().utcOffset('+05:30').endOf('month').toDate()
					}, isDeleted: false
				}
			},
			{
				$lookup: {
					from: 'companies',
					localField: 'company',
					foreignField: '_id',
					as: 'company'
				}
			},
			{ $match: { 'company.0.status': true, 'company.0.isDeleted': false } },
			{
				$lookup: {
					from: 'candidates',
					localField: 'candidate',
					foreignField: '_id',
					as: 'candidate'
				}
			},

			{
				$unwind: {
					path: '$candidate.0.qualifications',
					preserveNullAndEmptyArrays: true
				}
			},
			{
				$match: {
					'candidate.0.qualifications.collegePlace': college.place
				}
			}

		])
		weekHired = await HiringStatus.aggregate([
			{
				$match: {
					status: 'hired', createdAt: {
						$gte: moment().utcOffset('+05:30').startOf('week').toDate(),
						$lte: moment().utcOffset('+05:30').endOf('week').toDate()
					}, isDeleted: false
				}
			},
			{
				$lookup: {
					from: 'companies',
					localField: 'company',
					foreignField: '_id',
					as: 'company'
				}
			},
			{ $match: { 'company.0.status': true, 'company.0.isDeleted': false } },
			{
				$lookup: {
					from: 'candidates',
					localField: 'candidate',
					foreignField: '_id',
					as: 'candidate'
				}
			},

			{
				$unwind: {
					path: '$candidate.0.qualifications',
					preserveNullAndEmptyArrays: true
				}
			},
			{
				$match: {
					'candidate.0.qualifications.collegePlace': college.place
				}
			}

		])
		dayHired = await HiringStatus.aggregate([
			{
				$match: {
					status: 'hired', createdAt: {
						$gte: moment().utcOffset('+05:30').startOf('day').toDate(),
						$lte: moment().utcOffset('+05:30').endOf('day').toDate()
					}, isDeleted: false
				}
			},
			{
				$lookup: {
					from: 'companies',
					localField: 'company',
					foreignField: '_id',
					as: 'company'
				}
			},
			{ $match: { 'company.0.status': true, 'company.0.isDeleted': false } },
			{
				$lookup: {
					from: 'candidates',
					localField: 'candidate',
					foreignField: '_id',
					as: 'candidate'
				}
			},

			{
				$unwind: {
					path: '$candidate.0.qualifications',
					preserveNullAndEmptyArrays: true
				}
			},
			{
				$match: {
					'candidate.0.qualifications.collegePlace': college.place
				}
			}

		])


		//applied jobs
		totalAppliedJobs = await AppliedJobs.aggregate([
			{
				$lookup: {
					from: 'companies',
					localField: '_company',
					foreignField: '_id',
					as: 'company'
				}
			},
			{ $match: { 'company.0.status': true, 'company.0.isDeleted': false } },
			{
				$lookup: {
					from: 'candidates',
					localField: '_candidate',
					foreignField: '_id',
					as: 'candidate'
				}
			},
			{
				$unwind: {
					path: '$candidate.0.qualifications',
					preserveNullAndEmptyArrays: true
				}
			},
			{
				$match: {
					'candidate.0.qualifications.collegePlace': college.place
				}
			}
		])
		monthAppliedJobs = await AppliedJobs.aggregate([
			{
				$match: {
					createdAt: {
						$gte: moment().utcOffset('+05:30').startOf('month').toDate(),
						$lte: moment().utcOffset('+05:30').endOf('month').toDate()
					}
				}
			},
			{
				$lookup: {
					from: 'companies',
					localField: '_company',
					foreignField: '_id',
					as: 'company'
				}
			},
			{ $match: { 'company.0.status': true, 'company.0.isDeleted': false } },
			{
				$lookup: {
					from: 'candidates',
					localField: '_candidate',
					foreignField: '_id',
					as: 'candidate'
				}
			},
			{
				$unwind: {
					path: '$candidate.0.qualifications',
					preserveNullAndEmptyArrays: true
				}
			},
			{
				$match: {
					'candidate.0.qualifications.collegePlace': college.place
				}
			}
		])
		weekAppliedJobs = await AppliedJobs.aggregate([
			{
				$match: {
					createdAt: {
						$gte: moment().utcOffset('+05:30').startOf('week').toDate(),
						$lte: moment().utcOffset('+05:30').endOf('week').toDate()
					}
				}
			},
			{
				$lookup: {
					from: 'companies',
					localField: '_company',
					foreignField: '_id',
					as: 'company'
				}
			},
			{ $match: { 'company.0.status': true, 'company.0.isDeleted': false } },
			{
				$lookup: {
					from: 'candidates',
					localField: '_candidate',
					foreignField: '_id',
					as: 'candidate'
				}
			},

			{
				$unwind: {
					path: '$candidate.0.qualifications',
					preserveNullAndEmptyArrays: true
				}
			},
			{
				$match: {
					'candidate.0.qualifications.collegePlace': college.place
				}
			}
		])
		dayAppliedJobs = await AppliedJobs.aggregate([
			{
				$match: {
					createdAt: {
						$gte: moment().utcOffset('+05:30').startOf('day').toDate(),
						$lte: moment().utcOffset('+05:30').endOf('day').toDate()
					}
				}
			},
			{
				$lookup: {
					from: 'companies',
					localField: '_company',
					foreignField: '_id',
					as: 'company'
				}
			},
			{ $match: { 'company.0.status': true, 'company.0.isDeleted': false } },
			{
				$lookup: {
					from: 'candidates',
					localField: '_candidate',
					foreignField: '_id',
					as: 'candidate'
				}
			},

			{
				$unwind: {
					path: '$candidate.0.qualifications',
					preserveNullAndEmptyArrays: true
				}
			},
			{
				$match: {
					'candidate.0.qualifications.collegePlace': college.place
				}
			}

		])
	} else {
		totalShortlisted = []
		monthShortlisted = []
		weekShortlisted = []
		dayShortlisted = []
		totalHired = []
		monthHired = []
		weekHired = []
		dayHired = []
		totalAppliedJobs = []
		monthAppliedJobs = []
		weekAppliedJobs = []
		dayAppliedJobs = []
		totalCandidates = 0
		monthCandidates = 0
		weekCandidates = 0
		dayCandidates = 0
	}

	// Company
	// signups
	const totalCompanies = await Company.find({ status: true }).countDocuments()
	const monthCompanies = await Company.find({
		status: true, createdAt: {
			$gte: moment().utcOffset('+05:30').startOf('month').toDate(),
			$lte: moment().utcOffset('+05:30').endOf('month').toDate()
		}
	}
	).countDocuments()
	const weekCompanies = await Company.find({
		status: true, createdAt: {
			$gte: moment().utcOffset('+05:30').startOf('week').toDate(),
			$lte: moment().utcOffset('+05:30').endOf('week').toDate()
		}
	}
	).countDocuments()
	const dayCompanies = await Company.find({
		status: true, createdAt: {
			$gte: moment().utcOffset('+05:30').startOf('day').toDate(),
			$lte: moment().utcOffset('+05:30').endOf('day').toDate()
		}
	}
	).countDocuments()
	// jobs
	const totalJobs = await Vacancy.find({ status: true }).countDocuments()
	const dayJobs = await Vacancy.find({
		status: true, createdAt: {
			$gte: moment().utcOffset('+05:30').startOf('day').toDate(),
			$lte: moment().utcOffset('+05:30').endOf('day').toDate()
		}
	})
		.countDocuments()
	const weekJobs = await Vacancy.find({
		status: true, createdAt: {
			$gte: moment().utcOffset('+05:30').startOf('week').toDate(),
			$lte: moment().utcOffset('+05:30').endOf('week').toDate()
		}
	})
		.countDocuments()
	const monthJobs = await Vacancy.find({
		status: true, createdAt: {
			$gte: moment().utcOffset('+05:30').startOf('month').toDate(),
			$lte: moment().utcOffset('+05:30').endOf('month').toDate()
		}
	})
		.countDocuments()


	res.render(`${req.vPath}/app/college/dashboard`, {
		menu: 'dashboard',
		totalCandidates, dayCandidates, weekCandidates, monthCandidates,
		dayCompanies, weekCompanies, monthCompanies, totalCompanies,
		totalJobs, dayJobs, weekJobs, monthJobs,
		totalShortlisted: totalShortlisted.length,
		dayShortlisted: dayShortlisted.length,
		weekShortlisted: weekShortlisted.length,
		monthShortlisted: monthShortlisted.length,
		totalHired: totalHired.length,
		dayHired: dayHired.length,
		weekHired: weekHired.length,
		monthHired: monthHired.length,
		totalAppliedJobs: totalAppliedJobs.length,
		monthAppliedJobs: monthAppliedJobs.length,
		weekAppliedJobs: weekAppliedJobs.length,
		dayAppliedJobs: dayAppliedJobs.length
	});
})

router.route("/myprofile")
	.get(isCollege, async (req, res) => {
		let college = await College.findOne({ _id: req.session.user.collegeId, status: true })
			.populate([{
				path: "_concernPerson",
				select: "name designation email mobile"
			}])

		const state = await State.find({
			countryId: "101",
			status: { $ne: false },
		});

		let hasState = false;
		let st = {};
		if (college.stateId && isObjectIdValid(college.stateId)) {
			hasState = true;
			st = await State.findOne({ _id: college.stateId, status: { $ne: false } });
		} else {
			hasState = false;
		}
		const city = hasState
			? await City.find({ stateId: st.stateId, status: { $ne: false } })
			: [];
		let university = await University.find({ status: true }, "name")
		res.render(`${req.vPath}/app/college/myprofile`, { menu: 'myprofile', college, state, city, university });
	})
	.post(authenti, isCollege, async (req, res) => {
		try {
			const { collegeInfo, concernedPerson, representativeInfo } = req.body;

			const user = req.user || req.session?.user;
			const collegeId = req.college?._id || req.session?.user?.collegeId;

			if (!user || !collegeId) {
				return res.status(401).json({ status: false, message: "User not authenticated" });
			}

			const college = await College.findOne({
				_id: collegeId,
			});

			if (!college) {
				return res.status(404).json({ status: false, message: "College doesn't exist!" });
			}

			const userUpdatedFields = {};
			if (concernedPerson) {
				Object.keys(concernedPerson).forEach((key) => {
					if (concernedPerson[key] !== "") {
						userUpdatedFields[key] = concernedPerson[key];
					}
				});
			}

			const userId = user._id || user.id;
			const userUpdate = await User.findOneAndUpdate(
				{ _id: userId, role: "2" },
				userUpdatedFields
			);

			if (!userUpdate) {
				return res.status(400).json({ status: false, message: "User not updated!" });
			}

			const updatedFields = { isProfileCompleted: true };
			if (representativeInfo && representativeInfo.length > 0) {
				updatedFields["collegeRepresentatives"] = representativeInfo;
			}

			if (collegeInfo) {
				Object.keys(collegeInfo).forEach((key) => {
					if (req.body.collegeInfo[key] !== "") {
						updatedFields[key] = collegeInfo[key];
					}
				});
			}

			const collegeUpdate = await College.findOneAndUpdate(
				{ _id: collegeId },
				updatedFields,
				{ new: true }
			).populate({ path: '_concernPerson' });

			if (!collegeUpdate) {
				return res.status(400).json({ status: false, message: "College not updated!" });
			}

			// For EJS (session-based), use flash messages
			if (req.session) {
				req.flash("success", "Company updated successfully!");
			}

			// Return JSON response for React
			return res.json({ status: 200, message: "Profile Updated Successfully" });
		} catch (err) {
			console.error('Error updating profile:', err);
			const errorMessage = err.message || "Something went wrong!";

			// For EJS (session-based), use flash messages
			if (req.session) {
				req.flash("error", errorMessage);
			}

			// Return JSON response for React
			return res.status(500).json({ status: "failure", error: errorMessage });
		}
	});


router.get('/profile', [isCollege], async (req, res) => {
	try {
		const user = req.user;
		if (!user || !user._id) {
			return res.status(401).json({ status: false, message: "User not authenticated" });
		}

		const college = await College.findOne({
			'_concernPerson._id': user._id,
			status: true
		})
			.populate([{
				path: "_concernPerson",
				select: "name designation email mobile"
			}]);

		if (!college) {
			return res.status(404).json({ status: false, message: "College not found" });
		}


		const collegeObj = college.toObject ? college.toObject() : college;

		if (collegeObj._concernPerson) {
			if (Array.isArray(collegeObj._concernPerson)) {
				const concernPerson = collegeObj._concernPerson.find(cp =>
					cp._id && cp._id.toString() === user._id.toString()
				);
				if (concernPerson) {
					if (!concernPerson.mobile && user.mobile) {
						concernPerson.mobile = user.mobile;
					}
				}
			} else {
				if (!collegeObj._concernPerson.mobile && user.mobile) {
					collegeObj._concernPerson.mobile = user.mobile;
				}
			}
		}

		res.status(200).json({
			status: true,
			college: collegeObj
		});
	} catch (err) {
		console.error('Error fetching profile:', err);
		res.status(500).json({ status: false, message: "Error fetching profile data" });
	}
});

router.get('/profile-options', [isCollege], async (req, res) => {
	try {
		const states = await State.find({
			countryId: "101",
			status: { $ne: false },
		}).select('_id name stateId').sort({ name: 1 });

		const universities = await University.find({ status: true })
			.select('_id name')
			.sort({ name: 1 });

		res.status(200).json({
			status: true,
			states: states,
			universities: universities
		});
	} catch (err) {
		console.error('Error fetching profile options:', err);
		res.status(500).json({ status: false, message: "Error fetching profile options" });
	}
});

router.get('/availablejobs', [isCollege], async (req, res) => {
	try {
		const data = req.query
		const { qualification, experience, industry, state, jobType, minSalary, techSkills } = req.query

		const user = req.user;
		const college = await College.findOne({
			'_concernPerson._id': user._id
		});
		const collegeId = college?._id?.toString();

		const populate = [
			{
				path: "_qualification",
				select: ["name"]
			},
			{ path: "_industry" },
			{ path: "city" },
			{ path: "state" },
			{ path: "_company" },
			{ path: "_techSkills" }
		]
		let filter = { status: true, validity: { $gte: moment().utcOffset('+05:30') } }
		if (qualification) {
			filter._qualification = qualification
		}
		if (industry) {
			filter._industry = industry
		}
		if (state) {
			filter.state = state
		}
		if (jobType) {
			filter.jobType = jobType
		}
		if (experience) {
			experience == "0"
				? (filter["$or"] = [
					{ experience: { $gte: experience } },
				])
				: (filter["experience"] = { $gte: experience });
		}
		if (techSkills) {
			filter._techSkills = techSkills
		}
		if (minSalary) {
			filter["$or"] = [{ isFixed: true, amount: { $gte: minSalary } }, { isFixed: false, min: { $gte: minSalary } }]
		}

		const allQualification = await Qualification.find({ status: true }).sort({ basic: -1 })
		const allIndustry = await Industry.find({ status: true })
		const allStates = await State.find({ countryId: '101', status: { $ne: false } })
		const allJobs = await Vacancy.find(filter).populate(populate)
		let jobs = allJobs.filter(job => {
			// Filter deleted/inactive companies
			if (job._company?.isDeleted === true || job._company?.status === false) {
				return false;
			}

			// Check posting type
			const postingType = job.postingType;
			if (postingType === 'Private') {
				const jobCollegeAcNos = Array.isArray(job.collegeAcNo)
					? job.collegeAcNo.map(no => no.toString().trim())
					: job.collegeAcNo
						? [job.collegeAcNo.toString().trim()]
						: [];
				return jobCollegeAcNos.length > 0 && jobCollegeAcNos.includes(collegeId.toString().trim());
			} else {
				// Public job or no postingType set - show to all
				return true;
			}
		})
		let skills = await Skill.find({ status: true })
		res.render(`${req.vPath}/app/college/searchjob`, { menu: 'Jobs', jobs, allQualification, allIndustry, allStates, data, skills })
	} catch (err) {

		req.flash("error", err.message || "Something went wrong!");
		return res.redirect("back");
	}
})
router.get('/job/:jobId', [isCollege], async (req, res) => {
	try {
		const jobId = req.params.jobId
		const populate = [
			{ path: "_qualification" },
			{ path: "_industry" },
			{ path: "city" },
			{ path: "state" },
			{ path: "_jobCategory" },
			{ path: "_company", populate: "_concernPerson" },
			{ path: "_techSkills" },
			{ path: "_nonTechSkills" }
		]
		const jobDetails = await Vacancy.findById(jobId).populate(populate)
		const stateId = jobDetails._company.stateId
		const state = await State.findOne({ _id: stateId })
		const cityId = jobDetails._company.cityId
		const city = await City.findOne({ _id: cityId })

		res.render(`${req.vPath}/app/college/viewjob`, { menu: 'Jobs', jobDetails, state, city })
	} catch (err) {

		req.flash("error", err.message || "Something went wrong!");
		return res.redirect("back");
	}
})

router.post('/uploadfile', [isCollege], async (req, res) => {
	try {
		let files = req.files;
		if (req.files == undefined) {
			req.flash("error", "Please select file ");
			return res.redirect("/college/uploadCandidates");
		}
		var data1 = req.files.filename;
		if (!req.files.filename) {
			req.flash("error", "Please select file ");
			return res.redirect("/college/uploadCandidates");
		}
		const college = await College.findOne({ _concernPerson: req.session.user._id, status: true, isDeleted: false })
		if (!college) {
			req.flash("error", "College not found");
			return res.redirect("/college/uploadCandidates");

		}
		if (!(college.place && college.longitude && college.latitude)) {
			req.flash("error", "Complete Your Profile")
			return res.redirect("/college/uploadCandidates");
		}
		var checkFileError = true;
		let extension = req.files.filename.name.split(".").pop();
		if (extension !== "ods" && extension !== "xlsx" && extension !== "xls" && extension !== "xl") {
			req.flash("error", "Excel format not matched.");
			return res.redirect("/college/uploadCandidates");
		}
		filename = new Date().getTime() + "_" + data1.name;
		const write = await fs.promises.writeFile("public/" + filename, data1.data)
			.then(() => console.log("********* File Upload successfully!"))
			.catch((err) => {
				console.log(err.message)
				return res.redirect("/college/uploadCandidates");
			});
		let errorMessages = []
		await readXlsxFile(
			path.join(__dirname, "../../../public/" + filename)
		).then((rows) => {

			if (
				rows[0][0] !== 'name' ||
				rows[0][1] !== 'email' ||
				rows[0][2] !== 'mobile' ||
				rows[0][3] !== 'whatsapp' ||
				rows[0][4] !== 'dob' ||
				rows[0][5] !== 'state' ||
				rows[0][6] !== 'city' ||
				rows[0][7] !== 'sex' ||
				rows[0][8] !== 'pincode' ||
				rows[0][9] !== 'highestQualifcation' ||
				rows[0][10] !== 'address' ||
				rows[0][11] !== 'Experienced' ||
				rows[0][12] !== 'PassingYear' ||
				rows[0][13] !== 'Qualifications' ||
				rows[0][14] !== 'subQualification'
			) {
				checkFileError = false;
			} else {
				checkFileError = true;
			}

		}).catch(err => {
			req.flash("error", "Caught error while reading file.");
			return res.redirect("/college/uploadCandidates");
		})

		if (checkFileError == false) {
			req.flash("error", "Please upload right pattern file");
			return res.redirect("/college/uploadCandidates");
		} else {
			let allRows = []
			await readXlsxFile(
				path.join(__dirname, "../../../public/" + filename)
			).then(async (rowsList) => {
				rowsList.shift();
				for (let [index, rows] of rowsList.entries()) {
					let message = "";
					qualification
					let highestQualification = "";
					let cityId = "";
					let stateId = "";
					let name
					if (rows[0]) {
						name = rows[0]
					} else {
						message = `Name `
					};
					let email
					if (rows[1]) {
						email = rows[1]
					}

					let mobile = rows[2] ? rows[2] : '';
					if (mobile === '') {
						message += `mobile `
					}

					let whatsapp = rows[3] ? rows[3] : '';
					let dob = rows[4] ? rows[4] : "";
					if (dob === '') {
						message += `dob `
					}

					if (rows[5] != null && rows[5] != '') {
						var state = await State.findOne({
							name: rows[5], status: { $ne: false }
						});
						stateId = state ? state._id : '';
						if (stateId === '') {
							message += `State(invalid) `
						}
					}
					if (stateId === '') {
						message += `State `
					}

					if (rows[6] != null && rows[6] != '') {
						let city = await City.findOne({
							name: rows[6], status: { $ne: false }
						});
						cityId = city ? city._id : '';
						if (cityId === '') {
							message += `City(invalid) `
						}
					}

					if (cityId === '') {
						message += `City `
					}

					let sex = rows[7] ? rows[7] : "";

					if (sex === '') {
						message += `sex `
					}

					let pincode = rows[8] ? rows[8] : "";

					if (pincode === '') {
						message += `pincode `
					}

					if (rows[9] != null) {
						var qualification = await Qualification.findOne({ name: { $regex: new RegExp(rows[9], "i") } });
						highestQualification = qualification ? qualification._id : '';
						if (highestQualification === '') {
							message += `highestQualification(invalid) `
						}
					}

					if (highestQualification === '') {
						message += `highestQualification `
					}

					let address = rows[10] ? rows[10] : "";
					if (address === '') {
						message += `address `
					}
					let isExperienced = rows[11] === 'Experienced' ? true : false

					let PassingYear = rows[12] ? rows[12] : "";

					if (PassingYear === '') {
						message += `PassingYear `
					}
					if (rows[13] != null) {
						var qualification = await Qualification.findOne({ name: { $regex: new RegExp(rows[13], "i") } });
						Qualifications = qualification ? qualification._id : '';
						if (Qualifications === '') {
							message += `Qualifications(invalid) `
						}
					}

					if (Qualifications === '') {
						message += `Qualifications `
					}

					if (rows[14] != null) {
						var qualification = await SubQualification.findOne({ name: { $regex: new RegExp(rows[14], "i") } });
						subQualification = qualification ? qualification._id : '';
						if (subQualification === '') {
							message += `subQualification(invalid) `
						}
					}

					if (subQualification === '') {
						message += `subQualification `
					}
					if (message) {
						message += ` not populated for the row ${index + 1}`
						errorMessages.push(message)
						continue;
					}

					let isExistUser = await User.findOne({
						mobile,
						role: 3,
					});
					if (isExistUser) {
						errorMessages.push(`User with mobile ${mobile} already exists for row ${index + 1}.`)
						continue;
					}

					let isExistCandidate = await Candidate.findOne({
						mobile
					});

					if (isExistCandidate) {
						errorMessages.push(`Candidate with mobile ${mobile} already exists for row ${index + 1}.`)
						continue;
					}

					let dup = allRows.find(can => can.mobile.toString() === mobile.toString())

					if (!isExistUser && !isExistCandidate && !dup) {
						allRows.push({ mobile, email })
						const user = await User.create({
							name,
							mobile,
							role: 3,
							isImported: true
						});

						if (!user) {
							errorMessages.push(`User not created for row ${index + 1}.`)
							continue;
						}

						const coins = await CoinsAlgo.findOne()
						let cityData = await City.findOne({ _id: cityId, status: { $ne: false } }).select({ location: 1, _id: 0 })
						let obj = cityData.toObject()
						let addCandidate = {
							isImported: true,
							isProfileCompleted: true,
							availableCredit: coins.candidateCoins,
							creditLeft: coins.candidateCoins,
							location: obj.location
						};
						let qual = {}
						if (name) { addCandidate['name'] = name }
						if (mobile) {
							addCandidate['mobile'] = mobile
							addCandidate['whatsapp'] = whatsapp || mobile
						}
						if (email) { addCandidate['email'] = email }
						if (highestQualification) { addCandidate['highestQualification'] = highestQualification }
						if (stateId) { addCandidate['state'] = stateId }
						if (cityId) { addCandidate['city'] = cityId }
						if (address) { addCandidate['address'] = address }
						if (dob) { addCandidate['dob'] = dob }
						if (sex) { addCandidate['sex'] = sex }
						if (pincode) { addCandidate['pincode'] = pincode }
						if (isExperienced) { addCandidate['isExperienced'] = isExperienced }
						if (PassingYear) { qual['PassingYear'] = PassingYear }
						if (Qualifications) { qual['Qualification'] = Qualifications }
						if (subQualification) { qual['subQualification'] = subQualification }
						let loc = {}
						loc["type"] = 'Point'
						loc["coordinates"] = [college.longitude, college.latitude]
						qual['location'] = loc
						qual['collegePlace'] = college.place

						addCandidate['qualifications'] = qual
						const candidate = await Candidate.create(addCandidate)
						if (!candidate) {
							console.log(addCandidate, "candidate not created", "row number is =>>>>>>>", recordCount)
							errorMessages.push(`Candidate not created for row ${index + 1}.`)
							continue;
						}

					} else {
						errorMessages.push(`Candidate/User with mobile ${mobile} already exists for row ${index + 1}.`)
					}
				}
				var imports = {
					name: req.files.filename.name,
					message: errorMessages.length <= 0 ? "success" : errorMessages.join('</br>'),
					status: "Completed",
					record: allRows.length
				};

				await CandidateImport.create(imports);
				await fs.promises.unlink("public/" + filename).then(() => {
					return res.redirect("/college/uploadCandidates");
				})
					.catch(async (err) => {
						console.log(err)
						await fs.promises.unlink("public/" + filename).then(() => {
							return res.redirect("/college/uploadCandidates");
						})
					});
			})
		}
	} catch (err) {
		console.log(err)
		req.flash("error", err.message || "Something went wrong!");
		return res.redirect("back");
	}
})

router.post('/uploadfiles', [isCollege], async (req, res) => {
	try {
		let files = req.files;
		if (req.files == undefined) {
			return res.status(400).json({ status: false, message: "Please select file" });
		}
		var data1 = req.files.filename;
		if (!req.files.filename) {
			return res.status(400).json({ status: false, message: "Please select file" });
		}
		const college = req.college;
		if (!college) {
			return res.status(400).json({ status: false, message: "College not found" });
		}
		var checkFileError = true;
		let extension = req.files.filename.name.split(".").pop();
		if (extension !== "ods" && extension !== "xlsx" && extension !== "xls" && extension !== "xl") {
			return res.status(400).json({ status: false, message: "Excel format not matched." });
		}
		let filename = new Date().getTime() + "_" + data1.name;
		const write = await fs.promises.writeFile("public/" + filename, data1.data)
			.then(() => console.log("********* File Upload successfully!"))
			.catch((err) => {
				console.log(err.message)
				return res.status(500).json({ status: false, message: "Error saving file" });
			});
		let errorMessages = []
		let actualHeadersFound = []; // Store original headers for error message
		let columnMap = {}; // Map to store column indices

		await readXlsxFile(
			path.join(__dirname, "../../../public/" + filename)
		).then((rows) => {
			// Normalize headers - trim, convert to lowercase, and remove spaces/special chars
			const headerRow = rows[0] || [];
			actualHeadersFound = headerRow.map(h => h ? h.toString().trim() : ''); // Store original headers
			const normalizedHeaders = headerRow.map(h => h ? h.toString().trim().toLowerCase().replace(/\s+/g, '').replace(/[\/\(\)]/g, '') : '');

			// Build column map dynamically
			normalizedHeaders.forEach((header, index) => {
				const normalized = header.replace(/[\/\(\)]/g, '');
				// Skip Sr. No. column
				if (normalized.includes('srno') || normalized.includes('serial') || normalized === 'sr.') {
					return; // Skip this column
				}
				// Map various header name variations to standard names
				if (normalized.includes('candidatename') || normalized === 'name') {
					columnMap['name'] = index;
				} else if (normalized.includes('fathername') || normalized === 'father') {
					columnMap['fatherName'] = index;
				} else if (normalized === 'course') {
					columnMap['course'] = index;
				} else if (normalized === 'year' || normalized.includes('year')) {
					columnMap['year'] = index;
				} else if (normalized.includes('contactnumber') || normalized.includes('contact') || normalized.includes('phone') || normalized.includes('mobile')) {
					columnMap['contactNumber'] = index;
				} else if (normalized === 'email') {
					columnMap['email'] = index;
				} else if (normalized === 'gender') {
					columnMap['gender'] = index;
				} else if (normalized === 'dob' || normalized.includes('dateofbirth') || normalized.includes('birthdate')) {
					columnMap['dob'] = index;
				} else if (normalized === 'session' || normalized.includes('semester')) {
					columnMap['session'] = index;
				} else if (normalized.includes('collegename') || normalized === 'college') {
					columnMap['collegeName'] = index;
				} else if (normalized.includes('batchid') || normalized.includes('batch') || normalized === 'batchid') {
					columnMap['batchId'] = index;
				}
			});

			// Required headers (College is optional - will use logged-in college if not provided)
			const requiredHeaders = ['name', 'fatherName', 'course'];

			// Check if minimum required headers are present
			let headersMatch = true;
			let mismatchDetails = [];

			// Check for required headers
			for (let reqHeader of requiredHeaders) {
				if (!columnMap[reqHeader] && columnMap[reqHeader] !== 0) {
					headersMatch = false;
					mismatchDetails.push(`Required column "${reqHeader}" not found`);
				}
			}

			if (!headersMatch) {
				checkFileError = false;
				// console.log('Header mismatch details:', mismatchDetails);
				// console.log('Column map:', columnMap);
			} else {
				checkFileError = true;
			}

		}).catch(err => {
			console.error('Error reading file:', err);
			return res.status(400).json({ status: false, message: "Caught error while reading file: " + err.message });
		})

		if (checkFileError == false) {
			await fs.promises.unlink("public/" + filename).catch(() => { });
			return res.status(400).json({
				status: false,
				message: "Please upload right pattern file. Expected columns: Name (or Candidate Name), Father Name, Course, Year, Contact Number, Email, Gender, DOB, Session/Semester. " +
					(actualHeadersFound.length > 0 ? `Found columns: ${actualHeadersFound.join(', ')}` : '')
			});
		} else {
			let allRows = []
			let successCount = 0;
			await readXlsxFile(
				path.join(__dirname, "../../../public/" + filename)
			).then(async (rowsList) => {
				rowsList.shift(); // Remove header row
				for (let [index, rows] of rowsList.entries()) {
					let message = "";
					// Map columns dynamically based on columnMap
					let name = columnMap['name'] !== undefined && rows[columnMap['name']] ? rows[columnMap['name']].toString().trim() : '';
					let fatherName = columnMap['fatherName'] !== undefined && rows[columnMap['fatherName']] ? rows[columnMap['fatherName']].toString().trim() : '';
					let course = columnMap['course'] !== undefined && rows[columnMap['course']] ? rows[columnMap['course']].toString().trim() : '';
					let year = columnMap['year'] !== undefined && rows[columnMap['year']] ? rows[columnMap['year']].toString().trim() : '';
					let contactNumber = columnMap['contactNumber'] !== undefined && rows[columnMap['contactNumber']] ? rows[columnMap['contactNumber']].toString().trim() : '';
					let email = columnMap['email'] !== undefined && rows[columnMap['email']] ? rows[columnMap['email']].toString().trim() : '';
					let gender = columnMap['gender'] !== undefined && rows[columnMap['gender']] ? rows[columnMap['gender']].toString().trim() : '';
					// Extract DOB - handle Date objects, numbers (Excel serial), and strings
					let dob = null;
					if (columnMap['dob'] !== undefined && rows[columnMap['dob']] !== null && rows[columnMap['dob']] !== undefined && rows[columnMap['dob']] !== '') {
						const dobValue = rows[columnMap['dob']];
						// If it's already a Date object, use it directly
						if (dobValue instanceof Date) {
							dob = dobValue;
						}
						// If it's a number (Excel serial), keep it as number
						else if (typeof dobValue === 'number') {
							dob = dobValue;
						}
						// Otherwise, convert to string and trim
						else {
							dob = dobValue.toString().trim();
						}
					}
					let session = columnMap['session'] !== undefined && rows[columnMap['session']] ? rows[columnMap['session']].toString().trim() : '';
					// College is optional - use logged-in college if not provided
					let collegeName = columnMap['collegeName'] !== undefined && rows[columnMap['collegeName']] ? rows[columnMap['collegeName']].toString().trim() : '';

					// If college name not provided, use logged-in college name
					if (!collegeName && college && college.name) {
						collegeName = college.name;
					}

					// Read batchId from Excel
					let batchId = columnMap['batchId'] !== undefined && rows[columnMap['batchId']] ? rows[columnMap['batchId']].toString().trim() : '';

					// Validation for required fields
					if (!name) {
						message += `Name `
					}
					if (!fatherName) {
						message += `Father Name `
					}
					if (!course) {
						message += `Course `
					}

					if (message) {
						message += `not populated for row ${index + 2}` // +2 because index is 0-based and we removed header
						errorMessages.push(message)
						continue;
					}

					// Parse DOB if provided
					let dobDate = null;
					if (dob) {
						let parsedDate = null;

						if (dob instanceof Date) {
							parsedDate = dob;
						}
						else if (typeof dob === 'number' || (!isNaN(dob) && !isNaN(parseFloat(dob)) && parseFloat(dob) > 0 && parseFloat(dob) < 100000)) {
							const excelSerialNumber = typeof dob === 'number' ? dob : parseFloat(dob);
							const excelEpoch = new Date(1899, 11, 30); // December 30, 1899 (day before Jan 1, 1900)
							parsedDate = new Date(excelEpoch.getTime() + excelSerialNumber * 24 * 60 * 60 * 1000);
						}
						else if (typeof dob === 'string' && dob.trim()) {
							const dobStr = dob.trim();
							const ddmmyyyy = dobStr.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
							if (ddmmyyyy) {
								const day = parseInt(ddmmyyyy[1], 10);
								const month = parseInt(ddmmyyyy[2], 10) - 1; // Month is 0-indexed
								const year = parseInt(ddmmyyyy[3], 10);
								parsedDate = new Date(year, month, day);
							}
							// Format: YYYY-MM-DD (ISO format)
							else {
								const yyyymmdd = dobStr.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
								if (yyyymmdd) {
									const year = parseInt(yyyymmdd[1], 10);
									const month = parseInt(yyyymmdd[2], 10) - 1;
									const day = parseInt(yyyymmdd[3], 10);
									parsedDate = new Date(year, month, day);
								}
								// Try standard Date parsing (handles most formats)
								else {
									parsedDate = new Date(dobStr);
								}
							}
						}

						// Validate the parsed date
						if (parsedDate && !isNaN(parsedDate.getTime())) {
							// Check if date is reasonable (not too far in past or future)
							const year = parsedDate.getFullYear();
							const currentYear = new Date().getFullYear();
							if (year >= 1950 && year <= currentYear + 5) {
								dobDate = parsedDate;
							}
						}
					}

					// Check for duplicate candidate - prioritize contact number or email, then fall back to name + fatherName
					let isExistCandidate = null;
					let duplicateReason = '';

					// First check by contact number (most unique identifier)
					if (contactNumber && contactNumber.trim()) {
						const cleanMobile = String(contactNumber).replace(/^\+91/, '').replace(/^91/, '').replace(/\s/g, '').trim();

						if (cleanMobile.length >= 10) {
							// Try to find by exact match first
							isExistCandidate = await UploadCandidates.findOne({
								college: college._id,
								$or: [
									{ contactNumber: cleanMobile },
									{ contactNumber: `+91${cleanMobile}` },
									{ contactNumber: `91${cleanMobile}` },
									{ contactNumber: contactNumber.trim() }
								]
							});

							// If not found, check with regex (for partial matches with different formatting)
							if (!isExistCandidate) {
								const allCandidates = await UploadCandidates.find({
									college: college._id,
									contactNumber: { $exists: true, $ne: null, $ne: '' }
								}).lean();

								isExistCandidate = allCandidates.find(candidate => {
									if (!candidate.contactNumber) return false;
									const storedMobile = String(candidate.contactNumber).replace(/^\+91/, '').replace(/^91/, '').replace(/\s/g, '').trim();
									return storedMobile === cleanMobile;
								});
							}

							if (isExistCandidate) {
								duplicateReason = `Contact Number "${contactNumber}"`;
							}
						}
					}

					// If not found by contact number, check by email
					if (!isExistCandidate && email && email.trim()) {
						const cleanEmail = email.toLowerCase().trim();
						isExistCandidate = await UploadCandidates.findOne({
							email: cleanEmail,
							college: college._id
						});

						if (isExistCandidate) {
							duplicateReason = `Email "${email}"`;
						}
					}

					// If still not found, check by name + fatherName + college (fallback)
					if (!isExistCandidate) {
						isExistCandidate = await UploadCandidates.findOne({
							name: name,
							fatherName: fatherName,
							college: college._id
						});

						if (isExistCandidate) {
							duplicateReason = `Name "${name}" and Father Name "${fatherName}"`;
						}
					}

					if (isExistCandidate) {
						errorMessages.push(`Candidate with ${duplicateReason} already exists for row ${index + 2}.`)
						continue;
					}

					// Check for duplicate in current upload batch
					let dup = allRows.find(can => {
						// Check by contact number first (most unique)
						if (contactNumber && contactNumber.trim() && can.contactNumber) {
							const cleanMobile1 = String(contactNumber).replace(/^\+91/, '').replace(/^91/, '').replace(/\s/g, '').trim();
							const cleanMobile2 = String(can.contactNumber).replace(/^\+91/, '').replace(/^91/, '').replace(/\s/g, '').trim();
							if (cleanMobile1.length >= 10 && cleanMobile2.length >= 10 && cleanMobile1 === cleanMobile2) return true;
						}
						// Check by email (second most unique)
						if (email && email.trim() && can.email) {
							if (email.toLowerCase().trim() === can.email.toLowerCase().trim()) return true;
						}
						return false;
					});

					if (dup) {
						// Find which field matched to give better error message
						let dupReason = '';
						if (contactNumber && contactNumber.trim() && dup.contactNumber) {
							const cleanMobile1 = String(contactNumber).replace(/^\+91/, '').replace(/^91/, '').replace(/\s/g, '').trim();
							const cleanMobile2 = String(dup.contactNumber).replace(/^\+91/, '').replace(/^91/, '').replace(/\s/g, '').trim();
							if (cleanMobile1.length >= 10 && cleanMobile2.length >= 10 && cleanMobile1 === cleanMobile2) {
								dupReason = `Contact Number "${contactNumber}"`;
							}
						}
						if (!dupReason && email && email.trim() && dup.email) {
							if (email.toLowerCase().trim() === dup.email.toLowerCase().trim()) {
								dupReason = `Email "${email}"`;
							}
						}
						if (dupReason) {
							errorMessages.push(`Duplicate candidate with ${dupReason} found in the same file for row ${index + 2}.`);
							continue;
						}
					}

					if (!isExistCandidate && !dup) {
						allRows.push({ name, fatherName, collegeName, contactNumber, email })

						// Check if user account already exists (role 3 - student/candidate)
						let existingUser = null;
						let candidateStatus = 'inactive'; // Default status

						// Check by mobile number (User model has mobile as Number type)
						if (contactNumber && contactNumber.trim()) {
							const cleanMobile = String(contactNumber).replace(/^\+91/, '').replace(/^91/, '').replace(/\s/g, '');
							const mobileNumber = parseInt(cleanMobile);

							// console.log(`🔍 Checking for user with mobile: ${mobileNumber} (original: ${contactNumber})`);

							if (!isNaN(mobileNumber) && mobileNumber > 0) {
								// Try to find user - check both Number and String format for role (as used in candidateRoutes.js)
								existingUser = await User.findOne({
									mobile: mobileNumber,
									role: 3
								});

								// If not found, try String format (as used in candidateRoutes.js)
								if (!existingUser) {
									existingUser = await User.findOne({
										mobile: mobileNumber,
										role: "3"
									});
								}

								if (existingUser) {
									candidateStatus = 'active';
									// console.log(`✅ User account found for mobile ${mobileNumber}, setting status to 'active' | User ID: ${existingUser._id}`);
								} else {
									// console.log(`ℹ️ No user account found for mobile ${mobileNumber} with role 3`);
								}
							} else {
								// console.log(`⚠️ Invalid mobile number format: ${contactNumber}`);
							}
						}


						if (!existingUser && email && email.trim()) {
							const cleanEmail = email.toLowerCase().trim();
							// console.log(`🔍 Checking for user with email: ${cleanEmail}`);

							existingUser = await User.findOne({
								email: cleanEmail,
								role: 3
							});


							if (!existingUser) {
								existingUser = await User.findOne({
									email: cleanEmail,
									role: "3"
								});
							}

							if (existingUser) {
								candidateStatus = 'active';
								// console.log(`✅ User account found for email ${cleanEmail}, setting status to 'active' | User ID: ${existingUser._id}`);
							} else {
								// console.log(`ℹ️ No user account found for email ${cleanEmail} with role 3`);
							}
						}

						// console.log(`📊 Candidate status for ${name} (${contactNumber || email || 'N/A'}): ${candidateStatus}`);

						// Create UploadCandidates record with all fields
						const uploadCandidateData = {
							name: name,
							fatherName: fatherName,
							course: course,
							year: year || undefined,
							contactNumber: contactNumber || undefined,
							email: email || undefined,
							gender: gender || undefined,
							dob: dobDate || undefined,
							session: session || undefined,
							college: college._id,
							collegeName: collegeName,
							batchId: batchId || undefined,
							status: candidateStatus, // 'active' if user exists, else 'inactive'
						};

						// Link user if exists
						if (existingUser) {
							uploadCandidateData.user = existingUser._id;
						}



						const uploadCandidate = await UploadCandidates.create(uploadCandidateData);

						if (!uploadCandidate) {
							errorMessages.push(`Candidate not created for row ${index + 2}.`)
							continue;
						}

						// Create Placement record with "Untouch Leads" status for uploaded candidate
						try {
							// Find "Untouch Leads" status (it should already exist)
							let untouchLeadsStatus = await PlacementStatus.findOne({
								title: { $regex: /^untouch\s*leads$/i },
								$or: [
									{ college: college._id },
									{ college: null }
								]
							});

							// If status doesn't exist, create it with "Untouch Lead" substatus
							if (!untouchLeadsStatus) {
								// Get the highest index for this college
								const highestIndexStatus = await PlacementStatus.findOne({
									$or: [
										{ college: college._id },
										{ college: null }
									]
								}).sort('-index').exec();
								const newIndex = highestIndexStatus ? highestIndexStatus.index + 1 : 0;

								untouchLeadsStatus = await PlacementStatus.create({
									title: 'Untouch Leads',
									description: 'Candidates uploaded but not yet contacted',
									index: newIndex,
									college: college._id,
									substatuses: [{
										title: 'Untouch Lead',
										description: 'Candidate uploaded but not yet contacted',
										hasRemarks: false,
										hasFollowup: false,
										hasAttachment: false
									}]
								});
							}

							// Find "Untouch Lead" substatus from existing status (it should already be there)
							let untouchSubstatus = null;
							if (untouchLeadsStatus && untouchLeadsStatus.substatuses && untouchLeadsStatus.substatuses.length > 0) {
								untouchSubstatus = untouchLeadsStatus.substatuses.find(sub =>
									sub.title && (sub.title.toLowerCase() === 'untouch lead' || sub.title.toLowerCase() === 'untouch leads')
								);
							}

							// Check if placement already exists for this upload candidate
							const existingPlacement = await Placement.findOne({
								uploadCandidate: uploadCandidate._id,
								college: college._id
							});

							// Create placement record if it doesn't exist
							if (!existingPlacement) {
								await Placement.create({
									companyName: 'Not Assigned',
									dateOfJoining: new Date(),
									location: 'Not Assigned',
									college: college._id,
									uploadCandidate: uploadCandidate._id,
									status: untouchLeadsStatus._id,
									subStatus: untouchSubstatus ? untouchSubstatus._id : null,
									addedBy: req.user._id,
									logs: [{
										user: req.user._id,
										timestamp: new Date(),
										action: 'Candidate Uploaded',
										remarks: 'Candidate uploaded via bulk upload and automatically added to Untouch Leads'
									}]
								});
							}
						} catch (placementError) {
							// Log error but don't fail the upload
							console.error(`Error creating placement for uploaded candidate ${uploadCandidate._id}:`, placementError);
						}

						if (contactNumber && contactNumber.trim() && candidateStatus === 'inactive') {
							try {
								const sendTemplateData = {
									templateName: 'registration_link_copy_copy',
									to: contactNumber,
									collegeId: college._id.toString(),
									variableValues: []
								};

								// Get token from request headers
								const authToken = req.headers['x-auth'] || token;

								const protocol = req.protocol || 'http';
								const host = req.get('host');
								const baseUrl = `${protocol}://${host}`;

								await axios.post(`${baseUrl}/college/whatsapp/send-template`, sendTemplateData, {
									headers: {
										'x-auth': authToken,
										'Content-Type': 'application/json'
									},
									timeout: 10000
								});

								// console.log(`✅ WhatsApp template 'registration_link' sent to ${contactNumber}`);
							} catch (whatsappError) {

								console.error(`⚠️ Failed to send WhatsApp template for row ${index + 2}:`, whatsappError.response?.data?.message || whatsappError.message);
							}
						}

						successCount++;
					} else {
						errorMessages.push(`Duplicate candidate found in upload: Name "${name}" and Father Name "${fatherName}" for row ${index + 2}.`)
					}
				}

				// Create import record
				var imports = {
					name: req.files.filename.name,
					message: errorMessages.length <= 0 ? "success" : errorMessages.join('</br>'),
					status: "Completed",
					record: successCount
				};

				await CandidateImport.create(imports);

				// Clean up file
				await fs.promises.unlink("public/" + filename).catch((err) => {
					console.log("Error deleting file:", err);
				});

				return res.status(200).json({
					status: true,
					message: errorMessages.length <= 0 ? "File uploaded successfully" : "File uploaded with some errors",
					errorCount: errorMessages.length,
					successCount: successCount,
					totalRows: rowsList.length,
					errors: errorMessages
				});
			}).catch(async (err) => {
				console.log("Error processing file:", err);
				await fs.promises.unlink("public/" + filename).catch(() => { });
				return res.status(500).json({ status: false, message: "Error processing file: " + err.message });
			});
		}
	} catch (err) {
		console.log(err)
		return res.status(500).json({ status: false, message: err.message || "Something went wrong!" });
	}
})


router.get("/imports", isCollege, async (req, res) => {
	try {
		const user = req.user;
		const college = req.college;
		
		if (!college) {
			return res.status(400).json({ status: false, message: "College not found" });
		}

		const perPage = 10;
		const p = parseInt(req.query.page, 10);
		const page = p || 1;

		let imports = await CandidateImport.find({ status: "Completed" })
			.sort({ createdAt: -1 })
			.skip(perPage * page - perPage)
			.limit(perPage)
			.lean();

		let count = await CandidateImport.countDocuments({ status: "Completed" });
		const totalPages = Math.ceil(count / perPage);

		return res.status(200).json({
			status: true,
			imports: imports,
			totalPages: totalPages,
			currentPage: page,
			totalCount: count
		});
	} catch (err) {
		console.error('Error fetching imports:', err);
		return res.status(500).json({ status: false, message: err.message || "Server Error" });
	}
});

router.get("/uploaded-candidates", isCollege, async (req, res) => {
	try {
		const user = req.user;
		const college = req.college;
		
		if (!college) {
			// console.log('College not found for user:', user._id);
			return res.status(400).json({ status: false, message: "College not found" });
		}

		const perPage = parseInt(req.query.limit) || 50;
		const p = parseInt(req.query.page, 10);
		const page = p || 1;
		const status = req.query.status;
		const search = req.query.search;
		const course = req.query.course;
		const year = req.query.year;
		const session = req.query.session;

		const collegeId = mongoose.Types.ObjectId.isValid(college._id)
			? new mongoose.Types.ObjectId(college._id)
			: college._id;

		// Build match condition
		const matchCondition = { college: collegeId };
		if (status && (status === 'active' || status === 'inactive')) {
			matchCondition.status = status;
		}

		// Add search functionality - search by name, fatherName, email, or contactNumber
		if (search && search.trim()) {
			const searchRegex = new RegExp(search.trim(), 'i');
			matchCondition.$or = [
				{ name: searchRegex },
				{ fatherName: searchRegex },
				{ email: searchRegex },
				{ contactNumber: searchRegex }
			];
		}

		// Add course filter
		if (course) {
			try {
				const courseArray = JSON.parse(course);
				if (Array.isArray(courseArray) && courseArray.length > 0) {
					// Check if values are ObjectIds (course IDs) or strings (course names)
					const courseIds = courseArray.filter(c => mongoose.Types.ObjectId.isValid(c));
					const courseNames = courseArray.filter(c => !mongoose.Types.ObjectId.isValid(c));

					// If we have course IDs, fetch course names from database
					if (courseIds.length > 0) {
						const courses = await Courses.find({
							_id: { $in: courseIds.map(id => new mongoose.Types.ObjectId(id)) }
						}).select('name');
						const namesFromIds = courses.map(c => c.name);
						courseNames.push(...namesFromIds);
					}

					// Filter by course names (since course is stored as string in UploadCandidates)
					if (courseNames.length > 0) {
						matchCondition.course = { $in: courseNames };
					}
				}
			} catch (e) {
				// If JSON parse fails, treat as single value
				if (mongoose.Types.ObjectId.isValid(course)) {
					// If it's an ObjectId, fetch course name
					const courseDoc = await Courses.findById(course).select('name');
					if (courseDoc) {
						matchCondition.course = courseDoc.name;
					}
				} else {
					// If it's already a string (course name), use as is
					matchCondition.course = course;
				}
			}
		}

		// Add year filter
		if (year) {
			try {
				const yearArray = JSON.parse(year);
				if (Array.isArray(yearArray) && yearArray.length > 0) {
					matchCondition.year = { $in: yearArray };
				}
			} catch (e) {
				matchCondition.year = year;
			}
		}

		// Add session filter
		if (session) {
			try {
				const sessionArray = JSON.parse(session);
				if (Array.isArray(sessionArray) && sessionArray.length > 0) {
					matchCondition.session = { $in: sessionArray };
				}
			} catch (e) {
				matchCondition.session = session;
			}
		}

		let candidates = await UploadCandidates.aggregate([
			{ $match: matchCondition },
			{ $sort: { createdAt: -1 } }, // Sort by creation date (newest first)
			{ $skip: perPage * page - perPage },
			{ $limit: perPage },
			{ $project: { collegeName: 0, batchId: 0 } } // Exclude collegeName and batchId from response
		]);

		let count = await UploadCandidates.countDocuments(matchCondition);

		const totalPages = Math.ceil(count / perPage);

		return res.status(200).json({
			status: true,
			candidates: candidates,
			totalPages: totalPages,
			currentPage: page,
			totalCount: count
		});
	} catch (err) {
		console.error('Error fetching uploaded candidates:', err);
		return res.status(500).json({ status: false, message: err.message || "Server Error" });
	}
});

router.get("/uploadcandidates", async (req, res) => {
	const ipAddress = req.header('x-forwarded-for') || req.socket.remoteAddress;

	if (req.session && req.session.user && req.session.user._id) {
		const perPage = 5;
		const p = parseInt(req.query.page, 10);
		const page = p || 1;

		let imports = await CandidateImport.find({ status: "Completed" })
			.sort({ createdAt: -1 }).skip(perPage * page - perPage).limit(perPage)

		let count = await CandidateImport.countDocuments()
		const totalPages = Math.ceil(count / perPage);
		const college = await College.findOne({ _concernPerson: req.session.user._id, status: true, isDeleted: false })
		if (!college) {
			return res.status(400).send({ status: false, message: "College not found" })
		}

		res.render(`${req.vPath}/app/college/uploadcandidates`, { menu: 'upload', perPage, totalPages, page, imports, isProfileCompleted: college.isProfileCompleted });
	} else {
		return res.status(401).send({ status: false, message: "Unauthorized" })
	}
});
router.post("/removeDocument", async (req, res) => {
	try {
		const { id } = req.body;
		await CollegeDocuments.deleteOne({ _id: ObjectId(id) })
		return res.status(200).send({ status: true });
	} catch (err) {
		req.flash("error", err.message || "Something went wrong!");
		return res.redirect("back");
	}
});

//change password
router
	.route("/changepassword2")
	.get(auth1, async (req, res) => {
		rePath = res.render(`${req.vPath}/college/setting/changePass`);
		// rePath = res.render(`${req.vPath}/front/login`);
		return rePath;
	})
	.post(auth1, async (req, res) => {
		try {
			const newpassword = req.body.newpassword;
			const oldpassword = req.body.oldpassword;
			const confirmpassword = req.body.confirmpassword;
			if (newpassword !== confirmpassword)
				throw req.ykError("Passwords must be matched ");

			const userData = await User.findOne({ _id: req.session.user._id });
			if (!userData) throw req.ykError("User not found!");

			if (!bcrypt.compareSync(oldpassword, userData.password)) {
				throw req.ykError("Old password is incorrect!");
			}

			const user = bcrypt.hash(newpassword, 10, async function (err, hash) {
				const user = await User.findByIdAndUpdate(
					{ _id: userData._id },
					{
						password: hash,
					}
				);
				if (!user) throw req.ykError("user not matched!");
				req.flash("success", "Password has been changed!");
				req.session.user = null;
				return res.redirect("/admin/login");
			});
		} catch (err) {
			req.flash("error", err.message || "Something went wrong!");
			return res.redirect("back");
		}
	});

//edit profile
router
	.route("/editprofile2")
	.get(auth1, async (req, res) => {
		var user = req.session.user;
		rePath = res.render(`${req.vPath}/college/setting/editProfile`, {
			user,
		});
		// rePath = res.render(`${req.vPath}/front/login`);
		return rePath;
	})
	.post(auth1, async (req, res) => {
		try {
			const email = req.body.email;
			const name = req.body.name;
			var id = req.session.user._id;

			var userData = await User.findOne({ email: email });
			if (!userData)
				throw req.ykError("This email is already registered with us");
			var userData = await User.findByIdAndUpdate(
				{ _id: id },
				{
					// email: email,
					name: name,
				},
				{
					new: true,
				}
			);

			req.flash("success", "Profile updated successfullly");
			req.session.user = userData;
			return res.redirect("back");
		} catch (err) {
			req.flash("error", err.message || "Something went wrong!");
			return res.redirect("back");
		}
	});

function isObjectIdValid(id) {
	return ObjectId.isValid(id) && new ObjectId(id) == id;
}
router.route("/candidate/:id").get(async (req, res) => {
	try {

		let menu = 'myStudents';
		let user = req.session.user;
		const populate = [
			{
				path: "techSkills.id",
				select: "name",
			},
			{
				path: "nonTechSkills.id",
				select: "name",
			},
			{
				path: "experiences.Industry_Name",
				select: "name",
			},
			{
				path: "experiences.SubIndustry_Name",
				select: "name",
			},
			{
				path: "qualifications.Qualification",
				select: "name",
			},
			{
				path: "qualifications.subQualification",
				select: "name",
			},
			{
				path: "qualifications.University",
				select: "name",
			},
			{ path: "locationPreferences.state", select: ["name"] },
			{ path: "locationPreferences.city", select: ["name"] },
			{ path: "state", select: ["name", "stateId"] },
			{ path: "city", select: ["name"] },
		];
		const candidate = await Candidate.findOne({
			_id: req.params.id,
		})
			.populate(populate);

		if (!candidate) {
			req.flash("error", "Candidate not found !");
			return res.redirect("back");
		}

		const qualification = await Qualification.find({ status: true }).sort({ basic: -1 })
		res.render(`${req.vPath}/app/college/studentProfile`, {
			candidate,
			qualification,
			menu
		});
	} catch (err) {
		console.log(err);
		return res.status(500).send({ status: false, message: err })
	}
})
router.route("/myStudents")
	.get(isCollege, async (req, res) => {
		try {
			let menu = 'myStudents';
			let user = req.user;


			const college = await College.findOne(
				{
					_concernPerson: { $elemMatch: { _id: user._id } },
					status: true,
					isDeleted: false,
					place: { $exists: true }
				});
			const qualification = await Qualification.find()
			if (!college || college.isProfileCompleted == false) {
				req.flash('error', 'Kindly fill your College Location');
				return res.render(`${req.vPath}/app/college/myStudents`, { menu, students: [], qualification, count: 0, totalPages: 0, page: 0, isProfileCompleted: false })
			}
			const perPage = 20;
			const p = parseInt(req.query.page);
			const page = p || 1;
			const students = await Candidate.aggregate([
				{
					$unwind: {
						path: '$qualifications'
					}
				},
				{
					$match: {
						'qualifications.collegePlace': {
							"$regex": college.place,
							"$options": "i"
						}
					}
				},
				{
					$sort: {
						'createdAt': -1
					}
				},
				{
					'$facet': {
						metadata: [{ '$count': "total" }],
						data: [{ $skip: perPage * page - perPage }, { $limit: perPage }]
					}
				}
			])

			let count = students[0].metadata[0]?.total
			if (!count) {
				count = 0
			}
			const totalPages = Math.ceil(count / perPage);
			return res.render(`${req.vPath}/app/college/myStudents`, { menu, students, qualification, count, totalPages, page, isProfileCompleted: true })
		}
		catch (err) {
			console.log(err);
			return res.status(500).send({ status: false, message: err })
		}
	})
router.route("/createResume/:id").get(isCollege, authenti, async (req, res) => {
	try {

		let url = `${req.protocol}://${req.get("host")}/candidateForm/${req.params.id}`

		const candidate = await Candidate.findById(req.params.id);

		if (!candidate || !candidate._id) throw req.ykError("No candidate found!");

		let params = {};
		if (process.env.NODE_ENV !== "development") {
			params = {
				executablePath: "/usr/bin/chromium-browser",
			};
		}
		const logo = fs.readFileSync(path.join(__dirname, '../../../public/images/elements/mipie-footer.png'), { encoding: 'base64' });
		const browser = await puppeteer.launch(params);
		const page = await browser.newPage();
		await page.goto(url, { waitUntil: "networkidle2" });
		const data = await page.pdf({
			path: path.join(__dirname, `../../../public/documents/output${req.params.id}.pdf`),
			format: 'A4',
			displayHeaderFooter: true,
			preferCSSPageSize: true,
			headerTemplate: `
	   <div style="display:flex;width:90%;font-size: 10px;padding: 5px 0;margin:auto;">
		 <div style="width:25%;text-align:right"></div>
	   </div>`,
			footerTemplate: `<footer style="margin: auto; width: 100%; border-top:1px solid #666;">
	   <a href = "${baseUrl}">
	   <img width="70%" height="auto" style="float: right; padding-right: 20px; padding-left: 36px; width: 25%" src="data:image/png;base64,${logo}" alt="Pivohub" />
	   </a>
	   </footer>`,
			margin: {
				top: '30px',
				bottom: '50px',
				right: '30px',
				left: '30px',
			},
		});
		await browser.close();

		if (!data) {
			throw req.ykError("Unable to create pdf1");
		}

		req.flash("success", "Create pdf successfully!");

		res.send({
			status: 200,
			uploadData: `${req.protocol}://${req.get("host")}/documents/output${req.params.id
				}.pdf`,
		});
	} catch (err) {
		console.log(err.message);
		req.flash("error", err.message || "Something went wrong!");
		return res.send({ status: false, err });
	}
});

router.route('/uploadTemplates')
	.get(isCollege, async (req, res) => {
		try {
			const collegeDocs = await CollegeDocuments.find({ college: req.session.user.collegeId }, "name path")
			res.render(`${req.vPath}/app/college/uploadTemplates`, { menu: 'uploadTemplates', collegeDocs });
		}
		catch (err) {
			console.log(err)
			return res.status(500).send({ status: false, message: err.message })
		}
	})
	.post([isCollege, authenti], async (req, res) => {
		try {
			const { name, path } = req.body;
			const collegeDocument = await CollegeDocuments.create({
				college: req.session.user.collegeId,
				name,
				path,
			})
			return res.status(200).send({ status: true });
		}
		catch (err) {
			console.log(err);
			return res.send({ status: false, message: err.message })
		}
	})
// router.route("/single").get(auth1, function (req, res) {
router.route("/single").get(isCollege, function (req, res) {
	try {
		const XLSX = require('xlsx');

		// Define headers matching the table structure
		const headers = [
			'Candidate Name',
			'Father Name',
			'Course',
			'Session/Semester',
			'Year (1st/2nd/3rd/4th)',
			'Contact Number',
			'Email',
			'Gender',
			'DOB',


		];

		// Create worksheet data with headers only (sample template)
		const worksheetData = [headers];

		// Create workbook and worksheet
		const worksheet = XLSX.utils.aoa_to_sheet(worksheetData);
		const workbook = XLSX.utils.book_new();
		XLSX.utils.book_append_sheet(workbook, worksheet, 'Sample');

		// Set column widths
		const colWidths = headers.map(header => ({ wch: Math.max(header.length + 5, 20) }));
		worksheet['!cols'] = colWidths;

		// Generate buffer
		const excelBuffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });

		// Set response headers
		res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
		res.setHeader('Content-Disposition', 'attachment; filename=sample.xlsx');

		// Send the file
		res.send(excelBuffer);
	} catch (err) {
		console.error('Error generating sample file:', err);
		// Fallback to static file if dynamic generation fails
		res.download("public/Student.xlsx", function (downloadErr) {
			if (downloadErr) {
				console.log(downloadErr);
				return res.status(500).json({ status: false, message: "Error downloading sample file" });
			}
		});
	}
});
router.post("/courses/add", [isCollege], async (req, res) => {
	try {
		const body = req.body;

		const newCourse = new Course(req.body);
		await newCourse.save();

		// set creator
		body.createdBy = "college";

		// convert string to array
		body.photos = body.photos ? body.photos.split(",") : [];
		body.videos = body.videos ? body.videos.split(",") : [];
		body.testimonialvideos = body.testimonialvideos ? body.testimonialvideos.split(",") : [];

		const course = await Courses.create(body);

		return res.json({ status: true, message: "Course added", data: course });
	} catch (err) {
		console.error("❌ Course Add Error:", err.message);
		return res.status(500).json({ status: false, message: err.message || "Failed to add course" });
	}
});

//Vertical APIS

router.get('/getVerticals', [isCollege], async (req, res) => {

	try {
		let collegeId = req.user.college._id;

		if (!collegeId || !mongoose.Types.ObjectId.isValid(collegeId)) {
			return res.json({
				status: false,
				message: "College not found or invalid"
			});
		}
		if (typeof collegeId !== 'string') { collegeId = new mongoose.Types.ObjectId(collegeId); }

		const verticals = await Vertical.find({ college: collegeId }).sort({ createdAt: -1 });

		return res.json({
			status: true,
			message: "Verticals fetched successfully",
			data: verticals
		});
	} catch (err) {
		console.error("❌ Get Verticals Error:", err.message);
		return res.status(500).json({
			status: false,
			message: err.message || "Failed to fetch verticals"
		});
	}
});

router.post('/addVertical', [isCollege], async (req, res) => {
	try {
		const { formData } = req.body;
		const user = req.user;
		const collegeId = req.user.college._id;


		// Default value handling
		const newVertical = new Vertical({
			name: formData.name,
			description: formData.description,
			status: formData.status !== undefined ? formData.status : true,
			createdBy: user._id,
			college: collegeId,
		});


		const savedVertical = await newVertical.save();

		return res.json({
			status: true,
			message: "Vertical added successfully",
			data: savedVertical
		});

	} catch (err) {
		console.error("❌ Vertical Add Error:", err.message);
		return res.status(500).json({
			status: false,
			message: err.message || "Failed to add vertical"
		});
	}
});
router.put('/editVertical/:id', [isCollege], async (req, res) => {
	try {
		const verticalId = req.params.id;
		const { formData } = req.body;
		const collegeId = req.user.college._id;

		const updated = await Vertical.findByIdAndUpdate(
			verticalId,
			{
				name: formData.name,
				description: formData.description,
				status: formData.status,
				college: collegeId
			},
			{ new: true } // return updated document
		);

		if (!updated) {
			return res.status(404).json({
				status: false,
				message: "Vertical not found"
			});
		}

		return res.json({
			status: true,
			message: "Vertical updated successfully",
			data: updated
		});

	} catch (err) {
		console.error("❌ Edit Vertical Error:", err.message);
		return res.status(500).json({
			status: false,
			message: err.message || "Failed to update vertical"
		});
	}
});

router.delete('/deleteVertical/:id', [isCollege], async (req, res) => {
	try {
		const verticalId = req.params.id;
		const collegeId = req.user.college._id;

		const vertical = await Vertical.findById(verticalId);

		if (!vertical) {
			return res.status(404).json({
				status: false,
				message: "Vertical not found"
			});
		}

		if (vertical.college.toString() !== collegeId.toString()) {
			return res.status(403).json({
				status: false,
				message: "You are not authorized to delete this vertical"
			});
		}


		if (vertical.isApproved) {

			return res.status(403).json({
				status: false,
				message: "You are not authorized to delete this vertical"
			});
		}


		const deleted = await Vertical.findByIdAndDelete(verticalId);

		if (!deleted) {
			return res.status(404).json({
				status: false,
				message: "Vertical not found"
			});
		}

		return res.json({
			status: true,
			message: "Vertical deleted successfully",
			data: deleted
		});

	} catch (err) {
		console.error("❌ Delete Vertical Error:", err.message);
		return res.status(500).json({
			status: false,
			message: err.message || "Failed to delete vertical"
		});
	}
});

/// Project
// POST /api/projects/add
router.post('/add_project', [isCollege], async (req, res) => {
	try {

		let { name, description, vertical, status } = req.body;
		const user = req.user
		const collegeId = req.user.college._id;





		// Basic validation
		if (!name || !vertical) {

			return res.status(400).json({ success: false, message: 'Name and verticalId are required.' });
		}

		const verticalDetails = await Vertical.findById(vertical);

		if (!verticalDetails) {

			return res.status(404).json({
				status: false,
				message: "Vertical not found"
			});
		}

		if (verticalDetails.college.toString() !== collegeId.toString()) {
			return res.status(403).json({
				status: false,
				message: "You are not authorized to add project to this vertical"
			});
		}


		// Create new project document
		const newProject = new Project({
			name,
			description,
			vertical,
			createdBy: user._id,
			status: status !== undefined ? status : 'active',
			college: collegeId,
		});

		const savedProject = await newProject.save();

		return res.status(201).json({ success: true, message: 'Project added successfully', data: savedProject });
	} catch (error) {
		console.error('Error adding project:', error);
		return res.status(500).json({ success: false, message: 'Server error' });
	}
});

router.put('/edit_project/:id', [isCollege], async (req, res) => {
	try {
		const projectId = req.params.id;
		const { name, description, vertical, status } = req.body;
		const user = req.user;
		const collegeId = req.user.college._id;

		const projectDetails = await Project.findById(projectId);
		if (!projectDetails) {
			return res.status(404).json({ success: false, message: 'Project not found.' });
		}

		if (projectDetails.college.toString() !== collegeId.toString()) {
			return res.status(403).json({
				status: false,
				message: "You are not authorized to edit this project"
			});
		}

		// Validation
		if (!name || !vertical) {
			return res.status(400).json({ success: false, message: 'Name and verticalId are required.' });
		}

		// Find project by id
		const project = await Project.findById(projectId);
		if (!project) {
			return res.status(404).json({ success: false, message: 'Project not found.' });
		}

		// Update fields
		project.name = name;
		project.description = description || project.description;
		project.vertical = vertical;
		project.college = collegeId;
		project.status = status !== undefined ? status : project.status;
		project.updatedBy = user._id; // Optional: agar aap update karne wale user ko track karna chahte hain

		const updatedProject = await project.save();

		return res.status(200).json({ success: true, message: 'Project updated successfully', data: updatedProject });
	} catch (error) {
		console.error('Error updating project:', error);
		return res.status(500).json({ success: false, message: 'Server error' });
	}
});

router.delete('/delete_project/:id', [isCollege], async (req, res) => {
	try {
		const projectId = req.params.id;
		const collegeId = req.user.college._id;

		const projectDetails = await Project.findById(projectId);
		if (!projectDetails) {
			return res.status(404).json({ success: false, message: 'Project not found.' });
		}


		if (projectDetails.college.toString() !== collegeId.toString()) {

			return res.status(403).json({
				status: false,
				message: "You are not authorized to delete this project"
			});
		}

		const deletedProject = await Project.findByIdAndDelete(projectId);
		if (!deletedProject) {
			return res.status(404).json({ success: false, message: 'Project not found' });
		}

		return res.status(200).json({ success: true, message: 'Project deleted successfully' });
	} catch (error) {
		console.error('Error deleting project:', error);
		return res.status(500).json({ success: false, message: 'Server error' });
	}
});




router.get('/list-projects', [isCollege], async (req, res) => {
	try {
		let filter = {};
		let collegeId = req.user.college._id;
		let vertical = req.query.vertical;
		if (typeof collegeId !== 'string') { collegeId = new mongoose.Types.ObjectId(collegeId); }
		if (typeof vertical !== 'string') { vertical = new mongoose.Types.ObjectId(vertical); }
		if (vertical) {
			filter.vertical = vertical;
		}
		filter.college = collegeId;

		const projects = await Project.find(filter).sort({ createdAt: -1 });
		res.json({ success: true, data: projects });
	} catch (error) {
		console.error('Error fetching projects:', error);
		res.status(500).json({ success: false, message: 'Server error' });
	}
});

router.get('/list_all_projects', [isCollege], async (req, res) => {
	try {
		const collegeId = req.user.college._id;


		const projects = await Project.find({ status: 'active', college: collegeId }).sort({ createdAt: -1 });
		res.json({ success: true, data: projects });
	} catch (error) {
		console.error('Error fetching projects:', error);
		res.status(500).json({ success: false, message: 'Server error' });
	}
});

//Center Api

// POST /api/centers/add
router.post('/add_canter', [isCollege], async (req, res) => {
	try {
		let { name, location, status, project, hostelName } = req.body;
		const user = req.user; // agar aap authentication middleware laga rahe hain
		const collegeId = req.user.college._id;

		// Validation
		if (!name || !project) {
			return res.status(400).json({ success: false, message: 'Name and project are required.' });
		}

		const projectDetails = await Project.findById(project);

		if (!projectDetails) {
			return res.status(404).json({ success: false, message: 'Project not found.' });
		}

		if (projectDetails.college.toString() !== collegeId.toString()) {
			return res.status(403).json({ success: false, message: 'You are not authorized to add center to this project.' });
		}

		// Ensure project is an array
		const projectArray = Array.isArray(project) ? project : [project];

		if (status === 'active') {
			status = true;
		}
		else {
			status = false;
		}


		const newCenter = new Center({
			name,
			address: location,
			hostelName: typeof hostelName === 'string' ? hostelName.trim() : '',
			status: status,
			project: projectArray,
			createdBy: user ? user._id : null,
			college: collegeId,
		});

		const savedCenter = await newCenter.save();

		res.status(201).json({ success: true, message: 'Center added successfully', data: savedCenter });
	} catch (error) {
		console.error('Error adding center:', error);
		res.status(500).json({ success: false, message: 'Server error' });
	}
});



router.put('/edit_center/:id', [isCollege], async (req, res) => {
	try {
		const { id } = req.params;
		const updateData = req.body;
		const collegeId = req.user.college._id;

		const centerDetails = await Center.findById(id);

		if (!centerDetails) {
			return res.status(404).json({ success: false, message: 'Center not found' });
		}

		if (centerDetails.college.toString() !== collegeId.toString()) {

			return res.status(403).json({ success: false, message: 'You are not authorized to edit this center' });
		}

		updateData.college = collegeId;

		const updatedCenter = await Center.findByIdAndUpdate(id, updateData, { new: true });
		if (!updatedCenter) {
			return res.status(404).json({ success: false, message: 'Center not found' });
		}

		res.json({ success: true, data: updatedCenter });
	} catch (err) {
		console.error(err);
		res.status(500).json({ success: false, message: 'Server error' });
	}
});

router.put('/asign_center/:id', [isCollege], async (req, res) => {
	try {
		const { id } = req.params;
		const { projectId } = req.body; // extract projectId from body
		const collegeId = req.user.college._id;


		if (!projectId) {
			return res.status(400).json({ success: false, message: 'Project ID is required' });
		}

		const projectDetails = await Project.findById(projectId);

		if (!projectDetails) {
			return res.status(404).json({ success: false, message: 'Project not found.' });
		}

		if (projectDetails.college.toString() !== collegeId.toString()) {
			return res.status(403).json({ success: false, message: 'You are not authorized to asign this center to this project' });
		}

		const centerDetails = await Center.findById(id);

		if (centerDetails.college.toString() !== collegeId.toString()) {
			return res.status(403).json({ success: false, message: 'You are not authorized to asign this center to this project' });
		}


		// Use $addToSet instead of $push if you want to avoid duplicates
		const updatedCenter = await Center.findByIdAndUpdate(
			id,
			{ $addToSet: { projects: projectId } }, // pushes projectId into project array if not already present
			{ new: true }
		);

		if (!updatedCenter) {
			return res.status(404).json({ success: false, message: 'Center not found' });
		}

		res.json({ success: true, data: updatedCenter });
	} catch (err) {
		console.error(err);
		res.status(500).json({ success: false, message: 'Server error' });
	}
});

router.put('/remove_project_from_center/:id', async (req, res) => {
	try {
		const { id } = req.params;
		const { projectId } = req.body;
		if (!projectId) {
			return res.status(400).json({ success: false, message: 'Project ID is required' });
		}
		const collegeId = req.user.college._id;

		const centerDetails = await Center.findById(id);

		if (centerDetails.collegeId.toString() !== collegeId.toString()) {
			return res.status(403).json({ success: false, message: 'You are not authorized to remove this project from this center' });
		}


		const updatedCenter = await Center.findByIdAndUpdate(
			id,
			{ $pull: { projects: projectId } }, // removes projectId from the array
			{ new: true }
		);

		if (!updatedCenter) {
			return res.status(404).json({ success: false, message: 'Center not found' });
		}

		res.json({ success: true, data: updatedCenter });
	} catch (err) {
		console.error(err);
		res.status(500).json({ success: false, message: 'Server error' });
	}
});




router.get('/list-centers', [isCollege], async (req, res) => {
	try {
		let collegeId = req.user.college._id;
		let projectId = req.query.projectId;


		if (typeof collegeId !== 'string') { collegeId = new mongoose.Types.ObjectId(collegeId); }


		if (projectId) {
			if (!mongoose.Types.ObjectId.isValid(projectId)) {
				return res.status(400).json({ success: false, message: 'Invalid Project ID' });
			}
			if (typeof projectId !== 'string') { projectId = new mongoose.Types.ObjectId(projectId); }

			const projectDetails = await Project.findById(projectId);
			if (!projectDetails) {
				return res.status(404).json({ success: false, message: 'Project not found.' });
			}
			if (projectDetails.college.toString() !== collegeId.toString()) {
				return res.status(403).json({ success: false, message: 'You are not authorized to list centers for this project' });
			}
			let allCenters = await Center.find({ projects: new mongoose.Types.ObjectId(projectId) }).sort({ createdAt: -1 });
			const centers = allCenters.map(center => {
				const centerObj = center.toObject();
				return {
					...centerObj,
					status: centerObj.status ? "active" : "inactive"
				};
			});
			return res.json({ success: true, data: centers });
		}
		else {
			const allCenters = await Center.find({ status: true, college: collegeId }).sort({ createdAt: -1 });
			const centers = allCenters.map(center => {
				const centerObj = center.toObject();
				return {
					...centerObj,
					status: centerObj.status ? "active" : "inactive"
				};
			});
			return res.json({ success: true, data: centers });
		}


	} catch (error) {
		console.error('Error fetching centers by project:', error);
		res.status(500).json({ success: false, message: 'Server error' });
	}
});

router.get('/list_all_centers', [isCollege], async (req, res) => {
	try {
		const collegeId = req.user.college._id;

		const allCenters = await Center.find({ status: true, college: collegeId }).sort({ createdAt: -1 });
		const centers = allCenters.map(center => {
			const centerObj = center.toObject();
			return {
				...centerObj,
				status: centerObj.status ? "active" : "inactive"
			};
		});

		res.json({ success: true, data: centers });
	} catch (error) {
		console.error('Error fetching centers by project:', error);
		res.status(500).json({ success: false, message: 'Server error' });
	}
});


router.delete('/center_delete/:id', async (req, res) => {
	try {
		const { id } = req.params;

		const deletedCenter = await Center.findByIdAndDelete(id);
		if (!deletedCenter) {
			return res.status(404).json({ success: false, message: 'Center not found' });
		}

		res.json({ success: true, message: 'Center deleted successfully' });
	} catch (err) {
		console.error(err);
		res.status(500).json({ success: false, message: 'Server error' });
	}
});



//lead status change
router.put('/lead/status_change/:id', [isCollege], async (req, res) => {
	try {
		const { id } = req.params;
		const {
			_leadStatus,
			_leadSubStatus,
			remarks,
			followup,  // combined date and time
			googleCalendarEvent = false,
		} = req.body;

		const userId = req.user._id;
		const collegeId = req.college?._id || req.user?.college?._id;
		if (!collegeId) {
			return res.status(400).json({ success: false, message: 'College not found for this user' });
		}

		// Find the AppliedCourse document by ID
		const doc = await AppliedCourses.findById(id);
		if (!doc) {
			return res.status(404).json({ success: false, message: 'AppliedCourse not found' });
		}

		if (_leadStatus) {
			const blocked = await findLeadsBlockedForStatus({
				user: req.user,
				leadIds: [id],
				statusId: _leadStatus,
				substatusId: _leadSubStatus,
			});
			if (blocked.length) {
				return res.status(403).json({
					success: false,
					message: "This status or sub-status is not assigned to the lead's project",
				});
			}
		}

		let actionParts = [];

		// Fetch the current status document (including sub-statuses)
		const oldStatusDoc = await Status.findById(doc._leadStatus).lean();
		const oldStatusTitle = oldStatusDoc ? oldStatusDoc.title : 'Unknown';
		const oldSubStatusTitle = oldStatusDoc?.substatuses?.find(s => s._id.toString() === doc._leadSubStatus?.toString())?.title || 'Unknown';

		// Fetch the new status document (including sub-statuses)
		const newStatusDoc = await Status.findById(_leadStatus).lean();
		const newStatusTitle = newStatusDoc ? newStatusDoc.title : 'Unknown';
		const selectedSubstatus = newStatusDoc?.substatuses?.find(s => s._id.toString() === String(_leadSubStatus));
		const newSubStatusTitle = selectedSubstatus?.title || 'Unknown';
		const followupNotRequired = selectedSubstatus && selectedSubstatus.hasFollowup === false;

		// If lead sub-status is updated, log the change and update the sub-status
		// Logging changes
		if (_leadStatus && doc._leadStatus?.toString() !== String(_leadStatus)) {
			actionParts.push(`Lead status changed from "${oldStatusTitle}" to "${newStatusTitle}"`);
			doc._leadStatus = _leadStatus;
		}

		if (_leadSubStatus && doc._leadSubStatus?.toString() !== String(_leadSubStatus)) {
			actionParts.push(`Lead sub-status changed from "${oldSubStatusTitle}" to "${newSubStatusTitle}"`);
			doc._leadSubStatus = _leadSubStatus;
		}

		// Create/replace planned Call followup only when a followup datetime is sent.
		// Previously every status change marked the last planned followup as done, and
		// skipped creating a new one when the datetime matched — so counselors with an
		// existing followup (like Rinki) lost it while others could still add one.
		let newFollowup = null;
		if (followup) {
			const followupDate = new Date(followup);
			if (Number.isNaN(followupDate.getTime())) {
				return res.status(400).json({ success: false, message: 'Invalid followup date' });
			}

			const lastFollowup = await B2cFollowup
				.findOne({
					appliedCourseId: doc._id,
					status: 'planned',
					$or: [
						{ followUpType: 'Call' },
						{ followUpType: { $exists: false } },
						{ followUpType: null },
					],
				})
				.sort({ followupDate: -1, createdAt: -1 });

			if (lastFollowup) {
				lastFollowup.status = 'done';
				lastFollowup.updatedBy = userId;
				lastFollowup.statusUpdatedAt = new Date();
				await lastFollowup.save();
			}

			newFollowup = new B2cFollowup({
				appliedCourseId: doc._id,
				followupDate,
				remarks,
				status: 'planned',
				counsellorId: userId,
				createdBy: userId,
				collegeId,
				followUpType: 'Call',
			});
			await newFollowup.save();
			doc.followupDate = followupDate;
			doc.followUpCall = newFollowup._id;
			actionParts.push(`Followup updated to ${followupDate.toLocaleString()}`);
		} else if (followupNotRequired) {
			// Substatus has Followup Required = false → close any open planned follow-ups
			const autoCompleteResult = await B2cFollowup.updateMany(
				{ appliedCourseId: doc._id, status: 'planned' },
				{ $set: { status: 'done', updatedBy: userId, statusUpdatedAt: new Date() } }
			);
			const completedCount = autoCompleteResult.modifiedCount || autoCompleteResult.nModified || 0;
			if (completedCount > 0) {
				doc.followupDate = null;
				if (Array.isArray(doc.followups) && doc.followups.length > 0) {
					doc.followups.forEach((f) => {
						if (f?.status === 'Planned') f.status = 'Done';
					});
				}
				actionParts.push('Planned followups auto-marked done (substatus does not require followup)');
			}
		}

		if (googleCalendarEvent && newFollowup && req.user.googleAuthToken?.accessToken) {
			try {
				const googleEvent = await createB2cGoogleCalendarFollowup({
					reqUser: req.user,
					appliedCourseId: doc._id,
					followupDate: newFollowup.followupDate,
					remarks
				});

				if (googleEvent?.event?.id) {
					newFollowup.googleCalendarEventId = googleEvent.event.id;
					await newFollowup.save();
				}

				if (googleEvent?.error) {
					return res.status(400).json({
						success: false,
						message: googleEvent.error
					});
				}
			} catch (googleError) {
				console.error('[Lead Status Change] Google Calendar Error:', googleError);
				return res.status(400).json({
					success: false,
					message: googleError.message || 'Failed to add follow-up to Google Calendar'
				});
			}
		}


		// If remarks are set or updated, log the change and update remarks
		if (applyHumanRemarksToDoc(doc, remarks)) {
			actionParts.push(`Remarks updated`);  // Remarks included in action log
		}

		// If there are no changes, log a generic action
		if (actionParts.length === 0) {
			actionParts.push('No changes made to status or followup');
		}
		// Add a log entry for the update
		// Add a log entry for the update with proper validation
		const newLogEntry = {
			user: userId,
			action: actionParts.join('; '), // Combine all actions in one log message
			remarks: remarks || '', // Optional remarks in the log
			timestamp: new Date() // Add timestamp if your schema supports it
		};



		doc.logs.push(newLogEntry);
		// Save the updated document
		await doc.save();

		await statusLogHelper(id, {
			_statusId: _leadStatus,
			_subStatusId: _leadSubStatus,
		});

		const notifyLead = await loadB2cLeadForEmailNotify(id);
		notifyB2cLeadOwnerAndCoOwner({
			lead: notifyLead || doc,
			changedBy: req.user,
			changeType: 'Lead status updated',
			changeDetails: actionParts.join('; '),
		});

		return res.json({ success: true, data: doc });
	} catch (error) {
		console.error('[Lead Status Change] Error:', error);
		return res.status(500).json({ success: false, message: error.message || 'Internal Server Error' });
	}
});

// Save the B2C milestone chosen on a Won lead, the same way status is stored on the lead.
router.put('/lead/milestone_change/:id', [isCollege], async (req, res) => {
	try {
		const { id } = req.params;
		const milestoneId = req.body._milestone;
		const userId = req.user._id;
		const collegeId = req.user?.college?._id;
		if (!collegeId) {
			return res.status(400).json({ success: false, message: 'College not found for this user' });
		}
		if (!mongoose.Types.ObjectId.isValid(id) || !mongoose.Types.ObjectId.isValid(String(milestoneId || ''))) {
			return res.status(400).json({ success: false, message: 'Invalid lead or milestone' });
		}

		const doc = await AppliedCourses.findById(id)
			.populate('_course', 'project college name')
			.populate('_leadStatus', 'title');
		if (!doc) {
			return res.status(404).json({ success: false, message: 'AppliedCourse not found' });
		}
		if (String(doc._course?.college) !== String(collegeId)) {
			return res.status(403).json({ success: false, message: 'Lead does not belong to this college' });
		}
		const statusTitle = String(doc._leadStatus?.title || '').trim().toLowerCase();
		if (statusTitle !== 'won') {
			return res.status(400).json({ success: false, message: 'Milestone can be set when the lead status is Won' });
		}

		const milestone = await B2cMilestone.findOne({ _id: milestoneId, college: collegeId }).lean();
		if (!milestone) {
			return res.status(404).json({ success: false, message: 'Milestone not found' });
		}

		const projectId = doc._course?.project;
		if (!projectId) {
			return res.status(400).json({ success: false, message: "This lead's course has no project, so it has no milestones" });
		}
		const assigned = await B2cMilestoneAssignment.findOne({
			college: collegeId,
			milestone: milestone._id,
			project: projectId,
		}).select('_id').lean();
		if (!assigned) {
			return res.status(400).json({ success: false, message: "This milestone is not aligned to the lead's project" });
		}

		const savedMilestone = {
			_id: milestone._id,
			title: milestone.title,
			description: milestone.description || '',
		};

		const historyPayload = (rows) => (rows || []).map((row) => ({
			milestone: row.milestone,
			title: row.title || '',
			reachedAt: row.reachedAt || null,
			droppedOut: row.droppedOut === true,
			droppedAt: row.droppedAt || null,
		}));

		await ensureMilestonePositions(collegeId);
		const assignedRows = await B2cMilestoneAssignment.find({
			college: collegeId,
			project: projectId,
		}).sort({ index: 1, createdAt: 1 }).select('milestone').lean();
		const docs = await B2cMilestone.find({
			_id: { $in: assignedRows.map((row) => row.milestone) },
			college: collegeId,
		}).select('_id title').lean();
		const byId = new Map(docs.map((item) => [String(item._id), item]));
		const ordered = assignedRows.map((row) => byId.get(String(row.milestone))).filter(Boolean);
		const orderedIds = ordered.map((item) => String(item._id));

		if (!Array.isArray(doc.milestoneHistory)) doc.milestoneHistory = [];
		const reachedIds = new Set(doc.milestoneHistory.map((row) => String(row.milestone)));
		if (doc._milestone && !reachedIds.has(String(doc._milestone))) {
			const existing = await B2cMilestone.findById(doc._milestone).select('title').lean();
			if (existing) {
				doc.milestoneHistory.push({
					milestone: existing._id,
					title: existing.title || '',
					reachedAt: doc.updatedAt || new Date(),
					reachedBy: userId,
				});
				reachedIds.add(String(existing._id));
			}
		}

		const droppedRow = doc.milestoneHistory.find((row) => row.droppedOut);
		if (droppedRow) {
			return res.status(400).json({
				success: false,
				message: `This lead dropped out from "${droppedRow.title || 'a milestone'}". The next milestone cannot be updated.`,
			});
		}

		const currentRow = doc.milestoneHistory.length
			? doc.milestoneHistory[doc.milestoneHistory.length - 1]
			: null;
		const currentId = currentRow ? String(currentRow.milestone) : '';
		const requestedId = String(milestone._id);

		if (reachedIds.has(requestedId)) {
			if (requestedId === currentId) {
				doc._milestone = milestone._id;
				await doc.save();
				return res.json({
					success: true,
					message: 'Milestone already reached',
					data: { _id: doc._id, _milestone: savedMilestone, milestoneHistory: historyPayload(doc.milestoneHistory) },
				});
			}
			return res.status(400).json({
				success: false,
				message: `"${milestone.title}" is already reached and stays on this lead`,
			});
		}

		const currentPos = currentId ? orderedIds.indexOf(currentId) : -1;
		const nextId = !currentId
			? (orderedIds[0] || '')
			: (currentPos >= 0 ? (orderedIds[currentPos + 1] || '') : (orderedIds.find((itemId) => !reachedIds.has(itemId)) || ''));
		if (!nextId) {
			return res.status(400).json({ success: false, message: 'This lead is already on the last milestone' });
		}
		if (requestedId !== nextId) {
			const nextMilestone = ordered.find((item) => String(item._id) === nextId);
			return res.status(400).json({
				success: false,
				message: `Move only to the next milestone${nextMilestone?.title ? `: ${nextMilestone.title}` : ''}. Earlier milestones stay reached.`,
			});
		}

		const previousTitle = doc.milestoneHistory.length
			? (doc.milestoneHistory[doc.milestoneHistory.length - 1].title || '')
			: '';
		doc.milestoneHistory.push({
			milestone: milestone._id,
			title: milestone.title,
			reachedAt: new Date(),
			reachedBy: userId,
		});
		doc._milestone = milestone._id;
		doc.logs.push({
			user: userId,
			timestamp: new Date(),
			action: previousTitle
				? `Milestone moved from "${previousTitle}" to "${milestone.title}". "${previousTitle}" stays reached.`
				: `Milestone set to "${milestone.title}"`,
			remarks: '',
		});
		await doc.save();

		await statusLogHelper(id, { milestone: milestone._id });

		return res.json({
			success: true,
			message: 'Milestone updated',
			data: { _id: doc._id, _milestone: savedMilestone, milestoneHistory: historyPayload(doc.milestoneHistory) },
		});
	} catch (error) {
		console.error('[Lead Milestone Change] Error:', error);
		return res.status(500).json({ success: false, message: error.message || 'Internal Server Error' });
	}
});

// Mark dropout on one reached milestone. This does not use the admission dropout fields.
router.put('/lead/milestone_dropout/:id', [isCollege], async (req, res) => {
	try {
		const { id } = req.params;
		const requestedMilestoneId = req.body.milestoneId;
		const userId = req.user._id;
		const collegeId = req.user?.college?._id;
		if (!collegeId) {
			return res.status(400).json({ success: false, message: 'College not found for this user' });
		}
		if (!mongoose.Types.ObjectId.isValid(id) || !mongoose.Types.ObjectId.isValid(String(requestedMilestoneId || ''))) {
			return res.status(400).json({ success: false, message: 'Invalid lead or milestone' });
		}

		const doc = await AppliedCourses.findById(id)
			.populate('_course', 'college project')
			.populate('_leadStatus', 'title')
			.populate('_milestone', 'title description');
		if (!doc) {
			return res.status(404).json({ success: false, message: 'AppliedCourse not found' });
		}
		if (String(doc._course?.college) !== String(collegeId)) {
			return res.status(403).json({ success: false, message: 'Lead does not belong to this college' });
		}
		const statusTitle = String(doc._leadStatus?.title || '').trim().toLowerCase();
		if (statusTitle !== 'won') {
			return res.status(400).json({ success: false, message: 'Milestone dropout can be set when the lead status is Won' });
		}

		if (!Array.isArray(doc.milestoneHistory)) doc.milestoneHistory = [];
		const currentMilestoneId = doc._milestone?._id || doc._milestone;
		if (currentMilestoneId && !doc.milestoneHistory.some((item) => String(item.milestone) === String(currentMilestoneId))) {
			doc.milestoneHistory.push({
				milestone: currentMilestoneId,
				title: doc._milestone?.title || '',
				reachedAt: doc.updatedAt || new Date(),
				reachedBy: userId,
				droppedOut: false,
			});
		}

		const milestone = await B2cMilestone.findOne({ _id: requestedMilestoneId, college: collegeId }).select('title description').lean();
		if (!milestone) {
			return res.status(404).json({ success: false, message: 'Milestone not found' });
		}
		const projectId = doc._course?.project;
		if (!projectId) {
			return res.status(400).json({ success: false, message: "This lead's course has no project, so it has no milestones" });
		}
		const assigned = await B2cMilestoneAssignment.findOne({
			college: collegeId,
			milestone: milestone._id,
			project: projectId,
		}).select('_id').lean();
		if (!assigned) {
			return res.status(400).json({ success: false, message: "This milestone is not aligned to the lead's project" });
		}

		let row = doc.milestoneHistory.find((item) => String(item.milestone) === String(milestone._id));
		if (!row) {
			return res.status(400).json({ success: false, message: 'Save this milestone on the lead before marking dropout' });
		}
		const milestoneTitle = row.title || milestone.title || '';
		if (row.droppedOut) {
			return res.status(400).json({
				success: false,
				message: `This lead already dropped out from "${milestoneTitle}"`,
			});
		}

		row.droppedOut = true;
		row.droppedAt = new Date();
		row.droppedBy = userId;
		doc.logs.push({
			user: userId,
			timestamp: new Date(),
			action: `Dropped out from milestone "${row.title || milestoneTitle}". The next milestone cannot be updated.`,
			remarks: '',
		});
		await doc.save();

		return res.json({
			success: true,
			message: `Dropped out from "${row.title || milestoneTitle}"`,
			data: {
				_id: doc._id,
				_milestone: doc._milestone
					? {
						_id: currentMilestoneId,
						title: doc._milestone.title || '',
						description: doc._milestone.description || '',
					}
					: null,
				milestoneHistory: (doc.milestoneHistory || []).map((item) => ({
					milestone: item.milestone,
					title: item.title || '',
					reachedAt: item.reachedAt || null,
					droppedOut: item.droppedOut === true,
					droppedAt: item.droppedAt || null,
				})),
			},
		});
	} catch (error) {
		console.error('[Lead Milestone Dropout] Error:', error);
		return res.status(500).json({ success: false, message: error.message || 'Internal Server Error' });
	}
});

router.put('/lead/bulk_status_change', [isCollege], async (req, res) => {
	try {
		console.log('[Lead Bulk Status Change] Step 1: Request received', { method: req.method, path: req.path });
		const { selectedProfiles, _leadStatus, _leadSubStatus, remarks } = req.body;
		console.log('[Lead Bulk Status Change] Step 2: Body', { selectedCount: selectedProfiles?.length, _leadStatus, _leadSubStatus, hasRemarks: !!remarks });
		if (!selectedProfiles || !_leadStatus || !_leadSubStatus) {
			let missingFields = [];

			if (!selectedProfiles) missingFields.push('selectedProfiles');
			if (!_leadStatus) missingFields.push('_leadStatus');
			if (!_leadSubStatus) missingFields.push('_leadSubStatus');

			console.log('[Lead Bulk Status Change] Step 3: Validation failed', { missingFields });
			return res.status(500).json({
				success: false,
				message: `Missing required fields: ${missingFields.join(', ')}`
			});
		}
		const userId = req.user._id;
		console.log('[Lead Bulk Status Change] Step 3: User', { userId: userId?.toString(), userName: req.user?.name });

		const blocked = await findLeadsBlockedForStatus({
			user: req.user,
			leadIds: selectedProfiles,
			statusId: _leadStatus,
			substatusId: _leadSubStatus,
		});
		if (blocked.length) {
			const names = blocked.map((lead) => lead.name || String(lead._id));
			const shown = names.slice(0, 10).join(', ');
			const more = names.length > 10 ? ` and ${names.length - 10} more` : '';
			return res.status(403).json({
				success: false,
				message: `No leads were updated. This status or sub-status is not assigned to the project of: ${shown}${more}`,
				blockedLeads: blocked,
			});
		}

		// Fetch the new status document (including sub-statuses) only once
		const newStatusDoc = await Status.findById(_leadStatus).lean();
		const newStatusTitle = newStatusDoc ? newStatusDoc.title : 'Unknown';
		const selectedSubstatus = newStatusDoc?.substatuses?.find(s => s._id.toString() === String(_leadSubStatus));
		const newSubStatusTitle = selectedSubstatus?.title || 'Unknown';
		const followupNotRequired = selectedSubstatus && selectedSubstatus.hasFollowup === false;

		// Process profiles in parallel using Promise.all
		const updatePromises = selectedProfiles.map(async (id) => {
			// Find the AppliedCourse document by ID
			const doc = await AppliedCourses.findById(id);
			if (!doc) {
				throw new Error(`AppliedCourse with ID ${id} not found`);
			}

			let actionParts = [];

			// Fetch the old status document (including sub-statuses)
			const oldStatusDoc = await Status.findById(doc._leadStatus).lean();
			const oldStatusTitle = oldStatusDoc ? oldStatusDoc.title : 'Unknown';
			const oldSubStatusTitle = oldStatusDoc?.substatuses?.find(s => s._id.toString() === doc._leadSubStatus?.toString())?.title || 'Unknown';

			// Logging changes
			if (_leadStatus && doc._leadStatus.toString() !== _leadStatus) {
				actionParts.push(`Lead status changed from "${oldStatusTitle}" to "${newStatusTitle}"`);
				doc._leadStatus = _leadStatus;
			}

			if (_leadSubStatus && doc._leadSubStatus.toString() !== _leadSubStatus) {
				actionParts.push(`Lead sub-status changed from "${oldSubStatusTitle}" to "${newSubStatusTitle}"`);
				doc._leadSubStatus = _leadSubStatus;
			}

			if (followupNotRequired) {
				const autoCompleteResult = await B2cFollowup.updateMany(
					{ appliedCourseId: doc._id, status: 'planned' },
					{ $set: { status: 'done', updatedBy: userId, statusUpdatedAt: new Date() } }
				);
				const completedCount = autoCompleteResult.modifiedCount || autoCompleteResult.nModified || 0;
				if (completedCount > 0) {
					doc.followupDate = null;
					actionParts.push('Planned followups auto-marked done (substatus does not require followup)');
				}
			}

			if (doc.followups?.length > 0) {
				const lastFollowup = doc.followups[doc.followups.length - 1];
				if (lastFollowup?.status === 'Planned') {
					lastFollowup.status = 'Done';
				}
			}

			// Update remarks if provided (AI remarks stay on aiRemark)
			if (applyHumanRemarksToDoc(doc, remarks)) {
				actionParts.push(`Remarks updated`);
			}

			// If no changes were made
			if (actionParts.length === 0) {
				actionParts.push('No changes made to status or followup');
			}

			// Add a log entry for the update
			const newLogEntry = {
				user: userId,
				action: actionParts.join('; '),
				remarks: remarks || '',
				timestamp: new Date()
			};


			// Add log entry to the document
			doc.logs.push(newLogEntry);

			// Save the updated document
			const newDocDetails = await doc.save();

			const notifyLead = await loadB2cLeadForEmailNotify(id);
			notifyB2cLeadOwnerAndCoOwner({
				lead: notifyLead || newDocDetails || doc,
				changedBy: req.user,
				changeType: 'Lead status updated',
				changeDetails: actionParts.join('; '),
			});
		});

		// Wait for all updates to complete
		await Promise.all(updatePromises);

		console.log('[Lead Bulk Status Change] Step 4: Success', { updatedCount: selectedProfiles.length });
		return res.json({ success: true, message: 'Status updated successfully' });

	} catch (error) {
		console.error('[Lead Bulk Status Change] Error:', error);
		return res.status(500).json({ success: false, message: 'Internal Server Error' });
	}
});

router.post('/b2c-leads/delete', isCollege, async (req, res) => {
	try {
		const permissionType = req.user?.permissions?.permission_type;
		const canDelete = permissionType === 'Admin'
			|| (permissionType === 'Custom' && req.user?.permissions?.custom_permissions?.can_delete_leads === true);
		if (!canDelete) {
			return res.status(403).json({
				status: false,
				message: 'You do not have permission to delete leads',
			});
		}

		const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
		const uniqueIds = [...new Set(rawIds.map((id) => String(id || '').trim()).filter(Boolean))];
		if (!uniqueIds.length) {
			return res.status(400).json({ status: false, message: 'Select at least one lead' });
		}
		if (uniqueIds.length > 500) {
			return res.status(400).json({ status: false, message: 'Delete up to 500 leads at a time' });
		}
		const invalidId = uniqueIds.find((id) => !mongoose.Types.ObjectId.isValid(id));
		if (invalidId) {
			return res.status(400).json({ status: false, message: 'One or more lead ids are invalid' });
		}

		const college = (req.user?.college && req.user.college._id)
			? req.user.college
			: await College.findOne({ '_concernPerson._id': req.user._id });
		if (!college?._id) {
			return res.status(403).json({ status: false, message: 'College not found' });
		}

		const objectIds = uniqueIds.map((id) => new mongoose.Types.ObjectId(id));
		const collegeId = String(college._id);

		const [courseLeads, jobLeads] = await Promise.all([
			AppliedCourses.find({ _id: { $in: objectIds } })
				.select('_id _course _candidate')
				.populate({ path: '_course', select: 'college' })
				.lean(),
			AppliedJobs.find({
				_id: { $in: objectIds },
				college: college._id,
				isDeleted: { $ne: true },
			}).select('_id _candidate').lean(),
		]);

		const courseIds = courseLeads
			.filter((lead) => lead?._course && String(lead._course.college) === collegeId)
			.map((lead) => lead._id);
		const courseIdSet = new Set(courseIds.map((id) => String(id)));
		const jobIds = jobLeads
			.map((lead) => lead._id)
			.filter((id) => !courseIdSet.has(String(id)));

		if (!courseIds.length && !jobIds.length) {
			return res.status(404).json({
				status: false,
				message: 'No matching leads found for this college',
			});
		}

		const {
			Candidate,
			CandidateVisitCalender,
			SessionAttendance,
			SessionFeedback,
			Placement,
		} = require('../../models');

		const candidateIds = [...courseLeads, ...jobLeads]
			.map((lead) => lead?._candidate)
			.filter(Boolean);
		const removedCourseIdSet = new Set(courseIds.map((id) => String(id)));
		const removedJobIdSet = new Set(jobIds.map((id) => String(id)));

		const [otherCourses, otherJobs] = candidateIds.length
			? await Promise.all([
				AppliedCourses.find({ _candidate: { $in: candidateIds } }).select('_id _candidate').lean(),
				AppliedJobs.find({ _candidate: { $in: candidateIds }, isDeleted: { $ne: true } }).select('_id _candidate').lean(),
			])
			: [[], []];

		const stillHasLead = new Set();
		otherCourses.forEach((lead) => {
			if (!removedCourseIdSet.has(String(lead._id))) stillHasLead.add(String(lead._candidate));
		});
		otherJobs.forEach((lead) => {
			if (!removedJobIdSet.has(String(lead._id))) stillHasLead.add(String(lead._candidate));
		});
		const profileIdsToRemove = [...new Set(candidateIds.map((id) => String(id)))]
			.filter((id) => !stillHasLead.has(id))
			.map((id) => new mongoose.Types.ObjectId(id));

		const [profiles, candidateDocs] = profileIdsToRemove.length
			? await Promise.all([
				CandidateProfile.find({ _id: { $in: profileIdsToRemove } }).select('mobile').lean(),
				Candidate.find({ _id: { $in: profileIdsToRemove } }).select('mobile').lean(),
			])
			: [[], []];

		const mobileValues = [...profiles, ...candidateDocs].flatMap((doc) => {
			const digits = String(doc?.mobile ?? '').replace(/\D/g, '');
			const last10 = digits.length >= 10 ? digits.slice(-10) : digits;
			if (!last10) return [];
			const values = [last10];
			const asNumber = Number(last10);
			if (Number.isSafeInteger(asNumber)) values.push(asNumber);
			return values;
		});

		const tasks = [];
		if (courseIds.length) {
			tasks.push(
				AppliedCourses.deleteMany({ _id: { $in: courseIds } }),
				B2cFollowup.deleteMany({ appliedCourseId: { $in: courseIds } }),
				StatusLogs.deleteMany({ _appliedId: { $in: courseIds } }),
				ReEnquire.deleteMany({ appliedCourse: { $in: courseIds } }),
				CandidateVisitCalender.deleteMany({ appliedCourse: { $in: courseIds } }),
				SessionAttendance.deleteMany({ appliedCourse: { $in: courseIds } }),
				SessionFeedback.deleteMany({ appliedCourse: { $in: courseIds } }),
				Placement.deleteMany({ appliedCourse: { $in: courseIds } }),
			);
		}
		if (jobIds.length) {
			tasks.push(AppliedJobs.deleteMany({ _id: { $in: jobIds }, college: college._id }));
		}
		if (profileIdsToRemove.length) {
			tasks.push(
				CandidateProfile.deleteMany({ _id: { $in: profileIdsToRemove } }),
				Candidate.deleteMany({ _id: { $in: profileIdsToRemove } }),
			);
			if (mobileValues.length) {
				const extraProfiles = await CandidateProfile.find({ mobile: { $in: mobileValues } }).select('_id').lean();
				const extraCandidates = await Candidate.find({ mobile: { $in: mobileValues } }).select('_id').lean();
				const extraIds = [...extraProfiles, ...extraCandidates].map((doc) => doc._id);
				if (extraIds.length) {
					tasks.push(
						CandidateProfile.deleteMany({ _id: { $in: extraIds } }),
						Candidate.deleteMany({ _id: { $in: extraIds } }),
					);
				}
				tasks.push(User.deleteMany({ role: 3, mobile: { $in: mobileValues } }));
			}
		}
		await Promise.all(tasks);

		const deletedIds = [...courseIds, ...jobIds].map((id) => String(id));
		const deletedCount = deletedIds.length;
		return res.json({
			status: true,
			message: deletedCount === 1
				? 'Lead deleted, including the candidate profile and student login'
				: `${deletedCount} leads deleted, including candidate profiles and student logins`,
			deletedCount,
			deletedIds,
			profilesRemoved: profileIdsToRemove.length,
			skippedCount: uniqueIds.length - deletedCount,
		});
	} catch (error) {
		console.error('[B2C lead delete] Error:', error);
		return res.status(500).json({ status: false, message: 'Failed to delete leads' });
	}
});

router.put('/lead/bulk_course_change', [isCollege], async (req, res) => {
	try {
		const { selectedProfiles, courseId, centerId, remarks } = req.body;
		const userId = req.user?._id;
		const collegeId = req.user?.college?._id;

		if (!Array.isArray(selectedProfiles) || selectedProfiles.length === 0) {
			return res.status(400).json({
				success: false,
				message: 'selectedProfiles is required',
			});
		}
		if (!courseId || !mongoose.Types.ObjectId.isValid(courseId)) {
			return res.status(400).json({
				success: false,
				message: 'Valid courseId is required',
			});
		}

		const newCourse = await Courses.findById(courseId).select('name center college').lean();
		if (!newCourse) {
			return res.status(404).json({ success: false, message: 'Course not found' });
		}
		if (collegeId && newCourse.college && String(newCourse.college) !== String(collegeId)) {
			return res.status(403).json({ success: false, message: 'Course does not belong to this college' });
		}

		const courseCenterIds = (newCourse.center || []).map((id) => String(id));
		let newCenterId = null;
		let newCenterName = '';
		if (centerId) {
			if (!mongoose.Types.ObjectId.isValid(centerId)) {
				return res.status(400).json({ success: false, message: 'Invalid centerId' });
			}
			if (courseCenterIds.length && !courseCenterIds.includes(String(centerId))) {
				return res.status(400).json({ success: false, message: 'Selected center does not belong to this course' });
			}
			const centerDoc = await Center.findById(centerId).select('name').lean();
			if (!centerDoc) {
				return res.status(404).json({ success: false, message: 'Center not found' });
			}
			newCenterId = centerDoc._id;
			newCenterName = centerDoc.name || '';
		}

		const results = { updated: 0, skipped: 0, failed: [] };

		const syncCandidateAppliedCourses = async (candidateId, oldCourseId, nextCourseId, nextCenterId) => {
			if (!candidateId || !oldCourseId) return;
			const candidate = await CandidateProfile.findById(candidateId);
			if (!candidate || !Array.isArray(candidate.appliedCourses)) return;

			let changed = false;
			candidate.appliedCourses = candidate.appliedCourses.map((item) => {
				const raw = item?.toObject ? item.toObject() : item;
				if (!raw?.courseId || String(raw.courseId) !== String(oldCourseId)) return item;
				changed = true;
				return {
					...raw,
					courseId: nextCourseId,
					...(nextCenterId ? { centerId: nextCenterId } : {}),
				};
			});
			if (changed) {
				candidate.markModified('appliedCourses');
				await candidate.save();
			}
		};

		for (const id of selectedProfiles) {
			try {
				if (!id || !mongoose.Types.ObjectId.isValid(id)) {
					results.failed.push({ id, reason: 'Invalid lead id' });
					continue;
				}

				const doc = await AppliedCourses.findById(id).populate('_course', 'name').populate('_center', 'name');
				if (!doc) {
					results.failed.push({ id, reason: 'Applied course not found' });
					continue;
				}

				const oldCourseId = doc._course?._id || doc._course;
				const oldCourseName = doc._course?.name || 'Unknown';
				const oldCenterId = doc._center?._id || doc._center;
				const oldCenterName = doc._center?.name || 'Unknown';
				const sameCourse = oldCourseId && String(oldCourseId) === String(courseId);
				const sameCenter = !newCenterId || (oldCenterId && String(oldCenterId) === String(newCenterId));

				if (sameCourse && sameCenter) {
					results.skipped += 1;
					continue;
				}

				if (!sameCourse) {
					const duplicate = await AppliedCourses.findOne({
						_id: { $ne: doc._id },
						_candidate: doc._candidate,
						_course: courseId,
					}).select('_id').lean();
					if (duplicate) {
						results.failed.push({
							id,
							reason: 'Candidate already has this course applied',
						});
						continue;
					}
				}

				const actionParts = [];
				if (!sameCourse) {
					actionParts.push(`Course changed from "${oldCourseName}" to "${newCourse.name}"`);
					doc._course = courseId;
				}

				if (newCenterId) {
					if (!oldCenterId || String(oldCenterId) !== String(newCenterId)) {
						actionParts.push(`Center changed from "${oldCenterName}" to "${newCenterName || 'Unknown'}"`);
						doc._center = newCenterId;
					}
				} else if (oldCenterId && courseCenterIds.length && !courseCenterIds.includes(String(oldCenterId))) {
					actionParts.push(`Center "${oldCenterName}" cleared because it is not valid for the new course`);
					doc._center = null;
				}

				if (applyHumanRemarksToDoc(doc, remarks)) {
					actionParts.push('Remarks updated');
				}

				if (actionParts.length === 0) {
					results.skipped += 1;
					continue;
				}

				doc.logs = Array.isArray(doc.logs) ? doc.logs : [];
				doc.logs.push({
					user: userId,
					action: actionParts.join('; '),
					remarks: remarks || '',
					timestamp: new Date(),
				});

				await doc.save();
				await syncCandidateAppliedCourses(doc._candidate, oldCourseId, courseId, newCenterId || doc._center);

				const notifyLead = await loadB2cLeadForEmailNotify(id);
				notifyB2cLeadOwnerAndCoOwner({
					lead: notifyLead || doc,
					changedBy: req.user,
					changeType: 'Lead course updated',
					changeDetails: actionParts.join('; '),
				});

				results.updated += 1;
			} catch (leadErr) {
				results.failed.push({
					id,
					reason: leadErr?.message || 'Failed to update course',
				});
			}
		}

		return res.json({
			success: true,
			message: `Course updated for ${results.updated} lead(s)`,
			data: {
				...results,
				total: selectedProfiles.length,
			},
		});
	} catch (error) {
		console.error('[Lead Bulk Course Change] Error:', error);
		return res.status(500).json({ success: false, message: 'Internal Server Error' });
	}
});



///courses

router.get('/all_courses', async (req, res) => {
	try {
		const courses = await Courses.find({ status: true, isDeleted: { $ne: true } })
			.populate('trainers', 'name email mobile')
			.populate('vertical', 'name')
			.populate('project', 'name')
			.populate('center', 'name')
			.populate('centerId', 'name')
			.populate('college', 'name')
			.sort({ createdAt: -1 });

		res.json({ success: true, data: courses });
	} catch (error) {
		console.error('Error fetching centers by project:', error);
		res.status(500).json({ success: false, message: 'Server error' });
	}
});

router.get('/all_courses_centerwise', async (req, res) => {
	try {
		const { centerId, projectId } = req.query
		let filter = {
			center: centerId,
			project: projectId,
			isDeleted: { $ne: true },
		}
		if (!centerId || !projectId) {
			return res.status(400).json({ success: false, message: 'centerId and projectId are required.' });

		}
		const courses = await Courses.find(filter)
			.populate('trainers', 'name email mobile')
			.populate('createdBy', 'name email')
			.sort({ createdAt: -1 });
		// Update the 'status' field based on the boolean value

		res.json({ success: true, data: courses });
	} catch (error) {
		console.error('Error fetching centers by project:', error);
		res.status(500).json({ success: false, message: 'Server error' });
	}
});

/** Main courses list for Academic Coordinator session planning (includes courseStructure) */
router.get('/all_coursescopy', async (req, res) => {
	try {
		const courses = await Courses.find({ status: true, isDeleted: { $ne: true } })
			.populate('trainers', 'name email mobile')
			.populate('vertical', 'name')
			.populate('project', 'name')
			.sort({ createdAt: -1 });

		res.json({ success: true, data: courses });
	} catch (error) {
		console.error('Error fetching course list:', error);
		res.status(500).json({ success: false, message: 'Server error' });
	}
});

router.get('/all_coursescopy_centerwise', async (req, res) => {
	try {
		const { centerId, projectId } = req.query;
		if (!centerId || !projectId) {
			return res.status(400).json({ success: false, message: 'centerId and projectId are required.' });
		}

		const courses = await Courses.find({
			center: centerId,
			project: projectId,
			status: true,
			isDeleted: { $ne: true },
		})
			.populate('trainers', 'name email mobile')
			.populate('createdBy', 'name email')
			.populate('vertical', 'name')
			.populate('project', 'name')
			.sort({ createdAt: -1 });

		res.json({ success: true, data: courses });
	} catch (error) {
		console.error('Error fetching center-wise course list:', error);
		res.status(500).json({ success: false, message: 'Server error' });
	}
});

//Batch APi

router.post('/add_batch', isCollege, async (req, res) => {
	try {
		// Destructure the data sent in the request body
		const {
			name,
			startDate,
			description,
			endDate,
			zeroPeriodStartDate,
			zeroPeriodEndDate,
			assessmentDate,
			maxStudents,
			status,
			courseId,
			centerId,

		} = req.body;

		const user = req.user;
		const college = await College.findOne({
			'_concernPerson._id': user._id
		});

		// Validation: Ensure all required fields are provided
		if (!name || !startDate || !endDate || !zeroPeriodStartDate || !zeroPeriodEndDate || !courseId || !centerId) {
			return res.status(400).json({ success: false, message: 'All required fields must be provided' });
		}

		const course = await Courses.findById(courseId).select('center').lean();
		if (!course) {
			return res.status(404).json({ success: false, message: 'Course not found' });
		}

		const assignedCenterIds = [
			...new Set(
				(Array.isArray(course.center) ? course.center : [])
					.map((id) => (id && id._id ? String(id._id) : String(id || '')))
					.filter((id) => mongoose.Types.ObjectId.isValid(id))
			),
		];
		if (assignedCenterIds.length && !assignedCenterIds.includes(String(centerId))) {
			return res.status(400).json({ success: false, message: 'Selected center is not assigned to this course' });
		}

		const savedBatch = await Batch.create({
			name,
			startDate,
			description,
			endDate,
			zeroPeriodStartDate,
			zeroPeriodEndDate,
			assessmentDate: assessmentDate || null,
			maxStudents: maxStudents || 0,
			status: status || 'active',
			courseId,
			centerId,
			createdBy: user._id,
			college: college._id,
		});

		res.status(201).json({
			success: true,
			message: 'Batch created successfully',
			data: savedBatch,
		});
	} catch (error) {
		console.error('Error creating batch:', error);
		res.status(500).json({ success: false, message: 'Server error' });
	}
});

router.put('/update_batch/:id', isCollege, async (req, res) => {
	try {
		const { id } = req.params;
		const {
			name,
			startDate,
			description,
			endDate,
			zeroPeriodStartDate,
			zeroPeriodEndDate,
			assessmentDate,
			maxStudents,
			status,
		} = req.body;

		if (!mongoose.Types.ObjectId.isValid(id)) {
			return res.status(400).json({ success: false, message: 'Invalid batch' });
		}

		const batch = await Batch.findById(id);
		if (!batch) {
			return res.status(404).json({ success: false, message: 'Batch not found' });
		}

		if (!name || !startDate || !endDate || !zeroPeriodStartDate || !zeroPeriodEndDate) {
			return res.status(400).json({ success: false, message: 'All required fields must be provided' });
		}

		batch.name = name;
		batch.description = description || '';
		batch.startDate = startDate;
		batch.endDate = endDate;
		batch.zeroPeriodStartDate = zeroPeriodStartDate;
		batch.zeroPeriodEndDate = zeroPeriodEndDate;
		batch.assessmentDate = assessmentDate || null;
		batch.maxStudents = maxStudents || 0;
		if (status) batch.status = status;

		await batch.save();

		return res.json({
			success: true,
			message: 'Batch updated successfully',
			data: batch,
		});
	} catch (error) {
		console.error('Error updating batch:', error);
		return res.status(500).json({ success: false, message: 'Server error' });
	}
});

// GET API to fetch batches
router.get('/get_batches', isCollege, async (req, res) => {
	try {
		const { centerId, courseId } = req.query;  // Get query params for filtering

		let filter = {};

		if (req.college?._id) {
			filter.college = req.college._id;
		}

		if (centerId) {
			filter.centerId = centerId;
		}

		if (courseId) {
			filter.courseId = courseId;
		}

		// Senior trainers see only batches assigned to them.
		// Admin and academic coordinator see every batch. Field trainers stay limited to their own team list.
		applyBatchListScope(filter, req.user);

		let batches = await Batch.find(filter)
			.populate('seniorTrainer', 'name email')
			.populate('trainers', 'name email mobile permissions.custom_permissions.can_be_senior_trainer permissions.custom_permissions.can_be_trainer')
			.populate('createdBy', 'name email')
			.sort({ createdAt: -1 })
			.lean();

		const seniorBackfill = [];
		batches.forEach((batch) => {
			if (batch.seniorTrainer) return;
			const senior = (batch.trainers || []).find(
				(user) => user?.permissions?.custom_permissions?.can_be_senior_trainer === true
			);
			if (!senior?._id) return;
			batch.seniorTrainer = {
				_id: senior._id,
				name: senior.name || '',
				email: senior.email || '',
			};
			seniorBackfill.push(
				Batch.updateOne(
					{ _id: batch._id, seniorTrainer: null },
					{ $set: { seniorTrainer: senior._id } }
				)
			);
		});
		if (seniorBackfill.length) {
			await Promise.all(seniorBackfill);
		}

		if (req.user?._id && !seesAllTrainingBatches(req.user) && isSeniorTrainer(req.user)) {
			const me = String(req.user._id);
			batches = batches.filter((batch) => {
				const owner = batch.seniorTrainer?._id || batch.seniorTrainer;
				return owner && String(owner) === me;
			});
		}

		const courseIds = [...new Set(batches.map((batch) => String(batch.courseId || '')).filter((id) => mongoose.Types.ObjectId.isValid(id)))];
		const centerIds = [...new Set(batches.map((batch) => String(batch.centerId || '')).filter((id) => mongoose.Types.ObjectId.isValid(id)))];
		const [courses, centers] = await Promise.all([
			courseIds.length ? Courses.find({ _id: { $in: courseIds } }).select('name').lean() : [],
			centerIds.length ? Center.find({ _id: { $in: centerIds } }).select('name').lean() : [],
		]);
		const courseNameById = new Map(courses.map((course) => [String(course._id), course.name || '']));
		const centerNameById = new Map(centers.map((center) => [String(center._id), center.name || '']));
		const data = batches.map((batch) => {
			const senior = batch.seniorTrainer && typeof batch.seniorTrainer === 'object'
				? batch.seniorTrainer
				: null;
			return {
				...batch,
				courseName: courseNameById.get(String(batch.courseId || '')) || '',
				centerName: centerNameById.get(String(batch.centerId || '')) || '',
				seniorTrainerId: senior?._id ? String(senior._id) : (batch.seniorTrainer ? String(batch.seniorTrainer) : ''),
				seniorTrainerName: senior?.name || senior?.email || '',
			};
		});

		res.json({
			success: true,
			data
		});

	} catch (error) {
		console.error('Error fetching batches:', error);
		res.status(500).json({ success: false, message: 'Server error' });
	}
});


//Applied data update api

router.put('/update/:id', isCollege, async (req, res) => {
	try {
		const user = req.user;
		const collegeId = user.college._id;
		const { id } = req.params;
		const updateData = req.body;

		const appliedCourse = await AppliedCourses.findById(id).populate('_course');
		if (!appliedCourse) {
			return res.status(404).json({ success: false, message: "Applied course not found" });
		}

		const resolveUpdateCoOwner = async (rawValue, label) => {
			const coOwnerRaw = rawValue != null ? String(rawValue).trim() : '';
			if (!coOwnerRaw) return null;
			if (!mongoose.Types.ObjectId.isValid(coOwnerRaw)) {
				const err = new Error(`Invalid ${label}`);
				err.statusCode = 400;
				throw err;
			}
			const coOwnerUser = await User.findById(coOwnerRaw).select('_id').lean();
			if (!coOwnerUser) {
				const err = new Error(`${label} not found`);
				err.statusCode = 404;
				throw err;
			}
			return coOwnerUser._id;
		};

		try {
			if (Object.prototype.hasOwnProperty.call(updateData, 'counsellor')) {
				const counsellorRaw = updateData.counsellor != null ? String(updateData.counsellor).trim() : '';
				if (!counsellorRaw) {
					return res.status(400).json({ success: false, message: 'Lead owner (counsellor) is required' });
				}
				if (!mongoose.Types.ObjectId.isValid(counsellorRaw)) {
					return res.status(400).json({ success: false, message: 'Invalid lead owner' });
				}
				const counsellorUser = await User.findById(counsellorRaw).select('_id name').lean();
				if (!counsellorUser) {
					return res.status(404).json({ success: false, message: 'Lead owner not found' });
				}
				updateData.counsellor = counsellorUser._id;
				const oldCounsellorId = appliedCourse.counsellor ? String(appliedCourse.counsellor) : '';
				if (oldCounsellorId !== String(counsellorUser._id)) {
					appliedCourse.leadAssignment = Array.isArray(appliedCourse.leadAssignment)
						? appliedCourse.leadAssignment
						: [];
					appliedCourse.leadAssignment.push({
						_counsellor: counsellorUser._id,
						counsellorName: counsellorUser.name || 'Counselor',
						assignDate: new Date(),
						assignedBy: user._id,
					});
				}
			}
			if (Object.prototype.hasOwnProperty.call(updateData, 'leadCoOwner')) {
				updateData.leadCoOwner = await resolveUpdateCoOwner(updateData.leadCoOwner, 'lead co-owner 1');
			}
			if (Object.prototype.hasOwnProperty.call(updateData, 'leadCoOwner2')) {
				updateData.leadCoOwner2 = await resolveUpdateCoOwner(updateData.leadCoOwner2, 'lead co-owner 2');
			}
		} catch (coOwnerErr) {
			return res.status(coOwnerErr.statusCode || 400).json({
				success: false,
				message: coOwnerErr.message || 'Invalid co-owner',
			});
		}

		// Update fields
		Object.keys(updateData).forEach(key => {
			appliedCourse[key] = updateData[key];
		});

		if (updateData.dropout) {
			appliedCourse.dropoutBy = user._id;
			appliedCourse.dropoutDate = new Date();
		}


		if (typeof updateData.kycStage !== 'undefined' && updateData.kycStage === true) {
			appliedCourse.logs.push({
				user: user._id,
				timestamp: new Date(),
				action: 'Moved to KYC',
				remarks: 'Profile moved to KYC by College'
			});


			const newStatusLogs = await statusLogHelper(id, {
				kycStage: true
			});


		}



		// Add log for Move to Admission List
		if (typeof updateData.admissionDone !== 'undefined' && updateData.admissionDone === true) {
			if (!appliedCourse.admissionDate) {
				appliedCourse.admissionDate = new Date();
			}
			appliedCourse.logs.push({
				user: user._id,
				timestamp: new Date(),
				action: 'Moved to Admission List',
				remarks: 'Profile moved to Admission List by College'
			});


			const newStatusLogs = await statusLogHelper(id, {
				admissionStatus: true
			});



		}

		await appliedCourse.save();

		const notifyLead = await loadB2cLeadForEmailNotify(id);
		const updateKeys = Object.keys(updateData || {}).filter((k) => k !== 'logs');
		notifyB2cLeadOwnerAndCoOwner({
			lead: notifyLead || appliedCourse,
			changedBy: user,
			changeType: 'Lead details updated',
			changeDetails: updateKeys.length
				? `Updated fields: ${updateKeys.join(', ')}`
				: 'Lead details were updated',
		});

		return res.json({ success: true, message: "Profile updated successfully" });
	} catch (err) {
		console.error("Error updating profile:", err);
		return res.status(500).json({ success: false, message: err.message });
	}
});

// missed followup api
router.post('/mark_complete_followup/:id', isCollege, async (req, res) => {
	try {
		const user = req.user;
		const { id } = req.params;
		const b2cFollowup = await B2cFollowup.findOneAndUpdate(
			{ _id: id, status: 'planned' },
			{ $set: { status: 'done', updatedBy: user, statusUpdatedAt: new Date() } },
			{ new: true }
		);

		// console.log("b2cFollowup", b2cFollowup)

		if (!b2cFollowup) {
			return res.status(404).json({ success: false, message: 'Followup not found' });
		}

		const nextPlannedFollowup = await B2cFollowup.findOne({
			appliedCourseId: b2cFollowup.appliedCourseId,
			status: 'planned'
		}).sort({ followupDate: -1, createdAt: -1 }).select('followupDate').lean();

		const newLogEntry = {
			user: user._id,
			action: 'Followup Marked Complete',
			remarks: 'Followup completed successfully',
			timestamp: new Date()
		};

		const appliedcourse = await AppliedCourses.findOneAndUpdate({
			_id: b2cFollowup.appliedCourseId
		},
			{
				$set: { followupDate: nextPlannedFollowup?.followupDate || null },
				$push: { logs: newLogEntry }
			}, { new: true }
		);
		// console.log("appliedcourse", appliedcourse)

		// const newStatusLogs = await statusLogHelper(id, {
		// 	followupCompleted: true
		// });

		const notifyLead = await loadB2cLeadForEmailNotify(b2cFollowup.appliedCourseId);
		notifyB2cLeadOwnerAndCoOwner({
			lead: notifyLead || appliedcourse,
			changedBy: user,
			changeType: 'Follow-up completed',
			changeDetails: 'Followup marked complete',
		});

		return res.json({
			success: true,
			message: "Follow-up marked complete successfully",
			data: {
				b2cFollowup: b2cFollowup
			}
		});

	} catch (err) {
		console.error("Error updating follow-up:", err);
		return res.status(500).json({
			success: false,
			message: "Internal server error",
			error: err.message
		});
	}
});

const parseFollowupLocalDate = (value) => {
	if (!value || value === 'null') return null;
	if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
		const [year, month, day] = value.split('-').map(Number);
		return new Date(year, month - 1, day);
	}
	const parsed = new Date(value);
	return isNaN(parsed.getTime()) ? null : parsed;
};

const resolveFollowupDateRange = (fromDateInput, toDateInput, { useAllTime = false } = {}) => {
	let from = null;
	let to = null;
	const parsedFrom = parseFollowupLocalDate(fromDateInput);
	const parsedTo = parseFollowupLocalDate(toDateInput);

	if (parsedFrom) {
		from = new Date(parsedFrom);
		from.setHours(0, 0, 0, 0);
	}
	if (parsedTo) {
		to = new Date(parsedTo);
		to.setHours(23, 59, 59, 999);
	} else if (from) {
		to = new Date(from);
		to.setHours(23, 59, 59, 999);
	}

	if (!useAllTime && !from) {
		from = new Date();
		from.setHours(0, 0, 0, 0);
	}
	if (!useAllTime && !to) {
		to = new Date();
		to.setHours(23, 59, 59, 999);
	}

	return { from, to };
};

const buildFollowupCounselorMatch = (user, counselorArray, ownerArray = []) => {
	const personIds = [
		...(Array.isArray(ownerArray) ? ownerArray : []),
		...(Array.isArray(counselorArray) ? counselorArray : []),
	].filter(Boolean);
	const uniqueIds = [...new Set(personIds.map((id) => String(id)))];
	if (uniqueIds.length > 0) {
		const ids = toB2cObjectIdList(uniqueIds);
		return {
			$or: [
				{ counsellorId: { $in: ids } },
				{ counsellorId: { $exists: false }, createdBy: { $in: ids } },
				{ counsellorId: null, createdBy: { $in: ids } },
			],
		};
	}
	// Admin and custom users both default to own follow-ups when no person filter.
	return {
		$or: [
			{ counsellorId: user._id },
			{ createdBy: user._id },
		],
	};
};

const buildFollowupDateMatch = (from, to, { useAllTime = false, useActivityFilter = false } = {}) => {
	if (useAllTime || !from || !to) return {};
	if (useActivityFilter) {
		return {
			$or: [
				{ createdAt: { $gte: from, $lte: to } },
				{ statusUpdatedAt: { $gte: from, $lte: to } },
				{ updatedAt: { $gte: from, $lte: to } },
			],
		};
	}
	return { followupDate: { $gte: from, $lte: to } };
};

router.get('/followupcounts', isCollege, async (req, res) => {
	try {

		const user = req.user;

		let { fromDate, toDate, projects, verticals, course, center, counselor, owner, allTime, filterBy, createdFromDate, createdToDate, batch, leadSource } = req.query;
		const useAllTime = allTime === 'true' || allTime === true;
		const useActivityFilter = filterBy === 'activity';

		const { from: rangeFrom, to: rangeTo } = resolveFollowupDateRange(fromDate, toDate, { useAllTime });
		if (!useAllTime && (!rangeFrom || !rangeTo)) {
			return res.status(400).json({ error: 'Invalid fromDate or toDate format' });
		}

		let projectsArray = [];
		let verticalsArray = [];
		let courseArray = [];
		let centerArray = [];
		let counselorArray = [];
		let batchArray = [];

		try {
			if (projects) projectsArray = JSON.parse(projects);
			if (verticals) verticalsArray = JSON.parse(verticals);
			if (course) courseArray = JSON.parse(course);
			if (center) centerArray = JSON.parse(center);
			if (counselor) counselorArray = JSON.parse(counselor);
			if (batch) batchArray = JSON.parse(batch);
		} catch (parseError) {
			console.error('Error parsing filter arrays:', parseError);
		}
		const ownerArray = parseB2cFilterIdArray(owner);
		const leadSourceFilter = await resolveB2cLeadSourceFilter(parseB2cFilterIdArray(leadSource));
		const hasLeadSourceFilter = (leadSourceFilter.registeredByIds?.length || 0) > 0
			|| (leadSourceFilter.candidateIds?.length || 0) > 0;

		({ verticalsArray, projectsArray } = applyB2cAccessKeepingUserWidening(user, {
			projectsArray, verticalsArray, courseArray, centerArray, batchArray
		}));

		let baseMatch = {
			...buildFollowupCounselorMatch(user, counselorArray, ownerArray),
			...buildFollowupDateMatch(rangeFrom, rangeTo, { useAllTime, useActivityFilter }),
		};

		let aggregate = [
			{ $match: baseMatch },
		];

		const needsFollowupJoins = projectsArray.length > 0
			|| verticalsArray.length > 0
			|| courseArray.length > 0
			|| centerArray.length > 0
			|| batchArray.length > 0
			|| Boolean(createdFromDate || createdToDate)
			|| hasLeadSourceFilter;

		if (needsFollowupJoins) {
			aggregate.push(
				{
					$lookup: {
						from: 'appliedcourses',
						localField: 'appliedCourseId',
						foreignField: '_id',
						as: 'appliedCourseId',
						pipeline: [{ $project: { _course: 1, _center: 1, batch: 1, createdAt: 1, registeredBy: 1, _candidate: 1 } }]
					}
				},
				{
					$unwind: {
						path: '$appliedCourseId',
						preserveNullAndEmptyArrays: true
					}
				},
				{
					$lookup: {
						from: 'courses',
						localField: 'appliedCourseId._course',
						foreignField: '_id',
						as: 'courseData',
						pipeline: [{ $project: { project: 1, vertical: 1 } }]
					}
				},
				{
					$unwind: {
						path: '$courseData',
						preserveNullAndEmptyArrays: true
					}
				}
			);

			const additionalMatches = {};
			if (projectsArray.length > 0) {
				additionalMatches['courseData.project'] = { $in: projectsArray.map(id => new mongoose.Types.ObjectId(id)) };
			}
			if (verticalsArray.length > 0) {
				additionalMatches['courseData.vertical'] = { $in: verticalsArray.map(id => new mongoose.Types.ObjectId(id)) };
			}
			if (courseArray.length > 0) {
				additionalMatches['appliedCourseId._course'] = { $in: courseArray.map(id => new mongoose.Types.ObjectId(id)) };
			}
			if (centerArray.length > 0) {
				additionalMatches['appliedCourseId._center'] = { $in: centerArray.map(id => new mongoose.Types.ObjectId(id)) };
			}
			if (batchArray.length > 0) {
				additionalMatches['appliedCourseId.batch'] = { $in: batchArray.map(id => new mongoose.Types.ObjectId(id)) };
			}
			if (createdFromDate || createdToDate) {
				additionalMatches['appliedCourseId.createdAt'] = {};
				if (createdFromDate) {
					additionalMatches['appliedCourseId.createdAt'].$gte = new Date(createdFromDate);
				}
				if (createdToDate) {
					const toDate = new Date(createdToDate);
					toDate.setHours(23, 59, 59, 999);
					additionalMatches['appliedCourseId.createdAt'].$lte = toDate;
				}
			}
			if (hasLeadSourceFilter) {
				applyB2cLeadSourceMatch(additionalMatches, leadSourceFilter, 'appliedCourseId.');
			}
			if (Object.keys(additionalMatches).length > 0) {
				aggregate.push({ $match: additionalMatches });
			}
		}

		aggregate.push({
			$group: {
				_id: {
					status: '$status',
					type: {
						$cond: [
							{ $eq: [{ $toLower: { $ifNull: ['$followUpType', 'Call'] } }, 'visit'] },
							'visit',
							'call',
						],
					},
				},
				count: { $sum: 1 },
			}
		});

		const followupCounts = await B2cFollowup.aggregate(aggregate);

		const emptyBucket = () => ({ done: 0, planned: 0, missed: 0 });
		const byType = {
			call: emptyBucket(),
			visit: emptyBucket(),
		};
		let doneCount = 0
		let plannedCount = 0
		let missedCount = 0

		followupCounts.forEach(item => {
			const typeKey = item?._id?.type === 'visit' ? 'visit' : 'call';
			const statusKey = String(item?._id?.status || '').toLowerCase();
			const countVal = Number(item.count) || 0;
			if (statusKey === 'done' || statusKey === 'planned' || statusKey === 'missed') {
				byType[typeKey][statusKey] += countVal;
			}
			if (statusKey === 'done') {
				doneCount += countVal
			}
			if (statusKey === 'planned') {
				plannedCount += countVal
			}
			if (statusKey === 'missed') {
				missedCount += countVal
			}
		})

		let count = {
			'done': doneCount,
			'planned': plannedCount,
			'missed': missedCount,
			call: byType.call,
			visit: byType.visit,
		}

		// console.log("followupCounts", followupCounts[0])
		return res.json({ success: true, data: count });


	}
	catch (err) {
		console.error("Error fetching followup counts:", err);
		return res.status(500).json({
			success: false,
			message: "Internal server error",
			error: err.message
		});
	}
});

router.get('/followupcounts-by-counselor', isCollege, async (req, res) => {
	try {
		const user = req.user;
		const collegeId = user?.college?._id;

		let { fromDate, toDate, projects, verticals, course, center, counselor, allTime, filterBy } = req.query;
		const useAllTime = allTime === 'true' || allTime === true;
		const useActivityFilter = filterBy === 'activity';

		// Parse dates as local dates when the client sends YYYY-MM-DD (no time component).
		// This prevents timezone shifting when filtering by calendar dates.
		const parseLocalDate = (value) => {
			if (!value) return null;
			// Treat plain YYYY-MM-DD as local midnight
			if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
				const [year, month, day] = value.split('-').map(Number);
				return new Date(year, month - 1, day);
			}
			return new Date(value);
		};

		if (fromDate && fromDate !== 'null') {
			fromDate = parseLocalDate(fromDate);
			if (!fromDate || isNaN(fromDate.getTime())) {
				return res.status(400).json({ success: false, message: "Invalid fromDate format" });
			}
		} else {
			fromDate = new Date();
		}
		fromDate.setHours(0, 0, 0, 0);

		if (toDate && toDate !== 'null') {
			toDate = parseLocalDate(toDate);
			if (!toDate || isNaN(toDate.getTime())) {
				return res.status(400).json({ success: false, message: "Invalid toDate format" });
			}
		} else {
			toDate = new Date();
		}
		toDate.setHours(23, 59, 59, 999);

		let projectsArray = [];
		let verticalsArray = [];
		let courseArray = [];
		let centerArray = [];
		let counselorArray = [];

		try {
			if (projects) projectsArray = JSON.parse(projects);
			if (verticals) verticalsArray = JSON.parse(verticals);
			if (course) courseArray = JSON.parse(course);
			if (center) centerArray = JSON.parse(center);
			if (counselor) counselorArray = JSON.parse(counselor);
		} catch (parseError) {
			console.error('Error parsing filter arrays (followupcounts-by-counselor):', parseError);
		}

		let baseMatch = {};

		// Always restrict to this college, but by default include all counsellors
		if (collegeId && mongoose.Types.ObjectId.isValid(collegeId)) {
			baseMatch.collegeId = new mongoose.Types.ObjectId(collegeId);
		}

		// Counselor filter – when provided, limit to selected counsellors
		if (counselorArray.length > 0) {
			const ids = counselorArray.map(id => new mongoose.Types.ObjectId(id));

			baseMatch.$or = [
				{ counsellorId: { $in: ids } },
				{ counsellorId: { $exists: false }, createdBy: { $in: ids } },
				{ counsellorId: null, createdBy: { $in: ids } }
			];
		}

		// Date filter
		if (useAllTime) {
			// no date restriction
		} else if (useActivityFilter) {
			// Activity mode: created OR status updated in range
			baseMatch.$or = [
				{ createdAt: { $gte: fromDate, $lte: toDate } },
				{ statusUpdatedAt: { $gte: fromDate, $lte: toDate } }
			];
		} else {
			// Default: followup date in range
			baseMatch.followupDate = { $gte: fromDate, $lte: toDate };
		}

		const aggregate = [];

		aggregate.push(
			{ $match: baseMatch },
			{
				$addFields: {
					effectiveCounsellorId: { $ifNull: ['$counsellorId', '$createdBy'] }
				}
			},
			{
				$lookup: {
					from: 'appliedcourses',
					localField: 'appliedCourseId',
					foreignField: '_id',
					as: 'appliedCourseId'
				}
			},
			{
				$unwind: {
					path: '$appliedCourseId',
					preserveNullAndEmptyArrays: true
				}
			},
			{
				$lookup: {
					from: 'courses',
					localField: 'appliedCourseId._course',
					foreignField: '_id',
					as: 'courseData'
				}
			},
			{
				$unwind: {
					path: '$courseData',
					preserveNullAndEmptyArrays: true
				}
			},
			{
				$lookup: {
					from: 'verticals',
					localField: 'courseData.vertical',
					foreignField: '_id',
					as: 'verticalData'
				}
			},
			{
				$unwind: {
					path: '$verticalData',
					preserveNullAndEmptyArrays: true
				}
			},
			{
				$lookup: {
					from: 'projects',
					localField: 'courseData.project',
					foreignField: '_id',
					as: 'projectData'
				}
			},
			{
				$unwind: {
					path: '$projectData',
					preserveNullAndEmptyArrays: true
				}
			},
			{
				$lookup: {
					from: 'centers',
					localField: 'appliedCourseId._center',
					foreignField: '_id',
					as: 'centerData'
				}
			},
			{
				$unwind: {
					path: '$centerData',
					preserveNullAndEmptyArrays: true
				}
			},
			{
				$lookup: {
					from: 'users',
					localField: 'effectiveCounsellorId',
					foreignField: '_id',
					as: 'counselorData'
				}
			},
			{
				$unwind: {
					path: '$counselorData',
					preserveNullAndEmptyArrays: true
				}
			}
		);

		// Apply multi-select filters (projects / verticals / course / center)
		let additionalMatches = {};

		if (projectsArray.length > 0) {
			additionalMatches['courseData.project'] = { $in: projectsArray.map(id => new mongoose.Types.ObjectId(id)) };
		}

		if (verticalsArray.length > 0) {
			additionalMatches['courseData.vertical'] = { $in: verticalsArray.map(id => new mongoose.Types.ObjectId(id)) };
		}

		if (courseArray.length > 0) {
			additionalMatches['courseData._id'] = { $in: courseArray.map(id => new mongoose.Types.ObjectId(id)) };
		}

		if (centerArray.length > 0) {
			additionalMatches['centerData._id'] = { $in: centerArray.map(id => new mongoose.Types.ObjectId(id)) };
		}

		if (Object.keys(additionalMatches).length > 0) {
			aggregate.push({ $match: additionalMatches });
		}

		// Group by counsellor + status
		aggregate.push(
			{
				$group: {
					_id: {
						counselorId: '$effectiveCounsellorId',
						counselorName: '$counselorData.name',
						status: '$status'
					},
					count: { $sum: 1 }
				}
			},
			{
				$group: {
					_id: {
						counselorId: '$_id.counselorId',
						counselorName: '$_id.counselorName'
					},
					done: {
						$sum: {
							$cond: [{ $eq: ['$_id.status', 'done'] }, '$count', 0]
						}
					},
					planned: {
						$sum: {
							$cond: [{ $eq: ['$_id.status', 'planned'] }, '$count', 0]
						}
					},
					missed: {
						$sum: {
							$cond: [{ $eq: ['$_id.status', 'missed'] }, '$count', 0]
						}
					}
				}
			},
			{
				$project: {
					_id: 0,
					counselorId: '$_id.counselorId',
					counselorName: '$_id.counselorName',
					done: 1,
					planned: 1,
					missed: 1,
					total: { $add: ['$done', '$planned', '$missed'] }
				}
			},
			{
				$sort: {
					counselorName: 1
				}
			}
		);

		const rows = await B2cFollowup.aggregate(aggregate);

		return res.json({
			success: true,
			data: rows || []
		});
	} catch (err) {
		console.error("Error fetching followup counts by counselor:", err);
		return res.status(500).json({
			success: false,
			message: "Internal server error",
			error: err.message
		});
	}
});



//KYC Leads

// router.route("/kycCandidates").get(isCollege, async (req, res) => {
// 	try {
// 		const user = req.user;
// 		let teamMembers = await getAllTeamMembers(user._id);

// 		const college = await College.findOne({
// 			'_concernPerson._id': user._id
// 		});

// 		const page = parseInt(req.query.page) || 1;
// 		const limit = parseInt(req.query.limit) || 50;
// 		const skip = (page - 1) * limit;

// 		// Extract ALL filter parameters from query (same as appliedCandidates)
// 		const {
// 			name,
// 			courseType,
// 			status,
// 			kyc,
// 			leadStatus,
// 			sector,
// 			createdFromDate,
// 			createdToDate,
// 			modifiedFromDate,
// 			modifiedToDate,
// 			nextActionFromDate,
// 			nextActionToDate,
// 			// Multi-select filters (these come as JSON strings)
// 			projects,
// 			verticals,
// 			course,
// 			center,
// 			counselor
// 		} = req.query;

// 		// Parse multi-select filter values
// 		let projectsArray = [];
// 		let verticalsArray = [];
// 		let courseArray = [];
// 		let centerArray = [];
// 		let counselorArray = [];

// 		try {
// 			if (projects) projectsArray = JSON.parse(projects);
// 			if (verticals) verticalsArray = JSON.parse(verticals);
// 			if (course) courseArray = JSON.parse(course);
// 			if (center) centerArray = JSON.parse(center);
// 			if (counselor) counselorArray = JSON.parse(counselor);
// 		} catch (parseError) {
// 			console.error('Error parsing filter arrays:', parseError);
// 		}

// 		if (counselorArray.length > 0) {
// 			teamMembers = counselorArray;
// 		}

// 		let allFilteredResults = [];

// 		for (let member of teamMembers) {
// 			// Build aggregation pipeline
// 			let aggregationPipeline = [];

// 			if (typeof member === 'string') {
// 				member = new mongoose.Types.ObjectId(member);
// 			}

// 			// Base match stage - Modified to handle KYC logic differently
// 			let baseMatchStage = {
// 				kycStage: { $in: [true] },
// 				$or: [
// 					{ registeredBy: member },
// 					{
// 						$expr: {
// 							$eq: [
// 								{ $arrayElemAt: ["$leadAssignment._counsellor", -1] },
// 								member
// 							]
// 						}
// 					}
// 				]
// 			};

// 			// Add date filters to base match
// 			if (createdFromDate || createdToDate) {
// 				baseMatchStage.createdAt = {};
// 				if (createdFromDate) {
// 					baseMatchStage.createdAt.$gte = new Date(createdFromDate);
// 				}
// 				if (createdToDate) {
// 					const toDate = new Date(createdToDate);
// 					toDate.setHours(23, 59, 59, 999);
// 					baseMatchStage.createdAt.$lte = toDate;
// 				}
// 			}

// 			if (modifiedFromDate || modifiedToDate) {
// 				baseMatchStage.updatedAt = {};
// 				if (modifiedFromDate) {
// 					baseMatchStage.updatedAt.$gte = new Date(modifiedFromDate);
// 				}
// 				if (modifiedToDate) {
// 					const toDate = new Date(modifiedToDate);
// 					toDate.setHours(23, 59, 59, 999);
// 					baseMatchStage.updatedAt.$lte = toDate;
// 				}
// 			}

// 			if (nextActionFromDate || nextActionToDate) {
// 				baseMatchStage.followupDate = {};
// 				if (nextActionFromDate) {
// 					baseMatchStage.followupDate.$gte = new Date(nextActionFromDate);
// 				}
// 				if (nextActionToDate) {
// 					const toDate = new Date(nextActionToDate);
// 					toDate.setHours(23, 59, 59, 999);
// 					baseMatchStage.followupDate.$lte = toDate;
// 				}
// 			}


// 			if (leadStatus) {
// 				baseMatchStage._leadStatus = new mongoose.Types.ObjectId(leadStatus);
// 			}

// 			// Add base match stage
// 			aggregationPipeline.push({ $match: baseMatchStage });

// 			// Lookup stages for all related collections
// 			aggregationPipeline.push(
// 				// Course lookup with sectors, vertical, project population
// 				{
// 					$lookup: {
// 						from: 'courses',
// 						localField: '_course',
// 						foreignField: '_id',
// 						as: '_course',
// 						pipeline: [
// 							{
// 								$lookup: {
// 									from: 'sectors',
// 									localField: 'sectors',
// 									foreignField: '_id',
// 									as: 'sectors'
// 								}
// 							},
// 							{
// 								$lookup: {
// 									from: 'verticals',
// 									localField: 'vertical',
// 									foreignField: '_id',
// 									as: 'vertical'
// 								}
// 							},
// 							{
// 								$lookup: {
// 									from: 'projects',
// 									localField: 'project',
// 									foreignField: '_id',
// 									as: 'project'
// 								}
// 							}
// 						]
// 					}
// 				},
// 				{ $unwind: '$_course' },

// 				// Lead Status lookup
// 				{
// 					$lookup: {
// 						from: 'status',
// 						localField: '_leadStatus',
// 						foreignField: '_id',
// 						as: '_leadStatus'
// 					}
// 				},
// 				{ $unwind: { path: '$_leadStatus', preserveNullAndEmptyArrays: true } },

// 				// Center lookup
// 				{
// 					$lookup: {
// 						from: 'centers',
// 						localField: '_center',
// 						foreignField: '_id',
// 						as: '_center'
// 					}
// 				},
// 				{ $unwind: { path: '$_center', preserveNullAndEmptyArrays: true } },

// 				// Registered By lookup
// 				{
// 					$lookup: {
// 						from: 'users',
// 						localField: 'registeredBy',
// 						foreignField: '_id',
// 						as: 'registeredBy'
// 					}
// 				},
// 				{ $unwind: { path: '$registeredBy', preserveNullAndEmptyArrays: true } },

// 				// Candidate lookup with applied courses
// 				{
// 					$lookup: {
// 						from: 'candidateprofiles',
// 						localField: '_candidate',
// 						foreignField: '_id',
// 						as: '_candidate',
// 						pipeline: [
// 							{
// 								$lookup: {
// 									from: 'appliedcourses',
// 									localField: '_appliedCourses',
// 									foreignField: '_id',
// 									as: '_appliedCourses',
// 									pipeline: [
// 										{
// 											$lookup: {
// 												from: 'courses',
// 												localField: '_course',
// 												foreignField: '_id',
// 												as: '_course'
// 											}
// 										},
// 										{
// 											$lookup: {
// 												from: 'users',
// 												localField: 'registeredBy',
// 												foreignField: '_id',
// 												as: 'registeredBy'
// 											}
// 										},
// 										{
// 											$lookup: {
// 												from: 'centers',
// 												localField: '_center',
// 												foreignField: '_id',
// 												as: '_center'
// 											}
// 										},
// 										{
// 											$lookup: {
// 												from: 'status',
// 												localField: '_leadStatus',
// 												foreignField: '_id',
// 												as: '_leadStatus'
// 											}
// 										}
// 									]
// 								}
// 							}
// 						]
// 					}
// 				},
// 				{ $unwind: { path: '$_candidate', preserveNullAndEmptyArrays: true } },

// 				// Logs lookup
// 				{
// 					$lookup: {
// 						from: 'users',
// 						localField: 'logs.user',
// 						foreignField: '_id',
// 						as: 'logUsers'
// 					}
// 				},
// 				{
// 					$addFields: {
// 						logs: {
// 							$map: {
// 								input: "$logs",
// 								as: "log",
// 								in: {
// 									$mergeObjects: [
// 										"$$log",
// 										{
// 											user: {
// 												$arrayElemAt: [
// 													{
// 														$filter: {
// 															input: "$logUsers",
// 															cond: { $eq: ["$$this._id", "$$log.user"] }
// 														}
// 													},
// 													0
// 												]
// 											}
// 										}
// 									]
// 								}
// 							}
// 						}
// 					}
// 				}
// 			);

// 			// Filter by college
// 			aggregationPipeline.push({
// 				$match: {
// 					'_course.college': college._id
// 				}
// 			});

// 			// NEW: Add KYC filter logic based on docs required
// 			if (kyc !== undefined && kyc !== '') {
// 				let kycMatchStage = {};

// 				if (kyc === 'true' || kyc === true) {
// 					// For kyc=true: Include all candidates (with or without required docs)
// 					kycMatchStage = {
// 						$or: [
// 							// Candidates with kyc=true
// 							{ kyc: true },
// 							// Candidates whose course has no required docs (regardless of kyc status)
// 							{
// 								$or: [
// 									{ '_course.docsRequired': { $exists: false } },
// 									{ '_course.docsRequired': { $size: 0 } },
// 									{ '_course.docsRequired': null }
// 								]
// 							}
// 						]
// 					};
// 				} else if (kyc === 'false' || kyc === false) {
// 					// For kyc=false: Only include candidates whose course has required docs and kyc=false
// 					kycMatchStage = {
// 						kyc: false,
// 						'_course.docsRequired': {
// 							$exists: true,
// 							$ne: null,
// 							$not: { $size: 0 }
// 						}
// 					};
// 				}

// 				aggregationPipeline.push({ $match: kycMatchStage });
// 			} else {
// 				// Default behavior when no kyc filter is specified
// 				aggregationPipeline.push({
// 					$match: {
// 						kyc: { $in: [false] }
// 					}
// 				});
// 			}

// 			// Apply additional filters based on populated data
// 			let additionalMatches = {};

// 			// Course type filter
// 			if (courseType) {
// 				additionalMatches['_course.courseFeeType'] = { $regex: new RegExp(courseType, 'i') };
// 			}

// 			// Sector filter (multi-select - using projects array)
// 			if (projectsArray.length > 0) {
// 				additionalMatches['_course.sectors._id'] = { $in: projectsArray.map(id => new mongoose.Types.ObjectId(id)) };
// 			}

// 			// Verticals filter (multi-select)
// 			if (verticalsArray.length > 0) {
// 				additionalMatches['_course.vertical._id'] = { $in: verticalsArray.map(id => new mongoose.Types.ObjectId(id)) };
// 			}

// 			// Course filter (multi-select)
// 			if (courseArray.length > 0) {
// 				additionalMatches['_course._id'] = { $in: courseArray.map(id => new mongoose.Types.ObjectId(id)) };
// 			}

// 			// Center filter (multi-select)
// 			if (centerArray.length > 0) {
// 				additionalMatches['_center._id'] = { $in: centerArray.map(id => new mongoose.Types.ObjectId(id)) };
// 			}

// 			// Name search filter
// 			if (name && name.trim()) {
// 				const searchTerm = name.trim();
// 				const searchRegex = new RegExp(searchTerm, 'i');

// 				additionalMatches.$or = additionalMatches.$or ? [
// 					...additionalMatches.$or,
// 					{ '_candidate.name': searchRegex },
// 					{ '_candidate.mobile': parseInt(searchTerm) || searchTerm }, // Try both number and string
// 					{ '_candidate.email': searchRegex }
// 				] : [
// 					{ '_candidate.name': searchRegex },
// 					{ '_candidate.mobile': parseInt(searchTerm) || searchTerm },
// 					{ '_candidate.email': searchRegex }
// 				];
// 			}

// 			// Add additional match stage if any filters are applied
// 			if (Object.keys(additionalMatches).length > 0) {
// 				aggregationPipeline.push({ $match: additionalMatches });
// 			}

// 			// Sort by creation date
// 			aggregationPipeline.push({
// 				$sort: { updatedAt: -1 }
// 			});

// 			// Execute aggregation
// 			const response = await AppliedCourses.aggregate(aggregationPipeline);

// 			// Add unique results to the main array
// 			response.forEach(doc => {
// 				if (!allFilteredResults.some(existingDoc => existingDoc._id.toString() === doc._id.toString())) {
// 					allFilteredResults.push(doc);
// 				}
// 			});
// 		}

// 		// Process results for document counts and other formatting
// 		const results = allFilteredResults.map(doc => {
// 			let selectedSubstatus = null;

// 			if (doc._leadStatus && doc._leadStatus.substatuses && doc._leadSubStatus) {
// 				selectedSubstatus = doc._leadStatus.substatuses.find(
// 					sub => sub._id.toString() === doc._leadSubStatus.toString()
// 				);
// 			}

// 			// Process sectors to show first sector name
// 			const firstSectorName = doc._course?.sectors?.[0]?.name || 'N/A';
// 			if (doc._course) {
// 				doc._course.sectors = firstSectorName;
// 			}

// 			const requiredDocs = doc._course?.docsRequired || [];
// 			const uploadedDocs = doc.uploadedDocs || [];

// 			// Map uploaded docs by docsId for quick lookup
// 			const uploadedDocsMap = {};
// 			uploadedDocs.forEach(d => {
// 				if (d.docsId) uploadedDocsMap[d.docsId.toString()] = d;
// 			});

// 			let combinedDocs = [];

// 			if (requiredDocs) {
// 				// Create a merged array with both required docs and uploaded docs info
// 				combinedDocs = requiredDocs.map(reqDoc => {
// 					// Convert Mongoose document to plain object
// 					const docObj = reqDoc.toObject ? reqDoc.toObject() : reqDoc;

// 					const isDocApproved = uploadedDocs.some(uploadDoc => uploadDoc.docsId.toString() === docObj._id.toString() && uploadDoc.status === "Verified");

// 					// Find matching uploaded docs for this required doc
// 					const matchingUploads = uploadedDocs.filter(
// 						uploadDoc => uploadDoc.docsId.toString() === docObj._id.toString()
// 					)

// 					return {
// 						_id: docObj._id,
// 						Name: docObj.Name || 'Document',
// 						mandatory: docObj.mandatory,
// 						status: isDocApproved,
// 						description: docObj.description || '',
// 						uploads: matchingUploads || []
// 					};
// 				});
// 			}

// 			// Prepare combined docs array for legacy compatibility
// 			const allDocs = requiredDocs.map(reqDoc => {
// 				const uploadedDoc = uploadedDocsMap[reqDoc._id.toString()];
// 				if (uploadedDoc) {
// 					return {
// 						...uploadedDoc,
// 						Name: reqDoc.Name,
// 						mandatory: reqDoc.mandatory,
// 						_id: reqDoc._id
// 					};
// 				} else {
// 					return {
// 						docsId: reqDoc._id,
// 						Name: reqDoc.Name,
// 						mandatory: reqDoc.mandatory,
// 						status: "Not Uploaded",
// 						fileUrl: null,
// 						reason: null,
// 						verifiedBy: null,
// 						verifiedDate: null,
// 						uploadedAt: null
// 					};
// 				}
// 			});

// 			// Count calculations
// 			let verifiedCount = 0;
// 			let RejectedCount = 0;
// 			let pendingVerificationCount = 0;
// 			let notUploadedCount = 0;
// 			let mandatoryCount = 0;

// 			allDocs.forEach(doc => {
// 				if (doc.status === "Verified") verifiedCount++;
// 				else if (doc.mandatory) mandatoryCount++;
// 				else if (doc.status === "Rejected") RejectedCount++;
// 				else if (doc.status === "Pending") pendingVerificationCount++;
// 				else if (doc.status === "Not Uploaded") notUploadedCount++;
// 			});

// 			const totalRequired = allDocs.length;
// 			const uploadedCount = allDocs.filter(doc => doc.status !== "Not Uploaded").length;
// 			const uploadPercentage = totalRequired > 0
// 				? Math.round((uploadedCount / totalRequired) * 100)
// 				: 0;

// 			return {
// 				...doc,
// 				selectedSubstatus,
// 				uploadedDocs: combinedDocs,
// 				docCounts: {
// 					totalRequired,
// 					mandatoryCount,
// 					RejectedCount,
// 					uploadedCount,
// 					verifiedCount,
// 					pendingVerificationCount,
// 					notUploadedCount,
// 					uploadPercentage
// 				}
// 			};
// 		});

// 		// Calculate KYC specific counts
// 		const totalCount = results.length;
// 		const pendingKycCount = results.filter(doc => doc.kycStage === true && doc.kyc === false).length;
// 		const doneKycCount = results.filter(doc => doc.kyc === true).length;

// 		// Calculate CRM filter counts (if needed for additional status filters)
// 		const crmFilterCounts = await calculateKycFilterCounts(teamMembers, college._id, {
// 			name,
// 			courseType,
// 			sector,
// 			createdFromDate,
// 			createdToDate,
// 			modifiedFromDate,
// 			modifiedToDate,
// 			nextActionFromDate,
// 			nextActionToDate,
// 			projectsArray,
// 			verticalsArray,
// 			courseArray,
// 			centerArray,
// 			counselorArray
// 		});

// 		// Apply pagination
// 		const paginatedResult = results.slice(skip, skip + limit);

// 		res.status(200).json({
// 			success: true,
// 			count: paginatedResult.length,
// 			page,
// 			limit,
// 			pendingKycCount,
// 			doneKycCount,
// 			totalCount,
// 			totalPages: Math.ceil(totalCount / limit),
// 			data: paginatedResult,
// 			crmFilterCounts
// 		});

// 	} catch (err) {
// 		console.error(err);
// 		res.status(500).json({
// 			success: false,
// 			message: "Server Error"
// 		});
// 	}
// });

router.route("/kycCandidates").get(isCollege, async (req, res) => {
	try {
		const user = req.user;
		let teamMembers = [user._id];


		const college = await College.findOne({
			'_concernPerson._id': user._id
		});

		const page = parseInt(req.query.page) || 1;
		const limit = parseInt(req.query.limit) || 50;
		const skip = (page - 1) * limit;

		// Extract ALL filter parameters from query (same as appliedCandidates)
		const {
			name,
			courseType,
			status,
			kyc,
			kycBucket,
			leadStatus,
			sector,
			createdFromDate,
			createdToDate,
			modifiedFromDate,
			modifiedToDate,
			nextActionFromDate,
			nextActionToDate,
			// Multi-select filters (these come as JSON strings)
			projects,
			verticals,
			course,
			center,
			counselor,
			owner,
			batch,
			leadSource
		} = req.query;

		// Parse multi-select filter values
		let projectsArray = [];
		let verticalsArray = [];
		let courseArray = [];
		let centerArray = [];
		let counselorArray = [];
		let batchArray = [];

		try {
			if (projects) projectsArray = JSON.parse(projects);
			if (verticals) verticalsArray = JSON.parse(verticals);
			if (course) courseArray = JSON.parse(course);
			if (center) centerArray = JSON.parse(center);
			if (counselor) counselorArray = JSON.parse(counselor);
			if (batch) batchArray = JSON.parse(batch);
		} catch (parseError) {
			console.error('Error parsing filter arrays:', parseError);
		}
		const ownerArray = parseB2cFilterIdArray(owner);
		const leadSourceFilter = await resolveB2cLeadSourceFilter(parseB2cFilterIdArray(leadSource));
		const hasPersonFilter = ownerArray.length > 0 || counselorArray.length > 0;

		let userSelectedWideningFilter;
		({ verticalsArray, projectsArray, userSelectedWideningFilter } = applyB2cAccessKeepingUserWidening(user, {
			projectsArray, verticalsArray, courseArray, centerArray, batchArray, name
		}));

		teamMembers = hasPersonFilter
			? []
			: await resolveB2cOwnershipTeamMembers(user, counselorArray, {
				userSelectedWideningFilter,
				searchAllLeads: isB2cQuickSearch(name),
			});

		// Build aggregation pipeline
		let aggregationPipeline = [];
		let teamMemberIds = [];


		if (teamMembers?.length > 0) {
			teamMemberIds = teamMembers.map(member =>
				typeof member === 'string' ? new mongoose.Types.ObjectId(member) : member
			);
		}

		// Base match stage - Modified to handle KYC logic differently
		let baseMatchStage = {
			kycStage: { $in: [true] },

		};

		applyB2cLeadOwnershipToMatch(baseMatchStage, {
			teamMemberIds,
			ownerIds: ownerArray,
			counselorIds: ownerArray.length > 0 ? [] : counselorArray,
		});

		// Add date filters to base match
		if (createdFromDate || createdToDate) {
			baseMatchStage.createdAt = {};
			if (createdFromDate) {
				baseMatchStage.createdAt.$gte = new Date(createdFromDate);
			}
			if (createdToDate) {
				const toDate = new Date(createdToDate);
				toDate.setHours(23, 59, 59, 999);
				baseMatchStage.createdAt.$lte = toDate;
			}
		}
		if (modifiedFromDate || modifiedToDate) {
			baseMatchStage.updatedAt = {};
			if (modifiedFromDate) {
				baseMatchStage.updatedAt.$gte = new Date(modifiedFromDate);
			}
			if (modifiedToDate) {
				const toDate = new Date(modifiedToDate);
				toDate.setHours(23, 59, 59, 999);
				baseMatchStage.updatedAt.$lte = toDate;
			}
		}

		if (nextActionFromDate || nextActionToDate) {
			baseMatchStage.followupDate = {};
			if (nextActionFromDate) {
				baseMatchStage.followupDate.$gte = new Date(nextActionFromDate);
			}
			if (nextActionToDate) {
				const toDate = new Date(nextActionToDate);
				toDate.setHours(23, 59, 59, 999);
				baseMatchStage.followupDate.$lte = toDate;
			}
		}


		if (leadStatus) {
			baseMatchStage._leadStatus = new mongoose.Types.ObjectId(leadStatus);
		}

		applyB2cLeadSourceMatch(baseMatchStage, leadSourceFilter);

		// Filter by KYC status when tab is "Pending for Documents" (kyc=false) or "Verified" (kyc=true)
		if (kyc !== undefined && kyc !== '' && String(kyc).toLowerCase() !== 'all') {
			baseMatchStage.kyc = kyc === 'true' || kyc === true;
		}

		// Add base match stage
		aggregationPipeline.push({ $match: baseMatchStage });

		// Lookup stages for all related collections
		aggregationPipeline.push(
			// Course lookup with sectors, vertical, project population
			{
				$lookup: {
					from: 'courses',
					localField: '_course',
					foreignField: '_id',
					as: '_course',
					pipeline: [
						{
							$lookup: {
								from: 'sectors',
								localField: 'sectors',
								foreignField: '_id',
								as: 'sectors'
							}
						},
						{
							$lookup: {
								from: 'verticals',
								localField: 'vertical',
								foreignField: '_id',
								as: 'vertical'
							}
						},
						{
							$lookup: {
								from: 'projects',
								localField: 'project',
								foreignField: '_id',
								as: 'project'
							}
						}
					]
				}
			},
			{ $unwind: '$_course' },
		);
		aggregationPipeline.push(...applyStudentDepartmentStages());
		aggregationPipeline.push(
			{
				$lookup: {
					from: 'users',
					localField: 'counsellor',
					foreignField: '_id',
					as: 'counsellor'

				}
			},
			{ $unwind: { path: '$counsellor', preserveNullAndEmptyArrays: true } },
			// Lead Status lookup
			{
				$lookup: {
					from: 'status',
					localField: '_leadStatus',
					foreignField: '_id',
					as: '_leadStatus'
				}
			},
			{ $unwind: { path: '$_leadStatus', preserveNullAndEmptyArrays: true } },

			// Center lookup
			{
				$lookup: {
					from: 'centers',
					localField: '_center',
					foreignField: '_id',
					as: '_center'
				}
			},
			{ $unwind: { path: '$_center', preserveNullAndEmptyArrays: true } },

			// Registered By lookup
			{
				$lookup: {
					from: 'users',
					localField: 'registeredBy',
					foreignField: '_id',
					as: 'registeredBy'
				}
			},
			{ $unwind: { path: '$registeredBy', preserveNullAndEmptyArrays: true } },

			// Candidate lookup with applied courses
			{
				$lookup: {
					from: 'candidateprofiles',
					localField: '_candidate',
					foreignField: '_id',
					as: '_candidate',
					pipeline: [
						{
							$lookup: {
								from: 'appliedcourses',
								localField: '_appliedCourses',
								foreignField: '_id',
								as: '_appliedCourses',
								pipeline: [
									{
										$lookup: {
											from: 'courses',
											localField: '_course',
											foreignField: '_id',
											as: '_course'
										}
									},
									{
										$lookup: {
											from: 'users',
											localField: 'registeredBy',
											foreignField: '_id',
											as: 'registeredBy'
										}
									},
									{
										$lookup: {
											from: 'centers',
											localField: '_center',
											foreignField: '_id',
											as: '_center'
										}
									},
									{
										$lookup: {
											from: 'status',
											localField: '_leadStatus',
											foreignField: '_id',
											as: '_leadStatus'
										}
									}
								]
							}
						}
					]
				}
			},
			{ $unwind: { path: '$_candidate', preserveNullAndEmptyArrays: true } },

			// Logs lookup
			{
				$lookup: {
					from: 'users',
					localField: 'logs.user',
					foreignField: '_id',
					as: 'logUsers'
				}
			},
			{
				$addFields: {
					logs: {
						$map: {
							input: "$logs",
							as: "log",
							in: {
								$mergeObjects: [
									"$$log",
									{
										user: {
											$arrayElemAt: [
												{
													$filter: {
														input: "$logUsers",
														cond: { $eq: ["$$this._id", "$$log.user"] }
													}
												},
												0
											]
										}
									}
								]
							}
						}
					}
				}
			}
		);

		// Filter by college
		aggregationPipeline.push({
			$match: {
				'_course.college': college._id
			}
		});

		// NEW: Add KYC filter logic based on docs required
		if (kyc !== undefined && kyc !== '') {
			let kycMatchStage = {};

			if (kyc === 'true' || kyc === true) {
				// Verified tab should contain KYC done leads.
				kycMatchStage = { kyc: true };
			} else if (kyc === 'false' || kyc === false) {
				// For kyc=false: Only include candidates whose course has required docs and kyc=false
				kycMatchStage = {
					kyc: false,
					'_course.docsRequired': {
						$exists: true,
						$ne: null,
						$not: { $size: 0 }
					}
				};
			}

			aggregationPipeline.push({ $match: kycMatchStage });
		} else {
			// Default behavior when no kyc filter is specified - show all KYC candidates
			// No additional filter needed, will show all candidates with kycStage: true
		}

		if (kycBucket && kycBucket !== 'all') {
			const docsRequiredExists = {
				'_course.docsRequired': {
					$exists: true,
					$ne: null,
					$not: { $size: 0 }
				}
			};
			const hasRejectedUpload = {
				uploadedDocs: {
					$elemMatch: { status: 'Rejected' }
				}
			};

			const bucketMatches = {
				pendingDocs: {
					kyc: false,
					...docsRequiredExists,
					'uploadedDocs.0': { $exists: false }
				},
				pendingVerification: {
					kyc: false,
					...docsRequiredExists,
					'uploadedDocs.0': { $exists: true },
					uploadedDocs: {
						$not: {
							$elemMatch: { status: 'Rejected' }
						}
					}
				},
				rejected: {
					kyc: false,
					...docsRequiredExists,
					...hasRejectedUpload
				},
				verified: {
					kyc: true
				}
			};

			if (bucketMatches[kycBucket]) {
				aggregationPipeline.push({ $match: bucketMatches[kycBucket] });
			}
		}

		// Apply additional filters based on populated data
		let additionalMatches = {};

		// Course type filter
		if (courseType) {
			additionalMatches['_course.courseFeeType'] = { $regex: new RegExp(courseType, 'i') };
		}

		// Sector filter (multi-select - using projects array)
		if (projectsArray.length > 0) {
			additionalMatches['_course.project._id'] = { $in: projectsArray.map(id => new mongoose.Types.ObjectId(id)) };
		}

		// Verticals filter (multi-select)
		if (verticalsArray.length > 0) {
			additionalMatches['_course.vertical._id'] = { $in: verticalsArray.map(id => new mongoose.Types.ObjectId(id)) };
		}

		// Course filter (multi-select)
		if (courseArray.length > 0) {
			additionalMatches['_course._id'] = { $in: courseArray.map(id => new mongoose.Types.ObjectId(id)) };
		}

		// Center filter (multi-select)
		if (centerArray.length > 0) {
			additionalMatches['_center._id'] = { $in: centerArray.map(id => new mongoose.Types.ObjectId(id)) };
		}

		// Batch filter (multi-select)
		if (batchArray.length > 0) {
			additionalMatches['batch'] = { $in: batchArray.map(id => new mongoose.Types.ObjectId(id)) };
		}

		// Name search filter — phone queries match mobile/whatsapp only
		if (name && name.trim()) {
			const searchOr = buildB2cCandidateSearchOr(name.trim(), '_candidate.');
			if (searchOr?.length) {
				additionalMatches.$or = additionalMatches.$or
					? [...additionalMatches.$or, ...searchOr]
					: searchOr;
			}
		}

		// Add additional match stage if any filters are applied
		if (Object.keys(additionalMatches).length > 0) {
			aggregationPipeline.push({ $match: additionalMatches });
		}

		aggregationPipeline.push(
			{ $sort: { updatedAt: -1 } },
			{ $skip: skip },
			{ $limit: limit }
		);

		const sharedKycFilters = {
			name,
			courseType,
			kycBucket,
			leadStatus,
			sector,
			createdFromDate,
			createdToDate,
			modifiedFromDate,
			modifiedToDate,
			nextActionFromDate,
			nextActionToDate,
			projectsArray,
			verticalsArray,
			courseArray,
			centerArray,
			counselorArray,
			ownerArray,
			batchArray,
			leadSourceFilter
		};

		// Tab counts must ignore the active kyc tab filter so every tab shows its true total
		const crmFilterCounts = await calculateKycFilterCounts(teamMembers, college._id, {
			...sharedKycFilters,
			applyKycFilter: false
		});

		let listTotalCount = crmFilterCounts.all || 0;
		if (kycBucket && kycBucket !== 'all') {
			const filteredListCounts = await calculateKycFilterCounts(teamMembers, college._id, {
				...sharedKycFilters,
				kycBucket,
				applyKycFilter: true
			});
			const countKeyByBucket = {
				pendingDocs: 'pendingKyc',
				pendingVerification: 'pendingDocumentVerification',
				rejected: 'rejectedDocs',
				verified: 'doneKyc'
			};
			listTotalCount = filteredListCounts[countKeyByBucket[kycBucket]] || 0;
		} else if (kyc !== undefined && kyc !== '' && String(kyc).toLowerCase() !== 'all') {
			const filteredListCounts = await calculateKycFilterCounts(teamMembers, college._id, {
				...sharedKycFilters,
				kyc,
				applyKycFilter: true
			});
			listTotalCount = filteredListCounts.all || 0;
		}

		if (req.query.countOnly === 'true' || req.query.countsOnly === 'true') {
			// console.log('[kycCandidates]', JSON.stringify({
			// 	url: req.originalUrl,
			// 	query: req.query,
			// 	totalCount: listTotalCount,
			// 	crmFilterCounts,
			// }, null, 2));
			return res.status(200).json({
				success: true,
				count: 0,
				page,
				limit,
				pendingKycCount: crmFilterCounts.pendingKyc || 0,
				doneKycCount: crmFilterCounts.doneKyc || 0,
				totalCount: listTotalCount,
				totalPages: Math.ceil((listTotalCount || 0) / limit) || 0,
				data: [],
				crmFilterCounts
			});
		}

		const allFilteredResults = await AppliedCourses
			.aggregate(aggregationPipeline)
			.allowDiskUse(true);

		// Process results for document counts and other formatting
		const results = allFilteredResults.map(doc => {
			let selectedSubstatus = null;

			if (doc._leadStatus && doc._leadStatus.substatuses && doc._leadSubStatus) {
				selectedSubstatus = doc._leadStatus.substatuses.find(
					sub => sub._id.toString() === doc._leadSubStatus.toString()
				);
			}

			// Process sectors to show first sector name
			const firstSectorName = doc._course?.sectors?.[0]?.name || 'N/A';
			if (doc._course) {
				doc._course.sectors = firstSectorName;
			}

			const requiredDocs = doc._course?.docsRequired || [];
			const uploadedDocs = doc.uploadedDocs || [];

			// Map uploaded docs by docsId for quick lookup
			const uploadedDocsMap = {};
			uploadedDocs.forEach(d => {
				if (d.docsId) uploadedDocsMap[d.docsId.toString()] = d;
			});

			// console.log("requiredDocs", requiredDocs)

			// console.log("uploadedDocsMap", uploadedDocsMap)

			let combinedDocs = [];

			if (requiredDocs) {
				// Create a merged array with both required docs and uploaded docs info
				combinedDocs = requiredDocs.map(reqDoc => {

					// Convert Mongoose document to plain object
					const docObj = reqDoc.toObject ? reqDoc.toObject() : reqDoc;

					const isDocApproved = uploadedDocs.some(uploadDoc => uploadDoc.docsId.toString() === docObj._id.toString() && uploadDoc.status === "Verified");

					// Find matching uploaded docs for this required doc
					const matchingUploads = uploadedDocs.filter(


						uploadDoc => uploadDoc.docsId.toString() === docObj._id.toString()
					)

					return {
						_id: docObj._id,
						Name: docObj.Name || 'Document',
						mandatory: docObj.mandatory,
						status: isDocApproved,
						description: docObj.description || '',
						uploads: matchingUploads || []
					};
				});
			}


			// Prepare combined docs array for legacy compatibility
			const allDocs = requiredDocs.map(reqDoc => {
				const uploadedDoc = uploadedDocsMap[reqDoc._id.toString()];
				if (uploadedDoc) {
					return {
						...uploadedDoc,
						Name: reqDoc.Name,
						mandatory: reqDoc.mandatory,
						_id: reqDoc._id
					};
				} else {
					return {
						docsId: reqDoc._id,
						Name: reqDoc.Name,
						mandatory: reqDoc.mandatory,
						status: "Not Uploaded",
						fileUrl: null,
						reason: null,
						verifiedBy: null,
						verifiedDate: null,
						uploadedAt: null
					};
				}
			});

			// Count calculations
			let verifiedCount = 0;
			let RejectedCount = 0;
			let pendingVerificationCount = 0;
			let notUploadedCount = 0;
			let mandatoryCount = 0;

			allDocs.forEach(doc => {
				if (doc.status === "Verified") verifiedCount++;
				else if (doc.mandatory) mandatoryCount++;
				else if (doc.status === "Rejected") RejectedCount++;
				else if (doc.status === "Pending") pendingVerificationCount++;
				else if (doc.status === "Not Uploaded") notUploadedCount++;
			});

			const totalRequired = allDocs.length;
			const uploadedCount = allDocs.filter(doc => doc.status !== "Not Uploaded").length;
			const uploadPercentage = totalRequired > 0
				? Math.round((uploadedCount / totalRequired) * 100)
				: 0;

			return {
				...doc,
				selectedSubstatus,
				uploadedDocs: combinedDocs,
				docCounts: {
					totalRequired,
					mandatoryCount,
					RejectedCount,
					uploadedCount,
					verifiedCount,
					pendingVerificationCount,
					notUploadedCount,
					uploadPercentage
				}
			};
		});

		const totalCount = listTotalCount;
		const pendingKycCount = crmFilterCounts.pendingKyc || 0;
		const doneKycCount = crmFilterCounts.doneKyc || 0;
		const paginatedResult = results;

		for (const result of paginatedResult) {
			const followup = await B2cFollowup
				.findOne({ appliedCourseId: result._id, status: 'planned' })
				.sort({ createdAt: -1 });
			result.followup = followup
		}

		console.log('[kycCandidates]', JSON.stringify({
			url: req.originalUrl,
			query: req.query,
			totalCount,
			pageCount: paginatedResult.length,
			crmFilterCounts,
		}, null, 2));

		res.status(200).json({
			success: true,
			count: paginatedResult.length,
			page,
			limit,
			pendingKycCount,
			doneKycCount,
			totalCount,
			totalPages: Math.ceil(listTotalCount / limit),
			data: paginatedResult,
			crmFilterCounts
		});

	} catch (err) {
		console.error(err);
		res.status(500).json({
			success: false,
			message: "Server Error"
		});
	}
});

// Helper function to calculate KYC filter counts with applied filters
async function calculateKycFilterCounts(teamMembers, collegeId, appliedFilters = {}) {
	const counts = {
		all: 0,
		pendingKyc: 0,
		pendingDocumentVerification: 0,
		rejectedDocs: 0,
		doneKyc: 0
	};

	const applyKycFilter = appliedFilters.applyKycFilter === true;

	try {

		// Build base aggregation pipeline
		let basePipeline = [];

		const teamMemberIds = (teamMembers || [])
			.filter(member => member)
			.map(member =>
				typeof member === 'string' ? new mongoose.Types.ObjectId(member) : member
			);

		// Base match stage for KYC candidates
		let baseMatchStage = {
			kycStage: { $in: [true] },

		};

		applyB2cLeadOwnershipToMatch(baseMatchStage, {
			teamMemberIds,
			ownerIds: appliedFilters.ownerArray || [],
			counselorIds: (appliedFilters.ownerArray && appliedFilters.ownerArray.length > 0)
				? []
				: (appliedFilters.counselorArray || []),
		});

		// Add date filters
		if (appliedFilters.createdFromDate || appliedFilters.createdToDate) {
			baseMatchStage.createdAt = {};
			if (appliedFilters.createdFromDate) {
				baseMatchStage.createdAt.$gte = new Date(appliedFilters.createdFromDate);
			}
			if (appliedFilters.createdToDate) {
				const toDate = new Date(appliedFilters.createdToDate);
				toDate.setHours(23, 59, 59, 999);
				baseMatchStage.createdAt.$lte = toDate;
			}
		}

		if (appliedFilters.modifiedFromDate || appliedFilters.modifiedToDate) {
			baseMatchStage.updatedAt = {};
			if (appliedFilters.modifiedFromDate) {
				baseMatchStage.updatedAt.$gte = new Date(appliedFilters.modifiedFromDate);
			}
			if (appliedFilters.modifiedToDate) {
				const toDate = new Date(appliedFilters.modifiedToDate);
				toDate.setHours(23, 59, 59, 999);
				baseMatchStage.updatedAt.$lte = toDate;
			}
		}

		if (appliedFilters.nextActionFromDate || appliedFilters.nextActionToDate) {
			baseMatchStage.followupDate = {};
			if (appliedFilters.nextActionFromDate) {
				baseMatchStage.followupDate.$gte = new Date(appliedFilters.nextActionFromDate);
			}
			if (appliedFilters.nextActionToDate) {
				const toDate = new Date(appliedFilters.nextActionToDate);
				toDate.setHours(23, 59, 59, 999);
				baseMatchStage.followupDate.$lte = toDate;
			}
		}

		if (appliedFilters.leadStatus) {
			baseMatchStage._leadStatus = new mongoose.Types.ObjectId(appliedFilters.leadStatus);
		}

		applyB2cLeadSourceMatch(baseMatchStage, appliedFilters.leadSourceFilter);

		if (
			applyKycFilter &&
			appliedFilters.kyc !== undefined &&
			appliedFilters.kyc !== '' &&
			String(appliedFilters.kyc).toLowerCase() !== 'all'
		) {
			baseMatchStage.kyc = appliedFilters.kyc === 'true' || appliedFilters.kyc === true;
		}

		basePipeline.push({ $match: baseMatchStage });

		// Add lookups
		basePipeline.push(
			{
				$lookup: {
					from: 'courses',
					localField: '_course',
					foreignField: '_id',
					as: '_course',
					pipeline: [
						{ $lookup: { from: 'sectors', localField: 'sectors', foreignField: '_id', as: 'sectors' } },
						{ $lookup: { from: 'verticals', localField: 'vertical', foreignField: '_id', as: 'vertical' } },
						{ $lookup: { from: 'projects', localField: 'project', foreignField: '_id', as: 'project' } }
					]
				}
			},
			{ $unwind: '$_course' },
			{ $lookup: { from: 'centers', localField: '_center', foreignField: '_id', as: '_center' } },
			{ $unwind: { path: '$_center', preserveNullAndEmptyArrays: true } },
			{ $lookup: { from: 'users', localField: 'registeredBy', foreignField: '_id', as: 'registeredBy' } },
			{ $unwind: { path: '$registeredBy', preserveNullAndEmptyArrays: true } },
			{ $lookup: { from: 'candidateprofiles', localField: '_candidate', foreignField: '_id', as: '_candidate' } },
			{ $unwind: { path: '$_candidate', preserveNullAndEmptyArrays: true } }
		);

		// Filter by college FIRST
		basePipeline.push({ $match: { '_course.college': collegeId } });

		// Add KYC tab filter only when counting the currently filtered list (pagination)
		if (applyKycFilter && appliedFilters.kyc !== undefined && appliedFilters.kyc !== '') {
			let kycMatchStage = {};

			if (appliedFilters.kyc === 'true' || appliedFilters.kyc === true) {
				kycMatchStage = { kyc: true };
			} else if (appliedFilters.kyc === 'false' || appliedFilters.kyc === false) {
				// For kyc=false: Only include candidates whose course has required docs and kyc=false
				kycMatchStage = {
					kyc: false,
					'_course.docsRequired': {
						$exists: true,
						$ne: null,
						$not: { $size: 0 }
					}
				};
			}

			if (Object.keys(kycMatchStage).length > 0) {
				basePipeline.push({ $match: kycMatchStage });
			}
		}

		if (applyKycFilter && appliedFilters.kycBucket && appliedFilters.kycBucket !== 'all') {
			const docsRequiredExists = {
				'_course.docsRequired': {
					$exists: true,
					$ne: null,
					$not: { $size: 0 }
				}
			};
			const bucketMatches = {
				pendingDocs: {
					kyc: false,
					...docsRequiredExists,
					'uploadedDocs.0': { $exists: false }
				},
				pendingVerification: {
					kyc: false,
					...docsRequiredExists,
					'uploadedDocs.0': { $exists: true },
					uploadedDocs: {
						$not: {
							$elemMatch: { status: 'Rejected' }
						}
					}
				},
				rejected: {
					kyc: false,
					...docsRequiredExists,
					uploadedDocs: {
						$elemMatch: { status: 'Rejected' }
					}
				},
				verified: {
					kyc: true
				}
			};

			if (bucketMatches[appliedFilters.kycBucket]) {
				basePipeline.push({ $match: bucketMatches[appliedFilters.kycBucket] });
			}
		}

		// Apply additional filters
		let additionalMatches = {};

		if (appliedFilters.courseType) {
			additionalMatches['_course.courseFeeType'] = { $regex: new RegExp(appliedFilters.courseType, 'i') };
		}

		if (appliedFilters.projectsArray && appliedFilters.projectsArray.length > 0) {
			additionalMatches['_course.project._id'] = { $in: appliedFilters.projectsArray.map(id => new mongoose.Types.ObjectId(id)) };
		}

		if (appliedFilters.verticalsArray && appliedFilters.verticalsArray.length > 0) {
			additionalMatches['_course.vertical._id'] = { $in: appliedFilters.verticalsArray.map(id => new mongoose.Types.ObjectId(id)) };
		}

		if (appliedFilters.courseArray && appliedFilters.courseArray.length > 0) {
			additionalMatches['_course._id'] = { $in: appliedFilters.courseArray.map(id => new mongoose.Types.ObjectId(id)) };
		}

		if (appliedFilters.centerArray && appliedFilters.centerArray.length > 0) {
			additionalMatches['_center._id'] = { $in: appliedFilters.centerArray.map(id => new mongoose.Types.ObjectId(id)) };
		}

		if (appliedFilters.batchArray && appliedFilters.batchArray.length > 0) {
			additionalMatches['batch'] = { $in: appliedFilters.batchArray.map(id => new mongoose.Types.ObjectId(id)) };
		}

		if (appliedFilters.name && appliedFilters.name.trim()) {
			const searchOr = buildB2cCandidateSearchOr(appliedFilters.name.trim(), '_candidate.');
			if (searchOr?.length) {
				additionalMatches.$or = additionalMatches.$or
					? [...additionalMatches.$or, ...searchOr]
					: searchOr;
			}
		}

		if (Object.keys(additionalMatches).length > 0) {
			basePipeline.push({ $match: additionalMatches });
		}

		// Get all KYC leads count (total filtered candidates)
		const allKycAggregation = await AppliedCourses.aggregate([
			...basePipeline,
			{ $count: "total" }
		]).allowDiskUse(true);

		const allKycCount = allKycAggregation[0]?.total || 0;
		counts.all += allKycCount;

		// Bucket each candidate into a single KYC tab category
		const kycStatusAggregation = await AppliedCourses.aggregate([
			...basePipeline,
			{
				$addFields: {
					effectiveKycStatus: {
						$cond: {
							if: {
								$eq: ["$kyc", true]
							},
							then: "done",
							else: {
								$cond: {
									if: {
										$gt: [
											{
												$size: {
													$filter: {
														input: { $ifNull: ["$uploadedDocs", []] },
														as: "doc",
														cond: { $eq: ["$$doc.status", "Rejected"] }
													}
												}
											},
											0
										]
									},
									then: "rejected",
									else: {
										$cond: {
											if: {
												$gt: [
													{ $size: { $ifNull: ["$uploadedDocs", []] } },
													0
												]
											},
											then: "pendingVerification",
											else: "pendingDocs"
										}
									}
								}
							}
						}
					}
				}
			},
			{
				$group: {
					_id: "$effectiveKycStatus",
					count: { $sum: 1 }
				}
			}
		]).allowDiskUse(true);

		kycStatusAggregation.forEach(kycGroup => {
			if (kycGroup._id === "done") {
				counts.doneKyc += kycGroup.count;
			} else if (kycGroup._id === "pendingDocs") {
				counts.pendingKyc += kycGroup.count;
			} else if (kycGroup._id === "pendingVerification") {
				counts.pendingDocumentVerification += kycGroup.count;
			} else if (kycGroup._id === "rejected") {
				counts.rejectedDocs += kycGroup.count;
			}
		});

		return {
			all: counts.all,
			pendingKyc: counts.pendingKyc,
			pendingDocumentVerification: counts.pendingDocumentVerification,
			rejectedDocs: counts.rejectedDocs,
			doneKyc: counts.doneKyc
		};

	} catch (error) {
		console.error('Error calculating KYC filter counts:', error);
		return {
			all: 0,
			pendingKyc: 0,
			pendingDocumentVerification: 0,
			rejectedDocs: 0,
			doneKyc: 0
		};
	}
}







router.put("/update_kyc/:id", async (req, res) => {
	try {
		const user = req.user
		let { id } = req.params;
		let { doc, kycStatus } = req.body;
		let docsId = doc;
		if (!docsId) {
			return res.status(400).json({ error: "docs id not found." });
		}
		if (typeof docsId === 'string' && mongoose.Types.ObjectId.isValid(docsId)) {
			docsId = new mongoose.Types.ObjectId(docsId);
		}

		if (typeof id === 'string' && mongoose.Types.ObjectId.isValid(id)) {
			id = new mongoose.Types.ObjectId(id);
		}

		const appliedCourse = await AppliedCourses.findOne({ _id: id });

		if (!appliedCourse) {
			return res.status(400).json({ error: "You have not applied for this course." });
		}




		appliedCourse.uploadedDocs.update({
			docsId: new mongoose.Types.ObjectId(docsId),
			fileUrl: fileUrl,
			status,
			verifiedDate: new Date(),
			verifiedBy: user._id
		});

		await appliedCourse.save();

		return res.status(200).json({
			status: true,
			message: "Document uploaded successfully",
			data: appliedCourse
		});

	} catch (err) {
		console.log(err)
		return res.status(500).send({ status: false, message: err.message });
	}
})


//doccumnet upload
router.put("/upload_docs/:id", isCollege, async (req, res) => {
	try {
		const user = req.user;
		const college = await College.findOne({
			'_concernPerson._id': user._id
		});

		let { id } = req.params;
		let { doc } = req.body;
		let docsId = doc;

		if (!docsId) {
			return res.status(400).json({ error: "docs id not found." });
		}

		if (typeof docsId === 'string' && mongoose.Types.ObjectId.isValid(docsId)) {
			docsId = new mongoose.Types.ObjectId(docsId);
		}

		if (typeof id === 'string' && mongoose.Types.ObjectId.isValid(id)) {
			id = new mongoose.Types.ObjectId(id);
		}

		const appliedCourse = await AppliedCourses.findOne({ _id: id }).populate({
			path: '_course',
			select: 'docsRequired name'
		}).populate({
			path: '_candidate',
			select: 'name mobile'
		});

		if (!appliedCourse) {
			return res.status(400).json({ error: "You have not applied for this course." });
		}

		// Find document name from course's docsRequired
		const docName = appliedCourse._course?.docsRequired?.find(d => d._id.toString() === docsId.toString())?.Name || 'Unknown Document';

		const files = req.files?.file;
		if (!files) {
			return res.status(400).send({ status: false, message: "No files uploaded" });
		}

		const filesArray = Array.isArray(files) ? files : [files];
		const uploadedFiles = [];
		const uploadPromises = [];

		filesArray.forEach((item) => {
			const { name, mimetype } = item;
			const ext = name?.split('.').pop().toLowerCase();

			if (!allowedExtensions.includes(ext)) {
				throw new Error(`File type not supported: ${ext}`);
			}

			let fileType = "document";
			if (allowedImageExtensions.includes(ext)) {
				fileType = "image";
			} else if (allowedVideoExtensions.includes(ext)) {
				fileType = "video";
			}

			const key = buildCourseDocumentKey({
				candidateName: appliedCourse._candidate?.name,
				candidateMobile: appliedCourse._candidate?.mobile,
				courseName: appliedCourse._course?.name,
				docName,
				ext,
			});

			const params = {
				Bucket: bucketName,
				Key: key,
				Body: item.data,
				ContentType: mimetype,
			};

			uploadPromises.push(
				objectStorage.upload(params).promise().then(() => {
					uploadedFiles.push({
						fileURL: key,
						fileType,
					});
				})
			);
		});

		await Promise.all(uploadPromises);
		const fileUrl = uploadedFiles[0].fileURL;

		// Add document to uploadedDocs array (S3 key only, not full bucket URL)
		appliedCourse.uploadedDocs.push({
			docsId: new mongoose.Types.ObjectId(docsId),
			fileUrl: fileUrl,
			status: "Pending",
			uploadedAt: new Date()
		});

		// Add log for document upload with document name
		appliedCourse.logs.push({
			user: user._id,
			timestamp: new Date(),
			action: 'Document Uploaded',
			remarks: `${docName} uploaded for verification`
		});

		await appliedCourse.save();

		const notifyLead = await loadB2cLeadForEmailNotify(id);
		notifyB2cLeadOwnerAndCoOwner({
			lead: notifyLead || appliedCourse,
			changedBy: user,
			changeType: 'Document uploaded',
			changeDetails: `Document uploaded: ${docName}`,
		});

		return res.status(200).json({
			status: true,
			message: "Document uploaded successfully",
			data: appliedCourse
		});

	} catch (err) {
		console.log(err);
		return res.status(500).send({ status: false, message: err.message });
	}
});

router.put("/upload_placement_docs/:id", isCollege, async (req, res) => {
	try {
		const user = req.user;
		let { id } = req.params;
		let { doc } = req.body;
		let docsId = doc;

		if (!docsId) {
			return res.status(400).json({ status: false, error: "docs id not found." });
		}

		if (typeof docsId === 'string' && mongoose.Types.ObjectId.isValid(docsId)) {
			docsId = new mongoose.Types.ObjectId(docsId);
		}

		if (typeof id === 'string' && mongoose.Types.ObjectId.isValid(id)) {
			id = new mongoose.Types.ObjectId(id);
		}

		const appliedCourse = await AppliedCourses.findOne({ _id: id }).populate({
			path: '_course',
			select: 'docsRequired placementDocs name'
		}).populate({
			path: '_candidate',
			select: 'name mobile'
		});

		if (!appliedCourse) {
			return res.status(400).json({ status: false, error: "You have not applied for this course." });
		}

		const placementDoc = (appliedCourse._course?.placementDocs || []).find(
			(item) => item && item._id.toString() === docsId.toString() && item.status !== false
		);
		if (!placementDoc) {
			return res.status(400).json({ status: false, message: "Placement document not found for this course." });
		}

		const docName = placementDoc.Name || placementDoc.name || 'Placement Document';
		const files = req.files?.file;
		if (!files) {
			return res.status(400).send({ status: false, message: "No files uploaded" });
		}

		const filesArray = Array.isArray(files) ? files : [files];
		const uploadedFiles = [];
		const uploadPromises = [];

		filesArray.forEach((item) => {
			const { name, mimetype } = item;
			const ext = name?.split('.').pop().toLowerCase();

			if (!allowedExtensions.includes(ext)) {
				throw new Error(`File type not supported: ${ext}`);
			}

			let fileType = "document";
			if (allowedImageExtensions.includes(ext)) {
				fileType = "image";
			} else if (allowedVideoExtensions.includes(ext)) {
				fileType = "video";
			}

			const key = buildCourseDocumentKey({
				candidateName: appliedCourse._candidate?.name,
				candidateMobile: appliedCourse._candidate?.mobile,
				courseName: appliedCourse._course?.name,
				docName,
				ext,
			});

			const params = {
				Bucket: bucketName,
				Key: key,
				Body: item.data,
				ContentType: mimetype,
			};

			uploadPromises.push(
				objectStorage.upload(params).promise().then(() => {
					uploadedFiles.push({
						fileURL: key,
						fileType,
					});
				})
			);
		});

		await Promise.all(uploadPromises);
		const fileUrl = uploadedFiles[0].fileURL;

		if (!Array.isArray(appliedCourse.placementUploadedDocs)) {
			appliedCourse.placementUploadedDocs = [];
		}

		appliedCourse.placementUploadedDocs.push({
			docsId: new mongoose.Types.ObjectId(docsId),
			fileUrl: fileUrl,
			status: "Pending",
			uploadedAt: new Date()
		});

		appliedCourse.logs.push({
			user: user._id,
			timestamp: new Date(),
			action: 'Placement Document Uploaded',
			remarks: `${docName} uploaded for verification`
		});

		await appliedCourse.save();

		return res.status(200).json({
			status: true,
			message: "Placement document uploaded successfully",
			data: appliedCourse
		});
	} catch (err) {
		console.log(err);
		return res.status(500).send({ status: false, message: err.message });
	}
});

router.post("/b2c-set-followups", [isCollege], async (req, res) => {
	try {
		const user = req.user;
		const collegeId = req.college._id;
		let {
			appliedCourseId,
			followupDate,
			remarks,
			folloupType,
			id,
			followUpType = 'Call',
			googleCalendarEvent = false
		} = req.body;

		if (!folloupType) {
			folloupType = 'new';
		}

		const normalizedType = String(followUpType || 'Call').trim().toLowerCase() === 'visit' ? 'Visit' : 'Call';
		const slotField = normalizedType === 'Visit' ? 'followUpVisit' : 'followUpCall';

		if (typeof appliedCourseId === 'string' && mongoose.Types.ObjectId.isValid(appliedCourseId)) {
			appliedCourseId = new mongoose.Types.ObjectId(appliedCourseId);
		}

		const mapSlot = (f) => (f ? {
			_id: f._id,
			followupDate: f.followupDate,
			scheduledDate: f.followupDate,
			remarks: f.remarks,
			status: f.status,
			followUpType: f.followUpType || 'Call',
		} : null);

		const loadSlotsForCourse = async (courseId) => {
			const course = await AppliedCourses.findById(courseId)
				.select('followUpCall followUpVisit')
				.populate('followUpCall')
				.populate('followUpVisit')
				.lean();
			return {
				followUpCall: mapSlot(course?.followUpCall),
				followUpVisit: mapSlot(course?.followUpVisit),
				followup: mapSlot(course?.followUpCall) || mapSlot(course?.followUpVisit) || null,
			};
		};

		if (folloupType === 'update') {
			const plannedById = id
				? await B2cFollowup.findOne({ _id: id, status: 'planned' }).select('_id').lean()
				: null;
			const plannedForLead = !plannedById && appliedCourseId
				? await B2cFollowup.findOne({
					appliedCourseId,
					status: 'planned',
					followUpType: normalizedType,
				}).select('_id').lean()
				: null;
			if (!plannedById && !plannedForLead) {
				folloupType = 'new';
			}
		}

		if (folloupType === 'new') {
			const existingFollowup = await B2cFollowup.findOne({
				appliedCourseId,
				status: 'planned',
				followUpType: normalizedType,
			});

			if (existingFollowup) {
				return res.status(400).json({
					status: false,
					message: `${normalizedType} followup already exists, Please update the followup`
				});
			}

			const followup = await B2cFollowup.create({
				collegeId,
				followupDate,
				appliedCourseId,
				createdBy: user._id,
				counsellorId: user._id,
				remarks,
				followUpType: normalizedType,
				status: 'planned',
			});

			if (!followup) {
				return res.status(400).json({ status: false, message: "Followup not created" });
			}

			if (googleCalendarEvent && req.user.googleAuthToken?.accessToken) {
				const googleEvent = await createB2cGoogleCalendarFollowup({
					reqUser: req.user,
					appliedCourseId,
					followupDate,
					remarks
				});

				if (googleEvent?.event?.id) {
					followup.googleCalendarEventId = googleEvent.event.id;
					await followup.save();
				}

				if (googleEvent?.error) {
					return res.status(400).json({ status: false, message: googleEvent.error });
				}
			}

			const actionParts = [
				`${normalizedType} followup added to ${new Date(followupDate).toLocaleString()}`
			];
			if (remarks) actionParts.push('Remarks updated');

			const newLogEntry = {
				user: user._id,
				action: actionParts.join('; '),
				remarks: remarks || '',
				timestamp: new Date()
			};

			const existingLead = await AppliedCourses.findById(appliedCourseId).select('remarks aiRemark').lean();
			const remarksSet = humanRemarksSetPayload(existingLead, remarks);

			const updateAppliedRemarks = await AppliedCourses.findOneAndUpdate(
				{ _id: appliedCourseId },
				{
					$set: {
						...remarksSet,
						followupDate,
						[slotField]: followup._id,
					},
					$push: { logs: newLogEntry }
				},
				{ new: true }
			);

			if (!updateAppliedRemarks) {
				return res.status(400).json({ status: false, message: "Applied course remarks not updated" });
			}

			const notifyLead = await loadB2cLeadForEmailNotify(appliedCourseId);
			notifyB2cLeadOwnerAndCoOwner({
				lead: notifyLead || updateAppliedRemarks,
				changedBy: user,
				changeType: 'Follow-up scheduled',
				changeDetails: actionParts.join('; '),
			});

			const slots = await loadSlotsForCourse(appliedCourseId);
			const followupStatRows = await B2cFollowup.aggregate([
				{ $match: { appliedCourseId } },
				{
					$group: {
						_id: {
							$cond: [
								{ $eq: [{ $toLower: { $ifNull: ['$followUpType', 'Call'] } }, 'visit'] },
								'visit',
								'call',
							],
						},
						done: {
							$sum: {
								$cond: [{ $eq: [{ $toLower: { $ifNull: ['$status', ''] } }, 'done'] }, 1, 0],
							},
						},
						missed: {
							$sum: {
								$cond: [{ $eq: [{ $toLower: { $ifNull: ['$status', ''] } }, 'missed'] }, 1, 0],
							},
						},
						planned: {
							$sum: {
								$cond: [{ $eq: [{ $toLower: { $ifNull: ['$status', ''] } }, 'planned'] }, 1, 0],
							},
						},
					},
				},
			]);
			const followupStats = {
				call: { done: 0, missed: 0, planned: 0 },
				visit: { done: 0, missed: 0, planned: 0 },
			};
			(followupStatRows || []).forEach((row) => {
				const type = row?._id === 'visit' ? 'visit' : 'call';
				followupStats[type] = {
					done: row.done || 0,
					missed: row.missed || 0,
					planned: row.planned || 0,
				};
			});
			return res.status(200).json({
				status: true,
				message: `${normalizedType} followup created successfully`,
				data: followup,
				followup: slots.followup,
				followUpCall: slots.followUpCall,
				followUpVisit: slots.followUpVisit,
				followupStats,
			});
		}

		if (folloupType === 'update') {
			let existingFollowup = id
				? await B2cFollowup.findOne({ _id: id, status: 'planned' })
				: null;

			// Done/missed rows send that followup's id; use the lead's current planned one instead
			if (!existingFollowup && appliedCourseId) {
				existingFollowup = await B2cFollowup.findOne({
					appliedCourseId,
					status: 'planned',
					followUpType: normalizedType,
				});
			}

			if (!existingFollowup) {
				return res.status(400).json({ status: false, message: "Followup not found" });
			}

			existingFollowup.status = 'done';
			existingFollowup.updatedBy = user._id;
			existingFollowup.statusUpdatedAt = new Date();
			existingFollowup.updatedAt = new Date();
			await existingFollowup.save();

			const newFollowup = await B2cFollowup.create({
				appliedCourseId,
				followupDate,
				remarks,
				status: 'planned',
				createdBy: user._id,
				collegeId,
				counsellorId: user._id,
				followUpType: normalizedType,
			});

			if (googleCalendarEvent && req.user.googleAuthToken?.accessToken) {
				const googleEvent = await createB2cGoogleCalendarFollowup({
					reqUser: req.user,
					appliedCourseId,
					followupDate,
					remarks
				});

				if (googleEvent?.event?.id) {
					newFollowup.googleCalendarEventId = googleEvent.event.id;
					await newFollowup.save();
				}

				if (googleEvent?.error) {
					return res.status(400).json({ status: false, message: googleEvent.error });
				}
			}

			const actionParts = [
				`${normalizedType} followup updated to ${new Date(followupDate).toLocaleString()}`
			];
			if (remarks) actionParts.push('Remarks updated');

			const newLogEntry = {
				user: user._id,
				action: actionParts.join('; '),
				remarks: remarks || '',
				timestamp: new Date()
			};

			const existingLead = await AppliedCourses.findById(appliedCourseId).select('remarks aiRemark').lean();
			const remarksSet = humanRemarksSetPayload(existingLead, remarks);

			await AppliedCourses.findOneAndUpdate(
				{ _id: appliedCourseId },
				{
					$set: {
						...remarksSet,
						followupDate,
						[slotField]: newFollowup._id,
					},
					$push: { logs: newLogEntry }
				}
			);

			const notifyLead = await loadB2cLeadForEmailNotify(appliedCourseId);
			notifyB2cLeadOwnerAndCoOwner({
				lead: notifyLead,
				changedBy: user,
				changeType: 'Follow-up updated',
				changeDetails: actionParts.join('; '),
			});

			const slots = await loadSlotsForCourse(appliedCourseId);
			const followupStatRows = await B2cFollowup.aggregate([
				{ $match: { appliedCourseId } },
				{
					$group: {
						_id: {
							$cond: [
								{ $eq: [{ $toLower: { $ifNull: ['$followUpType', 'Call'] } }, 'visit'] },
								'visit',
								'call',
							],
						},
						done: {
							$sum: {
								$cond: [{ $eq: [{ $toLower: { $ifNull: ['$status', ''] } }, 'done'] }, 1, 0],
							},
						},
						missed: {
							$sum: {
								$cond: [{ $eq: [{ $toLower: { $ifNull: ['$status', ''] } }, 'missed'] }, 1, 0],
							},
						},
						planned: {
							$sum: {
								$cond: [{ $eq: [{ $toLower: { $ifNull: ['$status', ''] } }, 'planned'] }, 1, 0],
							},
						},
					},
				},
			]);
			const followupStats = {
				call: { done: 0, missed: 0, planned: 0 },
				visit: { done: 0, missed: 0, planned: 0 },
			};
			(followupStatRows || []).forEach((row) => {
				const type = row?._id === 'visit' ? 'visit' : 'call';
				followupStats[type] = {
					done: row.done || 0,
					missed: row.missed || 0,
					planned: row.planned || 0,
				};
			});
			return res.status(200).json({
				status: true,
				message: `${normalizedType} followup updated successfully`,
				data: newFollowup,
				followup: slots.followup,
				followUpCall: slots.followUpCall,
				followUpVisit: slots.followUpVisit,
				followupStats,
			});
		}

		return res.status(400).json({ status: false, message: 'Invalid folloupType' });
	} catch (err) {
		console.log(err);
		return res.status(500).send({ status: false, message: err.message });
	}
});

// router.get("/leads/my-followups", isCollege, async (req, res) => {
// 	try {
// 		const user = req.user;

// 		const { fromDate, toDate, page = 1, limit = 10, followupStatus } = req.query;

// 		// Add date validation
// 		let from, to;

// 		if (fromDate) {
// 			from = new Date(fromDate);
// 			if (isNaN(from.getTime())) {
// 				return res.status(400).json({ error: "Invalid fromDate format" });
// 			}
// 		} else {
// 			from = new Date(new Date().setHours(0, 0, 0, 0));
// 		}

// 		if (toDate) {
// 			to = new Date(toDate);
// 			if (isNaN(to.getTime())) {
// 				return res.status(400).json({ error: "Invalid toDate format" });
// 			}
// 		} else {
// 			to = new Date(new Date().setHours(23, 59, 59, 999));
// 		}

// 		const aggregate = [
// 			{
// 				$match: {
// 					createdBy: user._id,
// 					status: followupStatus,
// 					followupDate: { $gte: from, $lte: to }
// 				}
// 			},
// 			{
// 				$lookup: {
// 					from: 'appliedcourses',
// 					localField: 'appliedCourseId',
// 					foreignField: '_id',
// 					as: "appliedCourseId"
// 				}
// 			},
// 			{
// 				$unwind: {
// 					path: '$appliedCourseId',
// 					preserveNullAndEmptyArrays: true
// 				}
// 			},
// 			{
// 				$lookup: {
// 					from: 'candidateprofiles',
// 					localField: 'appliedCourseId._candidate',
// 					foreignField: '_id',
// 					as: 'candidate'
// 				}
// 			},
// 			{
// 				$unwind: {
// 					path: '$candidate',
// 					preserveNullAndEmptyArrays: true
// 				}
// 			},
// 			{
// 				$group: {
// 					_id: '$_id',
// 					name: { $first: '$candidate.name' },
// 					email: { $first: '$candidate.email' },
// 					mobile: { $first: '$candidate.mobile' },
// 					appliedCourseId: { $first: '$appliedCourseId._id' },
// 					followupDate: { $first: '$followupDate' },
// 					remarks: { $first: '$remarks' }

// 				}
// 			}
// 		]




// 		const followups = await B2cFollowup.aggregate(aggregate);
// 		// const followups = await B2cFollowup.aggregate(aggregate).populate({
// 		// 	path: 'appliedCourseId',
// 		// 	select: 'name mobile email'
// 		// });	



// 		if (!followups) {
// 			return res.status(400).json({ error: "No followups found" });
// 		}

// 		return res.status(200).json({ success: true, data: followups });

// 	} catch (err) {
// 		console.error(err);
// 		res.status(500).json({ error: "Server Error" });
// 	}
// });

router.get("/leads/my-followups", isCollege, async (req, res) => {
	try {
		const user = req.user;
		let filter = {};
		const { fromDate, toDate, page = 1, limit = 10, followupStatus, projects, verticals, course, center, counselor, owner, name: searchName, filterBy } = req.query;
		const useActivityFilter = filterBy === 'activity';

		const { from, to } = resolveFollowupDateRange(fromDate, toDate);
		if (!from || !to) {
			return res.status(400).json({ error: "Invalid fromDate or toDate format" });
		}


		let projectsArray = [];
		let verticalsArray = [];
		let courseArray = [];
		let centerArray = [];
		let counselorArray = [];

		try {
			if (projects) projectsArray = JSON.parse(projects);
			if (verticals) verticalsArray = JSON.parse(verticals);
			if (course) courseArray = JSON.parse(course);
			if (center) centerArray = JSON.parse(center);
			if (counselor) counselorArray = JSON.parse(counselor);
		} catch (parseError) {
			console.error('Error parsing filter arrays:', parseError);
		}
		const ownerArray = parseB2cFilterIdArray(owner);

		({ verticalsArray, projectsArray } = applyB2cAccessKeepingUserWidening(user, {
			projectsArray, verticalsArray, courseArray, centerArray, name: searchName
		}));

		let baseMatch = buildFollowupCounselorMatch(user, counselorArray, ownerArray);

		const dateMatch = buildFollowupDateMatch(from, to, { useActivityFilter });


		const aggregate = [
			{
				$match: {
					...baseMatch,
					status: followupStatus,
					...dateMatch,

				}
			},
			{
				$lookup: {
					from: 'appliedcourses',
					localField: 'appliedCourseId',
					foreignField: '_id',
					as: "appliedCourseId"
				}
			},
			{
				$unwind: {
					path: '$appliedCourseId',
					preserveNullAndEmptyArrays: true
				}
			},
			{
				$lookup: {
					from: 'candidateprofiles',
					localField: 'appliedCourseId._candidate',
					foreignField: '_id',
					as: 'candidate'
				}
			},
			{
				$unwind: {
					path: '$candidate',
					preserveNullAndEmptyArrays: true
				}
			},
			{
				$lookup: {
					from: 'courses',
					localField: 'appliedCourseId._course',
					foreignField: '_id',
					as: 'courseData'
				}
			},
			{
				$unwind: {
					path: '$courseData',
					preserveNullAndEmptyArrays: true
				}
			},
			{
				$lookup: {
					from: 'verticals',
					localField: 'courseData.vertical',
					foreignField: '_id',
					as: 'verticalData'
				}
			},
			{
				$unwind: {
					path: '$verticalData',
					preserveNullAndEmptyArrays: true
				}
			},
			{
				$lookup: {
					from: 'projects',
					localField: 'courseData.project',
					foreignField: '_id',
					as: 'projectData'
				}
			},
			{
				$unwind: {
					path: '$projectData',
					preserveNullAndEmptyArrays: true
				}
			},
			{
				$lookup: {
					from: 'centers',
					localField: 'appliedCourseId._center',
					foreignField: '_id',
					as: 'centerData'
				}
			},
			{
				$unwind: {
					path: '$centerData',
					preserveNullAndEmptyArrays: true
				}
			},
			{
				$lookup: {
					from: 'users',
					localField: 'appliedCourseId._counsellor',
					foreignField: '_id',
					as: 'counselorData'
				}
			},
			{
				$unwind: {
					path: '$counselorData',
					preserveNullAndEmptyArrays: true
				}
			},

			{
				$group: {
					_id: '$_id',
					name: { $first: '$candidate.name' },
					email: { $first: '$candidate.email' },
					mobile: { $first: '$candidate.mobile' },
					appliedCourseId: { $first: '$appliedCourseId._id' },
					followupDate: { $first: '$followupDate' },
					status: { $first: '$status' },
					statusUpdatedAt: { $first: '$statusUpdatedAt' },
					remarks: { $first: '$remarks' },
					courseName: { $first: '$courseData.name' },
					verticalName: { $first: '$verticalData.name' },
					projectName: { $first: '$projectData.name' },
					centerName: { $first: '$centerData.name' },
					counselorName: { $first: '$counselorData.name' },
					_course: { $first: '$courseData' },
					center: { $first: '$centerData._id' },
				}
			}
		]

		// Apply additional filters based on populated data
		let additionalMatches = {};

		// Course type filter


		// Sector filter (multi-select - using projects array)
		if (projectsArray.length > 0) {
			additionalMatches['_course.project'] = { $in: projectsArray.map(id => new mongoose.Types.ObjectId(id)) };
		}

		// Verticals filter (multi-select)
		if (verticalsArray.length > 0) {
			additionalMatches['_course.vertical'] = { $in: verticalsArray.map(id => new mongoose.Types.ObjectId(id)) };
		}

		// Course filter (multi-select)
		if (courseArray.length > 0) {
			additionalMatches['_course._id'] = { $in: courseArray.map(id => new mongoose.Types.ObjectId(id)) };
		}

		// Center filter (multi-select)
		if (centerArray.length > 0) {
			additionalMatches['center'] = { $in: centerArray.map(id => new mongoose.Types.ObjectId(id)) };
		}



		// Add additional match stage if any filters are applied
		if (Object.keys(additionalMatches).length > 0) {
			aggregate.push({ $match: additionalMatches });
		}

		if (searchName && String(searchName).trim()) {
			const escaped = String(searchName).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
			const searchRegex = new RegExp(escaped, 'i');
			aggregate.push({
				$match: {
					$or: [
						{ name: searchRegex },
						{ email: searchRegex },
						{ mobile: searchRegex },
						{
							$expr: {
								$regexMatch: {
									input: { $ifNull: [{ $toString: '$mobile' }, ''] },
									regex: escaped,
									options: 'i',
								},
							},
						},
					],
				},
			});
		}

		const followups = await B2cFollowup.aggregate(aggregate);
		// const followups = await B2cFollowup.aggregate(aggregate).populate({
		// 	path: 'appliedCourseId',
		// 	select: 'name mobile email'
		// });	



		if (!followups) {
			return res.status(400).json({ error: "No followups found" });
		}

		return res.status(200).json({ success: true, data: followups });

	} catch (err) {
		console.error(err);
		res.status(500).json({ error: "Server Error" });
	}
});


router.get("/lead-history/:leadId", isCollege, async (req, res) => {
	try {
		const { leadId } = req.params;
		const lead = await AppliedJobs.findById(leadId)
			.select('logs')
			.populate({
				path: 'logs.user',
				select: 'name email role' // jo bhi fields chahiye
			})
			.lean();


		const logs = lead.logs;
		// console.log("logs", logs)

		// const logsData = logs.map(log => {
		// 	return {
		// 		action: log.action,
		// 		remarks: log.remarks,
		// 		timestamp: log.timestamp
		// 	};
		// });

		return res.status(200).json({ success: true, data: logs });


	} catch (err) {
		console.error(err);
		res.status(500).json({ error: "Server Error" });
	}
});

// Get admission list
// Verify document and update KYC status

function getMandatoryKycFailures(course, uploadedDocsList) {
	const required = (course?.docsRequired || []).filter(
		(d) => d.mandatory === true && d.status !== false
	);
	const failures = [];
	for (const reqDoc of required) {
		const rid = reqDoc._id.toString();
		const matching = (uploadedDocsList || []).filter(
			(u) => u.docsId && u.docsId.toString() === rid
		);
		const latest = matching.length ? matching[matching.length - 1] : null;
		const name = reqDoc.Name || reqDoc.name || "(unnamed)";
		if (!latest) {
			failures.push({ docsId: rid, name, reason: "missing" });
		} else if (latest.status !== "Verified") {
			failures.push({
				docsId: rid,
				name,
				reason: "not_verified",
				status: latest.status,
				uploadSubDocId: latest._id ? latest._id.toString() : undefined,
				uploadCountForThisDocType: matching.length,
			});
		}
	}
	return failures;
}

function mandatoryDocsFullyVerified(course, uploadedDocsList) {
	const required = (course?.docsRequired || []).filter(
		(d) => d.mandatory === true && d.status !== false
	);
	if (!required.length) return false;
	for (const reqDoc of required) {
		const rid = reqDoc._id.toString();
		const matching = (uploadedDocsList || []).filter(
			(u) => u.docsId && u.docsId.toString() === rid
		);
		const latest = matching.length ? matching[matching.length - 1] : null;
		if (!latest || latest.status !== "Verified") return false;
	}
	return true;
}

router.route("/verify-document/:profileId/:uploadId").put(isCollege, async (req, res) => {
	try {
		const { profileId, uploadId } = req.params;
		const { status, rejectionReason } = req.body;

		const collegeId = req.user.college._id;

		const validProfileId = validateAndConvertId(profileId);
		const validUploadId = validateAndConvertId(uploadId);

		// Populate _course to get docsRequired
		const profile = await AppliedCourses.findById(validProfileId).populate('_course');
		if (!profile) {
			return res.status(404).json({ success: false, message: "Profile not found" });
		}

		const placementUpload = (profile.placementUploadedDocs || []).find(
			(doc) => doc._id.toString() === validUploadId.toString()
		);
		if (placementUpload) {
			if (!['Verified', 'Rejected', 'Pending'].includes(status)) {
				return res.status(400).json({ success: false, message: "Invalid document status" });
			}
			placementUpload.status = status;
			if (status === 'Rejected') {
				placementUpload.reason = rejectionReason;
			}
			if (status === 'Verified' || status === 'Rejected') {
				placementUpload.verifiedBy = req.user._id;
				placementUpload.verifiedDate = new Date();
			}
			const placementDocName = (profile._course?.placementDocs || []).find(
				(item) => item && placementUpload.docsId && item._id.toString() === placementUpload.docsId.toString()
			)?.Name || 'Placement document';
			profile.logs.push({
				user: req.user._id,
				timestamp: new Date(),
				action: status === 'Verified' ? 'Placement Document Verified' : 'Placement Document Rejected',
				remarks: `${placementDocName} marked ${status}`
			});
			await profile.save();
			return res.json({
				success: true,
				message: "Document status updated successfully",
				allMandatoryDocsVerified: false,
				documentVerifiedWhatsAppSent: false,
				documentRejectedWhatsAppSent: false,
			});
		}

		const matchedUpload = (profile.uploadedDocs || []).find(doc => doc._id.toString() === validUploadId.toString());
		if (!matchedUpload) {
			return res.status(404).json({ success: false, message: "Document upload not found" });
		}
		const docId = matchedUpload.docsId;

		const allMandatoryVerifiedBefore = mandatoryDocsFullyVerified(profile._course, profile.uploadedDocs);

		//merge docsRequired and uploadedDocs

		const requiredDocs = profile._course?.docsRequired || [];
		const uploadedDocs = profile.uploadedDocs || [];

		// Map uploaded docs by docsId for quick lookup
		const uploadedDocsMap = {};
		uploadedDocs.forEach(d => {
			if (d.docsId) uploadedDocsMap[d.docsId.toString()] = d;
		});

		// Prepare combined docs array
		const allDocs = requiredDocs.map(reqDoc => {
			const uploadedDoc = uploadedDocsMap[reqDoc._id.toString()];
			if (uploadedDoc) {
				// Agar uploaded hai to uploadedDoc details bhejo
				return {
					...uploadedDoc,
					Name: reqDoc.Name,        // Required document ka name bhi add kar lo
					mandatory: reqDoc.mandatory,
					_id: reqDoc._id
				};
			} else {
				// Agar uploaded nahi hai to Not Uploaded status ke saath dummy object bhejo
				return {
					docsId: reqDoc._id,
					Name: reqDoc.Name,
					mandatory: reqDoc.mandatory,
					status: "Not Uploaded",
					fileUrl: null,
					reason: null,
					verifiedBy: null,
					verifiedDate: null,
					uploadedAt: null
				};
			}
		});

		if (requiredDocs) {
			docsRequired = requiredDocs

			// Create a merged array with both required docs and uploaded docs info
			combinedDocs = docsRequired.map(reqDoc => {
				// Convert Mongoose document to plain object
				const docObj = reqDoc.toObject ? reqDoc.toObject() : reqDoc;

				// Find matching uploaded docs for this required doc
				const matchingUploads = uploadedDocs.filter(
					uploadDoc => uploadDoc.docsId.toString() === docObj._id.toString()
				);

				return {
					_id: docObj._id,
					Name: docObj.Name || 'Document',
					mandatory: docObj.mandatory,
					description: docObj.description || '',
					uploads: matchingUploads || []
				};
			});


		} else {
			console.log("Course not found or no docs required");
		};





		const isCurrentDoccumentMandatory = !!combinedDocs?.find(doc => doc._id.toString() === docId.toString() && doc.mandatory === true);


		const requiredCount = combinedDocs?.filter(doc => doc.mandatory === true).length || 0;
		let verifiedCount = isCurrentDoccumentMandatory ? 1 : 0;




		// Count already verified docs (excluding the current one)
		for (const doc of combinedDocs || []) {

			if (doc._id.toString() !== docId.toString() && doc.uploads?.[doc.uploads.length - 1]?.status === 'Verified' && doc.mandatory === true) {
				verifiedCount++;
			}
		}


		// Find and update the current doc
		for (const doc of profile.uploadedDocs || []) {
			if (doc._id.toString() === validUploadId.toString()) {
				doc.status = status;
				if (status === 'Rejected') {
					doc.reason = rejectionReason;
					doc.verifiedBy = req.user._id;
					doc.verifiedDate = new Date();
				}
				if (status === 'Verified') {
					doc.verifiedBy = req.user._id;
					doc.verifiedDate = new Date();
				}
			}
		};


		await profile.save();

		const updatedProfile = await AppliedCourses.findById(validProfileId)
			.populate("_course", "docsRequired")
			.populate("_candidate", "mobile whatsapp name");
		const allMandatoryDocsVerified = mandatoryDocsFullyVerified(
			updatedProfile._course,
			updatedProfile.uploadedDocs
		);

		let documentVerifiedWhatsAppSent = false;
		let documentVerifiedWhatsAppError = null;
		let documentVerifiedWhatsAppSkippedNoPhone = false;
		if (
			status === "Verified" &&
			allMandatoryDocsVerified &&
			!allMandatoryVerifiedBefore
		) {
			const rawPhone =
				updatedProfile._candidate?.whatsapp ?? updatedProfile._candidate?.mobile;
			if (rawPhone) {
				try {
					const authToken = req.headers["x-auth"];
					const protocol = req.protocol || "http";
					const host = req.get("host");
					const apiBase = `${protocol}://${host}`;
					await axios.post(
						`${apiBase}/college/whatsapp/send-template`,
						{
							templateName: "document_verified",
							to: String(rawPhone),
							collegeId: collegeId.toString(),
							registrationId: validProfileId.toString(),
							variableValues: [],
						},
						{
							headers: {
								"x-auth": authToken,
								"Content-Type": "application/json",
							},
							timeout: 15000,
						}
					);
					documentVerifiedWhatsAppSent = true;
				} catch (whatsappErr) {
					documentVerifiedWhatsAppError =
						whatsappErr.response?.data?.message || whatsappErr.message || "WhatsApp send failed";
					console.error(
						"document_verified template send failed:",
						documentVerifiedWhatsAppError
					);
				}
			} else {
				documentVerifiedWhatsAppSkippedNoPhone = true;
			}
		}

		let documentRejectedWhatsAppSent = false;
		let documentRejectedWhatsAppError = null;
		let documentRejectedWhatsAppSkippedNoPhone = false;
		if (status === "Rejected") {
			const rawPhoneReject =
				updatedProfile._candidate?.whatsapp ?? updatedProfile._candidate?.mobile;
			if (rawPhoneReject) {
				const studentName = updatedProfile._candidate?.name || "Student";
				const reasonText =
					rejectionReason && String(rejectionReason).trim()
						? String(rejectionReason).trim().slice(0, 900)
						: "Please re-upload your document as per instructions.";
				try {
					const authToken = req.headers["x-auth"];
					const protocol = req.protocol || "http";
					const host = req.get("host");
					const apiBase = `${protocol}://${host}`;
					await axios.post(
						`${apiBase}/college/whatsapp/send-template`,
						{
							templateName: "document_rejected_",
							to: String(rawPhoneReject),
							collegeId: collegeId.toString(),
							registrationId: validProfileId.toString(),
							variableValues: [studentName, reasonText],
						},
						{
							headers: {
								"x-auth": authToken,
								"Content-Type": "application/json",
							},
							timeout: 15000,
						}
					);
					documentRejectedWhatsAppSent = true;
				} catch (whatsappErr) {
					documentRejectedWhatsAppError =
						whatsappErr.response?.data?.message ||
						whatsappErr.message ||
						"WhatsApp send failed";
					console.error(
						"document_rejected_ template send failed:",
						documentRejectedWhatsAppError
					);
				}
			} else {
				documentRejectedWhatsAppSkippedNoPhone = true;
			}
		}

		return res.json({
			success: true,
			message: "Document status updated successfully",
			requiredCount,
			allMandatoryDocsVerified,
			documentVerifiedWhatsAppSent,
			documentVerifiedWhatsAppSkippedNoPhone,
			...(documentVerifiedWhatsAppError && {
				documentVerifiedWhatsAppError,
			}),
			documentRejectedWhatsAppSent,
			documentRejectedWhatsAppSkippedNoPhone,
			...(documentRejectedWhatsAppError && {
				documentRejectedWhatsAppError,
			}),
		});

	} catch (err) {
		console.error("Error verifying document:", err);
		return res.status(500).json({
			success: false,
			message: err.message || "Error verifying document",
			error: err.message
		});
	}
});

router.post("/kycDone/:profileId", isCollege, async (req, res) => {
	try {
		const { profileId } = req.params;
		const userId = req.user?._id;
		if (!userId) {
			return res.status(401).json({ success: false, message: "Unauthorized" });
		}
		const appliedCourse = await AppliedCourses.findById(profileId)
			.populate("_course", "docsRequired");
		if (!appliedCourse) {
			return res.status(404).json({ success: false, message: "Applied course not found" });
		}
		const course = appliedCourse._course;
		if (!course || !course.docsRequired || !Array.isArray(course.docsRequired)) {
			return res.status(400).json({ success: false, message: "Course or docs configuration not found" });
		}
		const mandatoryDocs = course.docsRequired.filter(
			(d) => d.mandatory === true && d.status !== false
		);
		if (!mandatoryDocs.length) {
			return res.status(400).json({
				success: false,
				message: "KYC cannot be marked done. This course has no mandatory documents to verify.",
				missingOrUnverifiedMandatory: true,
			});
		}
		const uploadedDocs = appliedCourse.uploadedDocs || [];
		const failures = getMandatoryKycFailures(course, uploadedDocs);

		if (failures.length) {
			const detail = failures
				.map((f) => `${f.name} (${f.reason === "missing" ? "not uploaded" : (f.status || "not verified")})`)
				.join(", ");
			return res.status(400).json({
				success: false,
				message: `All mandatory documents must be verified before marking KYC done: ${detail}`,
				missingOrUnverifiedMandatory: true,
				failingMandatoryDocs: failures,
			});
		}
		
		appliedCourse.kyc = true;
		appliedCourse.kycDoneAt = new Date();
		appliedCourse.kycDoneBy = userId;
		await appliedCourse.save();

		const notifyLead = await loadB2cLeadForEmailNotify(profileId);
		notifyB2cLeadOwnerAndCoOwner({
			lead: notifyLead || appliedCourse,
			changedBy: req.user,
			changeType: 'KYC done',
			changeDetails: 'KYC marked as done',
		});

		return res.json({
			success: true,
			message: "KYC marked as done",
			kycDoneAt: appliedCourse.kycDoneAt,
			kycDoneBy: appliedCourse.kycDoneBy
		});
	} catch (err) {
		console.error("Error marking KYC done:", err);
		return res.status(500).json({
			success: false,
			message: err.message || "Error marking KYC done",
			error: err.message
		});
	}
});

//admission list
router.route("/admission-list").get(isCollege, async (req, res) => {
	try {
		const user = req.user;
		let teamMembers = [user._id];
		const college = await College.findOne({ '_concernPerson._id': user._id });
		const page = parseInt(req.query.page) || 1;
		const limit = parseInt(req.query.limit) || 50;
		const skip = (page - 1) * limit;
		// Extract ALL filter parameters from query (same as kycCandidates)
		const {
			name,
			courseType,
			status,
			kyc,
			leadStatus,
			sector,
			createdFromDate,
			createdToDate,
			admissionFromDate,
			admissionToDate,
			modifiedFromDate,
			modifiedToDate,
			nextActionFromDate,
			nextActionToDate,
			projects,
			verticals,
			course,
			center,
			counselor,
			owner,
			batch,
			leadSource,
			milestoneId,
			reachedMilestone
		} = req.query;
		// Parse multi-select filter values


		let projectsArray = [];
		let verticalsArray = [];
		let courseArray = [];
		let centerArray = [];
		let counselorArray = [];
		let batchArray = [];
		try {
			if (projects) projectsArray = JSON.parse(projects);
			if (verticals) verticalsArray = JSON.parse(verticals);
			if (course) courseArray = JSON.parse(course);
			if (center) centerArray = JSON.parse(center);
			if (counselor) counselorArray = JSON.parse(counselor);
			if (batch) batchArray = JSON.parse(batch);
		} catch (parseError) {
			console.error('Error parsing filter arrays:', parseError);
		}
		const ownerArray = parseB2cFilterIdArray(owner);
		const leadSourceFilter = await resolveB2cLeadSourceFilter(parseB2cFilterIdArray(leadSource));
		const hasPersonFilter = ownerArray.length > 0 || counselorArray.length > 0;

		let userSelectedWideningFilter;
		({ verticalsArray, projectsArray, userSelectedWideningFilter } = applyB2cAccessKeepingUserWidening(user, {
			projectsArray, verticalsArray, courseArray, centerArray, batchArray, name
		}));

		teamMembers = hasPersonFilter
			? []
			: await resolveB2cOwnershipTeamMembers(user, counselorArray, {
				userSelectedWideningFilter,
				searchAllLeads: isB2cQuickSearch(name),
			});

		let teamMemberIds = [];
		if (teamMembers?.length > 0) {
			teamMemberIds = teamMembers.map(member =>
				typeof member === 'string' ? new mongoose.Types.ObjectId(member) : member
			);
		}



		let aggregationPipeline = [];

		let baseMatchStage = {
			admissionDone: { $in: [true] },

		};

		if (milestoneId && mongoose.Types.ObjectId.isValid(String(milestoneId))) {
			const milestoneObjectId = new mongoose.Types.ObjectId(String(milestoneId));
			baseMatchStage.$and = [
				...(baseMatchStage.$and || []),
				{
					$or: [
						{ 'milestoneHistory.milestone': milestoneObjectId },
						{ _milestone: milestoneObjectId },
					],
				},
			];
		} else if (reachedMilestone === 'true') {
			baseMatchStage.$and = [
				...(baseMatchStage.$and || []),
				{
					$or: [
						{ 'milestoneHistory.0': { $exists: true } },
						{ _milestone: { $ne: null } },
					],
				},
			];
		}

		applyB2cLeadOwnershipToMatch(baseMatchStage, {
			teamMemberIds,
			ownerIds: ownerArray,
			counselorIds: ownerArray.length > 0 ? [] : counselorArray,
		});
		// Date filter: lead created in range OR admitted in range
		applyAdmissionDateFilterToMatch(baseMatchStage, createdFromDate, createdToDate);
		applyAdmissionCreationDateFilterToMatch(baseMatchStage, admissionFromDate, admissionToDate);
		if (modifiedFromDate || modifiedToDate) {
			baseMatchStage.updatedAt = {};
			if (modifiedFromDate) {
				baseMatchStage.updatedAt.$gte = new Date(modifiedFromDate);
			}
			if (modifiedToDate) {
				const toDate = new Date(modifiedToDate);
				toDate.setHours(23, 59, 59, 999);
				baseMatchStage.updatedAt.$lte = toDate;
			}
		}
		if (nextActionFromDate || nextActionToDate) {
			baseMatchStage.followupDate = {};
			if (nextActionFromDate) {
				baseMatchStage.followupDate.$gte = new Date(nextActionFromDate);
			}
			if (nextActionToDate) {
				const toDate = new Date(nextActionToDate);
				toDate.setHours(23, 59, 59, 999);
				baseMatchStage.followupDate.$lte = toDate;
			}
		}
		// Status filters
		if (status === 'pendingBatchAssign') {
			baseMatchStage.batch = { $in: [null] };
			baseMatchStage.dropOut = { $nin: [true] }
		}
		if (status === 'batchAssigned') {
			baseMatchStage.batch = { $ne: null };
			baseMatchStage.dropout = { $in: [false] };
		}
		if (status === 'zeroPeriod') {
			baseMatchStage.batch = { $ne: null };
			baseMatchStage.isZeroPeriodAssigned = { $in: [true] };
			baseMatchStage.dropout = { $in: [false] };
			baseMatchStage.isBatchFreeze = { $in: [false] };
		}
		if (status === 'dropout') {
			baseMatchStage.dropout = { $in: [true] };
		}
		if (status === 'batchFreeze') {
			baseMatchStage.batch = { $ne: null };
			baseMatchStage.isBatchFreeze = { $in: [true] };
			baseMatchStage.dropout = { $in: [false] };
		}
		// Apply center filter early for better performance
		if (centerArray.length > 0) {
			baseMatchStage._center = { $in: centerArray.map(id => new mongoose.Types.ObjectId(id)) };
		}
		if (batchArray.length > 0) {
			baseMatchStage.batch = { $in: batchArray.map(id => new mongoose.Types.ObjectId(id)) };
		}
		applyB2cLeadSourceMatch(baseMatchStage, leadSourceFilter);
		aggregationPipeline.push({ $match: baseMatchStage });
		aggregationPipeline.push(
			{
				$lookup: {
					from: 'courses',
					localField: '_course',
					foreignField: '_id',
					as: '_course',
					pipeline: [
						{ $lookup: { from: 'sectors', localField: 'sectors', foreignField: '_id', as: 'sectors' } },
						{ $lookup: { from: 'verticals', localField: 'vertical', foreignField: '_id', as: 'vertical' } },
						{ $lookup: { from: 'projects', localField: 'project', foreignField: '_id', as: 'project' } }
					]
				}
			},
			{ $unwind: '$_course' },
			{ $lookup: { from: 'status', localField: '_leadStatus', foreignField: '_id', as: '_leadStatus' } },
			{ $unwind: { path: '$_leadStatus', preserveNullAndEmptyArrays: true } },
			{ $lookup: { from: 'centers', localField: '_center', foreignField: '_id', as: '_center' } },
			{ $unwind: { path: '$_center', preserveNullAndEmptyArrays: true } },
			{ $lookup: { from: 'users', localField: 'registeredBy', foreignField: '_id', as: 'registeredBy' } },
			{ $unwind: { path: '$registeredBy', preserveNullAndEmptyArrays: true } },
			{
				$lookup: {
					from: 'candidateprofiles',
					localField: '_candidate',
					foreignField: '_id',
					as: '_candidate',
					pipeline: [
						{
							$lookup: {
								from: 'appliedcourses',
								localField: '_appliedCourses',
								foreignField: '_id',
								as: '_appliedCourses',
								pipeline: [
									{ $lookup: { from: 'courses', localField: '_course', foreignField: '_id', as: '_course' } },
									{ $lookup: { from: 'users', localField: 'registeredBy', foreignField: '_id', as: 'registeredBy' } },
									{ $lookup: { from: 'centers', localField: '_center', foreignField: '_id', as: '_center' } },
									{ $lookup: { from: 'status', localField: '_leadStatus', foreignField: '_id', as: '_leadStatus' } }
								]
							}
						}
					]
				}
			},
			{ $unwind: { path: '$_candidate', preserveNullAndEmptyArrays: true } },
			{ $lookup: { from: 'users', localField: 'logs.user', foreignField: '_id', as: 'logUsers' } },
			{
				$addFields: {
					logs: {
						$map: {
							input: "$logs",
							as: "log",
							in: {
								$mergeObjects: [
									"$$log",
									{
										user: {
											$arrayElemAt: [
												{
													$filter: {
														input: "$logUsers",
														cond: { $eq: ["$$this._id", "$$log.user"] }
													}
												},
												0
											]
										}
									}
								]
							}
						}
					}
				}
			}
		);
		aggregationPipeline.push(...applyStudentDepartmentStages());
		aggregationPipeline.push({ $match: { '_course.college': college._id } });
		let additionalMatches = {};
		if (courseType) {
			additionalMatches['_course.courseFeeType'] = { $regex: new RegExp(courseType, 'i') };
		}
		if (projectsArray.length > 0) {
			additionalMatches['_course.project._id'] = { $in: projectsArray.map(id => new mongoose.Types.ObjectId(id)) };
		}
		if (verticalsArray.length > 0) {
			additionalMatches['_course.vertical._id'] = { $in: verticalsArray.map(id => new mongoose.Types.ObjectId(id)) };
		}
		if (courseArray.length > 0) {
			additionalMatches['_course._id'] = { $in: courseArray.map(id => new mongoose.Types.ObjectId(id)) };
		}
		if (name && name.trim()) {
			const searchOr = buildB2cCandidateSearchOr(name.trim(), '_candidate.');
			if (searchOr?.length) {
				additionalMatches.$or = additionalMatches.$or
					? [...additionalMatches.$or, ...searchOr]
					: searchOr;
			}
		}
		if (Object.keys(additionalMatches).length > 0) {
			aggregationPipeline.push({ $match: additionalMatches });
		}

		aggregationPipeline.push(
			{ $sort: { updatedAt: -1 } },
			{ $skip: skip },
			{ $limit: limit }
		);

		const crmFilterCounts = await calculateAdmissionFilterCounts(teamMembers, college._id, {
			name,
			courseType,
			sector,
			createdFromDate,
			createdToDate,
			admissionFromDate,
			admissionToDate,
			modifiedFromDate,
			modifiedToDate,
			nextActionFromDate,
			nextActionToDate,
			projectsArray,
			verticalsArray,
			courseArray,
			centerArray,
			counselorArray,
			ownerArray,
			batchArray,
			leadSourceFilter
		});

		if (req.query.countOnly === 'true' || req.query.countsOnly === 'true') {
			const totalCount = (status && crmFilterCounts[status] != null)
				? crmFilterCounts[status]
				: (crmFilterCounts.all || 0);
			return res.status(200).json({
				success: true,
				count: 0,
				page,
				limit,
				totalCount,
				totalPages: Math.ceil(totalCount / limit) || 0,
				data: [],
				crmFilterCounts
			});
		}

		const allFilteredResults = await AppliedCourses
			.aggregate(aggregationPipeline)
			.allowDiskUse(true);

		const results = allFilteredResults.map(doc => {
			let selectedSubstatus = null;
			if (doc._leadStatus && doc._leadStatus.substatuses && doc._leadSubStatus) {
				selectedSubstatus = doc._leadStatus.substatuses.find(
					sub => sub._id.toString() === doc._leadSubStatus.toString()
				);
			}
			const firstSectorName = doc._course?.sectors?.[0]?.name || 'N/A';
			if (doc._course) {
				doc._course.sectors = firstSectorName;
			}
			const requiredDocs = doc._course?.docsRequired || [];
			const uploadedDocs = doc.uploadedDocs || [];
			const uploadedDocsMap = {};
			uploadedDocs.forEach(d => {
				if (d.docsId) uploadedDocsMap[d.docsId.toString()] = d;
			});
			let combinedDocs = [];
			if (requiredDocs) {
				combinedDocs = requiredDocs.map(reqDoc => {
					const docObj = reqDoc.toObject ? reqDoc.toObject() : reqDoc;
					const matchingUploads = uploadedDocs.filter(
						uploadDoc => uploadDoc.docsId.toString() === docObj._id.toString()
					);
					return {
						_id: docObj._id,
						Name: docObj.Name || 'Document',
						description: docObj.description || '',
						uploads: matchingUploads || []
					};
				});
			}
			const allDocs = requiredDocs.map(reqDoc => {
				const uploadedDoc = uploadedDocsMap[reqDoc._id.toString()];
				if (uploadedDoc) {
					return {
						...uploadedDoc,
						Name: reqDoc.Name,
						_id: reqDoc._id
					};
				} else {
					return {
						docsId: reqDoc._id,
						Name: reqDoc.Name,
						status: "Not Uploaded",
						fileUrl: null,
						reason: null,
						verifiedBy: null,
						verifiedDate: null,
						uploadedAt: null
					};
				}
			});
			let verifiedCount = 0;
			let RejectedCount = 0;
			let pendingVerificationCount = 0;
			let notUploadedCount = 0;
			allDocs.forEach(doc => {
				if (doc.status === "Verified") verifiedCount++;
				else if (doc.status === "Rejected") RejectedCount++;
				else if (doc.status === "Pending") pendingVerificationCount++;
				else if (doc.status === "Not Uploaded") notUploadedCount++;
			});
			const totalRequired = allDocs.length;
			const uploadedCount = allDocs.filter(doc => doc.status !== "Not Uploaded").length;
			const uploadPercentage = totalRequired > 0
				? Math.round((uploadedCount / totalRequired) * 100)
				: 0;
			return {
				...doc,
				selectedSubstatus,
				uploadedDocs: combinedDocs,
				docCounts: {
					totalRequired,
					RejectedCount,
					uploadedCount,
					verifiedCount,
					pendingVerificationCount,
					notUploadedCount,
					uploadPercentage
				}
			};
		});
		const totalCount = (status && crmFilterCounts[status] != null)
			? crmFilterCounts[status]
			: (crmFilterCounts.all || 0);
		const paginatedResult = results;
		for (const result of paginatedResult) {
			const followup = await B2cFollowup
				.findOne({ appliedCourseId: result._id, status: 'planned' })
				.sort({ createdAt: -1 });
			result.followup = followup
		}
		// console.log("paginatedResult", JSON.stringify(paginatedResult[0], null, 2))

		res.status(200).json({
			success: true,
			count: paginatedResult.length,
			page,
			limit,
			totalCount,
			totalPages: Math.ceil(totalCount / limit),
			data: paginatedResult,
			crmFilterCounts
		});
	} catch (err) {
		console.error(err);
		res.status(500).json({
			success: false,
			message: "Server Error"
		});
	}
});
router.route("/traineradmissionlists/:batchId").get(isTrainer, async (req, res) => {
	try {
		const user = req.user;
		const college = req.college;
		let { batchId } = req.params;

		if (!batchId) {
			return res.status(400).json({ success: false, message: 'Batch ID is required' });
		}

		// Convert string IDs to ObjectId for aggregation
		if (typeof batchId === 'string') {
			batchId = new mongoose.Types.ObjectId(batchId);
		}

		// Verify trainer has access to this batch
		const batch = await Batch.findById(batchId);
		if (!batch) {
			return res.status(404).json({ success: false, message: 'Batch not found' });
		}

		// Check if trainer is assigned to this batch
		const isTrainerAssigned = batch.trainers.some(trainerId => trainerId.toString() === user._id.toString());
		if (!isTrainerAssigned) {
			return res.status(403).json({ success: false, message: 'You are not assigned to this batch' });
		}

		const page = parseInt(req.query.page) || 1;
		const limit = parseInt(req.query.limit) || 50;
		const skip = (page - 1) * limit;

		// Extract filter parameters from query
		const { search } = req.query;

		// Build aggregation pipeline
		let aggregationPipeline = [];

		// Base match stage
		let baseMatchStage = {
			admissionDone: { $in: [true] },
			batch: batchId
		};

		// Add date filters to base match
		if (req.query.fromDate) {
			baseMatchStage.createdAt = { $gte: new Date(req.query.fromDate) };
		}
		if (req.query.toDate) {
			baseMatchStage.createdAt = { ...baseMatchStage.createdAt, $lte: new Date(req.query.toDate) };
		}
		if (req.query.createdFromDate) {
			baseMatchStage.createdAt = { ...baseMatchStage.createdAt, $gte: new Date(req.query.createdFromDate) };
		}
		if (req.query.createdToDate) {
			baseMatchStage.createdAt = { ...baseMatchStage.createdAt, $lte: new Date(req.query.createdToDate) };
		}

		// Status filters
		if (req.query.status && req.query.status !== 'all') {
			if (req.query.status === "admission") {
				baseMatchStage.admissionDone = { $in: [true] };
				baseMatchStage.isZeroPeriodAssigned = { $in: [false] };
				baseMatchStage.isBatchFreeze = { $in: [false] };
				baseMatchStage.dropout = { $in: [false] };
			}
			if (req.query.status === "dropout") {
				baseMatchStage.dropout = { $in: [true] };
			}
			if (req.query.status === "zeroPeriod") {
				baseMatchStage.isZeroPeriodAssigned = true;
				baseMatchStage.isBatchFreeze = { $in: [false] };
				baseMatchStage.dropout = { $in: [false] };
			}
			if (req.query.status === "batchFreeze") {
				baseMatchStage.isBatchFreeze = { $in: [true] };
				baseMatchStage.dropout = { $in: [false] };
			}
		}

		// Add base match stage
		aggregationPipeline.push({ $match: baseMatchStage });

		// Lookup stages for all related collections
		aggregationPipeline.push(
			// Course lookup with sectors population
			{
				$lookup: {
					from: 'courses',
					localField: '_course',
					foreignField: '_id',
					as: '_course',
					pipeline: [
						{
							$lookup: {
								from: 'sectors',
								localField: 'sectors',
								foreignField: '_id',
								as: 'sectors'
							}
						}
					]
				}
			},
			{ $unwind: '$_course' },

			// Lead Status lookup
			{
				$lookup: {
					from: 'status',
					localField: '_leadStatus',
					foreignField: '_id',
					as: '_leadStatus'
				}
			},
			{ $unwind: { path: '$_leadStatus', preserveNullAndEmptyArrays: true } },

			// Center lookup
			{
				$lookup: {
					from: 'centers',
					localField: '_center',
					foreignField: '_id',
					as: '_center'
				}
			},
			{ $unwind: { path: '$_center', preserveNullAndEmptyArrays: true } },

			// Batch lookup
			{
				$lookup: {
					from: 'batches',
					localField: 'batch',
					foreignField: '_id',
					as: 'batch'
				}
			},
			{ $unwind: { path: '$batch', preserveNullAndEmptyArrays: true } },

			// Registered By lookup
			{
				$lookup: {
					from: 'users',
					localField: 'registeredBy',
					foreignField: '_id',
					as: 'registeredBy'
				}
			},
			{ $unwind: { path: '$registeredBy', preserveNullAndEmptyArrays: true } },

			// Candidate lookup with applied courses
			{
				$lookup: {
					from: 'candidateprofiles',
					localField: '_candidate',
					foreignField: '_id',
					as: '_candidate',
					pipeline: [
						{
							$lookup: {
								from: 'appliedcourses',
								localField: '_appliedCourses',
								foreignField: '_id',
								as: '_appliedCourses',
								pipeline: [
									{ $lookup: { from: 'courses', localField: '_course', foreignField: '_id', as: '_course' } },
									{ $lookup: { from: 'users', localField: 'registeredBy', foreignField: '_id', as: 'registeredBy' } },
									{ $lookup: { from: 'centers', localField: '_center', foreignField: '_id', as: '_center' } },
									{ $lookup: { from: 'status', localField: '_leadStatus', foreignField: '_id', as: '_leadStatus' } }
								]
							}
						}
					]
				}
			},
			{ $unwind: { path: '$_candidate', preserveNullAndEmptyArrays: true } }
		);

		// Filter by college
		aggregationPipeline.push({
			$match: {
				'_course.college': college._id
			}
		});

		// Search filter
		if (search && search.trim()) {
			aggregationPipeline.push({
				$match: {
					$or: [
						{ '_candidate.name': { $regex: search.trim(), $options: 'i' } },
						{ '_candidate.email': { $regex: search.trim(), $options: 'i' } },
						{ '_candidate.mobile': { $regex: search.trim(), $options: 'i' } },
						{ '_candidate.fatherName': { $regex: search.trim(), $options: 'i' } }
					]
				}
			});
		}

		// Get total count for pagination
		const countPipeline = [...aggregationPipeline];
		countPipeline.push({ $count: 'total' });
		const countResult = await AppliedCourses.aggregate(countPipeline);
		const totalCount = countResult.length > 0 ? countResult[0].total : 0;
		const totalPages = Math.ceil(totalCount / limit);

		// Add sorting, pagination
		aggregationPipeline.push(
			{ $sort: { createdAt: -1 } },
			{ $skip: skip },
			{ $limit: limit }
		);

		// Execute aggregation
		const data = await AppliedCourses.aggregate(aggregationPipeline);

		// Calculate filter counts
		const filterCountsPipeline = [
			{
				$match: {
					admissionDone: { $in: [true] },
					batch: batchId
				}
			},
			{
				$lookup: {
					from: 'courses',
					localField: '_course',
					foreignField: '_id',
					as: '_course'
				}
			},
			{ $unwind: '$_course' },
			{
				$match: {
					'_course.college': college._id
				}
			},
			{
				$facet: {
					admission: [
						{
							$match: {
								admissionDone: { $in: [true] },
								isZeroPeriodAssigned: { $in: [false] },
								isBatchFreeze: { $in: [false] },
								dropout: { $in: [false] }
							}
						},
						{ $count: 'count' }
					],
					dropout: [
						{ $match: { dropout: { $in: [true] } } },
						{ $count: 'count' }
					],
					zeroPeriod: [
						{
							$match: {
								isZeroPeriodAssigned: true,
								isBatchFreeze: { $in: [false] },
								dropout: { $in: [false] }
							}
						},
						{ $count: 'count' }
					],
					batchFreeze: [
						{
							$match: {
								isBatchFreeze: { $in: [true] },
								dropout: { $in: [false] }
							}
						},
						{ $count: 'count' }
					],
					all: [
						{ $count: 'count' }
					]
				}
			}
		];

		const filterCountsResult = await AppliedCourses.aggregate(filterCountsPipeline);
		const filterCounts = {
			admission: filterCountsResult[0].admission[0]?.count || 0,
			dropout: filterCountsResult[0].dropout[0]?.count || 0,
			zeroPeriod: filterCountsResult[0].zeroPeriod[0]?.count || 0,
			batchFreeze: filterCountsResult[0].batchFreeze[0]?.count || 0,
			all: filterCountsResult[0].all[0]?.count || 0
		};

		return res.json({
			success: true,
			data: data,
			totalCount: totalCount,
			totalPages: totalPages,
			currentPage: page,
			filterCounts: filterCounts
		});

	} catch (err) {
		console.error("Error in trainer admission-list:", err);
		return res.status(500).json({
			success: false,
			message: "Internal server error",
			error: err.message
		});
	}
});
// Add this helper function after calculateKycFilterCounts
async function calculateAdmissionFilterCounts(teamMembers, collegeId, appliedFilters = {}) {
	const counts = {
		all: 0,
		pendingBatchAssign: 0,
		batchAssigned: 0,
		zeroPeriod: 0,
		batchFreeze: 0,
		dropout: 0
	};
	try {
		let basePipeline = [];



		let baseMatchStage = {
			admissionDone: { $in: [true] },

		};

		const teamMemberIds = (teamMembers || []).map(member =>
			typeof member === 'string' ? new mongoose.Types.ObjectId(member) : member
		);
		applyB2cLeadOwnershipToMatch(baseMatchStage, {
			teamMemberIds,
			ownerIds: appliedFilters.ownerArray || [],
			counselorIds: (appliedFilters.ownerArray && appliedFilters.ownerArray.length > 0)
				? []
				: (appliedFilters.counselorArray || []),
		});
		// Date filter: lead created in range OR admitted in range
		applyAdmissionDateFilterToMatch(
			baseMatchStage,
			appliedFilters.createdFromDate,
			appliedFilters.createdToDate
		);
		applyAdmissionCreationDateFilterToMatch(
			baseMatchStage,
			appliedFilters.admissionFromDate,
			appliedFilters.admissionToDate
		);
		if (appliedFilters.modifiedFromDate || appliedFilters.modifiedToDate) {
			baseMatchStage.updatedAt = {};
			if (appliedFilters.modifiedFromDate) {
				baseMatchStage.updatedAt.$gte = new Date(appliedFilters.modifiedFromDate);
			}
			if (appliedFilters.modifiedToDate) {
				const toDate = new Date(appliedFilters.modifiedToDate);
				toDate.setHours(23, 59, 59, 999);
				baseMatchStage.updatedAt.$lte = toDate;
			}
		}
		if (appliedFilters.nextActionFromDate || appliedFilters.nextActionToDate) {
			baseMatchStage.followupDate = {};
			if (appliedFilters.nextActionFromDate) {
				baseMatchStage.followupDate.$gte = new Date(appliedFilters.nextActionFromDate);
			}
			if (appliedFilters.nextActionToDate) {
				const toDate = new Date(appliedFilters.nextActionToDate);
				toDate.setHours(23, 59, 59, 999);
				baseMatchStage.followupDate.$lte = toDate;
			}
		}
		// Apply center filter early for better performance and accuracy
		if (appliedFilters.centerArray && appliedFilters.centerArray.length > 0) {
			baseMatchStage._center = { $in: appliedFilters.centerArray.map(id => new mongoose.Types.ObjectId(id)) };
		}
		applyB2cLeadSourceMatch(baseMatchStage, appliedFilters.leadSourceFilter);
		basePipeline.push({ $match: baseMatchStage });
		basePipeline.push(
			{ $lookup: { from: 'courses', localField: '_course', foreignField: '_id', as: '_course', pipeline: [{ $lookup: { from: 'sectors', localField: 'sectors', foreignField: '_id', as: 'sectors' } }, { $lookup: { from: 'verticals', localField: 'vertical', foreignField: '_id', as: 'vertical' } }, { $lookup: { from: 'projects', localField: 'project', foreignField: '_id', as: 'project' } }] } },
			{ $unwind: '$_course' },
			{ $lookup: { from: 'centers', localField: '_center', foreignField: '_id', as: '_center' } },
			{ $unwind: { path: '$_center', preserveNullAndEmptyArrays: true } },
			{ $lookup: { from: 'users', localField: 'registeredBy', foreignField: '_id', as: 'registeredBy' } },
			{ $unwind: { path: '$registeredBy', preserveNullAndEmptyArrays: true } },
			{ $lookup: { from: 'candidateprofiles', localField: '_candidate', foreignField: '_id', as: '_candidate' } },
			{ $unwind: { path: '$_candidate', preserveNullAndEmptyArrays: true } }
		);
		basePipeline.push({ $match: { '_course.college': collegeId } });
		// Apply additional filters
		let additionalMatches = {};
		if (appliedFilters.courseType) {
			additionalMatches['_course.courseFeeType'] = { $regex: new RegExp(appliedFilters.courseType, 'i') };
		}
		if (appliedFilters.projectsArray && appliedFilters.projectsArray.length > 0) {
			additionalMatches['_course.project._id'] = { $in: appliedFilters.projectsArray.map(id => new mongoose.Types.ObjectId(id)) };
		}
		if (appliedFilters.verticalsArray && appliedFilters.verticalsArray.length > 0) {
			additionalMatches['_course.vertical._id'] = { $in: appliedFilters.verticalsArray.map(id => new mongoose.Types.ObjectId(id)) };
		}
		if (appliedFilters.courseArray && appliedFilters.courseArray.length > 0) {
			additionalMatches['_course._id'] = { $in: appliedFilters.courseArray.map(id => new mongoose.Types.ObjectId(id)) };
		}
		if (appliedFilters.batchArray && appliedFilters.batchArray.length > 0) {
			additionalMatches['batch'] = { $in: appliedFilters.batchArray.map(id => new mongoose.Types.ObjectId(id)) };
		}
		if (appliedFilters.name && appliedFilters.name.trim()) {
			const searchOr = buildB2cCandidateSearchOr(appliedFilters.name.trim(), '_candidate.');
			if (searchOr?.length) {
				additionalMatches.$or = additionalMatches.$or
					? [...additionalMatches.$or, ...searchOr]
					: searchOr;
			}
		}
		if (Object.keys(additionalMatches).length > 0) {
			basePipeline.push({ $match: additionalMatches });
		}
		// Get all admissions for this member/college/filters
		const allAdmissions = await AppliedCourses.aggregate(basePipeline).allowDiskUse(true);
		// Calculate each status count
		counts.pendingBatchAssign += allAdmissions.filter(doc =>
			(!doc.batch || doc.batch === null) &&
			!doc.isZeroPeriodAssigned &&
			!doc.isBatchFreeze &&
			!doc.dropout
		).length;
		counts.batchAssigned += allAdmissions.filter(doc =>
			doc.batch &&
			!doc.dropout
		).length;
		counts.zeroPeriod += allAdmissions.filter(doc =>
			doc.batch &&
			doc.isZeroPeriodAssigned &&
			!doc.isBatchFreeze &&
			!doc.dropout
		).length;
		counts.batchFreeze += allAdmissions.filter(doc =>
			doc.batch &&
			doc.isBatchFreeze &&
			!doc.dropout
		).length;
		counts.dropout += allAdmissions.filter(doc =>
			doc.dropout
		).length;
		counts.all += allAdmissions.length;

		return counts;
	} catch (err) {
		console.error(err);
		return counts;
	}
}


router.get("/generate-application-form/:id", async (req, res) => {
	try {
		let { id } = req.params
		if (typeof id === 'string') {
			id = new mongoose.Types.ObjectId(id)
		}

		const getFinancialYear = () => {
			const today = new Date();
			const year = today.getFullYear();
			const month = today.getMonth() + 1; // 0-based

			if (month >= 4) {
				// FY starts from April
				return `${year}-${year + 1}`;
			} else {
				return `${year - 1}-${year}`;
			}
		};
		const fy = getFinancialYear();


		const getFinancialYearDates = () => {
			const today = new Date();
			const year = today.getFullYear();
			const month = today.getMonth() + 1;

			let startYear = month >= 4 ? year : year - 1;
			let endYear = startYear + 1;

			const startDate = new Date(`${startYear}-04-01T00:00:00.000Z`);
			const endDate = new Date(`${endYear}-03-31T23:59:59.999Z`);

			return { startDate, endDate };
		};

		const generateApplicationNumber = async () => {
			// "2024-25"
			const key = `Focalyt/${fy}`;
			const { startDate, endDate } = getFinancialYearDates();
			// Increment or create

			const count = await AppliedCourses.find({
				createdAt: { $gte: startDate, $lte: endDate }
			}).countDocuments()


			const paddedCount = count + 1
			return `${key}/${paddedCount}`; // e.g. "Focalyt/2024-25/00027"
		};
		const applicationNumber = await generateApplicationNumber()



		let data = await AppliedCourses.findById(id)
			.populate({
				path: '_course',
				populate: [
					{
						path: 'sectors',
						select: 'name'
					},
					{
						path: 'vertical',
						select: 'name'  // Add the fields you want to populate from the `vertical` path
					},
					{
						path: 'project',
						select: 'name'  // Add the fields you want to populate from the `project` path
					}
				]
			})
			.populate('_leadStatus')
			.populate('_center')
			.populate('registeredBy')
			.populate({
				path: '_candidate',
				populate: [
					{ path: '_appliedCourses', populate: [{ path: '_course', select: 'name description' }, { path: 'registeredBy', select: 'name email' }, { path: '_center', select: 'name location' }, { path: '_leadStatus', select: 'title' }] },
				]
			})
			.populate({
				path: 'logs',
				populate: {
					path: 'user',
					select: 'name'
				}
			})
		if (!data._candidate?.personalInfo?.image || data._candidate.personalInfo.image.trim() === '') {
			return res.status(500).json({ status: false, message: "Profile pic required" });
		}



		const isDocsRequired = !!data?._course?.docsRequired?.length > 0

		if (isDocsRequired) {
			const requiredDocs = data._course?.docsRequired || [];
			const uploadedDocs = data.uploadedDocs || [];

			// Map uploaded docs by docsId for quick lookup
			const uploadedDocsMap = {};
			uploadedDocs.forEach(d => {
				if (d.docsId) uploadedDocsMap[d.docsId.toString()] = d;
			});

			// Prepare combined docs array
			const allDocs = requiredDocs.map(reqDoc => {
				const uploadedDoc = uploadedDocsMap[reqDoc._id.toString()];
				if (uploadedDoc) {
					// Agar uploaded hai to uploadedDoc details bhejo
					return {
						...uploadedDoc,
						Name: reqDoc.Name,        // Required document ka name bhi add kar lo
						mandatory: reqDoc.mandatory,
						_id: reqDoc._id
					};
				} else {
					// Agar uploaded nahi hai to Not Uploaded status ke saath dummy object bhejo
					return {
						docsId: reqDoc._id,
						Name: reqDoc.Name,
						mandatory: reqDoc.mandatory,
						status: "Not Uploaded",
						fileUrl: null,
						reason: null,
						verifiedBy: null,
						verifiedDate: null,
						uploadedAt: null
					};
				}
			});

			if (requiredDocs) {

				// Create a merged array with both required docs and uploaded docs info
				combinedDocs = requiredDocs.map(reqDoc => {
					// Convert Mongoose document to plain object
					const docObj = reqDoc.toObject ? reqDoc.toObject() : reqDoc;

					// Find matching uploaded docs for this required doc
					const matchingUploads = uploadedDocs.filter(
						uploadDoc => uploadDoc.docsId.toString() === docObj._id.toString()
					);

					return {
						_id: docObj._id,
						Name: docObj.Name || 'Document',
						mandatory: docObj.mandatory,
						description: docObj.description || '',
						uploads: matchingUploads || []
					};
				});


			} else {
				console.log("Course not found or no docs required");
			};

		}

		const formatDate = (date) => {
			const d = new Date(date);
			const day = String(d.getDate()).padStart(2, '0');
			const month = String(d.getMonth() + 1).padStart(2, '0'); // Months are 0-based
			const year = d.getFullYear();
			return `${day}/${month}/${year}`;
		};

		const dobFormatted = formatDate(data._candidate.dob);

		const getProfileImageDataUri = async (imagePath) => {
			const key = normalizeStorageKey(imagePath);
			if (!key) return null;

			const ext = key.split('.').pop()?.toLowerCase() || 'jpeg';
			const mimeByExt = {
				jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
				gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp',
			};
			const toDataUri = (body, contentType) => {
				const buffer = Buffer.isBuffer(body) ? body : Buffer.from(body);
				return `data:${contentType || mimeByExt[ext] || 'image/jpeg'};base64,${buffer.toString('base64')}`;
			};

			// Profile pics are uploaded via objectStorage (local disk in dev)
			try {
				const localObject = await objectStorage.getObject({ Key: key }).promise();
				return toDataUri(localObject.Body);
			} catch (_) {
				// try S3 / public URL fallbacks
			}

			try {
				const s3Object = await s3.getObject({ Bucket: bucketName, Key: key }).promise();
				return toDataUri(s3Object.Body, s3Object.ContentType);
			} catch (_) {
				// try public URL fallback
			}

			try {
				const publicUrl = /^https?:\/\//i.test(String(imagePath).trim())
					? String(imagePath).trim()
					: resolvePublicUrl(key);
				if (publicUrl && /^https?:\/\//i.test(publicUrl)) {
					const response = await axios.get(publicUrl, { responseType: 'arraybuffer', timeout: 15000 });
					return toDataUri(response.data, response.headers['content-type']);
				}
			} catch (err) {
				console.error('Admission form: failed to load profile image:', key, err.message);
			}

			return null;
		};

		const profileImageDataUri = await getProfileImageDataUri(data._candidate.personalInfo.image);
		const profilePhotoTag = profileImageDataUri
			? `<img class="photo-img" src="${profileImageDataUri}" alt="Profile" />`
			: '<div class="photo-placeholder">Photo</div>';

		const logoPath = path.join(__dirname, '../../../controllers/public/public_assets/images/newpage/logo-ha.svg');
		const logoBase64 = fs.readFileSync(logoPath, { encoding: 'base64' });
		const imgTag = `<img src="data:image/svg+xml;base64,${logoBase64}" />`;
		const htmlContent = `
    <!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Application Form ${fy}</title>
    <style>
        @page {
            size: A4;
            margin: 5mm;
        }
        * {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
        }
        html, body {
            font-family: Arial, sans-serif;
            background-color: #fff;
            font-size: 12px;
            line-height: 1.35;
            width: 100%;
        }
        .form-container {
            width: 100%;
            min-height: 287mm;
            background-color: white;
            border: 1px solid #ccc;
            padding: 4px;
        }
        .form-section {
            page-break-inside: avoid;
            break-inside: avoid;
        }
        .header {
            background-color: #4a5a8a;
            color: white;
            padding: 8px 12px;
            font-weight: bold;
            font-size: 18px;
        }
        .header-info {
            padding: 10px 12px 12px;
            border-bottom: 1px solid #ddd;
        }
        .header-info table {
            width: 100%;
            border-collapse: collapse;
        }
        .header-info td {
            padding: 3px 0;
            font-size: 13px;
            line-height: 1.4;
        }
        .header-info .label {
            font-weight: bold;
            width: 170px;
        }
        .section-header {
            background-color: #4a5a8a;
            color: white;
            padding: 7px 12px;
            font-weight: bold;
            font-size: 13px;
        }
        .section-content {
            padding: 10px 12px 12px;
            position: relative;
        }
        .details-table {
            width: 100%;
            border-collapse: collapse;
        }
        .details-table td {
            padding: 5px 6px;
            font-size: 12px;
            border-bottom: 1px solid #eee;
            vertical-align: top;
            line-height: 1.35;
        }
        .details-table .label {
            font-weight: bold;
            width: 130px;
        }
        .details-table .value {
            padding-left: 8px;
        }
        .photo-section {
            position: absolute;
            right: 12px;
            top: 10px;
        }
        .photo-placeholder {
            width: 105px;
            height: 125px;
            border: 2px solid #ccc;
            background-color: #f9f9f9;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 11px;
            color: #666;
        }
        .photo-img {
            width: 105px;
            height: 125px;
            border: 2px solid #ccc;
            object-fit: cover;
        }
        .address-row {
            display: flex;
            gap: 20px;
        }
        .address-col {
            flex: 1;
        }
        .documents-table {
            width: 100%;
            border-collapse: collapse;
        }
        .documents-table th,
        .documents-table td {
            border: 1px solid #ddd;
            padding: 7px 10px;
            text-align: left;
            font-size: 12px;
            line-height: 1.3;
            vertical-align: middle;
        }
        .documents-table th {
            background-color: #f5f5f5;
            font-weight: bold;
        }
        .declaration-content {
            font-size: 12px;
            line-height: 1.45;
            text-align: justify;
        }
        .declaration-content p {
            margin: 0;
        }
        .signature-section {
            margin-top: 16px;
            text-align: right;
            flex-shrink: 0;
        }
        .signature-name {
            font-weight: bold;
            font-size: 13px;
            margin-top: 4px;
        }
        .clear {
            clear: both;
        }
        .personal-details-content {
            margin-right: 118px;
            min-height: 125px;
        }
        .div-1, .div-2 {
            width: 50%;
        }
        .div-2 {
            padding: 12px 16px;
            display: flex;
            align-items: center;
            justify-content: center;
        }
        .div-2 img {
            max-height: 48px;
            width: auto;
        }
        .section-1st {
            display: flex;
            align-items: stretch;
        }
    </style>
</head>
<body>
    <div class="form-container">
        <!-- Header -->
        <div class="section-1st">
            <div class="div-1">
                <!-- Header -->
                <div class="header">
                    APPLICATION FORM ${fy}

                </div>

                <!-- Header Information -->
                <div class="header-info">
                    <table>

                        <tr>
                            <td class="label">Project :</td>
                            <td>${data?._course?.project?.name || ''}</td>
                        </tr>
                        <tr>
                            <td class="label">Course :</td>
                            <td>${data?._course?.name || ''}</td>
                        </tr>
                        <tr>
                            <td class="label">Application Form Number:</td>
                            <td>${applicationNumber}</td>
                        </tr>
                        <tr>
                            <td class="label">Branch:</td>
                            <td>${data?._center?.name || ''}</td>
                        </tr>
                    </table>
                </div>
            </div>
            <div class="div-2">
            ${imgTag}

            </div>
        </div>
        
        <!-- Personal Details -->
        <div class="section-header">
            PERSONAL DETAILS
        </div>
        
        <div class="section-content">
            <div class="photo-section">
                ${profilePhotoTag}
            </div>
            
            <div class="personal-details-content">
                <table class="details-table">
                    <tr>
                        <td class="label">Full Name:</td>
                        <td class="value">${data?._candidate?.name || ''}</td>
                    </tr>
					<tr>
                        <td class="label">Father Name:</td>
                        <td class="value">${data?._candidate?.personalInfo?.fatherName || ''}</td>
                    </tr>
                    <tr>
                        <td class="label">Mother Name:</td>
                        <td class="value">${data?._candidate?.personalInfo?.motherName || ''}</td>
                    </tr>
                    <tr>
                        <td class="label">Email:</td>
                        <td class="value">${data?._candidate?.email || ''}</td>
                    </tr>
                    <tr>
                        <td class="label">Mobile:</td>
                        <td class="value">${data?._candidate?.mobile || ''}</td>
                    </tr>
                    
                    <tr>
                        <td class="label">Date of Birth:</td>
                        <td class="value">${dobFormatted || ''}</td>
                    </tr>
                    <tr>
                        <td class="label">Gender:</td>
                        <td class="value">${data?._candidate?.sex || ''}</td>
                    </tr>
                </table>
            </div>
            
            <div class="clear"></div>
        </div>
        
        <!-- Permanent Address -->
        <div class="section-header">
            PERMANENT ADDRESS DETAILS
        </div>
        
        <div class="section-content">
            <div class="address-row">
                <div class="address-col">
                    <table class="details-table">
                        <tr>
                            <td class="label">Address Line 1:</td>
                            <td class="value">${data?._candidate?.personalInfo?.currentAddress?.fullAddress || ''}</td>
                        </tr>
                        <tr>
                            <td class="label">State:</td>
                            <td class="value">${data?._candidate?.personalInfo?.currentAddress?.state || ''}</td>
                        </tr>
                        
                    </table>
                </div>
                <div class="address-col">
                    <table class="details-table">
					<tr>
                            <td class="label">City:</td>
                            <td class="value">${data?._candidate?.personalInfo?.currentAddress?.city || ''}</td>

                        </tr>
						<tr>
                            <td class="label">Country:</td>
                            <td class="value">Domestic (Indian Resident)</td>
                        </tr>                      
                        
                       
                    </table>
                </div>
            </div>
        </div>
        
        <!-- Documents Upload -->

		${isDocsRequired ?
				`<div class="form-section">
        <div class="section-header">
            DOCUMENTS UPLOAD
        </div>
        
        <div class="section-content">
            <table class="documents-table">
                <thead>
                    <tr>
                        <th>File Name</th>
                        <th>Status</th>
                    </tr>
                </thead>
                <tbody>
  ${combinedDocs.map(doc => `
    <tr>
      <td>${doc.Name} ${doc.mandatory ? '<span style="color:red">*</span>' : ''} </td>
     <td>${doc.uploads?.length ? doc.uploads[doc.uploads.length - 1].status : 'Not Uploaded'}</td>

    </tr>
  `).join('')}
</tbody>
            </table>
        </div>
        </div>
		` : ''}

        <div class="form-section">
        <!-- Declaration -->
        <div class="section-header">
            DECLARATION
        </div>
        
        <div class="section-content">
            <div class="declaration-content">
                <p>I certify that the information submitted by me in support of this application, is true to the best of my knowledge and belief. I understand that in the event of any information being found false or incorrect, my admission is liable to be rejected / cancelled at any stage of the program. I undertake to abide by the disciplinary rules and regulations of Focal Skills Development.</p>
                
                <div class="signature-section">
                    <div class="signature-name">${data._candidate.name}</div>
                </div>
            </div>
        </div>
        </div>
    </div>
</body>
</html>
  `;

		const browser = await puppeteer.launch({
			headless: true,
			args: ['--no-sandbox', '--disable-setuid-sandbox'],
		});

		const page = await browser.newPage();
		await page.emulateMediaType('print');
		await page.setContent(htmlContent, { waitUntil: "networkidle0" });

		const pdfBuffer = await page.pdf({
			format: "A4",
			printBackground: true,
			margin: { top: '5mm', right: '5mm', bottom: '5mm', left: '5mm' },
		});

		await browser.close();

		// Send PDF buffer as a downloadable file
		res.set({
			"Content-Type": "application/pdf",
			"Content-Disposition": `attachment; filename="application_form.pdf"`,
			"Content-Length": pdfBuffer.length,
		});

		return res.send(pdfBuffer);

	} catch (err) {
		console.error("PDF generation error:", err);
		res.status(500).send({ status: false, message: "Failed to generate PDF" });
	}

})


router.get('/dashbord-data', isCollege, async (req, res) => {
	try {
		const user = req.user;
		const college = await College.findOne({
			'_concernPerson._id': user._id
		});

		// Extract ALL filter parameters from query
		const {
			name,
			courseType,
			status,
			leadStatus,
			sector,
			kyc,
			createdFromDate,
			createdToDate,
			modifiedFromDate,
			modifiedToDate,
			nextActionFromDate,
			nextActionToDate,
			// Multi-select filters (these come as JSON strings)
			projects,
			verticals,
			course,
			center,
			counselor
		} = req.query;


		// Parse multi-select filter values
		let projectsArray = [];
		let verticalsArray = [];
		let courseArray = [];
		let centerArray = [];
		let counselorArray = [];

		try {
			if (projects) projectsArray = JSON.parse(projects);
			if (verticals) verticalsArray = JSON.parse(verticals);
			if (course) courseArray = JSON.parse(course);
			if (center) centerArray = JSON.parse(center);
			if (counselor) counselorArray = JSON.parse(counselor);
		} catch (parseError) {
			console.error('Error parsing filter arrays:', parseError);
		}

		let userSelectedWideningFilter;
		({ verticalsArray, projectsArray, userSelectedWideningFilter } = applyB2cAccessKeepingUserWidening(user, {
			projectsArray, verticalsArray, courseArray, centerArray, name
		}));

		let teamMembers = await resolveB2cOwnershipTeamMembers(user, counselorArray, {
			userSelectedWideningFilter,
			searchAllLeads: isB2cQuickSearch(name),
		});

		// Build date filter
		let dateFilter = {};

		// If no date filter is provided, default to today
		if (!createdFromDate && !createdToDate && !modifiedFromDate && !modifiedToDate && !nextActionFromDate && !nextActionToDate) {
			const todayStart = new Date();
			todayStart.setHours(0, 0, 0, 0);
			const todayEnd = new Date();
			todayEnd.setHours(23, 59, 59, 999);
			dateFilter.createdAt = { $gte: todayStart, $lte: todayEnd };
		} else {
			if (createdFromDate || createdToDate) {
				dateFilter.createdAt = {};
				if (createdFromDate) {
					dateFilter.createdAt.$gte = new Date(createdFromDate);
				}
				if (createdToDate) {
					const toDate = new Date(createdToDate);
					toDate.setHours(23, 59, 59, 999);
					dateFilter.createdAt.$lte = toDate;
				}
			}

			if (modifiedFromDate || modifiedToDate) {
				dateFilter.updatedAt = {};
				if (modifiedFromDate) {
					dateFilter.updatedAt.$gte = new Date(modifiedFromDate);
				}
				if (modifiedToDate) {
					const toDate = new Date(modifiedToDate);
					toDate.setHours(23, 59, 59, 999);
					dateFilter.updatedAt.$lte = toDate;
				}
			}

			if (nextActionFromDate || nextActionToDate) {
				dateFilter.followupDate = {};
				if (nextActionFromDate) {
					dateFilter.followupDate.$gte = new Date(nextActionFromDate);
				}
				if (nextActionToDate) {
					const toDate = new Date(nextActionToDate);
					toDate.setHours(23, 59, 59, 999);
					dateFilter.followupDate.$lte = toDate;
				}
			}
		}

		let appliedCourses = [];

		for (const member of teamMembers) {
			// Convert string member ID to ObjectId if needed
			let memberId = member;
			if (typeof member === 'string') {
				memberId = new mongoose.Types.ObjectId(member);
			}

			// Build base query
			const query = {
				$or: [
					{ registeredBy: memberId },
					{
						$expr: {
							$eq: [
								{ $arrayElemAt: ["$leadAssignment._counsellor", -1] },
								memberId
							]
						}
					}
				],
				...dateFilter
			};

			// Add additional filters
			if (status && status !== 'true') {
				query._leadStatus = new mongoose.Types.ObjectId(status);
			}
			if (leadStatus) {
				query._leadStatus = new mongoose.Types.ObjectId(leadStatus);
			}
			if (kyc && kyc !== 'false') {
				if (kyc === 'true') {
					query.$or = [
						{ kycStage: true },
						{ kyc: true },
						{ admissionDone: true }
					];
				} else {
					query.kycStage = { $nin: [true] };
					query.kyc = { $nin: [true] };
					query.admissionDone = { $nin: [true] };
				}
			}

			const response = await AppliedCourses.find(query)
				.populate({
					path: '_course',
					populate: [
						{
							path: 'sectors',
							select: 'name'
						},
						{
							path: 'vertical',
							select: 'name'
						},
						{
							path: 'project',
							select: 'name'
						}
					]
				})
				.populate('_leadStatus')
				.populate('_center')
				.populate('registeredBy')
				.populate({
					path: '_candidate',
					populate: [
						{ path: '_appliedCourses', populate: [{ path: '_course', select: 'name description' }, { path: 'registeredBy', select: 'name email' }, { path: '_center', select: 'name location' }, { path: '_leadStatus', select: 'title' }] },
					]
				})
				.populate({
					path: 'logs',
					populate: {
						path: 'user',
						select: 'name'
					}
				})
				.sort({ createdAt: -1 });

			response.forEach(doc => {
				if (!appliedCourses.some(existingDoc => existingDoc._id.toString() === doc._id.toString())) {
					appliedCourses.push(doc);
				}
			});
		}

		// Filter by college
		const filteredAppliedCourses = appliedCourses.filter(doc => {
			return doc._course && String(doc._course.college) === String(college._id);
		});

		// Apply additional filters after population
		let finalFilteredCourses = filteredAppliedCourses.filter(doc => {
			// Course type filter
			if (courseType && doc._course) {
				const courseTypeMatch = new RegExp(courseType, 'i').test(doc._course.courseFeeType);
				if (!courseTypeMatch) return false;
			}

			// Sector/Projects filter (multi-select)
			if (projectsArray.length > 0 && doc._course && doc._course.sectors) {
				const sectorMatch = doc._course.sectors.some(sector =>
					projectsArray.includes(sector._id.toString())
				);
				if (!sectorMatch) return false;
			}

			// Verticals filter (multi-select)
			if (verticalsArray.length > 0 && doc._course && doc._course.vertical) {
				const verticalMatch = verticalsArray.includes(doc._course.vertical._id.toString());
				if (!verticalMatch) return false;
			}

			// Course filter (multi-select)
			if (courseArray.length > 0 && doc._course) {
				const courseMatch = courseArray.includes(doc._course._id.toString());
				if (!courseMatch) return false;
			}

			// Center filter (multi-select)
			if (centerArray.length > 0 && doc._center) {
				const centerMatch = centerArray.includes(doc._center._id.toString());
				if (!centerMatch) return false;
			}

			// Name search filter
			if (name && name.trim() && doc._candidate) {
				const searchRegex = new RegExp(name.trim(), 'i');
				const nameMatch = searchRegex.test(doc._candidate.name) ||
					searchRegex.test(doc._candidate.mobile) ||
					searchRegex.test(doc._candidate.email);
				if (!nameMatch) return false;
			}

			return true;
		});

		const results = finalFilteredCourses.map(doc => {
			let selectedSubstatus = null;

			if (doc._leadStatus && doc._leadStatus.substatuses && doc._leadSubStatus) {
				selectedSubstatus = doc._leadStatus.substatuses.find(
					sub => sub._id.toString() === doc._leadSubStatus.toString()
				);
			}

			const docObj = doc.toObject();

			const firstSectorName = docObj._course?.sectors?.[0]?.name || 'N/A';
			if (docObj._course) {
				docObj._course.sectors = firstSectorName;
			}

			const requiredDocs = docObj._course?.docsRequired || [];
			const uploadedDocs = docObj.uploadedDocs || [];

			// Map uploaded docs by docsId for quick lookup
			const uploadedDocsMap = {};
			uploadedDocs.forEach(d => {
				if (d.docsId) uploadedDocsMap[d.docsId.toString()] = d;
			});

			// Prepare combined docs array
			const allDocs = requiredDocs.map(reqDoc => {
				const uploadedDoc = uploadedDocsMap[reqDoc._id.toString()];
				if (uploadedDoc) {
					return {
						...uploadedDoc,
						Name: reqDoc.Name,
						mandatory: reqDoc.mandatory,
						_id: reqDoc._id
					};
				} else {
					return {
						docsId: reqDoc._id,
						Name: reqDoc.Name,
						mandatory: reqDoc.mandatory,
						status: "Not Uploaded",
						fileUrl: null,
						reason: null,
						verifiedBy: null,
						verifiedDate: null,
						uploadedAt: null
					};
				}
			});

			let combinedDocs = [];
			if (requiredDocs) {
				combinedDocs = requiredDocs.map(reqDoc => {
					const docObj = reqDoc.toObject ? reqDoc.toObject() : reqDoc;
					const matchingUploads = uploadedDocs.filter(
						uploadDoc => uploadDoc.docsId.toString() === docObj._id.toString()
					);

					return {
						_id: docObj._id,
						Name: docObj.Name || 'Document',
						mandatory: docObj.mandatory,
						description: docObj.description || '',
						uploads: matchingUploads || []
					};
				});
			}

			// Count calculations
			let verifiedCount = 0;
			let RejectedCount = 0;
			let pendingVerificationCount = 0;
			let notUploadedCount = 0;

			allDocs.forEach(doc => {
				if (doc.status === "Verified") verifiedCount++;
				else if (doc.status === "Rejected") RejectedCount++;
				else if (doc.status === "Pending") pendingVerificationCount++;
				else if (doc.status === "Not Uploaded") notUploadedCount++;
			});

			const totalRequired = allDocs.length;
			const uploadedCount = allDocs.filter(doc => doc.status !== "Not Uploaded").length;
			const uploadPercentage = totalRequired > 0
				? Math.round((uploadedCount / totalRequired) * 100)
				: 0;

			return {
				...docObj,
				selectedSubstatus,
				uploadedDocs: combinedDocs,
				docCounts: {
					totalRequired,
					RejectedCount,
					uploadedCount,
					verifiedCount,
					pendingVerificationCount,
					notUploadedCount,
					uploadPercentage
				}
			};
		});

		const totalCount = results.length;

		res.status(200).json({
			success: true,
			count: results.length,
			totalCount,
			data: results,
			allData: results,
			// Filter info for debugging
			appliedFilters: {
				dateFilters: {
					createdFromDate,
					createdToDate,
					modifiedFromDate,
					modifiedToDate,
					nextActionFromDate,
					nextActionToDate,
					appliedDateFilter: Object.keys(dateFilter).length > 0 ? dateFilter : 'No date filter applied'
				},
				otherFilters: {
					name,
					courseType,
					status,
					leadStatus,
					sector,
					kyc,
					projects: projectsArray,
					verticals: verticalsArray,
					course: courseArray,
					center: centerArray,
					counselor: counselorArray
				}
			}
		});

	} catch (err) {
		console.error(err);
		res.status(500).json({
			success: false,
			message: "Server Error"
		});
	}
});

router.get('/filters-data', [isCollege], async (req, res) => {
	try {
		const user = req.user;
		const collegeIdFromUser = user?.college?._id || user?.college;
		const college = collegeIdFromUser
			? await College.findById(collegeIdFromUser)
				.select('_concernPerson')
				.populate('_concernPerson._id', 'name status isDeleted')
			: await College.findOne({ '_concernPerson._id': user._id })
				.select('_concernPerson')
				.populate('_concernPerson._id', 'name status isDeleted');
		if (!college) {
			return res.status(404).json({ status: false, message: 'College not found' });
		}
		const collegeId = college._id;

		const [allVerticals, allProjects, allCourses, allCenters] = await Promise.all([
			Vertical.find({ college: collegeId, status: { $ne: false } }).select('_id name').lean(),
			Project.find({ college: collegeId, status: 'active' }).select('_id name vertical').lean(),
			Courses.find({ college: collegeId, status: true, isDeleted: { $ne: true } }).select('_id name vertical project').lean(),
			Center.find({ college: collegeId, status: true }).select('_id name').lean(),
		]);

		const access = getB2cAccessScope(user);
		let verticals = allVerticals.map((v) => ({ _id: v._id, name: v.name }));
		let projects = allProjects.map((p) => ({ _id: p._id, name: p.name, vertical: p.vertical || null }));
		if (access.verticalIds.length) {
			verticals = verticals.filter((v) => access.verticalIds.includes(String(v._id)));
		}
		if (access.projectIds.length) {
			projects = projects.filter((p) => access.projectIds.includes(String(p._id)));
		}

		const counselors = [];
		(college._concernPerson || []).forEach((person) => {
			const concernUser = person?._id;
			if (!concernUser?._id || !concernUser?.name) return;
			if (concernUser.status !== true) return;
			if (concernUser.isDeleted === true) return;
			counselors.push({
				_id: concernUser._id,
				name: concernUser.name,
				status: concernUser.status,
			});
		});

		res.json({
			status: true,
			verticals,
			projects,
			courses: allCourses.map((c) => ({ _id: c._id, name: c.name })),
			centers: allCenters.map((c) => ({ _id: c._id, name: c.name })),
			counselors,
		});
	} catch (err) {
		console.error('Error in /filters-data:', err);
		res.status(500).json({ status: false, message: err.message });
	}
});

router.route("/admission-list/:courseId/:centerId").get(isCollege, async (req, res) => {
	try {
		const user = req.user;
		let { courseId, centerId } = req.params;
		if (!courseId || !centerId) {
			return res.status(400).json({ status: false, message: 'Course ID and center ID are required' });
		}
		// Convert string IDs to ObjectId for aggregation
		if (typeof courseId === 'string') {
			courseId = new mongoose.Types.ObjectId(courseId);
		}
		if (typeof centerId === 'string') {
			centerId = new mongoose.Types.ObjectId(centerId);
		}

		const college = await College.findOne({
			'_concernPerson._id': user._id
		});

		const page = parseInt(req.query.page) || 1;
		const limit = parseInt(req.query.limit) || 20;
		const skip = (page - 1) * limit;

		// Extract filter parameters from query
		const { name, search } = req.query;

		// Build aggregation pipeline
		let aggregationPipeline = [];

		// Base match stage
		let baseMatchStage = {
			admissionDone: { $in: [true] },
			_course: courseId,
			_center: centerId
		};

		// Add date filters to base match
		if (req.query.fromDate) {
			baseMatchStage.createdAt = { $gte: new Date(req.query.fromDate) };
		}
		if (req.query.toDate) {
			baseMatchStage.createdAt = { ...baseMatchStage.createdAt, $lte: new Date(req.query.toDate) };
		}
		if (req.query.createdFromDate) {
			baseMatchStage.createdAt = { ...baseMatchStage.createdAt, $gte: new Date(req.query.createdFromDate) };
		}
		if (req.query.createdToDate) {
			baseMatchStage.createdAt = { ...baseMatchStage.createdAt, $lte: new Date(req.query.createdToDate) };
		}
		if (req.query.modifiedFromDate) {
			baseMatchStage.updatedAt = { $gte: new Date(req.query.modifiedFromDate) };
		}
		if (req.query.modifiedToDate) {
			baseMatchStage.updatedAt = { ...baseMatchStage.updatedAt, $lte: new Date(req.query.modifiedToDate) };
		}
		if (req.query.nextActionFromDate) {
			baseMatchStage.nextActionDate = { $gte: new Date(req.query.nextActionFromDate) };
		}
		if (req.query.nextActionToDate) {
			baseMatchStage.nextActionDate = { ...baseMatchStage.nextActionDate, $lte: new Date(req.query.nextActionToDate) };
		}

		// Status filters
		if (req.query.status && req.query.status !== 'all') {
			if (req.query.status === "admission") {
				baseMatchStage.admissionDone = { $in: [true] };
				baseMatchStage.isZeroPeriodAssigned = { $in: [false] };
				baseMatchStage.isBatchFreeze = { $in: [false] };
				baseMatchStage.dropout = { $in: [false] };
			}
			if (req.query.status === "dropout") {
				baseMatchStage.dropout = { $in: [true] };
			}
			if (req.query.status === "zeroPeriod") {
				baseMatchStage.isZeroPeriodAssigned = true;
				baseMatchStage.isBatchFreeze = { $in: [false] };
				baseMatchStage.dropout = { $in: [false] };
			}
			if (req.query.status === "batchFreeze") {
				baseMatchStage.isBatchFreeze = { $in: [true] };
				baseMatchStage.dropout = { $in: [false] };
			}
		}

		// Other filters
		if (req.query.courseType) {
			baseMatchStage.courseType = req.query.courseType;
		}
		if (req.query.leadStatus) {
			baseMatchStage._leadStatus = new mongoose.Types.ObjectId(req.query.leadStatus);
		}
		if (req.query.sector) {
			baseMatchStage.sector = req.query.sector;
		}

		// Add base match stage
		aggregationPipeline.push({ $match: baseMatchStage });


		// Lookup stages for all related collections
		aggregationPipeline.push(
			// Course lookup with sectors population
			{
				$lookup: {
					from: 'courses',
					localField: '_course',
					foreignField: '_id',
					as: '_course',
					pipeline: [
						{
							$lookup: {
								from: 'sectors',
								localField: 'sectors',
								foreignField: '_id',
								as: 'sectors'
							}
						}
					]
				}
			},
			{ $unwind: '$_course' },

			// Lead Status lookup
			{
				$lookup: {
					from: 'status',
					localField: '_leadStatus',
					foreignField: '_id',
					as: '_leadStatus'
				}
			},
			{ $unwind: { path: '$_leadStatus', preserveNullAndEmptyArrays: true } },

			// Center lookup
			{
				$lookup: {
					from: 'centers',
					localField: '_center',
					foreignField: '_id',
					as: '_center'
				}
			},
			{ $unwind: { path: '$_center', preserveNullAndEmptyArrays: true } },

			// Batch lookup
			{
				$lookup: {
					from: 'batches',
					localField: 'batch',
					foreignField: '_id',
					as: 'batch'
				}
			},
			{ $unwind: { path: '$batch', preserveNullAndEmptyArrays: true } },

			// Registered By lookup
			{
				$lookup: {
					from: 'users',
					localField: 'registeredBy',
					foreignField: '_id',
					as: 'registeredBy'
				}
			},
			{ $unwind: { path: '$registeredBy', preserveNullAndEmptyArrays: true } },

			// Candidate lookup with applied courses
			{
				$lookup: {
					from: 'candidateprofiles',
					localField: '_candidate',
					foreignField: '_id',
					as: '_candidate',
					pipeline: [
						{
							$lookup: {
								from: 'appliedcourses',
								localField: '_appliedCourses',
								foreignField: '_id',
								as: '_appliedCourses',
								pipeline: [
									{ $lookup: { from: 'courses', localField: '_course', foreignField: '_id', as: '_course' } },
									{ $lookup: { from: 'users', localField: 'registeredBy', foreignField: '_id', as: 'registeredBy' } },
									{ $lookup: { from: 'centers', localField: '_center', foreignField: '_id', as: '_center' } },
									{ $lookup: { from: 'status', localField: '_leadStatus', foreignField: '_id', as: '_leadStatus' } }
								]
							}
						}
					]
				}
			},
			{ $unwind: { path: '$_candidate', preserveNullAndEmptyArrays: true } },

			// Logs lookup
			{
				$lookup: {
					from: 'users',
					localField: 'logs.user',
					foreignField: '_id',
					as: 'logUsers'
				}
			},
			{
				$addFields: {
					logs: {
						$map: {
							input: "$logs",
							as: "log",
							in: {
								$mergeObjects: [
									"$$log",
									{
										user: {
											$arrayElemAt: [
												{
													$filter: {
														input: "$logUsers",
														cond: { $eq: ["$$this._id", "$$log.user"] }
													}
												},
												0
											]
										}
									}
								]
							}
						}
					}
				}
			}
		);

		// Filter by college
		aggregationPipeline.push({
			$match: {
				'_course.college': college._id
			}
		});


		// Apply additional filters based on populated data
		let additionalMatches = {};

		// Name search filter (searches in name, mobile, email - same as /applied route)
		if (name && name.trim()) {
			const searchTerm = name.trim();
			const searchRegex = new RegExp(searchTerm, 'i');

			additionalMatches.$or = [
				{ '_candidate.name': searchRegex },
				{ '_candidate.mobile': parseInt(searchTerm) || searchTerm },
				{ '_candidate.email': searchRegex }
			];
		}

		// Legacy search filter (for backward compatibility)
		if (search && search.trim()) {
			const searchTerm = search.trim();
			const searchRegex = new RegExp(searchTerm, 'i');

			if (additionalMatches.$or) {
				// If already has $or from name filter, combine them
				additionalMatches.$and = [
					{ $or: additionalMatches.$or },
					{
						$or: [
							{ '_candidate.name': searchRegex },
							{ '_candidate.mobile': parseInt(searchTerm) || searchTerm },
							{ '_candidate.email': searchRegex }
						]
					}
				];
				delete additionalMatches.$or;
			} else {
				additionalMatches.$or = [
					{ '_candidate.name': searchRegex },
					{ '_candidate.mobile': parseInt(searchTerm) || searchTerm },
					{ '_candidate.email': searchRegex }
				];
			}
		}

		// Add additional match stage if any filters are applied
		if (Object.keys(additionalMatches).length > 0) {
			aggregationPipeline.push({ $match: additionalMatches });
		}

		// Count without sorting. Sorting the full joined set exceeds MongoDB's 32MB in-memory limit.
		const totalCountResult = await AppliedCourses.aggregate([
			...aggregationPipeline,
			{ $count: 'total' }
		]);
		const totalCount = totalCountResult[0]?.total || 0;

		// Sort only this page query, and let MongoDB spill that sort to disk.
		const appliedCourses = await AppliedCourses.aggregate([
			...aggregationPipeline,
			{ $sort: { createdAt: -1 } },
			{ $skip: skip },
			{ $limit: limit }
		]).allowDiskUse(true);

		// Calculate filter counts without loading or sorting every document.
		const calculateFilterCounts = async () => {
			const countPipeline = aggregationPipeline.map((stage, index) => {
				if (index !== 0) return stage;

				const baseMatch = { ...baseMatchStage };
				delete baseMatch.admissionDone;
				delete baseMatch.isZeroPeriodAssigned;
				delete baseMatch.isBatchFreeze;
				delete baseMatch.dropout;
				baseMatch.admissionDone = { $in: [true] };

				return { $match: baseMatch };
			});

			countPipeline.push({
				$group: {
					_id: null,
					all: { $sum: 1 },
					dropout: {
						$sum: { $cond: [{ $eq: ['$dropout', true] }, 1, 0] }
					},
					zeroPeriod: {
						$sum: {
							$cond: [{
								$and: [
									{ $eq: ['$isZeroPeriodAssigned', true] },
									{ $eq: ['$isBatchFreeze', false] },
									{ $eq: ['$dropout', false] }
								]
							}, 1, 0]
						}
					},
					batchFreeze: {
						$sum: {
							$cond: [{
								$and: [
									{ $eq: ['$isBatchFreeze', true] },
									{ $eq: ['$dropout', false] }
								]
							}, 1, 0]
						}
					},
					admission: {
						$sum: {
							$cond: [{
								$and: [
									{ $eq: ['$admissionDone', true] },
									{ $eq: ['$isZeroPeriodAssigned', false] },
									{ $eq: ['$isBatchFreeze', false] },
									{ $eq: ['$dropout', false] }
								]
							}, 1, 0]
						}
					}
				}
			});

			const [counts] = await AppliedCourses.aggregate(countPipeline);

			return {
				all: counts?.all || 0,
				dropout: counts?.dropout || 0,
				zeroPeriod: counts?.zeroPeriod || 0,
				batchFreeze: counts?.batchFreeze || 0,
				admission: counts?.admission || 0
			};
		};

		const filterCounts = await calculateFilterCounts();
		// Process results for document counts and other formatting
		const result = appliedCourses.map(doc => {
			let selectedSubstatus = null;

			if (doc._leadStatus && doc._leadStatus.substatuses && doc._leadSubStatus) {
				selectedSubstatus = doc._leadStatus.substatuses.find(
					sub => sub._id.toString() === doc._leadSubStatus.toString()
				);
			}

			// Process sectors to show first sector name
			const firstSectorName = doc._course?.sectors?.[0]?.name || 'N/A';
			if (doc._course) {
				doc._course.sectors = firstSectorName;
			}

			const requiredDocs = doc._course?.docsRequired || [];
			const uploadedDocs = doc.uploadedDocs || [];

			// Map uploaded docs by docsId for quick lookup
			const uploadedDocsMap = {};
			uploadedDocs.forEach(d => {
				if (d.docsId) uploadedDocsMap[d.docsId.toString()] = d;
			});

			let combinedDocs = [];

			if (requiredDocs) {
				// Create a merged array with both required docs and uploaded docs info
				combinedDocs = requiredDocs.map(reqDoc => {
					// Convert Mongoose document to plain object
					const docObj = reqDoc.toObject ? reqDoc.toObject() : reqDoc;

					// Find matching uploaded docs for this required doc
					const matchingUploads = uploadedDocs.filter(
						uploadDoc => uploadDoc.docsId.toString() === docObj._id.toString()
					);

					return {
						_id: docObj._id,
						Name: docObj.Name || 'Document',
						description: docObj.description || '',
						uploads: matchingUploads || []
					};
				});
			}

			// Prepare combined docs array for legacy compatibility
			const allDocs = requiredDocs.map(reqDoc => {
				const uploadedDoc = uploadedDocsMap[reqDoc._id.toString()];
				if (uploadedDoc) {
					return {
						...uploadedDoc,
						Name: reqDoc.Name,
						_id: reqDoc._id
					};
				} else {
					return {
						docsId: reqDoc._id,
						Name: reqDoc.Name,
						status: "Not Uploaded",
						fileUrl: null,
						reason: null,
						verifiedBy: null,
						verifiedDate: null,
						uploadedAt: null
					};
				}
			});

			// Count calculations
			let verifiedCount = 0;
			let RejectedCount = 0;
			let pendingVerificationCount = 0;
			let notUploadedCount = 0;

			allDocs.forEach(doc => {
				if (doc.status === "Verified") verifiedCount++;
				else if (doc.status === "Rejected") RejectedCount++;
				else if (doc.status === "Pending") pendingVerificationCount++;
				else if (doc.status === "Not Uploaded") notUploadedCount++;
			});

			const totalRequired = allDocs.length;
			const uploadedCount = allDocs.filter(doc => doc.status !== "Not Uploaded").length;
			const uploadPercentage = totalRequired > 0
				? Math.round((uploadedCount / totalRequired) * 100)
				: 0;

			return {
				...doc,
				selectedSubstatus,
				uploadedDocs: combinedDocs,
				docCounts: {
					totalRequired,
					RejectedCount,
					uploadedCount,
					verifiedCount,
					pendingVerificationCount,
					notUploadedCount,
					uploadPercentage
				}
			};
		});

		const pendingKycCount = result.filter(doc =>
			doc.kycStage === true && doc.kyc === false
		).length;
		const doneKycCount = result.length - pendingKycCount;

		res.status(200).json({
			success: true,
			filterCounts,
			count: result.length,
			page,
			limit,
			totalCount,
			totalPages: Math.ceil(totalCount / limit),
			data: result,
		});

	} catch (err) {
		console.error(err);
		res.status(500).json({
			success: false,
			message: "Server Error"
		});
	}
});

router.route("/admission-list/:batchId").get(isCollege, async (req, res) => {
	try {
		const user = req.user;
		let { batchId } = req.params;
		if (!batchId) {
			return res.status(400).json({ status: false, message: 'Batch ID is required' });
		}
		// Convert string IDs to ObjectId for aggregation

		if (typeof batchId === 'string') {
			batchId = new mongoose.Types.ObjectId(batchId);
		}

		const college = await College.findOne({
			'_concernPerson._id': user._id
		});

		const page = parseInt(req.query.page) || 1;
		const limit = parseInt(req.query.limit) || 50;
		const skip = (page - 1) * limit;

		// Extract filter parameters from query
		const { name, search } = req.query;

		// Build aggregation pipeline
		let aggregationPipeline = [];

		// Base match stage
		let baseMatchStage = {
			admissionDone: { $in: [true] },
			batch: batchId
		};

		// Add date filters to base match
		if (req.query.fromDate) {
			baseMatchStage.createdAt = { $gte: new Date(req.query.fromDate) };
		}
		if (req.query.toDate) {
			baseMatchStage.createdAt = { ...baseMatchStage.createdAt, $lte: new Date(req.query.toDate) };
		}
		if (req.query.createdFromDate) {
			baseMatchStage.createdAt = { ...baseMatchStage.createdAt, $gte: new Date(req.query.createdFromDate) };
		}
		if (req.query.createdToDate) {
			baseMatchStage.createdAt = { ...baseMatchStage.createdAt, $lte: new Date(req.query.createdToDate) };
		}
		if (req.query.modifiedFromDate) {
			baseMatchStage.updatedAt = { $gte: new Date(req.query.modifiedFromDate) };
		}
		if (req.query.modifiedToDate) {
			baseMatchStage.updatedAt = { ...baseMatchStage.updatedAt, $lte: new Date(req.query.modifiedToDate) };
		}
		if (req.query.nextActionFromDate) {
			baseMatchStage.nextActionDate = { $gte: new Date(req.query.nextActionFromDate) };
		}
		if (req.query.nextActionToDate) {
			baseMatchStage.nextActionDate = { ...baseMatchStage.nextActionDate, $lte: new Date(req.query.nextActionToDate) };
		}

		// Status filters
		if (req.query.status && req.query.status !== 'all') {
			if (req.query.status === "admission") {
				baseMatchStage.admissionDone = { $in: [true] };
				baseMatchStage.isZeroPeriodAssigned = { $in: [false] };
				baseMatchStage.isBatchFreeze = { $in: [false] };
				baseMatchStage.dropout = { $in: [false] };
			}
			if (req.query.status === "dropout") {
				baseMatchStage.dropout = { $in: [true] };
			}
			if (req.query.status === "zeroPeriod") {
				baseMatchStage.isZeroPeriodAssigned = true;
				baseMatchStage.isBatchFreeze = { $in: [false] };
				baseMatchStage.dropout = { $in: [false] };
			}
			if (req.query.status === "batchFreeze") {
				baseMatchStage.isBatchFreeze = { $in: [true] };
				baseMatchStage.dropout = { $in: [false] };
			}
		}

		// Other filters
		if (req.query.courseType) {
			baseMatchStage.courseType = req.query.courseType;
		}
		if (req.query.leadStatus) {
			baseMatchStage._leadStatus = new mongoose.Types.ObjectId(req.query.leadStatus);
		}
		if (req.query.sector) {
			baseMatchStage.sector = req.query.sector;
		}

		// Add base match stage
		aggregationPipeline.push({ $match: baseMatchStage });


		// Lookup stages for all related collections
		aggregationPipeline.push(
			// Course lookup with sectors population
			{
				$lookup: {
					from: 'courses',
					localField: '_course',
					foreignField: '_id',
					as: '_course',
					pipeline: [
						{
							$lookup: {
								from: 'sectors',
								localField: 'sectors',
								foreignField: '_id',
								as: 'sectors'
							}
						}
					]
				}
			},
			{ $unwind: '$_course' },

			// Lead Status lookup
			{
				$lookup: {
					from: 'status',
					localField: '_leadStatus',
					foreignField: '_id',
					as: '_leadStatus'
				}
			},
			{ $unwind: { path: '$_leadStatus', preserveNullAndEmptyArrays: true } },

			// Center lookup
			{
				$lookup: {
					from: 'centers',
					localField: '_center',
					foreignField: '_id',
					as: '_center'
				}
			},
			{ $unwind: { path: '$_center', preserveNullAndEmptyArrays: true } },

			// Batch lookup
			{
				$lookup: {
					from: 'batches',
					localField: 'batch',
					foreignField: '_id',
					as: 'batch'
				}
			},
			{ $unwind: { path: '$batch', preserveNullAndEmptyArrays: true } },

			// Registered By lookup
			{
				$lookup: {
					from: 'users',
					localField: 'registeredBy',
					foreignField: '_id',
					as: 'registeredBy'
				}
			},
			{ $unwind: { path: '$registeredBy', preserveNullAndEmptyArrays: true } },

			// Candidate lookup with applied courses
			{
				$lookup: {
					from: 'candidateprofiles',
					localField: '_candidate',
					foreignField: '_id',
					as: '_candidate',
					pipeline: [
						{
							$lookup: {
								from: 'appliedcourses',
								localField: '_appliedCourses',
								foreignField: '_id',
								as: '_appliedCourses',
								pipeline: [
									{ $lookup: { from: 'courses', localField: '_course', foreignField: '_id', as: '_course' } },
									{ $lookup: { from: 'users', localField: 'registeredBy', foreignField: '_id', as: 'registeredBy' } },
									{ $lookup: { from: 'centers', localField: '_center', foreignField: '_id', as: '_center' } },
									{ $lookup: { from: 'status', localField: '_leadStatus', foreignField: '_id', as: '_leadStatus' } }
								]
							}
						}
					]
				}
			},
			{ $unwind: { path: '$_candidate', preserveNullAndEmptyArrays: true } },

			// Logs lookup
			{
				$lookup: {
					from: 'users',
					localField: 'logs.user',
					foreignField: '_id',
					as: 'logUsers'
				}
			},
			{
				$addFields: {
					logs: {
						$map: {
							input: "$logs",
							as: "log",
							in: {
								$mergeObjects: [
									"$$log",
									{
										user: {
											$arrayElemAt: [
												{
													$filter: {
														input: "$logUsers",
														cond: { $eq: ["$$this._id", "$$log.user"] }
													}
												},
												0
											]
										}
									}
								]
							}
						}
					}
				}
			}
		);

		// Test intermediate results before college filter
		const intermediateResults = await AppliedCourses.aggregate(aggregationPipeline);


		// Filter by college
		aggregationPipeline.push({
			$match: {
				'_course.college': college._id
			}
		});


		// Apply additional filters based on populated data
		let additionalMatches = {};

		// Name search filter (searches in name, mobile, email - same as /applied route)
		if (name && name.trim()) {
			const searchTerm = name.trim();
			const searchRegex = new RegExp(searchTerm, 'i');

			additionalMatches.$or = [
				{ '_candidate.name': searchRegex },
				{ '_candidate.mobile': parseInt(searchTerm) || searchTerm },
				{ '_candidate.email': searchRegex }
			];
		}

		// Legacy search filter (for backward compatibility)
		if (search && search.trim()) {
			const searchTerm = search.trim();
			const searchRegex = new RegExp(searchTerm, 'i');

			if (additionalMatches.$or) {
				// If already has $or from name filter, combine them
				additionalMatches.$and = [
					{ $or: additionalMatches.$or },
					{
						$or: [
							{ '_candidate.name': searchRegex },
							{ '_candidate.mobile': parseInt(searchTerm) || searchTerm },
							{ '_candidate.email': searchRegex }
						]
					}
				];
				delete additionalMatches.$or;
			} else {
				additionalMatches.$or = [
					{ '_candidate.name': searchRegex },
					{ '_candidate.mobile': parseInt(searchTerm) || searchTerm },
					{ '_candidate.email': searchRegex }
				];
			}
		}

		// Add additional match stage if any filters are applied
		if (Object.keys(additionalMatches).length > 0) {
			aggregationPipeline.push({ $match: additionalMatches });
		}

		// Sort by creation date
		aggregationPipeline.push({
			$sort: { createdAt: -1 }
		});

		// Execute aggregation for total count (without pagination)
		const totalResults = await AppliedCourses.aggregate(aggregationPipeline);


		const totalCount = totalResults.length;

		// Add pagination to pipeline
		aggregationPipeline.push(
			{ $skip: skip },
			{ $limit: limit }
		);

		// Execute aggregation with pagination
		const appliedCourses = await AppliedCourses.aggregate(aggregationPipeline);

		// Calculate filter counts (simplified version)
		const calculateFilterCounts = async () => {
			// Use base aggregation pipeline for counts (without status filter)
			let countPipeline = aggregationPipeline.slice(0, -2); // Remove skip and limit

			// Remove status filter from base match for counting
			let baseMatch = { ...baseMatchStage };
			delete baseMatch.admissionDone;
			delete baseMatch.isZeroPeriodAssigned;
			delete baseMatch.isBatchFreeze;
			delete baseMatch.dropout;
			baseMatch.admissionDone = { $in: [true] }; // Keep base admission filter

			countPipeline[0] = { $match: baseMatch };

			const allResults = await AppliedCourses.aggregate(countPipeline);

			const counts = {
				all: allResults.length,
				dropout: allResults.filter(doc => doc.dropout === true).length,
				zeroPeriod: allResults.filter(doc => (doc.isZeroPeriodAssigned === true && doc.isBatchFreeze === false && doc.dropout === false)).length,
				batchFreeze: allResults.filter(doc => (doc.isBatchFreeze === true && doc.dropout === false)).length,
				admission: allResults.filter(doc => (doc.admissionDone === true && doc.isZeroPeriodAssigned === false && doc.isBatchFreeze === false && doc.dropout === false)).length,
			};

			return counts;
		};

		const filterCounts = await calculateFilterCounts();
		// Process results for document counts and other formatting
		const result = appliedCourses.map(doc => {
			let selectedSubstatus = null;

			if (doc._leadStatus && doc._leadStatus.substatuses && doc._leadSubStatus) {
				selectedSubstatus = doc._leadStatus.substatuses.find(
					sub => sub._id.toString() === doc._leadSubStatus.toString()
				);
			}

			// Process sectors to show first sector name
			const firstSectorName = doc._course?.sectors?.[0]?.name || 'N/A';
			if (doc._course) {
				doc._course.sectors = firstSectorName;
			}

			const requiredDocs = doc._course?.docsRequired || [];
			const uploadedDocs = doc.uploadedDocs || [];

			// Map uploaded docs by docsId for quick lookup
			const uploadedDocsMap = {};
			uploadedDocs.forEach(d => {
				if (d.docsId) uploadedDocsMap[d.docsId.toString()] = d;
			});

			let combinedDocs = [];

			if (requiredDocs) {
				// Create a merged array with both required docs and uploaded docs info
				combinedDocs = requiredDocs.map(reqDoc => {
					// Convert Mongoose document to plain object
					const docObj = reqDoc.toObject ? reqDoc.toObject() : reqDoc;

					// Find matching uploaded docs for this required doc
					const matchingUploads = uploadedDocs.filter(
						uploadDoc => uploadDoc.docsId.toString() === docObj._id.toString()
					);

					return {
						_id: docObj._id,
						Name: docObj.Name || 'Document',
						description: docObj.description || '',
						uploads: matchingUploads || []
					};
				});
			}

			// Prepare combined docs array for legacy compatibility
			const allDocs = requiredDocs.map(reqDoc => {
				const uploadedDoc = uploadedDocsMap[reqDoc._id.toString()];
				if (uploadedDoc) {
					return {
						...uploadedDoc,
						Name: reqDoc.Name,
						_id: reqDoc._id
					};
				} else {
					return {
						docsId: reqDoc._id,
						Name: reqDoc.Name,
						status: "Not Uploaded",
						fileUrl: null,
						reason: null,
						verifiedBy: null,
						verifiedDate: null,
						uploadedAt: null
					};
				}
			});

			// Count calculations
			let verifiedCount = 0;
			let RejectedCount = 0;
			let pendingVerificationCount = 0;
			let notUploadedCount = 0;

			allDocs.forEach(doc => {
				if (doc.status === "Verified") verifiedCount++;
				else if (doc.status === "Rejected") RejectedCount++;
				else if (doc.status === "Pending") pendingVerificationCount++;
				else if (doc.status === "Not Uploaded") notUploadedCount++;
			});

			const totalRequired = allDocs.length;
			const uploadedCount = allDocs.filter(doc => doc.status !== "Not Uploaded").length;
			const uploadPercentage = totalRequired > 0
				? Math.round((uploadedCount / totalRequired) * 100)
				: 0;

			return {
				...doc,
				selectedSubstatus,
				uploadedDocs: combinedDocs,
				docCounts: {
					totalRequired,
					RejectedCount,
					uploadedCount,
					verifiedCount,
					pendingVerificationCount,
					notUploadedCount,
					uploadPercentage
				}
			};
		});

		const pendingKycCount = result.filter(doc =>
			doc.kycStage === true && doc.kyc === false
		).length;
		const doneKycCount = result.length - pendingKycCount;

		res.status(200).json({
			success: true,
			filterCounts,
			count: result.length,
			page,
			limit,
			totalCount,
			totalPages: Math.ceil(totalCount / limit),
			data: result,
		});

	} catch (err) {
		console.error(err);
		res.status(500).json({
			success: false,
			message: "Server Error"
		});
	}
});

// Trainer-specific admission list endpoint
router.route("/traineradmission-list/:batchId").get(isTrainer, async (req, res) => {
	try {
		const user = req.user;
		const college = req.college;
		let { batchId } = req.params;

		// console.log('Trainer admission-list called for batchId:', batchId);
		// console.log('Trainer user:', user.name, user._id);
		// console.log('College:', college?.name, college?._id);

		if (!batchId) {
			return res.status(400).json({ success: false, message: 'Batch ID is required' });
		}

		// Convert string IDs to ObjectId for aggregation
		if (typeof batchId === 'string') {
			batchId = new mongoose.Types.ObjectId(batchId);
		}

		// Verify trainer has access to this batch
		const batch = await Batch.findById(batchId);
		if (!batch) {
			return res.status(404).json({ success: false, message: 'Batch not found' });
		}

		// console.log('Batch found:', batch.name);
		// console.log('Batch trainers:', batch.trainers);

		// Check if trainer is assigned to this batch
		const isTrainerAssigned = batch.trainers.some(trainerId => trainerId.toString() === user._id.toString());
		if (!isTrainerAssigned) {
			return res.status(403).json({ success: false, message: 'You are not assigned to this batch' });
		}

		// console.log('Trainer is assigned to batch');

		const page = parseInt(req.query.page) || 1;
		const limit = parseInt(req.query.limit) || 50;
		const skip = (page - 1) * limit;

		// Extract filter parameters from query
		const { search } = req.query;

		// Build aggregation pipeline
		let aggregationPipeline = [];

		// Base match stage
		let baseMatchStage = {
			admissionDone: { $in: [true] },
			batch: batchId
		};

		// console.log('Base match stage:', JSON.stringify(baseMatchStage));

		// Status filters
		if (req.query.status && req.query.status !== 'all') {
			if (req.query.status === "admission") {
				baseMatchStage.admissionDone = { $in: [true] };
				baseMatchStage.isZeroPeriodAssigned = { $in: [false] };
				baseMatchStage.isBatchFreeze = { $in: [false] };
				baseMatchStage.dropout = { $in: [false] };
			}
			if (req.query.status === "dropout") {
				baseMatchStage.dropout = { $in: [true] };
			}
			if (req.query.status === "zeroPeriod") {
				baseMatchStage.isZeroPeriodAssigned = true;
				baseMatchStage.isBatchFreeze = { $in: [false] };
				baseMatchStage.dropout = { $in: [false] };
			}
			if (req.query.status === "batchFreeze") {
				baseMatchStage.isBatchFreeze = { $in: [true] };
				baseMatchStage.dropout = { $in: [false] };
			}
		}

		// Add base match stage
		aggregationPipeline.push({ $match: baseMatchStage });

		// Lookup stages for all related collections
		aggregationPipeline.push(
			// Course lookup with sectors population
			{
				$lookup: {
					from: 'courses',
					localField: '_course',
					foreignField: '_id',
					as: '_course',
					pipeline: [
						{
							$lookup: {
								from: 'sectors',
								localField: 'sectors',
								foreignField: '_id',
								as: 'sectors'
							}
						}
					]
				}
			},
			{ $unwind: '$_course' },

			// Lead Status lookup
			{
				$lookup: {
					from: 'status',
					localField: '_leadStatus',
					foreignField: '_id',
					as: '_leadStatus'
				}
			},
			{ $unwind: { path: '$_leadStatus', preserveNullAndEmptyArrays: true } },

			// Center lookup
			{
				$lookup: {
					from: 'centers',
					localField: '_center',
					foreignField: '_id',
					as: '_center'
				}
			},
			{ $unwind: { path: '$_center', preserveNullAndEmptyArrays: true } },

			// Batch lookup
			{
				$lookup: {
					from: 'batches',
					localField: 'batch',
					foreignField: '_id',
					as: 'batch'
				}
			},
			{ $unwind: { path: '$batch', preserveNullAndEmptyArrays: true } },

			// Registered By lookup
			{
				$lookup: {
					from: 'users',
					localField: 'registeredBy',
					foreignField: '_id',
					as: 'registeredBy'
				}
			},
			{ $unwind: { path: '$registeredBy', preserveNullAndEmptyArrays: true } },

			// Candidate lookup with applied courses
			{
				$lookup: {
					from: 'candidateprofiles',
					localField: '_candidate',
					foreignField: '_id',
					as: '_candidate',
					pipeline: [
						{
							$lookup: {
								from: 'appliedcourses',
								localField: '_appliedCourses',
								foreignField: '_id',
								as: '_appliedCourses',
								pipeline: [
									{ $lookup: { from: 'courses', localField: '_course', foreignField: '_id', as: '_course' } },
									{ $lookup: { from: 'users', localField: 'registeredBy', foreignField: '_id', as: 'registeredBy' } },
									{ $lookup: { from: 'centers', localField: '_center', foreignField: '_id', as: '_center' } },
									{ $lookup: { from: 'status', localField: '_leadStatus', foreignField: '_id', as: '_leadStatus' } }
								]
							}
						}
					]
				}
			},
			{ $unwind: { path: '$_candidate', preserveNullAndEmptyArrays: true } }
		);

		// Filter by college
		aggregationPipeline.push({
			$match: {
				'_course.college': college._id
			}
		});

		// Search filter
		if (search && search.trim()) {
			const searchTerm = search.trim();
			const searchRegex = new RegExp(searchTerm, 'i');
			aggregationPipeline.push({
				$match: {
					$or: [
						{ '_candidate.name': searchRegex },
						{ '_candidate.email': searchRegex },
						{ '_candidate.mobile': searchRegex },
						{ '_candidate.fatherName': searchRegex }
					]
				}
			});
		}

		// Sort by creation date
		aggregationPipeline.push({
			$sort: { createdAt: -1 }
		});

		// Get total count before pagination
		const totalResults = await AppliedCourses.aggregate(aggregationPipeline);
		const totalCount = totalResults.length;
		const totalPages = Math.ceil(totalCount / limit);

		// console.log('Total count:', totalCount);

		// Add pagination
		aggregationPipeline.push(
			{ $skip: skip },
			{ $limit: limit }
		);

		// Execute aggregation with pagination
		const appliedCourses = await AppliedCourses.aggregate(aggregationPipeline);

		// console.log('Applied courses count:', appliedCourses.length);

		// Calculate filter counts
		const calculateFilterCounts = async () => {
			let baseMatch = {
				admissionDone: { $in: [true] },
				batch: batchId
			};

			let countPipeline = [
				{ $match: baseMatch },
				{
					$lookup: {
						from: 'courses',
						localField: '_course',
						foreignField: '_id',
						as: '_course'
					}
				},
				{ $unwind: '$_course' },
				{
					$match: {
						'_course.college': college._id
					}
				}
			];

			const allResults = await AppliedCourses.aggregate(countPipeline);

			const counts = {
				all: allResults.length,
				dropout: allResults.filter(doc => doc.dropout === true).length,
				zeroPeriod: allResults.filter(doc => (doc.isZeroPeriodAssigned === true && doc.isBatchFreeze === false && doc.dropout === false)).length,
				batchFreeze: allResults.filter(doc => (doc.isBatchFreeze === true && doc.dropout === false)).length,
				admission: allResults.filter(doc => (doc.admissionDone === true && doc.isZeroPeriodAssigned === false && doc.isBatchFreeze === false && doc.dropout === false)).length,
			};

			return counts;
		};

		const filterCounts = await calculateFilterCounts();

		// console.log('Filter counts:', filterCounts);

		return res.json({
			success: true,
			data: appliedCourses,
			totalCount: totalCount,
			totalPages: totalPages,
			currentPage: page,
			filterCounts: filterCounts
		});

	} catch (err) {
		console.error("Error in trainer admission-list:", err);
		return res.status(500).json({
			success: false,
			message: "Internal server error",
			error: err.message
		});
	}
});

router.route('/refer-leads')
	.get(isCollege, async (req, res) => {
		try {
			const user = req.user;
			const college = await College.findOne({ '_concernPerson._id': user._id }).populate('_concernPerson._id').select('_concernPerson');
			if (!college) {
				return res.status(404).json({ status: false, message: 'College not found' });
			}
			let counselors = []
			college._concernPerson.forEach(person => {
				counselors.filter(c => {
					if (c._id === person._id) {
						return
					} else {
						counselors.push(person._id)
					}
				})

			})

			res.status(200).json({
				success: true,
				data: counselors
			});
		} catch (err) {
			console.error(err);
			res.status(500).json({
				success: false,
				message: "Server Error"
			});
		}
	})

	.post(isCollege, async (req, res) => {
		try {
			const user = req.user;
			let { counselorId, appliedCourseId, type } = req.body;

			if (!counselorId || !mongoose.Types.ObjectId.isValid(String(counselorId))) {
				return res.status(400).json({
					success: false,
					status: false,
					message: 'Valid counselorId is required',
				});
			}

			counselorId = new mongoose.Types.ObjectId(counselorId);

			// If appliedCourseId is not an array, convert it to an array
			if (!Array.isArray(appliedCourseId)) {
				appliedCourseId = [appliedCourseId];
			}

			const counselor = await User.findById(counselorId).select('name').lean();
			if (!counselor) {
				return res.status(404).json({
					success: false,
					status: false,
					message: 'Counselor not found',
				});
			}

			const sameId = (a, b) => {
				if (a == null || b == null || a === '' || b === '') return false;
				return String(a._id || a) === String(b._id || b);
			};

			const toObjectId = (value) => {
				if (!value) return null;
				const raw = value._id || value;
				if (!mongoose.Types.ObjectId.isValid(String(raw))) return null;
				return new mongoose.Types.ObjectId(String(raw));
			};

			for (const id of appliedCourseId) {
				if (!id || !mongoose.Types.ObjectId.isValid(String(id))) {
					return res.status(400).json({
						success: false,
						status: false,
						message: 'Invalid lead id',
					});
				}

				const appliedCourse = await AppliedCourses.findById(id);
				if (!appliedCourse) {
					return res.status(404).json({
						success: false,
						status: false,
						message: 'Applied course not found',
					});
				}

				if (sameId(appliedCourse.counsellor, counselorId)) {
					return res.status(400).json({
						success: false,
						status: false,
						message: 'Lead is already owned by the selected counselor',
					});
				}

				// Previous owner loses ownership and should become co-owner
				let previousOwnerId = toObjectId(appliedCourse.counsellor);
				if (
					!previousOwnerId &&
					Array.isArray(appliedCourse.leadAssignment) &&
					appliedCourse.leadAssignment.length > 0
				) {
					const lastAssignment =
						appliedCourse.leadAssignment[appliedCourse.leadAssignment.length - 1];
					previousOwnerId = toObjectId(lastAssignment?._counsellor);
				}
				const oldCounsellor = previousOwnerId
					? await User.findById(previousOwnerId).select('name').lean()
					: null;
				const oldName = oldCounsellor?.name?.trim() || 'Unassigned';
				const newName = counselor.name?.trim() || 'Unknown';

				let nextCo1 = toObjectId(appliedCourse.leadCoOwner);
				let nextCo2 = toObjectId(appliedCourse.leadCoOwner2);

				// If new owner was already a co-owner, free that slot
				if (sameId(nextCo1, counselorId)) nextCo1 = null;
				if (sameId(nextCo2, counselorId)) nextCo2 = null;

				// Move previous owner into first free co-owner slot
				if (previousOwnerId && !sameId(previousOwnerId, counselorId)) {
					const alreadyCoOwner =
						sameId(nextCo1, previousOwnerId) || sameId(nextCo2, previousOwnerId);

					if (!alreadyCoOwner) {
						if (nextCo1 && nextCo2) {
							return res.status(400).json({
								success: false,
								status: false,
								message:
									'Already has two co-owners. Please remove 1 co-owner first so the referring person can become a co-owner.',
							});
						}

						if (!nextCo1) {
							nextCo1 = previousOwnerId;
						} else if (!nextCo2) {
							nextCo2 = previousOwnerId;
						}
					}
				}

				const assignmentEntry = {
					_counsellor: counselorId,
					counsellorName: counselor.name,
					assignDate: new Date(),
					assignedBy: toObjectId(user._id),
				};

				const logEntry = {
					user: user._id,
					timestamp: new Date(),
					action: `Lead referred from ${oldName} to ${newName}`,
					remarks: previousOwnerId
						? `Previous owner set as co-owner (${nextCo1 && sameId(nextCo1, previousOwnerId) ? 'Co-1' : nextCo2 && sameId(nextCo2, previousOwnerId) ? 'Co-2' : 'already co-owner'})`
						: 'No previous owner to set as co-owner',
				};

				const updatedLead = await AppliedCourses.findByIdAndUpdate(
					id,
					{
						$set: {
							counsellor: counselorId,
							leadCoOwner: nextCo1,
							leadCoOwner2: nextCo2,
						},
						$push: {
							leadAssignment: assignmentEntry,
							logs: logEntry,
						},
					},
					{ new: true }
				)
					.populate('counsellor', 'name email')
					.populate('leadCoOwner', 'name email')
					.populate('leadCoOwner2', 'name email');

				console.log('[B2C Refer] Lead:', String(id));
				console.log('[B2C Refer] New owner:', updatedLead?.counsellor?.name || counselorId);
				console.log('[B2C Refer] Co-1:', updatedLead?.leadCoOwner?.name || 'None');
				console.log('[B2C Refer] Co-2:', updatedLead?.leadCoOwner2?.name || 'None');

				const notifyLead = await loadB2cLeadForEmailNotify(id);
				notifyB2cLeadOwnerAndCoOwner({
					lead: notifyLead || updatedLead,
					changedBy: user,
					changeType: 'Lead referred',
					changeDetails: `Lead referred from ${oldName} to ${newName}`,
				});
			}

			res.status(200).json({
				success: true,
				status: true,
				message: 'Lead referred successfully',
			});
		} catch (err) {
			console.error('[B2C Refer] Error:', err);
			res.status(500).json({
				success: false,
				status: false,
				message: 'Server Error',
			});
		}
	})




router.get('/counsellor-status-table', [isCollege], async (req, res) => {
	try {
		const user = req.user;
		// Find the college for the current user
		const college = await College.findOne({ '_concernPerson._id': user._id });
		if (!college) {
			return res.status(404).json({ status: false, message: 'College not found' });
		}

		// Get date filters from query parameters
		const { dateFrom, dateTo, allTime } = req.query;

		let dateFilter = {};
		let startDate, endDate;

		if (allTime === 'true') {
			// Show all time data - no date filter
			dateFilter = {};
		} else if (dateFrom && dateTo) {
			// Use provided date range
			startDate = moment(dateFrom).startOf('day').toDate();
			endDate = moment(dateTo).endOf('day').toDate();
		} else {
			// Default to today's date range
			startDate = moment().startOf('day').toDate();
			endDate = moment().endOf('day').toDate();
		}

		// Aggregate appliedCourses for this college, grouped by course, center, and counsellor
		const pipeline = [
			{
				$lookup: {
					from: 'courses',
					localField: '_course',
					foreignField: '_id',
					as: '_course'
				}
			},
			{ $unwind: '$_course' },
			// Add project lookup
			{
				$lookup: {
					from: 'projects',
					localField: '_course.project',
					foreignField: '_id',
					as: 'projectObj'
				}
			},
			{ $addFields: { projectObj: { $arrayElemAt: ['$projectObj', 0] } } },
			{
				$lookup: {
					from: 'centers',
					localField: '_center',
					foreignField: '_id',
					as: '_center'
				}
			},
			{ $unwind: { path: '$_center', preserveNullAndEmptyArrays: true } },
			{
				$match: {
					'_course.college': college._id
				}
			},
			// Get latest counsellor assignment
			{
				$addFields: {
					latestAssignment: { $arrayElemAt: ['$leadAssignment', -1] }
				}
			},
			{
				$group: {
					_id: {
						projectId: '$projectObj._id',
						projectName: '$projectObj.name',
						courseId: '$_course._id',
						courseName: '$_course.name',
						centerId: '$_center._id',
						centerName: '$_center.name',
						counsellorId: '$latestAssignment._counsellor',
						counsellorName: '$latestAssignment.counsellorName'
					},
					// Total Leads - filtered by createdAt
					totalLeads: {
						$sum: {
							$cond: [
								allTime === 'true' || (startDate && endDate && {
									$and: [
										{ $gte: ['$createdAt', startDate] },
										{ $lte: ['$createdAt', endDate] }
									]
								}),
								1,
								0
							]
						}
					},
					totalLeadIds: {
						$push: {
							$cond: [
								allTime === 'true' || (startDate && endDate && {
									$and: [
										{ $gte: ['$createdAt', startDate] },
										{ $lte: ['$createdAt', endDate] }
									]
								}),
								'$_id',
								'$$REMOVE'
							]
						}
					},
					// Pending KYC - filtered by createdAt (when KYC stage is true but KYC is not done)
					pendingKYC: {
						$sum: {
							$cond: [
								{
									$and: [
										{ $eq: ['$kyc', false] },
										{ $eq: ['$kycStage', true] },
										{
											$or: [
												{ $gt: [{ $size: '$_course.docsRequired' }, 0] },
												{ $ne: ['$_course.docsRequired', null] }
											]
										},
										// Date filter for pending KYC (createdAt)
										allTime === 'true' || (startDate && endDate && {
											$and: [
												{ $gte: ['$createdAt', startDate] },
												{ $lte: ['$createdAt', endDate] }
											]
										})
									]
								},
								1,
								0
							]
						}
					},
					pendingKYCIds: {
						$push: {
							$cond: [
								{
									$and: [
										{ $eq: ['$kyc', false] },
										{ $eq: ['$kycStage', true] },
										{
											$or: [
												{ $gt: [{ $size: '$_course.docsRequired' }, 0] },
												{ $ne: ['$_course.docsRequired', null] }
											]
										},
										// Date filter for pending KYC (createdAt)
										allTime === 'true' || (startDate && endDate && {
											$and: [
												{ $gte: ['$createdAt', startDate] },
												{ $lte: ['$createdAt', endDate] }
											]
										})
									]
								},
								'$_id',
								'$$REMOVE'
							]
						}
					},
					// KYC Done - filtered by kycDoneAt
					kycDone: {
						$sum: {
							$cond: [
								{
									$and: [
										{
											$or: [
												{ $eq: ['$kyc', true] },
												{
													$and: [
														{ $eq: ['$kyc', false] },
														{
															$or: [
																{ $eq: [{ $size: '$_course.docsRequired' }, 0] },
																{ $eq: ['$_course.docsRequired', null] }
															]
														}
													]
												}
											]
										},
										// Date filter for KYC done (kycDoneAt)
										allTime === 'true' || (startDate && endDate && {
											$and: [
												{ $gte: ['$kycDoneAt', startDate] },
												{ $lte: ['$kycDoneAt', endDate] }
											]
										})
									]
								},
								1,
								0
							]
						}
					},
					kycDoneIds: {
						$push: {
							$cond: [
								{
									$and: [
										{
											$or: [
												{ $eq: ['$kyc', true] },
												{
													$and: [
														{ $eq: ['$kyc', false] },
														{
															$or: [
																{ $eq: [{ $size: '$_course.docsRequired' }, 0] },
																{ $eq: ['$_course.docsRequired', null] }
															]
														}
													]
												}
											]
										},
										// Date filter for KYC done (kycDoneAt)
										allTime === 'true' || (startDate && endDate && {
											$and: [
												{ $gte: ['$kycDoneAt', startDate] },
												{ $lte: ['$kycDoneAt', endDate] }
											]
										})
									]
								},
								'$_id',
								'$$REMOVE'
							]
						}
					},
					// Admission Done - filtered by admissionDate
					admissionDone: {
						$sum: {
							$cond: [
								{
									$and: [
										{ $eq: ['$admissionDone', true] },
										// Date filter for admission done (admissionDate)
										allTime === 'true' || (startDate && endDate && {
											$and: [
												{ $gte: ['$admissionDate', startDate] },
												{ $lte: ['$admissionDate', endDate] }
											]
										})
									]
								},
								1,
								0
							]
						}
					},
					admissionDoneIds: {
						$push: {
							$cond: [
								{
									$and: [
										{ $eq: ['$admissionDone', true] },
										// Date filter for admission done (admissionDate)
										allTime === 'true' || (startDate && endDate && {
											$and: [
												{ $gte: ['$admissionDate', startDate] },
												{ $lte: ['$admissionDate', endDate] }
											]
										})
									]
								},
								'$_id',
								'$$REMOVE'
							]
						}
					},
					// Batch Assigned - filtered by batchAssignedAt
					batchAssigned: {
						$sum: {
							$cond: [
								{
									$and: [
										{ $eq: ['$isBatchAssigned', true] },
										{ $eq: ['$dropout', false] },
										// Date filter for batch assigned (batchAssignedAt)
										allTime === 'true' || (startDate && endDate && {
											$and: [
												{ $gte: ['$batchAssignedAt', startDate] },
												{ $lte: ['$batchAssignedAt', endDate] }
											]
										})
									]
								},
								1,
								0
							]
						}
					},
					batchAssignedIds: {
						$push: {
							$cond: [
								{
									$and: [
										{ $eq: ['$isBatchAssigned', true] },
										{ $eq: ['$dropout', false] },
										// Date filter for batch assigned (batchAssignedAt)
										allTime === 'true' || (startDate && endDate && {
											$and: [
												{ $gte: ['$batchAssignedAt', startDate] },
												{ $lte: ['$batchAssignedAt', endDate] }
											]
										})
									]
								},
								'$_id',
								'$$REMOVE'
							]
						}
					},
					// In Zero Period - filtered by zeroPeriodAssignedAt
					inZeroPeriod: {
						$sum: {
							$cond: [
								{
									$and: [
										{ $eq: ['$isZeroPeriodAssigned', true] },
										{ $eq: ['$dropout', false] },
										// Date filter for zero period assigned (zeroPeriodAssignedAt)
										allTime === 'true' || (startDate && endDate && {
											$and: [
												{ $gte: ['$zeroPeriodAssignedAt', startDate] },
												{ $lte: ['$zeroPeriodAssignedAt', endDate] }
											]
										})
									]
								},
								1,
								0
							]
						}
					},
					inZeroPeriodIds: {
						$push: {
							$cond: [
								{
									$and: [
										{ $eq: ['$isZeroPeriodAssigned', true] },
										{ $eq: ['$dropout', false] },
										// Date filter for zero period assigned (zeroPeriodAssignedAt)
										allTime === 'true' || (startDate && endDate && {
											$and: [
												{ $gte: ['$zeroPeriodAssignedAt', startDate] },
												{ $lte: ['$zeroPeriodAssignedAt', endDate] }
											]
										})
									]
								},
								'$_id',
								'$$REMOVE'
							]
						}
					},
					// In Batch Freezed - filtered by batchFreezeAt
					inBatchFreezed: {
						$sum: {
							$cond: [
								{
									$and: [
										{ $eq: ['$isBatchFreeze', true] },
										{ $eq: ['$dropout', false] },
										// Date filter for batch freeze (batchFreezeAt)
										allTime === 'true' || (startDate && endDate && {
											$and: [
												{ $gte: ['$batchFreezeAt', startDate] },
												{ $lte: ['$batchFreezeAt', endDate] }
											]
										})
									]
								},
								1,
								0
							]
						}
					},
					inBatchFreezedIds: {
						$push: {
							$cond: [
								{
									$and: [
										{ $eq: ['$isBatchFreeze', true] },
										{ $eq: ['$dropout', false] },
										// Date filter for batch freeze (batchFreezeAt)
										allTime === 'true' || (startDate && endDate && {
											$and: [
												{ $gte: ['$batchFreezeAt', startDate] },
												{ $lte: ['$batchFreezeAt', endDate] }
											]
										})
									]
								},
								'$_id',
								'$$REMOVE'
							]
						}
					},
					// DropOut - filtered by dropoutDate
					dropOut: {
						$sum: {
							$cond: [
								{
									$and: [
										{ $eq: ['$dropout', true] },
										// Date filter for dropout (dropoutDate)
										allTime === 'true' || (startDate && endDate && {
											$and: [
												{ $gte: ['$dropoutDate', startDate] },
												{ $lte: ['$dropoutDate', endDate] }
											]
										})
									]
								},
								1,
								0
							]
						}
					},
					dropOutIds: {
						$push: {
							$cond: [
								{
									$and: [
										{ $eq: ['$dropout', true] },
										// Date filter for dropout (dropoutDate)
										allTime === 'true' || (startDate && endDate && {
											$and: [
												{ $gte: ['$dropoutDate', startDate] },
												{ $lte: ['$dropoutDate', endDate] }
											]
										})
									]
								},
								'$_id',
								'$$REMOVE'
							]
						}
					}
				}
			},
			{
				$project: {
					_id: 0,
					projectId: '$_id.projectId',
					projectName: '$_id.projectName',
					courseId: '$_id.courseId',
					courseName: '$_id.courseName',
					centerId: '$_id.centerId',
					centerName: '$_id.centerName',
					counsellorId: '$_id.counsellorId',
					counsellorName: '$_id.counsellorName',
					pendingKYC: 1,
					pendingKYCIds: 1,
					kycDone: 1,
					kycDoneIds: 1,
					admissionDone: 1,
					admissionDoneIds: 1,
					batchAssigned: 1,
					batchAssignedIds: 1,
					inZeroPeriod: 1,
					inZeroPeriodIds: 1,
					inBatchFreezed: 1,
					inBatchFreezedIds: 1,
					dropOut: 1,
					dropOutIds: 1,
					totalLeads: 1,
					totalLeadIds: 1
				}
			},
			{ $sort: { projectName: 1, courseName: 1, centerName: 1, counsellorName: 1 } }
		];

		const result = await AppliedCourses.aggregate(pipeline);

		res.json({ success: true, data: result });
	} catch (err) {
		console.error(err);
		res.status(500).json({ success: false, message: 'Server Error' });
	}
});
// ====== END: Course-Counsellor Status Table API ======

router.post('/lead-details-by-ids', [isCollege], async (req, res) => {
	try {
		let { ids } = req.body;
		if (!ids) return res.json({ success: true, data: [] });
		if (typeof ids === 'string') ids = JSON.parse(ids);
		if (!Array.isArray(ids) || ids.length === 0) return res.json({ success: true, data: [] });
		const objectIds = ids.map(id => typeof id === 'string' ? new mongoose.Types.ObjectId(id) : id);
		const pipeline = [
			{ $match: { _id: { $in: objectIds } } },
			{
				$lookup: {
					from: 'candidateprofiles',
					localField: '_candidate',
					foreignField: '_id',
					as: '_candidate'
				}
			},
			{ $unwind: { path: '$_candidate', preserveNullAndEmptyArrays: true } },
			{
				$project: {
					candidateName: '$_candidate.name',
					candidateMobile: '$_candidate.mobile',
					candidateEmail: '$_candidate.email'
				}
			}
		];
		const leads = await AppliedCourses.aggregate(pipeline);
		res.json({ success: true, data: leads });
	} catch (err) {
		console.error(err);
		res.status(500).json({ success: false, message: 'Server Error' });
	}
});




router.get('/counselor-performance-matrix', isCollege, async (req, res) => {
	try {

		let {
			startDate,
			endDate,
			centerId, // Add centerId from query parameters

			// Advanced filter parameters (matching frontend structure)
			courseType,
			projects,
			verticals,
			course,
			center,
			counselor
		} = req.query;

		// Build date filter
		let dateFilter = {};

		if (startDate && endDate) {

			// Create start date (beginning of day)
			const startDateObj = new Date(startDate);
			startDateObj.setHours(0, 0, 0, 0);

			// Create end date (end of day)
			const endDateObj = new Date(endDate);
			endDateObj.setHours(23, 59, 59, 999);


			dateFilter.createdAt = {
				$gte: startDateObj,
				$lte: endDateObj
			};
		} else {
			// If no date range provided, get today's data
			const todayStartTime = new Date();
			todayStartTime.setHours(0, 0, 0, 0);

			const todayEndTime = new Date();
			todayEndTime.setHours(23, 59, 59, 999);


			dateFilter.createdAt = {
				$gte: todayStartTime,
				$lte: todayEndTime
			};
		}

		// Parse multi-select filter values
		let projectsArray = [];
		let verticalsArray = [];
		let courseArray = [];
		let centerArray = [];
		let counselorArray = [];

		try {
			if (projects) projectsArray = JSON.parse(projects);
			if (verticals) verticalsArray = JSON.parse(verticals);
			if (course) courseArray = JSON.parse(course);
			if (center) centerArray = JSON.parse(center);
			if (counselor) counselorArray = JSON.parse(counselor);
		} catch (parseError) {
			console.error('Error parsing filter arrays:', parseError);
		}

		({ verticalsArray, projectsArray } = applyB2cAccessToFilters(req.user, verticalsArray, projectsArray));

		// First, find the college's untouch status ID
		const untouchStatus = await Status.findOne({
			college: req.user.college._id,
			title: { $regex: /untouch/i }
		});


		if (!untouchStatus) {
			const allStatuses = await Status.find({ college: req.user.college._id });
		}

		// Get total leads and untouch leads from AppliedCourses based on creation date and counselor
		const appliedCoursesLeads = await AppliedCourses.aggregate([
			{
				$match: {
					...dateFilter,
					...(centerId && centerId !== 'all' && { _center: new mongoose.Types.ObjectId(centerId) })
				}
			},
			{
				$lookup: {
					from: 'courses',
					localField: '_course',
					foreignField: '_id',
					as: 'courseInfo'
				}
			},
			{
				$unwind: {
					path: '$courseInfo',
					preserveNullAndEmptyArrays: true
				}
			},
			{
				$lookup: {
					from: 'centers',
					localField: '_center',
					foreignField: '_id',
					as: 'centerInfo'
				}
			},
			{
				$unwind: {
					path: '$centerInfo',
					preserveNullAndEmptyArrays: true
				}
			},
			{
				$lookup: {
					from: 'users',
					localField: 'counsellor',
					foreignField: '_id',
					as: 'counselorInfo'
				}
			},
			{
				$unwind: {
					path: '$counselorInfo',
					preserveNullAndEmptyArrays: true
				}
			},
			// Apply advanced filters
			{
				$match: {
					// Course type filter
					...(courseType && { 'courseInfo.courseType': { $regex: new RegExp(courseType, 'i') } }),
					// Multi-select filters
					...(projectsArray.length > 0 && { 'courseInfo.project': { $in: projectsArray.map(id => new mongoose.Types.ObjectId(id)) } }),
					...(verticalsArray.length > 0 && { 'courseInfo.vertical': { $in: verticalsArray.map(id => new mongoose.Types.ObjectId(id)) } }),
					...(courseArray.length > 0 && { 'courseInfo._id': { $in: courseArray.map(id => new mongoose.Types.ObjectId(id)) } }),
					...(centerArray.length > 0 && { 'centerInfo._id': { $in: centerArray.map(id => new mongoose.Types.ObjectId(id)) } }),
					...(counselorArray.length > 0 && { counsellor: { $in: counselorArray.map(id => new mongoose.Types.ObjectId(id)) } })
				}
			},
			{
				$group: {
					_id: {
						counselorId: '$counsellor',
						counselorName: {
							$ifNull: [
								'$counselorInfo.name',
								{ $concat: ['Counselor-', { $substr: [{ $toString: '$counsellor' }, 0, 8] }] }
							]
						}
					},
					totalLeads: { $sum: 1 },
					untouchLeads: {
						$sum: {
							$cond: [
								{ $eq: ['$_leadStatus', untouchStatus ? untouchStatus._id : null] },
								1,
								0
							]
						}
					},
					totalKYC: { $sum: { $cond: ['$kycStage', 1, 0] } },
					kycDone: { $sum: { $cond: ['$kyc', 1, 0] } },
					pendingKYC: { $sum: { $cond: [{ $and: ['$kycStage', { $ne: ['$kyc', true] }] }, 1, 0] } },
					rejectedDoc: {
						$sum: {
							$cond: [
								{ $gt: [{ $size: { $ifNull: [{ $filter: { input: '$uploadedDocs', cond: { $eq: ['$$this.status', 'Rejected'] } } }, []] } }, 0] },
								1,
								0
							]
						}
					}
				}
			}
		]);

		// Aggregate statusLogs data for counselor performance
		const counselorMatrixData = await StatusLogs.aggregate([
			{
				$match: {
					...dateFilter,
				}
			},
			// First, group by appliedId to get the latest record for each applied course (deduplication)
			{
				$sort: { createdAt: -1 } // Sort by latest first
			},
			{
				$group: {
					_id: '$_appliedId',
					latestRecord: { $first: '$$ROOT' }
				}
			},
			{
				$replaceRoot: { newRoot: '$latestRecord' }
			},
			{
				$lookup: {
					from: 'appliedcourses',
					localField: '_appliedId',
					foreignField: '_id',
					as: 'appliedCourse'
				}
			},
			{
				$unwind: {
					path: '$appliedCourse',
					preserveNullAndEmptyArrays: true
				}
			},
			{
				$lookup: {
					from: 'users',
					localField: 'counsellor',
					foreignField: '_id',
					as: 'counselorInfo'
				}
			},
			{
				$lookup: {
					from: 'status',
					localField: '_statusId',
					foreignField: '_id',
					as: 'statusInfo'
				}
			},
			{
				$lookup: {
					from: 'status',
					localField: '_statusId',
					foreignField: '_id',
					as: 'statusWithSubStatus'
				}
			},
			{
				$lookup: {
					from: 'courses',
					localField: 'appliedCourse._course',
					foreignField: '_id',
					as: 'courseInfo'
				}
			},
			{
				$unwind: {
					path: '$courseInfo',
					preserveNullAndEmptyArrays: true
				}
			},
			{
				$lookup: {
					from: 'candidateprofiles',
					localField: 'appliedCourse._candidate',
					foreignField: '_id',
					as: 'candidateInfo'
				}
			},
			{
				$unwind: {
					path: '$candidateInfo',
					preserveNullAndEmptyArrays: true
				}
			},
			{
				$lookup: {
					from: 'centers',
					localField: 'appliedCourse._center',
					foreignField: '_id',
					as: 'centerInfo'
				}
			},
			{
				$unwind: {
					path: '$centerInfo',
					preserveNullAndEmptyArrays: true
				}
			},
			// Apply advanced filters
			{
				$match: {
					// Course type filter - use courseType field from courses schema
					...(courseType && { 'courseInfo.courseType': { $regex: new RegExp(courseType, 'i') } }),
					// Date filters - use dates from StatusLogs
					...(startDate && { createdAt: { $gte: new Date(startDate) } }),
					...(endDate && { createdAt: { $lte: new Date(endDate + 'T23:59:59.999Z') } }),
					// Multi-select filters
					...(projectsArray.length > 0 && { 'courseInfo.project': { $in: projectsArray.map(id => new mongoose.Types.ObjectId(id)) } }),
					...(verticalsArray.length > 0 && { 'courseInfo.vertical': { $in: verticalsArray.map(id => new mongoose.Types.ObjectId(id)) } }),
					...(courseArray.length > 0 && { 'courseInfo._id': { $in: courseArray.map(id => new mongoose.Types.ObjectId(id)) } }),
					...(centerArray.length > 0 && { 'centerInfo._id': { $in: centerArray.map(id => new mongoose.Types.ObjectId(id)) } }),
					...(counselorArray.length > 0 && { counsellor: { $in: counselorArray.map(id => new mongoose.Types.ObjectId(id)) } })
				}
			},
			{
				$group: {
					_id: {
						counselorId: '$counsellor',
						counselorName: {
							$ifNull: [
								{ $arrayElemAt: ['$counselorInfo.name', 0] },
								{ $concat: ['Counselor-', { $substr: [{ $toString: '$counsellor' }, 0, 8] }] }
							]
						},
						statusId: '$_statusId',
						statusTitle: {
							$ifNull: [
								{ $arrayElemAt: ['$statusInfo.title', 0] },
								'Unknown Status'
							]
						},
						subStatusId: '$_subStatusId',
						subStatusTitle: {
							$let: {
								vars: {
									statusDoc: { $arrayElemAt: ['$statusWithSubStatus', 0] },
									subStatusId: '$_subStatusId'
								},
								in: {
									$ifNull: [
										{
											$let: {
												vars: {
													subStatus: {
														$arrayElemAt: [
															{
																$filter: {
																	input: '$$statusDoc.substatuses',
																	cond: { $eq: ['$$this._id', '$$subStatusId'] }
																}
															},
															0
														]
													}
												},
												in: '$$subStatus.title'
											}
										},
										'Unknown SubStatus'
									]
								}
							}
						}
					},
					count: { $sum: 1 },
					// Count fields that are true (meaning they were set to true at some point)
					kycStage: { $sum: { $cond: ['$kycStage', 1, 0] } },
					kycApproved: { $sum: { $cond: ['$kycApproved', 1, 0] } },
					admissionStatus: { $sum: { $cond: ['$admissionStatus', 1, 0] } },
					batchAssigned: { $sum: { $cond: ['$batchAssigned', 1, 0] } },
					zeroPeriodAssigned: { $sum: { $cond: ['$zeroPeriodAssigned', 1, 0] } },
					batchFreezed: { $sum: { $cond: ['$batchFreezed', 1, 0] } },
					dropOut: { $sum: { $cond: ['$dropOut', 1, 0] } },
					appliedCourses: { $addToSet: '$_appliedId' }
				}
			},
			{
				$group: {
					_id: {
						counselorId: '$_id.counselorId',
						counselorName: '$_id.counselorName'
					},
					statuses: {
						$push: {
							statusId: '$_id.statusId',
							statusTitle: '$_id.statusTitle',
							subStatusId: '$_id.subStatusId',
							subStatusTitle: '$_id.subStatusTitle',
							count: '$count',
							kycStage: '$kycStage',
							kycApproved: '$kycApproved',
							admissionStatus: '$admissionStatus',
							batchAssigned: '$batchAssigned',
							zeroPeriodAssigned: '$zeroPeriodAssigned',
							batchFreezed: '$batchFreezed',
							dropOut: '$dropOut'
						}
					},
					totalLeads: { $sum: '$count' },
					totalKycStage: { $sum: '$kycStage' },
					totalKycApproved: { $sum: '$kycApproved' },
					totalAdmissions: { $sum: '$admissionStatus' },
					totalBatchAssigned: { $sum: '$batchAssigned' },
					totalZeroPeriodAssigned: { $sum: '$zeroPeriodAssigned' },
					totalBatchFreezed: { $sum: '$batchFreezed' },
					totalDropouts: { $sum: '$dropOut' },
					uniqueAppliedCourses: { $addToSet: { $toString: '$_appliedId' } }
				}
			},
			{
				$project: {
					_id: 0,
					counselorId: '$_id.counselorId',
					counselorName: '$_id.counselorName',
					statuses: 1,
					totalLeads: 1,
					totalKycStage: 1,
					totalKycApproved: 1,
					totalAdmissions: 1,
					totalBatchAssigned: 1,
					totalZeroPeriodAssigned: 1,
					totalBatchFreezed: 1,
					totalDropouts: 1,
					uniqueAppliedCourses: 1,
					conversionRate: {
						$cond: [
							{ $gt: ['$totalLeads', 0] },
							{ $multiply: [{ $divide: ['$totalAdmissions', '$totalLeads'] }, 100] },
							0
						]
					},
					dropoutRate: {
						$cond: [
							{ $gt: ['$totalLeads', 0] },
							{ $multiply: [{ $divide: ['$totalDropouts', '$totalLeads'] }, 100] },
							0
						]
					}
				}
			},
			{
				$sort: { counselorName: 1 }
			}
		]);

		// Create lookup maps by counselorName and by counselorId (for reliable KYC matching)
		const totalLeadsMap = {};
		const untouchLeadsMap = {};
		const totalKYCMap = {};
		const kycDoneMap = {};
		const pendingKYCMap = {};
		const rejectedDocMap = {};
		const totalKYCMapById = {};
		const kycDoneMapById = {};
		const pendingKYCMapById = {};

		appliedCoursesLeads.forEach(item => {
			const counselorName = item._id.counselorName || 'Unknown';
			const counselorIdStr = item._id.counselorId ? item._id.counselorId.toString() : '';
			totalLeadsMap[counselorName] = item.totalLeads;
			untouchLeadsMap[counselorName] = item.untouchLeads || 0;
			totalKYCMap[counselorName] = item.totalKYC || 0;
			kycDoneMap[counselorName] = item.kycDone || 0;
			pendingKYCMap[counselorName] = item.pendingKYC || 0;
			rejectedDocMap[counselorName] = item.rejectedDoc || 0;
			if (counselorIdStr) {
				totalKYCMapById[counselorIdStr] = item.totalKYC || 0;
				kycDoneMapById[counselorIdStr] = item.kycDone || 0;
				pendingKYCMapById[counselorIdStr] = item.pendingKYC || 0;
			}
		});

		// Transform data to match frontend format - Counselor-wise with status and sub-status breakdowns
		const transformedData = {};

		counselorMatrixData.forEach(counselor => {
			const counselorName = counselor.counselorName || 'Unknown';
			const counselorIdStr = counselor.counselorId ? counselor.counselorId.toString() : '';
			const totalLeads = totalLeadsMap[counselorName] || 0;
			const untouchLeads = untouchLeadsMap[counselorName] || 0;
			// Prefer KYC from AppliedCourses by counselorId (reliable), then by name, then StatusLogs; ensure Total = Done + Pending when possible
			const kycDone = kycDoneMapById[counselorIdStr] ?? kycDoneMap[counselorName] ?? counselor.totalKycApproved ?? 0;
			const pendingKYC = pendingKYCMapById[counselorIdStr] ?? pendingKYCMap[counselorName] ?? 0;
			let totalKYC = totalKYCMapById[counselorIdStr] ?? totalKYCMap[counselorName] ?? counselor.totalKycStage ?? 0;
			if (totalKYC === 0 && (kycDone > 0 || pendingKYC > 0)) totalKYC = kycDone + pendingKYC;

			// Initialize counselor data (KYC metrics from AppliedCourses - counsellor wise)
			transformedData[counselorName] = {
				Leads: totalLeads,
				Untouch: untouchLeads,
				TotalKYC: totalKYC,
				KYCDone: kycDone,
				PendingKYC: pendingKYC,
				RejectedDoc: rejectedDocMap[counselorName] ?? 0,
				KYCStage: counselor.totalKycStage,
				Admissions: counselor.totalAdmissions,
				Dropouts: counselor.totalDropouts,
				BatchAssigned: counselor.totalBatchAssigned,
				BatchFreezed: counselor.totalBatchFreezed,
				ZeroPeriod: counselor.totalZeroPeriodAssigned,
				Paid: counselor.totalAdmissions,
				Unpaid: totalLeads - counselor.totalAdmissions,
				ConversionRate: totalLeads > 0 ? parseFloat(((counselor.totalAdmissions / totalLeads) * 100).toFixed(1)) : 0,
				DropoutRate: totalLeads > 0 ? parseFloat(((counselor.totalDropouts / totalLeads) * 100).toFixed(1)) : 0
			};

			// Add status-wise data with sub-status breakdowns
			counselor.statuses.forEach(statusData => {
				const statusTitle = statusData.statusTitle || 'Unknown';
				const subStatusTitle = statusData.subStatusTitle || 'Unknown';

				if (!transformedData[counselorName][statusTitle]) {
					transformedData[counselorName][statusTitle] = {
						count: 0,
						substatuses: {}
					};
				}

				transformedData[counselorName][statusTitle].count += statusData.count;

				if (!transformedData[counselorName][statusTitle].substatuses[subStatusTitle]) {
					transformedData[counselorName][statusTitle].substatuses[subStatusTitle] = 0;
				}
				transformedData[counselorName][statusTitle].substatuses[subStatusTitle] += statusData.count;
			});
		});

		// Include all counselors from AppliedCourses so KYC data is always counsellor-wise (even if no StatusLogs)
		appliedCoursesLeads.forEach(item => {
			const counselorName = item._id.counselorName || 'Unknown';
			if (transformedData[counselorName]) return; // already added from StatusLogs
			const totalLeads = totalLeadsMap[counselorName] || item.totalLeads || 0;
			transformedData[counselorName] = {
				Leads: totalLeads,
				Untouch: untouchLeadsMap[counselorName] || 0,
				TotalKYC: totalKYCMap[counselorName] || 0,
				KYCDone: kycDoneMap[counselorName] || 0,
				PendingKYC: pendingKYCMap[counselorName] || 0,
				RejectedDoc: rejectedDocMap[counselorName] || 0,
				KYCStage: 0,
				Admissions: 0,
				Dropouts: 0,
				BatchAssigned: 0,
				BatchFreezed: 0,
				ZeroPeriod: 0,
				Paid: 0,
				Unpaid: totalLeads,
				ConversionRate: 0,
				DropoutRate: 0
			};
		});

		return res.json({
			status: true,
			message: 'Counselor Performance Matrix data fetched successfully',
			data: transformedData,
			summary: {
				totalCounselors: Object.keys(transformedData).length,
				totalLeads: Object.values(transformedData).reduce((sum, counselor) => sum + counselor.Leads, 0),
				totalAdmissions: Object.values(transformedData).reduce((sum, counselor) => sum + counselor.Admissions, 0),
				totalDropouts: Object.values(transformedData).reduce((sum, counselor) => sum + counselor.Dropouts, 0),
				averageConversionRate: Object.values(transformedData).reduce((sum, counselor) => sum + counselor.ConversionRate, 0) / Object.keys(transformedData).length || 0
			}
		});

	} catch (error) {
		console.error('Error fetching counselor performance matrix:', error);
		res.status(500).json({
			status: false,
			message: 'Error fetching counselor performance matrix data',
			error: error.message
		});
	}
});

router.delete('/delete-leads', async (req, res) => {
	try {
		const mobiles = req.body.mobiles;
		for (let mobile of mobiles) {
			// Ensure string type
			mobile = mobile.toString().trim();

			// Agar mobile "91" se start hota hai aur length > 10 hai
			if (mobile.startsWith("91") && mobile.length > 10) {
				mobile = mobile.substring(2); // Remove first 2 digits
			}

			// Agar mobile ki length abhi bhi 10 nahi hai to skip ya log kar do
			if (mobile.length !== 10) {
				continue;
			}

			// Delete User
			await User.deleteOne({ mobile });

			// Candidate find
			const candidate = await CandidateProfile.findOne({ mobile });

			if (candidate) {
				// AppliedCourses delete
				const applied = await AppliedCourses.deleteOne({ _candidate: candidate._id });


				// CandidateProfile delete
				await CandidateProfile.deleteOne({ _id: candidate._id });
			} else {
			}
			await new Promise(resolve => setTimeout(resolve, 1000));
		}

		res.json({ status: true, message: 'Leads deleted successfully' });
	} catch (error) {
		res.status(500).json({ status: false, message: 'Error deleting lead', error: error.message });
	}
});

router.post('/trainee/login', async (req, res) => {

	try {
		const { userInput, password } = req.body;

		// console.log("req.body", req.body)
		const isMobile = /^\d{10}$/.test(userInput);
		const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(userInput);

		let mobile;
		let email;
		let user;
		if (isMobile) {
			mobile = userInput;
			user = await User.findOne({ mobile: userInput, role: 4 });

		} else if (isEmail) {
			email = userInput;
			user = await User.findOne({ email: userInput, role: 4 });

		}

		if (!user) {
			return res.status(400).json({ status: false, error: "User not found" });
		}
		// console.log("user", user)

		const isMatch = await user.validPassword(password);
		if (!isMatch) {
			return res.status(400).json({ status: false, error: "Invalid password" });
		}
		// console.log("Is Match", isMatch)

		const token = await user.generateAuthToken();
		const userData = {
			_id: user._id,
			name: user.name,
			role: 4,
			email: user.email,
			mobile: user.mobile,
			designation: user.designation,
			token,
			googleAuthToken: user.googleAuthToken,
			collegeId: user.collegeId
		};
		return res.status(200).json({ status: true, message: "Login successful", token, role: 4, userData });
		// console.log("Token" , token)

		// const isMatch = user.validPassword(password);
		// if (!isMatch) {
		//     return res.status(400).json({ status: false, error: "Invalid password" });
		// }
		// const token = await user.generateAuthToken();
		// return res.status(200).json({ status: true, message: "Login successful", token });

	} catch (err) {
		console.log('Error in POST /login:', err.message);
		return res.status(500).json({ status: false, error: err.message });
	}
})

router.post('/assigntrainerstocourse', isCollege, async (req, res) => {
	try {
		const { courseId, trainers } = req.body;
		const user = req.user;
		const collegeId = req.college._id;

		if (!courseId || !trainers) {
			return res.status(400).json({
				status: false,
				message: 'Course ID and trainers array are required'
			});
		}
		const course = await Courses.findOne({
			_id: courseId,
			college: collegeId
		});

		if (!course) {
			return res.status(404).json({
				status: false,
				message: 'Course not found'
			});
		}

		const trainee = await User.find({
			_id: { $in: trainers }, // array of trainers
			role: 4,
		});

		// console.log("trainee", trainee);

		// course.trainers.push(...trainers);
		course.trainers = trainers;
		await course.save();

		return res.status(200).json({
			status: true,
			message: 'Trainers successfully assigned to the course'
		});
	} catch (err) {
		console.log(err);
		return res.status(500).json({
			status: false,
			message: 'Internal server error'
		});
	}
});

router.post('/assigntrainerstobatch', isCollege, async (req, res) => {

	try {
		const { batchId, trainers } = req.body
		const user = req.user;
		const collegeId = req.college._id;
		// console.log("req.body" , req.body)
		if (!batchId || !trainers) {
			return res.status(400).json({
				status: false,
				message: 'BatchId and trainers are required'
			})
		}

		const batch = await Batch.findOne({
			_id: batchId,
			college: collegeId
		})

		if (!batch) {
			return res.status(404).json({
				staus: false,
				message: 'Batch not found'
			})

		}
		const course = await Courses.findById(batch.courseId).select('trainers').lean();
		const submittedIds = [...new Set((Array.isArray(trainers) ? trainers : []).map((id) => toIdString(id)).filter(Boolean))];
		try {
			assertCourseMembers(course?.trainers || [], submittedIds);
		} catch (validationError) {
			if (validationError instanceof TrainingTeamError) {
				return res.status(validationError.statusCode || 400).json({
					success: false,
					status: false,
					message: validationError.message,
				});
			}
			throw validationError;
		}

		const trainee = await User.find({
			_id: { $in: submittedIds },
			role: 4
		})

		batch.trainers = submittedIds;
		await batch.save()

		return res.status(200).json({
			status: true,
			message: ' Trainers succesfully assign to the batch'
		})
	}
	catch (err) {
		comsole.log(err)
		return res.status({
			status: false,
			message: ''
		})
	}

})

router.get('/centers', isTrainer, async (req, res) => {
	try {
		const user = req.user;
		const collegeId = req.college._id;
		const trainerId = user._id;
		const courses = await Courses.find({
			college: collegeId,
			trainers: trainerId
		}).populate('center', 'name address')
			.populate('centerId', 'name address');

		return res.status(200).json({
			status: true,
			message: 'Centers fetched successfully',
			data: courses
		});
	}
	catch (err) {
		console.log(err);
		return res.status(500).json({
			status: false,
			message: 'Error while fetching centers'
		});
	}
})

router.get('/gettrainersbycourse', isTrainer, async (req, res) => {
	try {
		const { courseId } = req.query;
		const user = req.user;
		const collegeId = req.college._id;
		const { centerId } = req.query;
		const trainerId = user._id;

		if (courseId) {
			const course = await Courses.findOne({
				_id: courseId,
				trainers: trainerId,
				centerId: centerId
			}).populate('trainers');

			if (!course) {
				return res.status(404).json({
					status: false,
					message: 'Course not found or you are not assigned to this course'
				});
			}

			return res.status(200).json({
				status: true,
				message: 'Trainers fetched successfully',
				data: [{
					_id: 'course-trainers',
					name: 'Course Trainers',
					assignedCourses: [{
						_id: course._id,
						name: course.name,
						image: course.image,
						description: course.description
					}]
				}]
			});
		}


		// Build query - make centerId optional
		const courseQuery = {
			college: collegeId,
			trainers: trainerId
		};

		// Only filter by center if centerId is provided
		if (centerId) {
			courseQuery.$or = [
				{ centerId: centerId },
				{ center: centerId }
			];
		}

		const courses = await Courses.find(courseQuery)
			.select('name description image trainers center centerId project')
			.populate('center', 'name address')
			.populate('centerId', 'name address')
			.populate('project', 'name');

		const trainer = await User.findOne({
			_id: trainerId,
			role: 4
		}).select('name email mobile _id');

		if (!trainer) {
			return res.status(404).json({
				status: false,
				message: 'Trainer not found'
			});
		}

		const assignedCourses = courses.map(course => {
			// Get center info - prefer centerId, fallback to first center in array
			const centerInfo = course.centerId || (course.center && course.center.length > 0 ? course.center[0] : null);

			return {
				_id: course._id,
				name: course.name,
				image: course.image,
				description: course.description,
				center: centerInfo,
				project: course.project
			};
		});

		const trainerWithCourses = {
			_id: trainer._id,
			name: trainer.name,
			email: trainer.email,
			mobile: trainer.mobile,
			assignedCourses: assignedCourses
		};

		return res.status(200).json({
			status: true,
			message: 'Trainer courses fetched successfully',
			data: [trainerWithCourses],
			count: assignedCourses.length
		});
	} catch (err) {
		console.log(err);
		return res.status(500).json({
			status: false,
			message: 'Error while fetching trainer courses'
		});
	}
});

// New API for Dashboard - Get All Trainers with their Courses (Combined View)
router.get('/dashboard/alltrainerscourses', isTrainer, async (req, res) => {
	try {
		const { trainerId: filterTrainerId, centerId, projectId, search, collegeId: filterCollegeId } = req.query;
		const loggedInCollegeId = req.college._id;

		console.log('🔍 Dashboard API called - Fetching all trainers courses');
		console.log('👤 Logged-in user college:', loggedInCollegeId);
		console.log('📊 Filters:', { filterTrainerId, centerId, projectId, search, filterCollegeId });

		// Build course query
		// IMPORTANT: When filters are provided, they determine the data, not the logged-in user
		let courseQuery = {};

		// Strategy: If specific filters (trainer/project) are provided, find the college from them
		// This ensures same filters = same results regardless of who's logged in
		let targetCollegeId = filterCollegeId || loggedInCollegeId;

		// If trainer filter is provided, get college from that trainer
		if (filterTrainerId) {
			const trainer = await User.findOne({ _id: filterTrainerId, role: 4 }).select('collegeId');
			if (trainer && trainer.collegeId) {
				targetCollegeId = trainer.collegeId;
				console.log('✅ Using college from filtered trainer:', targetCollegeId);
			}
		}

		// If project filter is provided, get college from that project
		if (projectId && !filterTrainerId) {
			const Project = require('../models/project');
			const project = await Project.findOne({ _id: projectId }).select('collegeId college');
			if (project && (project.collegeId || project.college)) {
				targetCollegeId = project.collegeId || project.college;
				console.log('✅ Using college from filtered project:', targetCollegeId);
			}
		}

		courseQuery.college = targetCollegeId;
		console.log('🎯 Final Target College ID for query:', targetCollegeId);

		// Add other filters if provided
		if (filterTrainerId) {
			courseQuery.trainers = filterTrainerId;
		}
		if (centerId) {
			courseQuery.centerId = centerId;
		}
		if (projectId) {
			courseQuery.project = projectId;
		}

		// Get all courses based on filters
		const courses = await Courses.find(courseQuery)
			.select('name description image trainers center centerId project')
			.populate('center', 'name address')
			.populate('centerId', 'name address')
			.populate('project', 'name')
			.populate('trainers', 'name email mobile _id');

		console.log('📚 Total courses found:', courses.length);

		// Get all unique trainers from these courses
		const trainerIds = new Set();
		courses.forEach(course => {
			if (course.trainers && Array.isArray(course.trainers)) {
				course.trainers.forEach(trainer => {
					trainerIds.add(trainer._id.toString());
				});
			}
		});

		console.log('👥 Unique trainer IDs found:', trainerIds.size);

		// Get all trainers
		let trainers = await User.find({
			_id: { $in: Array.from(trainerIds) },
			role: 4,
			isDeleted: false
		}).select('name email mobile _id');

		console.log('✅ Trainers fetched from DB:', trainers.length);

		// Apply search filter on trainers if provided
		if (search && search.trim()) {
			const searchLower = search.toLowerCase().trim();
			trainers = trainers.filter(trainer =>
				trainer.name.toLowerCase().includes(searchLower) ||
				(trainer.email && trainer.email.toLowerCase().includes(searchLower)) ||
				(trainer.mobile && trainer.mobile.includes(search))
			);
		}

		// Map courses to trainers
		const trainersWithCourses = trainers.map(trainer => {
			const trainerCourses = courses.filter(course => {
				return course.trainers && course.trainers.some(t => t._id.toString() === trainer._id.toString());
			});

			const assignedCourses = trainerCourses.map(course => {
				const centerInfo = course.centerId || (course.center && course.center.length > 0 ? course.center[0] : null);
				return {
					_id: course._id,
					name: course.name,
					image: course.image,
					description: course.description,
					center: centerInfo,
					project: course.project
				};
			});

			return {
				_id: trainer._id,
				name: trainer.name,
				email: trainer.email,
				mobile: trainer.mobile,
				assignedCourses: assignedCourses,
				totalCourses: assignedCourses.length
			};
		});

		console.log('📦 Final trainers with courses:', trainersWithCourses.length);

		// Calculate statistics
		const totalCourses = courses.length;
		const totalTrainers = trainersWithCourses.length;
		const totalAssignments = trainersWithCourses.reduce((sum, trainer) => sum + trainer.totalCourses, 0);

		// Get unique centers and projects for filter options
		const centers = [...new Set(courses.map(c => c.centerId).filter(c => c))];
		const projects = [...new Set(courses.map(c => c.project).filter(p => p))];

		return res.status(200).json({
			status: true,
			message: 'All trainers with courses fetched successfully',
			data: trainersWithCourses,
			statistics: {
				totalTrainers,
				totalCourses,
				totalAssignments,
				uniqueCenters: centers.length,
				uniqueProjects: projects.length
			},
			filterOptions: {
				centers: centers,
				projects: projects,
				trainers: trainers.map(t => ({ _id: t._id, name: t.name }))
			}
		});
	} catch (err) {
		console.log('❌ Error in dashboard/alltrainerscourses:', err);
		return res.status(500).json({
			status: false,
			message: 'Error while fetching trainers courses for dashboard',
			error: err.message
		});
	}
});

// router.get('/allassigncoursestotrainers', isTrainer , async(req, res)=>{
// 	try{
// 		const { courseId } = req.query;
// 		const user = req.user;
// 		const collegeId = req.college._id;
// const trainerId = req.user._id;
// console.log("courseId" , req.body)
// 		if (!courseId) {
// 			return res.status(400).json({
// 				status: false,
// 				message: "Course ID is required"
// 			});
// 		}
// 		const assignedCourses = await Courses.find({
// 	college: collegeId,
// 	trainers: trainerId
// });
// return res.status(200).json({
// 	status: true,
// 	message: 'Assigned courses fetched successfully',
// 	data: assignedCourses
// });
// 	}
// 	catch(err){
// 		console.log(err)
// 		return res.status.json({
// 			status: false,
// 			message: 'Errors while fetch trainers'			
// 		})
// 	}
// })

router.get('/getbatchesbytrainerandcourse', isTrainer, async (req, res) => {
	try {
		const { courseId } = req.query;
		const user = req.user;
		const collegeId = req.college._id;

		if (!courseId) {
			return res.status(400).json({
				status: false,
				message: 'Course ID is required'
			});
		}


		const batches = await Batch.find({
			courseId: courseId,
			college: collegeId,
			trainers: user._id
		})
			.populate('centerId', 'name address')
			.populate('trainers', 'name email mobile')
			.sort({ createdAt: -1 });


		const course = await Courses.findOne({ _id: courseId, college: collegeId })
			.select('name description image');

		if (!course) {
			return res.status(404).json({
				status: false,
				message: 'Course not found'
			});
		}

		return res.status(200).json({
			status: true,
			message: 'Batches fetched successfully',
			data: {
				course: course,
				batches: batches,
				totalBatches: batches.length
			}
		});
	} catch (err) {
		console.log(err);
		return res.status(500).json({
			status: false,
			message: 'Error while fetching batches'
		});
	}
});

router.get('/trainers', isTrainer, async (req, res) => {
	try {
		const user = req.user;
		// console.log("user" , user)

		const trainers = await User.find({
			role: 4,
			isDeleted: false
		})

		res.status(200).json({
			status: true,
			message: "Trainers retrieved successfully",
			data: trainers,
			count: trainers.length
		});

	} catch (err) {
		console.log('Error in GET /trainers:', err.message);
		return res.status(500).json({
			status: false,
			message: "Internal server error",
			error: err.message
		});
	}
})
router.post('/scheduledTimeTable', isTrainer, async (req, res) => {
	try {
		const {
			batchId,
			batchName,
			courseId,
			courseName,
			subject,
			date,
			startTime,
			endTime,
			scheduleType,
			weekTopics,
			monthTopics,
			title,
			description,
			color,
			isRecurring,
			recurringType,
			recurringEndDate,
			createGoogleMeet = false,
			liveClassPlatform = 'jitsi'
		} = req.body;

		const trainerId = req.user._id;
		const collegeId = req.user.collegeId;

		// console.log('Received schedule data:', req.body);
		if (!title || !subject || !date || !startTime || !endTime || !scheduleType) {
			return res.status(400).json({
				status: false,
				message: 'Title, subject, date, time, and schedule type are required'
			});
		}

		if (scheduleType === 'weekly' && (!weekTopics || Object.keys(weekTopics).length === 0)) {
			return res.status(400).json({
				status: false,
				message: 'Week topics are required for weekly schedule'
			});
		}

		if (scheduleType === 'monthly' && (!monthTopics || Object.keys(monthTopics).length === 0)) {
			return res.status(400).json({
				status: false,
				message: 'Month topics are required for monthly schedule'
			});
		}

		if (isRecurring && (!recurringType || !recurringEndDate)) {
			return res.status(400).json({
				status: false,
				message: 'Recurring type and end date are required for recurring sessions'
			});
		}

		if (createGoogleMeet && !req.user.googleAuthToken?.accessToken) {
			return res.status(400).json({
				status: false,
				message: 'Please connect Google Calendar before creating a live class'
			});
		}

		const normalizedPlatform = createGoogleMeet ? 'google_meet' : (liveClassPlatform || 'jitsi');
		const safeTitle = String(title || 'live-class')
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/(^-|-$)/g, '')
			.slice(0, 40) || 'live-class';
		const roomName = `focalyt-${safeTitle}-${Date.now()}`;

		const trainerTimeTable = new TrainerTimeTable({
			trainerId,
			collegeId,
			batchId,
			batchName,
			courseId,
			courseName,
			subject,
			date,
			startTime,
			endTime,
			scheduleType,
			title,
			description: description || '',
			color: color || '#3498db',
			isRecurring: isRecurring || false,
			recurringType: isRecurring ? recurringType : null,
			recurringEndDate: isRecurring ? recurringEndDate : null,
			createdBy: trainerId,
			roomName,
			liveClassPlatform: normalizedPlatform,
		});

		if (scheduleType === 'weekly') {
			trainerTimeTable.weekTopics = weekTopics;
		} else if (scheduleType === 'monthly') {
			trainerTimeTable.monthTopics = monthTopics;
		}

		if (createGoogleMeet) {
			try {
				const { createGoogleCalendarEvent } = require('../services/googleservice');
				const startDateTime = new Date(date);
				const [startHours, startMinutes] = String(startTime).split(':');
				startDateTime.setHours(parseInt(startHours, 10), parseInt(startMinutes, 10), 0, 0);

				const endDateTime = new Date(date);
				const [endHours, endMinutes] = String(endTime).split(':');
				endDateTime.setHours(parseInt(endHours, 10), parseInt(endMinutes, 10), 0, 0);

				const event = {
					summary: `Live Class: ${title}`,
					description: [
						`Course: ${courseName || 'N/A'}`,
						`Batch: ${batchName || 'N/A'}`,
						`Subject: ${subject || 'N/A'}`,
						`Trainer: ${req.user.name || 'Trainer'}`,
						'',
						description || 'Live class session'
					].join('\n'),
					start: {
						dateTime: startDateTime.toISOString(),
						timeZone: 'Asia/Kolkata',
					},
					end: {
						dateTime: endDateTime.toISOString(),
						timeZone: 'Asia/Kolkata',
					},
					conferenceData: {
						createRequest: {
							requestId: `trainer-live-class-${Date.now()}-${trainerId}`,
							conferenceSolutionKey: { type: 'hangoutsMeet' }
						}
					}
				};

				const googleEvent = await createGoogleCalendarEvent({
					user: req.user,
					event
				});

				if (googleEvent?.event) {
					const entryPoints = Array.isArray(googleEvent.event.conferenceData?.entryPoints)
						? googleEvent.event.conferenceData.entryPoints
						: [];
					const videoEntry = entryPoints.find((item) => item.entryPointType === 'video');
					const meetCode = videoEntry?.meetingCode
						|| googleEvent.event.conferenceData?.conferenceId
						|| '';

					trainerTimeTable.googleCalendarEventId = googleEvent.event.id || '';
					trainerTimeTable.googleMeetLink = videoEntry?.uri || googleEvent.event.hangoutLink || '';
					trainerTimeTable.googleMeetCode = meetCode;
					trainerTimeTable.liveClassPlatform = trainerTimeTable.googleMeetLink ? 'google_meet' : 'none';
				}

				if (googleEvent?.error) {
					return res.status(400).json({
						status: false,
						message: googleEvent.error
					});
				}
			} catch (googleError) {
				console.log('Error creating Google Meet live class:', googleError.message);
				return res.status(400).json({
					status: false,
					message: googleError.message || 'Failed to create Google Meet live class'
				});
			}
		}

		await trainerTimeTable.save();
		trainerTimeTable.joinPath = `/live-class/${trainerTimeTable._id}`;

		await trainerTimeTable.save();

		return res.status(200).json({
			status: true,
			message: 'Trainer time table created successfully',
			data: trainerTimeTable
		});


	}
	catch (err) {
		console.log('Error in POST /trainerTimeTable:', err.message);
		return res.status(500).json({
			status: false,
			message: "Internal server error",
			error: err.message
		});
	}
})
router.get('/trainerTimeTable', isTrainer, async (req, res) => {
	try {
		const user = req.user;
		const trainerId = req.user._id;
		if (!trainerId) {
			return res.status(400).json({
				status: false,
				message: 'trainer Id is required'
			})
		}
		const scheduledTimeTable = await TrainerTimeTable.find({
			trainerId: trainerId,
		}).populate('trainerId', 'name')

		const data = scheduledTimeTable.map((item) => ({
			...item.toObject(),
			joinPath: item.joinPath || `/live-class/${item._id}`,
		}));

		return res.status(200).json({
			status: true,
			message: 'Timetable fetched successfully',
			data,
		});
	} catch (error) {
		console.error('Error fetching trainer timetable:', error);
		return res.status(500).json({
			status: false,
			message: 'Error fetching timetable',
			error: error.message
		});
	}
});

router.post('/addNewChapter', isTrainer, async (req, res) => {
	try {
		const {
			courseId,
			batchId,
			courseName,
			batchName,
			chapterNumber,
			chapterTitle,
			description,
			duration,
			objectives
		} = req.body;
		if (!courseId || !batchId || !chapterNumber || !chapterTitle) {
			return res.status(400).json({
				status: false,
				message: 'Missing required fields: courseId, batchId, chapterNumber, chapterTitle'
			});
		}
		const userId = req.user.id;
		let curriculum = await Curriculum.findOne({
			courseId,
			batchId
		});

		if (!curriculum) {
			curriculum = new Curriculum({
				courseId,
				batchId,
				courseName,
				batchName,
				chapters: [],
				createdBy: userId
			});
		}

		const existingChapter = curriculum.chapters.find(
			ch => ch.chapterNumber === parseInt(chapterNumber)
		);

		if (existingChapter) {
			return res.status(400).json({
				status: false,
				message: `Chapter ${chapterNumber} already exists`
			});
		}

		const newChapter = {
			chapterNumber: parseInt(chapterNumber),
			chapterTitle,
			description: description || '',
			duration: duration || '',
			objectives: objectives || '',
			topics: []
		};

		curriculum.chapters.push(newChapter)
		await curriculum.save();

		return res.status(200).json({
			status: true,
			message: 'Chapter added successfully',
			data: {
				curriculumId: curriculum._id,
				chapter: newChapter
			}
		});

	} catch (error) {
		console.error('Error adding new chapter:', error);
		return res.status(500).json({
			status: false,
			message: 'Error adding chapter',
			error: error.message
		});
	}
});

router.post('/addNewTopic', isTrainer, async (req, res) => {
	try {
		const {
			courseId,
			batchId,
			chapterNumber,
			topicNumber,
			topicTitle,
			description,
			duration,
			resources
		} = req.body;

		if (!courseId || !batchId || !chapterNumber || !topicNumber || !topicTitle) {
			return res.status(400).json({
				status: false,
				message: 'Missing required fields: courseId, batchId, chapterNumber, topicNumber, topicTitle'
			});
		}

		const curriculum = await Curriculum.findOne({
			courseId,
			batchId
		});

		if (!curriculum) {
			return res.status(404).json({
				status: false,
				message: 'Curriculum not found. Please create a chapter first.'
			});
		}

		const chapter = curriculum.chapters.find(
			ch => ch.chapterNumber === parseInt(chapterNumber)
		);

		if (!chapter) {
			return res.status(404).json({
				status: false,
				message: `Chapter ${chapterNumber} not found`
			});
		}

		const existingTopic = chapter.topics.find(
			topic => topic.topicNumber === topicNumber
		);

		if (existingTopic) {
			return res.status(400).json({
				status: false,
				message: `Topic ${topicNumber} already exists in Chapter ${chapterNumber}`
			});
		}
		const newTopic = {
			topicNumber,
			topicTitle,
			description: description || '',
			duration: duration || '',
			resources: resources || '',
			subTopics: []
		};

		chapter.topics.push(newTopic);
		await curriculum.save();

		return res.status(200).json({
			status: true,
			message: 'Topic added successfully',
			data: {
				curriculumId: curriculum._id,
				chapterNumber: parseInt(chapterNumber),
				topic: newTopic
			}
		});

	} catch (error) {
		console.error('Error adding new topic:', error);
		return res.status(500).json({
			status: false,
			message: 'Error adding topic',
			error: error.message
		});
	}
});

router.post('/addNewSubTopic', isTrainer, async (req, res) => {
	try {
		const {
			courseId,
			batchId,
			chapterNumber,
			topicNumber,
			subTopicTitle,
			description,
			duration,
			content
		} = req.body;

		if (!courseId || !batchId || !chapterNumber) {
			return res.status(400).json({
				status: false,
				message: 'Missing required fields: courseId, batchId, chapterNumber, topicNumber, subTopicTitle'
			});
		}
		const curriculum = await Curriculum.findOne({
			courseId,
			batchId
		});

		if (!curriculum) {
			return res.status(404).json({
				status: false,
				message: 'Curriculum not found. Please create a chapter first.'
			});
		}

		const chapter = curriculum.chapters.find(
			ch => ch.chapterNumber === parseInt(chapterNumber)
		);

		if (!chapter) {
			return res.status(404).json({
				status: false,
				message: `Chapter ${chapterNumber} not found`
			});
		}

		const topic = chapter.topics.find(
			t => t.topicNumber === topicNumber
		);

		if (!topic) {
			return res.status(404).json({
				status: false,
				message: `Topic ${topicNumber} not found in Chapter ${chapterNumber}`
			});
		}

		const existingSubTopic = topic.subTopics.find(
			subTopic => subTopic.subTopicTitle.toLowerCase() === subTopicTitle.toLowerCase()
		);

		if (existingSubTopic) {
			return res.status(400).json({
				status: false,
				message: `Sub-topic "${subTopicTitle}" already exists in Topic ${topicNumber}`
			});
		}

		const newSubTopic = {
			subTopicTitle,
			description: description || '',
			duration: duration || '',
			content: content || ''
		};

		topic.subTopics.push(newSubTopic);
		await curriculum.save();

		return res.status(200).json({
			status: true,
			message: 'Sub-topic added successfully',
			data: {
				curriculumId: curriculum._id,
				chapterNumber: parseInt(chapterNumber),
				topicNumber: topicNumber,
				subTopic: newSubTopic
			}
		});

	} catch (error) {
		console.error('Error adding new sub-topic:', error);
		return res.status(500).json({
			status: false,
			message: 'Error adding sub-topic',
			error: error.message
		});
	}
});

router.get('/getCurriculum', isTrainer, async (req, res) => {
	try {
		const { courseId, batchId } = req.query;

		if (!courseId || !batchId) {
			return res.status(400).json({
				status: false,
				message: 'Missing required parameters: courseId, batchId'
			});
		}

		const curriculum = await Curriculum.findOne({
			courseId,
			batchId
		}).populate('courseId', 'name').populate('batchId', 'name').populate('createdBy', 'name');

		if (!curriculum) {
			return res.status(200).json({
				status: true,
				message: 'No curriculum found for this course and batch',
				data: []
			});
		}
		curriculum.chapters.sort((a, b) => a.chapterNumber - b.chapterNumber);

		curriculum.chapters.forEach(chapter => {
			chapter.topics.sort((a, b) => {
				const aNum = parseFloat(a.topicNumber);
				const bNum = parseFloat(b.topicNumber);
				return aNum - bNum;
			});

			chapter.topics.forEach(topic => {
				if (topic.subTopics && topic.subTopics.length > 0) {
					topic.subTopics.sort((a, b) => {
						return a.subTopicTitle.localeCompare(b.subTopicTitle);
					});
				}
			});
		});

		return res.status(200).json({
			status: true,
			message: 'Curriculum fetched successfully',
			data: curriculum
		});

	} catch (error) {
		console.error('Error fetching curriculum:', error);
		return res.status(500).json({
			status: false,
			message: 'Error fetching curriculum',
			error: error.message
		});
	}
});

router.post('/addDailyDiary', isTrainer, async (req, res) => {
	try {
		const user = req.user;
		const { batch, course, sendTo, assignmentDetail } = req.body;

		let selectedStudents = [];
		if (req.body.selectedStudents) {
			try {
				selectedStudents = JSON.parse(req.body.selectedStudents);
			} catch (e) {
				selectedStudents = [];
			}
		}

		if (!batch || !course) {
			return res.status(400).json({
				status: false,
				message: 'Missing required parameters: batch, course'
			});
		}

		const uploadFileToS3 = async (file, folder) => {
			const ext = file.name.split('.').pop().toLowerCase();
			const key = `DailyDiary/${batch}/${folder}/${uuid()}.${ext}`;

			const params = {
				Bucket: bucketName,
				Key: key,
				Body: file.data,
				ContentType: file.mimetype
			};

			await s3.upload(params).promise();

			return {
				fileName: file.name,
				fileType: file.mimetype,
				fileUrl: `https://${bucketName}.s3.${region}.amazonaws.com/${key}`,
				fileSize: file.size
			};
		};
		const studyMaterials = [];
		const projectVideos = [];

		if (req.files && req.files.studyMaterials) {
			const studyFiles = Array.isArray(req.files.studyMaterials)
				? req.files.studyMaterials
				: [req.files.studyMaterials];

			for (const file of studyFiles) {
				const ext = file.name.split('.').pop().toLowerCase();

				if (!allowedExtensions.includes(ext)) {
					return res.status(400).json({
						status: false,
						message: `Invalid file extension .${ext} for study material`
					});
				}

				const uploadedFile = await uploadFileToS3(file, 'study-materials');
				studyMaterials.push(uploadedFile);
			}
		}

		if (req.files && req.files.projectVideos) {
			const videoFiles = Array.isArray(req.files.projectVideos)
				? req.files.projectVideos
				: [req.files.projectVideos];

			for (const file of videoFiles) {
				const ext = file.name.split('.').pop().toLowerCase();

				if (!allowedVideoExtensions.includes(ext)) {
					return res.status(400).json({
						status: false,
						message: `Invalid video extension .${ext}. Only ${allowedVideoExtensions.join(', ')} are allowed`
					});
				}

				const uploadedFile = await uploadFileToS3(file, 'project-videos');
				projectVideos.push(uploadedFile);
			}
		}

		const dailyDiary = new DailyDiary({
			batch: batch,
			course: course,
			sendTo: sendTo || 'all',
			selectedStudents: sendTo === 'individual' ? selectedStudents : [],
			assignmentDetail: assignmentDetail || '',
			studyMaterials,
			projectVideos,
			createdBy: user._id
		});

		await dailyDiary.save();

		const collegeId = req.college?._id || req.user?.college?._id;

		sendDailyDiaryWhatsappNotifications({
			dailyDiaryId: dailyDiary._id,
			batchId: batch,
			courseId: course,
			sendTo: sendTo || 'all',
			selectedStudentIds: sendTo === 'individual' ? selectedStudents : [],
			assignmentDetail: assignmentDetail || '',
			studyMaterials,
			projectVideos,
			trainerName: user?.name || 'Trainer',
			collegeId
		});
		// console.log('sendDailyDiaryWhatsappNotifications' , sendDailyDiaryWhatsappNotifications)
		return res.status(200).json({
			status: true,
			message: 'Daily diary added successfully',
			data: dailyDiary
		});

	} catch (error) {
		console.error('Error adding daily diary:', error);
		return res.status(500).json({
			status: false,
			message: 'Error adding daily diary',
			error: error.message
		});
	}
})

router.post('/trainerTimeTable/:id/end-class', isTrainer, async (req, res) => {
	try {
		const liveClass = await TrainerTimeTable.findOne({
			_id: req.params.id,
			trainerId: req.user._id,
			isDeleted: { $ne: true }
		});

		if (!liveClass) {
			return res.status(404).json({
				status: false,
				message: 'Live class not found'
			});
		}

		liveClass.status = 'completed';
		liveClass.completedAt = new Date();
		liveClass.lastModifiedBy = req.user._id;
		await liveClass.save();

		return res.status(200).json({
			status: true,
			message: 'Live class ended successfully',
			data: {
				_id: liveClass._id,
				status: liveClass.status,
				completedAt: liveClass.completedAt
			}
		});
	} catch (error) {
		console.error('Error ending live class:', error);
		return res.status(500).json({
			status: false,
			message: 'Error ending live class',
			error: error.message
		});
	}
})

router.post('/uploadmedia', isTrainer, async (req, res) => {

	try {
		const { courseId, batchId, chapterNumber, topicNumber, mediaType } = req.body;
		// console.log("req.body", req.body)
		if (!courseId || !batchId) {
			return res.status(400).json({
				status: false,
				message: 'Missing required fields: courseId, batchId'
			});
		}

		if (!chapterNumber) {
			return res.status(400).json({
				status: false,
				message: 'Chapter number is required'
			});
		}

		if (!req.files || Object.keys(req.files).length === 0) {
			return res.status(400).json({
				status: false,
				message: 'No files uploaded'
			});
		}
		const curriculum = await Curriculum.findOne({ courseId, batchId });

		if (!curriculum) {
			return res.status(404).json({
				status: false,
				message: 'Curriculum not found for this course and batch'
			});
		}

		const chapter = curriculum.chapters.find(
			ch => ch.chapterNumber === parseInt(chapterNumber)
		);

		if (!chapter) {
			return res.status(404).json({
				status: false,
				message: `Chapter ${chapterNumber} not found`
			});
		}

		if (!topicNumber) {
			return res.status(400).json({
				status: false,
				message: 'Topic number is required for media upload'
			});
		}

		const topic = chapter.topics.find(t => t.topicNumber === topicNumber);

		if (!topic) {
			return res.status(404).json({
				status: false,
				message: `Topic ${topicNumber} not found in Chapter ${chapterNumber}`
			});
		}

		if (!topic.media) {
			topic.media = { videos: [], images: [], pdfs: [] };
		}

		const targetMediaObject = topic.media;
		const targetLocation = `Chapter ${chapterNumber} - Topic ${topicNumber}`;

		const uploadedFiles = {
			videos: [],
			images: [],
			pdfs: []
		};
		// console.log("targetMediaObject", targetMediaObject)
		// console.log("targetLocation", targetLocation)
		// console.log("uploadedFiles", uploadedFiles)
		const uploadPromises = [];

		const uploadToS3 = async (file, fileType) => {
			const ext = file.name.split('.').pop().toLowerCase();

			let allowedExtensions = [];
			if (fileType === 'videos') {
				allowedExtensions = allowedVideoExtensions;
			} else if (fileType === 'images') {
				allowedExtensions = allowedImageExtensions;
			} else if (fileType === 'pdfs') {
				allowedExtensions = ['pdf'];
			}

			if (!allowedExtensions.includes(ext)) {
				throw new Error(`Invalid file extension .${ext} for ${fileType}`);
			}

			const key = `Curriculum/${courseId}/${batchId}/Chapter-${chapterNumber}/${topicNumber ? `Topic-${topicNumber}/` : ''}${fileType}/${uuid()}.${ext}`;

			const params = {
				Bucket: bucketName,
				Key: key,
				Body: file.data,
				ContentType: file.mimetype,
			};

			const uploadResult = await s3.upload(params).promise();

			return {
				name: file.name,
				url: key,
				size: file.size,
				uploadedAt: new Date()
			};
		};

		if (req.files.videos) {
			const videoFiles = Array.isArray(req.files.videos) ? req.files.videos : [req.files.videos];

			for (const video of videoFiles) {
				uploadPromises.push(
					uploadToS3(video, 'videos').then(result => {
						uploadedFiles.videos.push(result);
					})
				);
			}
		}

		if (req.files.images) {
			const imageFiles = Array.isArray(req.files.images) ? req.files.images : [req.files.images];

			for (const image of imageFiles) {
				uploadPromises.push(
					uploadToS3(image, 'images').then(result => {
						uploadedFiles.images.push(result);
					})
				);
			}
		}

		if (req.files.pdfs) {
			const pdfFiles = Array.isArray(req.files.pdfs) ? req.files.pdfs : [req.files.pdfs];

			for (const pdf of pdfFiles) {
				uploadPromises.push(
					uploadToS3(pdf, 'pdfs').then(result => {
						uploadedFiles.pdfs.push(result);
					})
				);
			}
		}

		await Promise.all(uploadPromises);

		if (uploadedFiles.videos.length > 0) {
			targetMediaObject.videos.push(...uploadedFiles.videos);
		}
		if (uploadedFiles.images.length > 0) {
			targetMediaObject.images.push(...uploadedFiles.images);
		}
		if (uploadedFiles.pdfs.length > 0) {
			targetMediaObject.pdfs.push(...uploadedFiles.pdfs);
		}

		await curriculum.save();

		console.log("uploadedFiles", uploadedFiles)
		console.log("totalFiles", uploadedFiles.videos.length + uploadedFiles.images.length + uploadedFiles.pdfs.length)
		console.log("targetLocation", targetLocation)
		return res.status(200).json({
			status: true,
			message: `Media uploaded successfully to ${targetLocation}`,
			data: {
				uploadedFiles,
				totalFiles: uploadedFiles.videos.length + uploadedFiles.images.length + uploadedFiles.pdfs.length
			}
		});

	} catch (err) {
		console.error('Error uploading media:', err);
		return res.status(500).json({
			status: false,
			message: 'Error uploading media',
			error: err.message
		});
	}
})
router.post('/questionBank', isTrainer, async (req, res) => {
	try {
		const user = req.user;
		const { question, options, correctIndex, marks, shuffleOptions = false, providedTotalMarks, courseId, centers } = req.body;

		console.log("req.body", req.body);
		if (!question || typeof question !== 'string' || !question.trim()) {
			return res.status(400).json({ status: false, message: 'Question text is required' });
		}

		if (!Array.isArray(options) || options.length !== 4 || options.some(o => !o || typeof o !== 'string' || !o.trim())) {
			return res.status(400).json({ status: false, message: 'Options must be an array of 4 non-empty strings' });
		}

		if (typeof correctIndex !== 'number' || correctIndex < 0 || correctIndex > 3) {
			return res.status(400).json({ status: false, message: 'correctIndex must be a number between 0 and 3' });
		}

		const parsedMarks = Number(marks);
		if (isNaN(parsedMarks) || parsedMarks <= 0) {
			return res.status(400).json({ status: false, message: 'marks must be a positive number' });
		}

		const snap = {
			question: question.trim(),
			options: options.map(o => o.trim()),
			correctIndex,
			correctAnswer: options[correctIndex].trim(),
			marks: parsedMarks,
			shuffleOptions: !!shuffleOptions,
		};

		if (courseId) snap.course = courseId;
		if (centers) snap.centers = Array.isArray(centers) ? centers : [centers];

		let bank = await AssignmentQuestions.findOne({ owner: user._id, title: 'Question Bank' });

		if (bank) {
			const allocated = (bank.questions || []).reduce((s, q) => s + (Number(q.marks) || 0), 0) + snap.marks;
			if (allocated > bank.totalMarks) {
				return res.status(400).json({ status: false, message: `Allocated ${allocated} > totalMarks ${bank.totalMarks}` });
			}

			bank.questions.push(snap);
			await bank.save();
			return res.status(200).json({ status: true, message: 'Question added to bank', data: bank });
		}


		let bankTotal;
		if (providedTotalMarks !== undefined) {
			const parsedTotal = Number(providedTotalMarks);
			if (isNaN(parsedTotal) || parsedTotal <= 0) {
				return res.status(400).json({ status: false, message: 'providedTotalMarks must be a positive number' });
			}
			bankTotal = parsedTotal;
		} else {
			bankTotal = Math.max(100, parsedMarks);
		}

		const newBank = new AssignmentQuestions({
			title: 'Question Bank',
			durationMins: 30,
			passPercent: 33,
			totalMarks: bankTotal,
			questions: [snap],
			owner: user._id,
			isPublished: false
		});

		await newBank.save();
		return res.status(200).json({ status: true, message: 'Question bank created and question added', data: newBank });
	} catch (err) {
		console.log('====================>!err ', err.message);
		return res.status(500).send({ status: false, error: err.message });
	}

});

router.get('/allquestionandanswers', isTrainer, async (req, res) => {
	try {
		const user = req.user;
		const bank = await AssignmentQuestions
			.findOne({ owner: user._id, title: 'Question Bank' })
			.lean();

		if (!bank) {
			return res.status(200).json({ status: true, message: 'No bank yet', data: { questions: [] } });
		}

		const { courseId } = req.query || {};
		if (courseId) {
			const filtered = (bank.questions || []).filter(q => {
				if (!q.course) return false;
				return String(q.course) === String(courseId);
			});
			return res.status(200).json({ status: true, message: 'Question bank retrieved', data: { ...bank, questions: filtered } });
		}

		return res.status(200).json({ status: true, message: 'Question bank retrieved', data: bank });
	} catch (err) {
		console.log('GET /allquestionandanswers error:', err.message);
		return res.status(500).json({ status: false, message: err.message });
	}
});

router.post('/assignment', isTrainer, async (req, res) => {
	try {
		const user = req.user;
		const { meta, questions } = req.body;

		if (!meta || !meta.title || !meta.title.trim()) {
			return res.status(400).json({ status: false, message: 'Assignment title is required' });
		}

		if (!questions || !Array.isArray(questions) || questions.length === 0) {
			return res.status(400).json({ status: false, message: 'At least one question is required' });
		}

		for (let i = 0; i < questions.length; i++) {
			const q = questions[i];
			if (!q.question || !q.question.trim()) {
				return res.status(400).json({ status: false, message: `Question ${i + 1}: Question text is required` });
			}
			if (!Array.isArray(q.options) || q.options.length !== 4) {
				return res.status(400).json({ status: false, message: `Question ${i + 1}: Must have exactly 4 options` });
			}
			if (q.options.some(opt => !opt || !opt.trim())) {
				return res.status(400).json({ status: false, message: `Question ${i + 1}: All options must be non-empty` });
			}
			if (typeof q.correctIndex !== 'number' || q.correctIndex < 0 || q.correctIndex > 3) {
				return res.status(400).json({ status: false, message: `Question ${i + 1}: Valid correctIndex (0-3) is required` });
			}
			if (!q.marks || Number(q.marks) <= 0) {
				return res.status(400).json({ status: false, message: `Question ${i + 1}: Valid marks is required` });
			}
		}

		const snapQuestions = questions.map(q => ({
			question: q.question.trim(),
			options: q.options.map(opt => opt.trim()),
			correctIndex: q.correctIndex,
			correctAnswer: q.options[q.correctIndex].trim(),
			marks: Number(q.marks),
			shuffleOptions: q.shuffleOptions || false,
			course: q.course || undefined,
			centers: q.centers && q.centers.length ? q.centers : undefined,
		}));

		const allocatedMarks = snapQuestions.reduce((sum, q) => sum + q.marks, 0);
		const totalMarks = Number(meta.totalMarks) || allocatedMarks;

		if (allocatedMarks > totalMarks) {
			return res.status(400).json({
				status: false,
				message: `Allocated marks (${allocatedMarks}) cannot exceed total marks (${totalMarks})`
			});
		}

		const assignment = new AssignmentQuestions({
			title: meta.title.trim(),
			durationMins: Number(meta.durationMins) || 30,
			passPercent: Number(meta.passPercent) || 40,
			totalMarks: totalMarks,
			questions: snapQuestions,
			owner: user._id,
			isPublished: true
		});

		await assignment.save();

		return res.status(200).json({
			status: true,
			message: 'Assignment created successfully',
			data: assignment
		});

	} catch (err) {
		console.error('Create assignment error:', err);
		return res.status(500).json({
			status: false,
			message: err.message || 'Failed to create assignment',
			error: err.message
		});
	}
});

router.get('/assignment-submissions', isTrainer, async (req, res) => {
	try {
		const user = req.user;
		const { courseId, assignmentId } = req.query;

		let filter = {};
		if (assignmentId) {
			filter.assignment = assignmentId;
		}
		const submissions = await AssignmentSubmission.find(filter)
			.populate({
				path: 'candidate',
				select: 'name email mobile'
			})
			.populate({
				path: 'assignment',
				select: 'title totalMarks durationMins passPercent questions'
			})
			.sort({ createdAt: -1 })
			.lean();
		const courseIds = new Set();
		submissions.forEach(sub => {
			if (sub.assignment && sub.assignment.questions) {
				sub.assignment.questions.forEach(q => {
					if (q.course) courseIds.add(String(q.course));
				});
			}
		});

		const courseMap = {};
		if (courseIds.size > 0) {
			try {
				const courses = await Courses.find({ _id: { $in: Array.from(courseIds) } })
					.select('name project')
					.populate('project', 'name')
					.lean();
				courses.forEach(course => {
					courseMap[String(course._id)] = {
						name: course.name,
						projectId: course.project?._id,
						projectName: course.project?.name
					};
				});
			} catch (err) {
				console.error('Error fetching courses:', err);
			}
		}
		let filteredSubmissions = submissions;
		if (courseId) {
			filteredSubmissions = submissions.filter(sub => {
				if (!sub.assignment || !sub.assignment.questions) return false;
				return sub.assignment.questions.some(q =>
					q.course && String(q.course) === String(courseId)
				);
			});
		}

		const formattedSubmissions = filteredSubmissions.map(sub => {
			let courseName = 'N/A';
			let extractedCourseId = null;
			let projectId = null;
			let projectName = 'N/A';

			if (sub.assignment && sub.assignment.questions && sub.assignment.questions.length > 0) {
				const firstCourse = sub.assignment.questions.find(q => q.course);
				if (firstCourse && firstCourse.course) {
					extractedCourseId = String(firstCourse.course);
					const courseInfo = courseMap[extractedCourseId];
					if (courseInfo) {
						courseName = courseInfo.name || 'N/A';
						projectId = courseInfo.projectId;
						projectName = courseInfo.projectName || 'N/A';
					}
				}
			}

			return {
				_id: sub._id,
				studentName: sub.candidate?.name || 'Unknown',
				studentEmail: sub.candidate?.email || 'N/A',
				studentMobile: sub.candidate?.mobile || 'N/A',
				assignmentTitle: sub.assignment?.title || 'N/A',
				courseName: courseName,
				courseId: extractedCourseId,
				projectId: projectId,
				projectName: projectName,
				score: sub.score || 0,
				totalMarks: sub.totalMarks || 0,
				percentage: sub.percentage || 0,
				pass: sub.pass || false,
				correctCount: sub.correctCount || 0,
				wrongCount: sub.wrongCount || 0,
				attemptedCount: sub.attemptedCount || 0,
				unattemptedCount: sub.unattemptedCount || 0,
				timeTakenSeconds: sub.timeTakenSeconds || 0,
				submittedAt: sub.timeSubmitted || sub.createdAt
			};
		});

		return res.status(200).json({
			status: true,
			message: 'Assignment submissions fetched successfully',
			data: formattedSubmissions
		});

	} catch (err) {
		console.error('Get assignment submissions error:', err);
		return res.status(500).json({
			status: false,
			message: err.message || 'Failed to fetch assignment submissions',
			error: err.message
		});
	}
});


router.post('/addBatchTask', isCollege, async (req, res) => {
	try { 
		const user = req.user;
		const collegeId = req.college._id;
		const {batchId,batchName, component,task,owner,support,level,status,remarks  } = req.body

		// console.log("req.body" , req.body)
		if(!batchName){
			alert("Batch name is required");
			return res.status(400).json({
				status: false,
				message: "Batch name is required",
			})
		}
		const batch = await Batch.findOne({ name: batchName });
		if(!batch){
			alert("Batch not found");
			return res.status(400).json({
				status: false,
				message: "Batch not found",
			})
		}
		const newTask = await BatchMonitor.create({
			collegeId,
			batchId: batch._id,
			batchName: batch.name,
			component,
			task,
			owner,
			support,
		})
		return res.status(200).json({
			status: true,
			message: "Batch task added successfully",
			data: newTask,
		})
	}
	catch (err) {

		console.error('Add batch task error:', err);
		return res.status(500).json({
			status: false,
			message: err.message || 'Failed to add batch task',
		})
	}

})

router.get('/getBatchTaskDetail', isCollege, async (req, res) => {
	try{
		const user = req.user;
		const college = req.college;

		if (!college) {
			return res.status(404).json({ status: false, message: 'College not found' });
		}
		const tasks = await BatchMonitor.find({ collegeId: college._id });
		return res.status(200).json({
			status: true,
			message: "Batch task detail fetched successfully",
			data: tasks,
		})
			
	}
	catch(err){
		console.error('Get batch task detail error:', err);
		return res.status(500).json({
			status: false,
			message: err.message || 'Failed to get batch task detail',
		})
	}
})
// router.post('/addBatchTask', isCollege, async (req, res) => {
// 	try {
// 		const collegeId = req.college?._id || null;

// 		const {batchId,batchName, component,task,owner,support,level,status,remarks} = req.body;

// 		// If no meaningful payload is sent, treat this call as "fetch list".
// 		const isFetchOnly =
// 			!component &&
// 			!task &&
// 			!batchName &&
// 			(!req.body || Object.keys(req.body).length === 0);

// 		const baseQuery = {};
// 		if (collegeId) baseQuery.collegeId = collegeId;

// 		if (isFetchOnly) {
// 			const tasks = await BatchMonitor.find(baseQuery).sort({ createdAt: -1 });
// 			return res.status(200).json({
// 				success: true,
// 				data: tasks
// 			});
// 		}

// 		let resolvedBatchId = batchId || null;
// 		let resolvedBatchName = batchName || '';

// 		if (!resolvedBatchId && resolvedBatchName) {
// 			const batchDoc = await Batch.findOne({ name: resolvedBatchName }).select('_id name').lean();
// 			if (batchDoc?._id) {
// 				resolvedBatchId = batchDoc._id;
// 				resolvedBatchName = batchDoc.name || resolvedBatchName;
// 			}
// 		}

// 		if (resolvedBatchId && !resolvedBatchName) {
// 			const batchDoc = await Batch.findById(resolvedBatchId).select('name').lean();
// 			resolvedBatchName = batchDoc?.name || '';
// 		}

// 		const newTask = await BatchMonitor.create({
// 			collegeId,
// 			batchId: resolvedBatchId,
// 			batchName: resolvedBatchName,
// 			component,
// 			task,
// 			owner: owner || '',
// 			support: support || '',
// 			level: level || 'Critical',
// 			status: status || 'Pending',
// 			remarks: remarks || '',
// 			createdBy: req.user?._id,
// 			updatedBy: req.user?._id
// 		});

// 		const tasks = await BatchMonitor.find(baseQuery).sort({ createdAt: -1 });

// 		return res.status(200).json({
// 			success: true,
// 			message: 'Batch monitoring task saved successfully',
// 			data: tasks,
// 			created: newTask
// 		});
// 	} catch (err) {
// 		console.error("Error in /college/addBatchTask:", err);
// 		return res.status(500).json({
// 			success: false,
// 			message: "Internal server error",
// 			error: err?.message || err
// 		});
// 	}
// });

module.exports = router;
