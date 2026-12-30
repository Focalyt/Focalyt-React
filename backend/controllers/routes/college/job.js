const express = require("express");
const mongoose = require("mongoose");
const uuid = require("uuid/v1");
const { isCollege } = require("../../../helpers");
const { bucketName, mimetypes } = require("../../../config");
const s3 = require("../../../helpers/objectStorage");
const {
	Skill,
	Company,
	Industry,
	Vacancy,
	VacancyType,
	Country,
	State,
	City,
	Qualification,
	SubQualification,
	HiringStatus,
	AppliedJobs,
} = require("../../models");

const router = express.Router();
router.use(isCollege);

const allowedImageExt = ["jpg", "jpeg", "png"];

const sortByName = (items = []) =>
	[...items].sort((a, b) =>
		String(a?.name || "").localeCompare(String(b?.name || ""), undefined, {
			sensitivity: "base",
			numeric: true,
		})
	);

const toArray = (value) => {
	if (value == null || value === "") return [];
	return Array.isArray(value) ? value.filter(Boolean) : [value];
};

const toBoolean = (value) => value === true || value === "true";

const ARRAY_KEYS = new Set(["_subQualification", "benifits", "_techSkills", "_nonTechSkills"]);
const SKIP_KEYS = new Set([
	"isPublic",
	"collegeAcNo",
	"questionsAnswers",
	"docsRequired",
	"isEdit",
	"isedited",
	"_id",
	"hr",
	"dateOfPosting",
	"createdAt",
	"updatedAt",
	"__v",
]);

const normalizeBody = (body = {}) => {
	const out = {};
	Object.keys(body).forEach((key) => {
		const cleanKey = key.endsWith("[]") ? key.slice(0, -2) : key;
		const value = body[key];
		if (out[cleanKey] !== undefined) {
			out[cleanKey] = [...toArray(out[cleanKey]), ...toArray(value)];
		} else {
			out[cleanKey] = value;
		}
	});
	return out;
};

const canManageJob = (req, job) => {
	const hrIds = (req.college?._concernPerson || []).map((person) => String(person._id));
	if (!job?.hr || !hrIds.length) return true;
	return hrIds.includes(String(job.hr));
};

