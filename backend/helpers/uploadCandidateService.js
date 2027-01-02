const mongoose = require('mongoose');
const axios = require('axios');
const {
	UploadCandidates,
	User,
	Qualification,
	Placement,
	PlacementStatus,
	Candidate,
	CandidateProfile,
	CoinsAlgo,
} = require('../controllers/models');
const { ensureCandidateUser, mobileLookupValues } = require('./b2cDuplicate');

const PHONE_REGEX = /^\d{10}$/;

const normalizePhone = (value) => {
	if (value === null || value === undefined || value === '') return '';
	let raw = value;
	if (typeof raw === 'number') {
		raw = (raw >= 1e9 || raw < -1e9) ? raw.toFixed(0) : String(raw);
		raw = raw.replace(/\.0+$/, '');
	} else {
		raw = String(raw).trim();
	}
	return raw.replace(/^\+91/, '').replace(/^91/, '').replace(/\s/g, '').replace(/\D/g, '');
};

const normalizeEmail = (value) => String(value || '').trim().toLowerCase();

const normalizeGender = (value) => {
	const raw = String(value || '').trim().toLowerCase();
	if (raw === 'male' || raw === 'm') return 'Male';
	if (raw === 'female' || raw === 'f') return 'Female';
	if (raw === 'other' || raw === 'o') return 'Other';
	return '';
};

// Same DOB formats already used by candidate upload:
// Date object, Excel serial, DD/MM/YYYY, YYYY-MM-DD, and standard date strings.
const parseUploadCandidateDob = (dob) => {
	if (dob === null || dob === undefined || dob === '') return null;

	let parsedDate = null;

	if (dob instanceof Date) {
		parsedDate = dob;
	} else if (typeof dob === 'number' || (!isNaN(dob) && !isNaN(parseFloat(dob)) && parseFloat(dob) > 0 && parseFloat(dob) < 100000)) {
		const excelSerialNumber = typeof dob === 'number' ? dob : parseFloat(dob);
		const excelEpoch = new Date(1899, 11, 30);
		parsedDate = new Date(excelEpoch.getTime() + excelSerialNumber * 24 * 60 * 60 * 1000);
	} else if (typeof dob === 'string' && dob.trim()) {
		const dobStr = dob.trim();
		const ddmmyyyy = dobStr.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
		if (ddmmyyyy) {
			const day = parseInt(ddmmyyyy[1], 10);
			const month = parseInt(ddmmyyyy[2], 10) - 1;
			const year = parseInt(ddmmyyyy[3], 10);
			parsedDate = new Date(year, month, day);
		} else {
			const yyyymmdd = dobStr.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
			if (yyyymmdd) {
				const year = parseInt(yyyymmdd[1], 10);
				const month = parseInt(yyyymmdd[2], 10) - 1;
				const day = parseInt(yyyymmdd[3], 10);
				parsedDate = new Date(year, month, day);
			} else {
				parsedDate = new Date(dobStr);
			}
		}
	}

	if (parsedDate && !isNaN(parsedDate.getTime())) {
		const year = parsedDate.getFullYear();
		const currentYear = new Date().getFullYear();
		if (year >= 1950 && year <= currentYear + 5) {
			return parsedDate;
		}
	}

	return null;
};

