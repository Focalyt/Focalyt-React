const mongoose = require('mongoose');
const College = require('../controllers/models/college');
const CandidateProfile = require('../controllers/models/candidateProfile');
const UploadCandidates = require('../controllers/models/uploadCandidates');
const User = require('../controllers/models/users');
const {
	findDuplicateUploadCandidate,
	normalizePhone,
	ensureUntouchPlacement,
} = require('./uploadCandidateService');

const DEFAULT_APPLY_COLLEGE_ID = '684ff35edc197327bc92deca';

const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const findCollegeById = async (collegeId) => {
	if (!collegeId || !mongoose.Types.ObjectId.isValid(String(collegeId))) return null;
	return College.findOne({
		_id: collegeId,
		status: true,
		isDeleted: { $ne: true },
	}).select('_id name').lean();
};

const findOrCreateOpenCollege = async (openCollege) => {
	const name = String(openCollege?.name || '').trim();
	const latitude = Number(openCollege?.latitude);
	const longitude = Number(openCollege?.longitude);
	if (!name || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;

	const existing = await College.findOne({
		isDeleted: { $ne: true },
		name: { $regex: `^${escapeRegex(name)}$`, $options: 'i' },
		'location.coordinates.0': { $gte: longitude - 0.0005, $lte: longitude + 0.0005 },
		'location.coordinates.1': { $gte: latitude - 0.0005, $lte: latitude + 0.0005 },
	}).select('_id name').lean();
	if (existing) return existing;

	const created = await College.create({
		name,
		onboardStatus: 'open',
		status: true,
		latitude: String(latitude),
		longitude: String(longitude),
		address: openCollege.fullAddress || '',
		location: {
			type: 'Point',
			coordinates: [longitude, latitude],
			city: openCollege.city || '',
			state: openCollege.state || '',
			fullAddress: openCollege.fullAddress || '',
		},
	});
	return { _id: created._id, name: created.name };
};

const attachCollegeAndPlacementOnApply = async ({ candidate, selectedCollegeId, openCollege }) => {
	if (!candidate?._id) return null;

	const college = (await findCollegeById(selectedCollegeId))
		|| (await findOrCreateOpenCollege(openCollege))
		|| (await findCollegeById(DEFAULT_APPLY_COLLEGE_ID));
	if (!college) return null;

	const contactNumber = normalizePhone(candidate.mobile) || String(candidate.mobile || '');
	const userDoc = contactNumber
		? await User.findOne({
			mobile: { $in: [contactNumber, Number(contactNumber)] },
			role: { $in: [3, '3'] },
			isDeleted: { $ne: true },
		}).select('_id').lean()
		: null;
	const userId = userDoc?._id || null;

	const duplicate = await findDuplicateUploadCandidate({
		collegeId: college._id,
		contactNumber,
	});

	let uploadCandidate = duplicate?.candidate || null;

	if (!uploadCandidate) {
		uploadCandidate = await UploadCandidates.create({
			name: candidate.name || 'Candidate',
			contactNumber,
			whatsapp: normalizePhone(candidate.whatsapp) || contactNumber,
			email: candidate.email || undefined,
			gender: candidate.sex || candidate.gender || '',
			dob: candidate.dob || undefined,
			college: college._id,
			collegeName: college.name || 'College',
			status: 'active',
			user: userId,
		});
	} else {
		const updates = {};
		if (uploadCandidate.status !== 'active') updates.status = 'active';
		if (!uploadCandidate.user && userId) updates.user = userId;
		if (Object.keys(updates).length) {
			await UploadCandidates.updateOne({ _id: uploadCandidate._id }, { $set: updates });
			uploadCandidate = { ...uploadCandidate, ...updates };
		}
	}

	await ensureUntouchPlacement({
		college,
		uploadCandidate,
		addedBy: uploadCandidate.user || userId,
	});

	await CandidateProfile.findByIdAndUpdate(candidate._id, {
		$set: { college: college._id },
	});

	return college;
};

module.exports = {
	attachCollegeAndPlacementOnApply,
};