const parseJobPayload = async (req, { includeFiles = true } = {}) => {
	const body = normalizeBody(req.body);
	const jobDetails = {};

	Object.keys(body).forEach((key) => {
		if (SKIP_KEYS.has(key)) return;
		if (ARRAY_KEYS.has(key)) {
			// Allow empty arrays so stream can be cleared when UI shows Stream as empty.
			jobDetails[key] = toArray(body[key]);
			return;
		}
		if (body[key] === "" || body[key] == null) return;
		if (key === "isContact" || key === "isFixed") {
			jobDetails[key] = toBoolean(Array.isArray(body[key]) ? body[key][body[key].length - 1] : body[key]);
		} else {
			jobDetails[key] = body[key];
		}
	});

	if (body.latitude && body.longitude) {
		jobDetails.location = {
			type: "Point",
			coordinates: [Number(body.longitude), Number(body.latitude)],
		};
	}

	if (includeFiles) {
		if (req.files?.jobVideo) {
			jobDetails.jobVideo = await uploadJobFile(req.files.jobVideo, req.college?._id || req.user._id, body.title);
		}
		if (req.files?.jobVideoThumbnail) {
			jobDetails.jobVideoThumbnail = await uploadJobFile(
				req.files.jobVideoThumbnail,
				req.college?._id || req.user._id,
				body.title
			);
		}
	}

	const isPublic = body.isPublic === undefined ? true : toBoolean(body.isPublic);
	if (!isPublic) {
		jobDetails.postingType = "Private";
		const collegeAcNos = toArray(body.collegeAcNo)
			.map((no) => String(no).trim())
			.filter(Boolean);
		if (!collegeAcNos.length) {
			const error = new Error("Private jobs require at least one College Account Number.");
			error.statusCode = 400;
			throw error;
		}
		jobDetails.collegeAcNo = collegeAcNos;
	} else {
		jobDetails.postingType = "Public";
		jobDetails.collegeAcNo = [];
	}

	if (jobDetails.isContact) {
		jobDetails.nameof = body.nameof || "";
		jobDetails.phoneNumberof = body.phoneNumberof || "";
		jobDetails.whatsappNumberof = body.whatsappNumberof || "";
		jobDetails.emailof = body.emailof || "";
	} else if (body.isContact !== undefined) {
		jobDetails.isContact = false;
		jobDetails.nameof = "";
		jobDetails.phoneNumberof = "";
		jobDetails.whatsappNumberof = "";
		jobDetails.emailof = "";
	}

	if (body.questionsAnswers) {
		try {
			const parsed = typeof body.questionsAnswers === "string" ? JSON.parse(body.questionsAnswers) : body.questionsAnswers;
			jobDetails.questionsAnswers = (Array.isArray(parsed) ? parsed : [])
				.filter((item) => item?.question || item?.Question || item?.answer || item?.Answer)
				.map((item) => ({
					Question: item.question || item.Question || "",
					Answer: item.answer || item.Answer || "",
				}));
		} catch (err) {
			console.warn("Unable to parse questionsAnswers:", err.message);
		}
	}

	if (body.docsRequired !== undefined) {
		try {
			const parsed = typeof body.docsRequired === "string" ? JSON.parse(body.docsRequired || "[]") : body.docsRequired;
			jobDetails.docsRequired = (Array.isArray(parsed) ? parsed : [])
				.map((item) => ({
					Name: String(item?.Name || item?.name || "").trim(),
					mandatory: toBoolean(item?.mandatory),
					status: item?.status === undefined ? true : toBoolean(item.status),
				}))
				.filter((item) => item.Name);
		} catch (err) {
			console.warn("Unable to parse docsRequired:", err.message);
		}
	}

	if (!jobDetails.displayCompanyName) {
		jobDetails.displayCompanyName = req.college?.name || "";
	}

	// Keep only streams that belong to the selected qualification; drop mismatched leftovers.
	if (Object.prototype.hasOwnProperty.call(jobDetails, "_subQualification")) {
		const qualificationId = jobDetails._qualification;
		const streamIds = toArray(jobDetails._subQualification).filter((id) =>
			mongoose.Types.ObjectId.isValid(String(id))
		);
		if (!qualificationId || !streamIds.length) {
			jobDetails._subQualification = [];
		} else {
			const validStreams = await SubQualification.find({
				_id: { $in: streamIds },
				_qualification: qualificationId,
			})
				.select("_id")
				.lean();
			jobDetails._subQualification = validStreams.map((item) => item._id);
		}
	}

	if (!jobDetails._company) {
		const error = new Error("Please select a company.");
		error.statusCode = 400;
		throw error;
	}
	const company = await Company.findOne({
		_id: jobDetails._company,
		status: true,
		isDeleted: { $ne: true },
	}).select("_id");
	if (!company) {
		const error = new Error("Selected company was not found.");
		error.statusCode = 400;
		throw error;
	}
	jobDetails._company = company._id;

	return { jobDetails, body };
};

const allowedVideoExtensions = ["mp4", "mkv", "mov", "avi", "wmv"];
const allowedImageExtensions = ["jpg", "jpeg", "png", "gif", "bmp", "webp"];

const uploadJobFile = async (file, folder, title) => {
	const filesArray = Array.isArray(file) ? file : [file];
	const uploaded = [];

	await Promise.all(
		filesArray.map((item) => {
			const { name, mimetype, data } = item;
			const ext = name?.split(".").pop()?.toLowerCase();
			if (!allowedImageExtensions.includes(ext) && !allowedVideoExtensions.includes(ext)) {
				throw new Error(`File type not supported: ${ext}`);
			}
			const fileType = allowedImageExtensions.includes(ext) ? "image" : "video";
			const key = `Jobs/college/${folder}/${title || "job"}/${fileType}s/${uuid()}.${ext}`;
			return s3
				.upload({
					Bucket: bucketName,
					Key: key,
					Body: data,
					ContentType: mimetype,
				})
				.promise()
				.then(() => uploaded.push({ fileURL: key, fileType }));
		})
	);

	return uploaded[0]?.fileURL;
};