const resolveQualification = async (rawValue) => {
	const value = String(rawValue || '').trim();
	if (!value) return null;

	if (mongoose.Types.ObjectId.isValid(value) && String(new mongoose.Types.ObjectId(value)) === value) {
		const byId = await Qualification.findOne({ _id: value, status: true }).select('_id name').lean();
		if (byId) return byId;
	}

	return Qualification.findOne({
		name: { $regex: new RegExp(`^${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
		status: true,
	}).select('_id name').lean();
};

const findDuplicateUploadCandidate = async ({ collegeId, contactNumber, email, name, fatherName }) => {
	if (contactNumber) {
		const cleanMobile = normalizePhone(contactNumber);
		if (cleanMobile.length >= 10) {
			const byMobile = await UploadCandidates.findOne({
				college: collegeId,
				$or: [
					{ contactNumber: cleanMobile },
					{ contactNumber: `+91${cleanMobile}` },
					{ contactNumber: `91${cleanMobile}` },
					{ contactNumber: String(contactNumber).trim() },
				],
			});
			if (byMobile) {
				return { candidate: byMobile, reason: `Contact Number "${contactNumber}"` };
			}

			const withMobile = await UploadCandidates.find({
				college: collegeId,
				contactNumber: { $exists: true, $nin: [null, ''] },
			}).lean();
			const matched = withMobile.find((candidate) => normalizePhone(candidate.contactNumber) === cleanMobile);
			if (matched) {
				return { candidate: matched, reason: `Contact Number "${contactNumber}"` };
			}
		}
	}

	if (email) {
		const byEmail = await UploadCandidates.findOne({
			email: normalizeEmail(email),
			college: collegeId,
		});
		if (byEmail) {
			return { candidate: byEmail, reason: `Email "${email}"` };
		}
	}

	if (name && fatherName) {
		const byName = await UploadCandidates.findOne({
			name,
			fatherName,
			college: collegeId,
		});
		if (byName) {
			return { candidate: byName, reason: `Name "${name}" and Father Name "${fatherName}"` };
		}
	}

	return null;
};

const findExistingCandidateUser = async ({ contactNumber, email }) => {
	if (contactNumber) {
		const mobileValues = mobileLookupValues(normalizePhone(contactNumber) || contactNumber);
		if (mobileValues.length) {
			const byMobile = await User.findOne({
				mobile: { $in: mobileValues },
				role: { $in: [3, '3'] },
				isDeleted: { $ne: true },
			});
			if (byMobile) return byMobile;
		}
	}

	if (email) {
		const byEmail = await User.findOne({
			email: normalizeEmail(email),
			role: { $in: [3, '3'] },
			isDeleted: { $ne: true },
		});
		if (byEmail) return byEmail;
	}

	return null;
};

const candidateSexValue = (gender) => String(gender || '').trim().toLowerCase();

const findCandidateByMobile = async (contactNumber) => {
	const mobileValues = mobileLookupValues(normalizePhone(contactNumber) || contactNumber);
	if (!mobileValues.length) return null;
	return Candidate.findOne({ mobile: { $in: mobileValues }, isDeleted: { $ne: true } });
};

const findCandidateProfileByMobile = async (contactNumber) => {
	const mobileValues = mobileLookupValues(normalizePhone(contactNumber) || contactNumber);
	if (!mobileValues.length) return null;
	return CandidateProfile.findOne({ mobile: { $in: mobileValues } });
};

const ensureCandidateAccount = async (data) => {
	const mobileNumber = Number(normalizePhone(data.contactNumber));
	const sex = candidateSexValue(data.gender);
	let user = await findExistingCandidateUser({
		contactNumber: data.contactNumber,
		email: data.email,
	});

	let candidate = await findCandidateByMobile(data.contactNumber);
	if (!candidate) {
		const coins = await CoinsAlgo.findOne().lean();
		const candidatePayload = {
			name: data.name,
			mobile: mobileNumber,
			whatsapp: Number(normalizePhone(data.whatsapp) || mobileNumber),
			sex,
			gender: sex,
			highestQualification: data.highestQualification || undefined,
			dob: data.dob || undefined,
			address: data.address || undefined,
			isImported: true,
			isProfileCompleted: false,
			status: true,
			availableCredit: coins?.candidateCoins,
			creditLeft: coins?.candidateCoins,
		};
		if (data.email) candidatePayload.email = data.email;
		try {
			candidate = await Candidate.create(candidatePayload);
		} catch (candidateErr) {
			candidate = await findCandidateByMobile(data.contactNumber);
			if (!candidate) throw candidateErr;
		}
	}

	if (!user) {
		user = await ensureCandidateUser(candidate, 'Candidate Upload');
	}

	let candidateProfile = await findCandidateProfileByMobile(data.contactNumber);
	if (!candidateProfile) {
		const coins = await CoinsAlgo.findOne().lean();
		const profilePayload = {
			name: data.name,
			mobile: mobileNumber,
			whatsapp: Number(normalizePhone(data.whatsapp) || mobileNumber),
			sex,
			dob: data.dob || undefined,
			highestQualification: data.highestQualification || undefined,
			qualifications: data.highestQualification ? [{ education: data.highestQualification }] : [],
			verified: true,
			availableCredit: coins?.candidateCoins,
			creditLeft: coins?.candidateCoins,
			personalInfo: data.address ? {
				currentAddress: {
					type: 'Point',
					coordinates: [0, 0],
					fullAddress: data.address,
				},
			} : undefined,
		};
		if (data.email) profilePayload.email = data.email;
		try {
			candidateProfile = await CandidateProfile.create(profilePayload);
		} catch (profileErr) {
			candidateProfile = await findCandidateProfileByMobile(data.contactNumber);
			if (!candidateProfile) throw profileErr;
		}
	}

	return { user, candidate, candidateProfile };
};

const ensureUntouchPlacement = async ({ college, uploadCandidate, addedBy }) => {
	let untouchLeadsStatus = await PlacementStatus.findOne({
		title: { $regex: /^untouch\s*leads$/i },
		$or: [{ college: college._id }, { college: null }],
	});

	if (!untouchLeadsStatus) {
		const highestIndexStatus = await PlacementStatus.findOne({
			$or: [{ college: college._id }, { college: null }],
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
				hasAttachment: false,
			}],
		});
	}

	let untouchSubstatus = null;
	if (untouchLeadsStatus?.substatuses?.length) {
		untouchSubstatus = untouchLeadsStatus.substatuses.find((sub) =>
			sub.title && (sub.title.toLowerCase() === 'untouch lead' || sub.title.toLowerCase() === 'untouch leads')
		);
	}

	const existingPlacement = await Placement.findOne({
		uploadCandidate: uploadCandidate._id,
		college: college._id,
	});

	if (!existingPlacement) {
		await Placement.create({
			companyName: 'Not Assigned',
			dateOfJoining: new Date(),
			location: 'N/A',
			college: college._id,
			uploadCandidate: uploadCandidate._id,
			status: untouchLeadsStatus._id,
			subStatus: untouchSubstatus ? untouchSubstatus._id : null,
			addedBy,
			logs: [{
				user: addedBy,
				timestamp: new Date(),
				action: 'Candidate Uploaded',
				remarks: 'Candidate uploaded and automatically added to Untouch Leads',
			}],
		});
	}
};

const sendRegistrationWhatsapp = async ({ req, college, contactNumber, candidateStatus }) => {
	if (!contactNumber || candidateStatus !== 'inactive') return;
     
	try {
		const authToken = req.headers['x-auth'];
		const protocol = req.protocol || 'http';
		const host = req.get('host');
		const requestBaseUrl = `${protocol}://${host}`;

		await axios.post(`${requestBaseUrl}/college/whatsapp/send-template`, {
			templateName: 'registration_link_copy_copy',
			to: contactNumber,
			collegeId: college._id.toString(),
			variableValues: [],
		}, {
			headers: {
				'x-auth': authToken,
				'Content-Type': 'application/json',
			},
			timeout: 10000,
		});
	} catch (whatsappError) {
		console.error(
			`Failed to send WhatsApp template for ${contactNumber}:`,
			whatsappError.response?.data?.message || whatsappError.message
		);
	}
};

const validateUploadCandidateInput = async (payload, { requireDob = false, requireQualification = false } = {}) => {
	const name = String(payload.name || '').trim();
	const contactNumber = normalizePhone(payload.contactNumber || payload.mobile);
	const whatsapp = normalizePhone(payload.whatsapp) || contactNumber;
	const email = normalizeEmail(payload.email);
	const gender = normalizeGender(payload.gender || payload.sex);
	const address = String(payload.address || '').trim();
	const dobDate = parseUploadCandidateDob(payload.dob);
	const errors = [];

	if (!name) errors.push('Name');
	if (!contactNumber) errors.push('Mobile');
	if (contactNumber && !PHONE_REGEX.test(contactNumber)) errors.push('Mobile must be 10 digits');
	if (!whatsapp) errors.push('WhatsApp');
	if (whatsapp && !PHONE_REGEX.test(whatsapp)) errors.push('WhatsApp must be 10 digits');
	if (!gender) errors.push('Gender');
	if (requireDob && !payload.dob) errors.push('DOB');
	if (payload.dob && !dobDate) errors.push('DOB format');
	if (email && !/^\S+@\S+\.\S+$/.test(email)) errors.push('Email');

	const qualification = payload.highestQualification
		? await resolveQualification(payload.highestQualification)
		: null;
	if (requireQualification && !payload.highestQualification) errors.push('Highest Qualification');
	else if (payload.highestQualification && !qualification) errors.push('Highest Qualification is invalid');

	return {
		errors,
		data: {
			name,
			contactNumber,
			whatsapp,
			email,
			gender,
			address,
			dob: dobDate,
			highestQualification: qualification?._id || null,
			highestQualificationName: qualification?.name || '',
		},
	};
};

const createUploadCandidateRecord = async ({ req, college, payload, requireDob = false, requireQualification = false }) => {
	const { errors, data } = await validateUploadCandidateInput(payload, { requireDob, requireQualification });
	if (errors.length) {
		const err = new Error(`${errors.join(', ')} required or invalid`);
		err.statusCode = 400;
		throw err;
	}

	const duplicate = await findDuplicateUploadCandidate({
		collegeId: college._id,
		contactNumber: data.contactNumber,
		email: data.email,
		name: data.name,
	});
	if (duplicate) {
		const err = new Error(`Candidate with ${duplicate.reason} already exists`);
		err.statusCode = 400;
		throw err;
	}

	const { user } = await ensureCandidateAccount(data);

	const uploadCandidate = await UploadCandidates.create({
		name: data.name,
		contactNumber: data.contactNumber,
		whatsapp: data.whatsapp,
		email: data.email || undefined,
		gender: data.gender,
		dob: data.dob || undefined,
		address: data.address || undefined,
		highestQualification: data.highestQualification,
		highestQualificationName: data.highestQualificationName,
		college: college._id,
		collegeName: college.name,
		status: 'active',
		user: user ? user._id : null,
	});

	try {
		await ensureUntouchPlacement({
			college,
			uploadCandidate,
			addedBy: req.user._id,
		});
	} catch (placementError) {
		console.error(`Error creating placement for uploaded candidate ${uploadCandidate._id}:`, placementError);
	}

	return uploadCandidate;
};

module.exports = {
	normalizePhone,
	normalizeEmail,
	normalizeGender,
	parseUploadCandidateDob,
	resolveQualification,
	findDuplicateUploadCandidate,
	findExistingCandidateUser,
	validateUploadCandidateInput,
	createUploadCandidateRecord,
	ensureUntouchPlacement,
};