router.get("/form-data", async (req, res) => {
	try {
		const [industry, qualification, subQualification, state, companies] = await Promise.all([
			Industry.find({ status: true }).select("name").sort({ name: 1 }).lean(),
			Qualification.find({ status: true }).select("name").sort({ name: 1 }).lean(),
			SubQualification.find({ status: true }).select("name _qualification").sort({ name: 1 }).lean(),
			State.find({ countryId: "101", status: { $ne: false } }).select("name stateId").sort({ name: 1 }).lean(),
			Company.find({ status: true, isDeleted: { $ne: true } }).select("name").sort({ name: 1 }).lean(),
		]);

		return res.json({
			status: true,
			data: {
				industry,
				qualification,
				subQualification,
				state,
				companies,
				college: {
					_id: req.college?._id,
					name: req.college?.name || "",
				},
			},
		});
	} catch (error) {
		console.error("Error loading job form data:", error);
		return res.status(500).json({ status: false, message: error.message || "Unable to load form data" });
	}
});

router.post("/cities", async (req, res) => {
	try {
		const { stateId } = req.body;
		if (!stateId) return res.json([]);
		const state = await State.findById(stateId).lean();
		if (!state) return res.json([]);
		const cities = await City.find({ stateId: state.stateId, status: { $ne: false } })
			.select("name cityId stateId")
			.sort({ name: 1 })
			.lean();
		return res.json(cities);
	} catch (error) {
		console.error("Error fetching cities:", error);
		return res.status(500).json({ status: false, message: error.message || "Unable to load cities" });
	}
});

router.post("/add", async (req, res) => {
	try {
		const { jobDetails, body } = await parseJobPayload(req);

		if (toBoolean(body.isEdit)) {
			jobDetails._subQualification = [];
		}

		jobDetails.hr = req.user._id;
		jobDetails.dateOfPosting = new Date();
		jobDetails.postedFrom = "college";

		const jd = await Vacancy.create(jobDetails);
		return res.json({ status: true, message: "Job added", data: { _id: jd._id } });
	} catch (error) {
		console.error("Error adding college job:", error);
		const statusCode = error.statusCode || 500;
		return res.status(statusCode).json({ status: false, message: error.message || "Job description failed" });
	}
});

router.get("/details/:id", async (req, res) => {
	try {
		const { id } = req.params;
		if (!id) {
			return res.status(400).json({ status: false, success: false, message: "Job id is required" });
		}

		const job = await Vacancy.findById(id).lean();
		if (!job) {
			return res.status(404).json({ status: false, success: false, message: "Job not found" });
		}
		if (!canManageJob(req, job)) {
			return res.status(403).json({ status: false, success: false, message: "You cannot view this job" });
		}

		return res.json({ status: true, success: true, jd: job, vacancy: job });
	} catch (error) {
		console.error("Error loading college job details:", error);
		return res.status(500).json({ status: false, success: false, message: error.message || "Unable to load job" });
	}
});

router.post("/edit/:id", async (req, res) => {
	try {
		const { id } = req.params;
		if (!id) {
			return res.status(400).json({ status: false, message: "Job id is required" });
		}

		const job = await Vacancy.findById(id);
		if (!job) {
			return res.status(404).json({ status: false, message: "Job not found" });
		}
		if (!canManageJob(req, job)) {
			return res.status(403).json({ status: false, message: "You cannot update this job" });
		}

		const { jobDetails } = await parseJobPayload(req);
		jobDetails.isedited = true;
		jobDetails.postedFrom = "college";

		Object.assign(job, jobDetails);
		await job.save();

		return res.json({ status: true, success: true, message: "Job updated", data: { _id: job._id } });
	} catch (error) {
		console.error("Error updating college job:", error);
		const statusCode = error.statusCode || 500;
		return res.status(statusCode).json({ status: false, message: error.message || "Unable to update job" });
	}
});

router.get("/list", async (req, res) => {
	try {
		const college = req.college;
		const page = parseInt(req.query.page, 10) || 1;
		const perPage = 20;
		const hrIds = (college?._concernPerson || []).map((person) => person._id).filter(Boolean);
		const filter = hrIds.length ? { hr: { $in: hrIds } } : { _id: null };

		const scopeKeys = ["vertical", "project", "center"];
		for (const key of scopeKeys) {
			const value = req.query[key];
			if (!value) continue;
			if (!mongoose.Types.ObjectId.isValid(String(value))) {
				return res.status(400).json({ success: false, message: `Invalid ${key}` });
			}
			filter[key] = value;
		}
		const scoped = scopeKeys.some((key) => req.query[key]);

		let jobsQuery = Vacancy.find(filter)
			.select("title experience _qualification createdAt status validity displayCompanyName noOfPosition vertical project center")
			.populate({ path: "_qualification", select: "name" })
			.sort({ createdAt: -1 });
		if (!scoped) {
			jobsQuery = jobsQuery.skip(perPage * (page - 1)).limit(perPage);
		}

		const [count, jd, shortlistedCandCount] = await Promise.all([
			Vacancy.countDocuments(filter),
			jobsQuery.lean(),
			HiringStatus.aggregate([
				{ $match: { job: { $ne: null }, isDeleted: false } },
				{ $group: { _id: { job: "$job" }, count: { $sum: 1 } } },
			]),
		]);

		return res.json({
			success: true,
			jd,
			totalPages: scoped ? 1 : Math.ceil(count / perPage) || 1,
			page,
			shortlistedCandCount,
			canAdd: Boolean(college),
			isExist: Boolean(college),
			college: {
				_id: college?._id,
				name: college?.name || "",
				creditLeft: 0,
			},
		});
	} catch (error) {
		console.error("Error listing college jobs:", error);
		return res.status(500).json({ success: false, message: error.message || "Unable to load jobs" });
	}
});

router.get("/:id/students", async (req, res) => {
	try {
		const { id } = req.params;
		if (!mongoose.Types.ObjectId.isValid(String(id))) {
			return res.status(400).json({ success: false, message: "Invalid job id" });
		}

		const job = await Vacancy.findById(id).select("title displayCompanyName hr").lean();
		if (!job) {
			return res.status(404).json({ success: false, message: "Job not found" });
		}
		if (!canManageJob(req, job)) {
			return res.status(403).json({ success: false, message: "You cannot view students for this job" });
		}

		const applies = await AppliedJobs.find({ _job: id, isDeleted: { $ne: true } })
			.populate({ path: "_candidate", select: "name mobile email" })
			.sort({ createdAt: -1 })
			.lean();

		const students = applies
			.filter((apply) => apply._candidate)
			.map((apply) => ({
				_id: apply._id,
				candidateId: apply._candidate._id,
				name: apply._candidate.name || "",
				mobile: apply._candidate.mobile || "",
				email: apply._candidate.email || "",
				source: apply.source || "",
				approvalStatus: apply.approval?.status || "PENDING",
				appliedAt: apply.createdAt,
			}));

		return res.json({
			success: true,
			job: { _id: job._id, title: job.title || "", company: job.displayCompanyName || "" },
			students,
		});
	} catch (error) {
		console.error("Error listing job students:", error);
		return res.status(500).json({ success: false, message: error.message || "Unable to load students" });
	}
});

router.patch("/changeStatus", async (req, res) => {
	try {
		const { id, status } = req.body || {};
		if (!id) {
			return res.status(400).json({ success: false, message: "Job id is required" });
		}

		const job = await Vacancy.findById(id);
		if (!job) {
			return res.status(404).json({ success: false, message: "Job not found" });
		}

		const hrIds = (req.college?._concernPerson || []).map((person) => String(person._id));
		if (job.hr && hrIds.length && !hrIds.includes(String(job.hr))) {
			return res.status(403).json({ success: false, message: "You cannot update this job" });
		}

		job.status = status === true || status === "true";
		await job.save();
		return res.json({ success: true, message: "Status updated" });
	} catch (error) {
		console.error("Error changing college job status:", error);
		return res.status(500).json({ success: false, message: error.message || "Unable to update status" });
	}
});

module.exports = router;
