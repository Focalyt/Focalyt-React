const express = require("express");
const { google } = require('googleapis')

const multer  = require('multer')
var multipleUpload = multer().array('file');
const { authenti, authCollege, authCommon, isCandidate, isAdmin, authentiAdmin, auth1 } = require("../../helpers");
const { User, TrainerTimeTable, AppRelease, College } = require("../models");
const {
	commonFunc,
	educationlist,
	imageFunc,
	candidateFunc,
	collegeTodoFunc,
	collegeCandidateFunc,
	collegeCompanyFunc,
	smsTemplateFunc,
	qualificationFunc,
	qualificationAdminFunc,
	subQualificationAdminFunc,
	careerFunc,
	projectFunc,
	referenceFunc,
	postFunc,
	teamFunc
} = require("./functions");

const {getAllGoogleCalendarEvents, getGoogleAuthToken, getNewGoogleAccessToken, getGoogleCalendarEvents, createGoogleCalendarEvent, validateAndRefreshGoogleToken } = require("./services/googleservice");

const apiRoutes = express.Router();
const commonRoutes = express.Router();
const imageRoutes = express.Router();
const candidateRoutes = express.Router();
const collegeTodoRoutes = express.Router();
const collegeCandidateRoutes = express.Router();
const collegeCompanyRoutes = express.Router();
const careerRoutes = express.Router();
const projectRoutes = express.Router();
const qualificationRoutes = express.Router();
const qualificationAdminRoutes = express.Router();
const subQualificationAdminRoutes = express.Router();
const referenceRoutes = express.Router();
const smsTemplateRoutes = express.Router();
const educationRoutes = express.Router();

educationRoutes.get("/educationlist", educationlist.educationlist);

async function getLatestAppRelease(platform = "android") {
  let latest = await AppRelease.findOne({ platform, isActive: true })
    .sort({ versionCode: -1 })
    .lean();
  if (!latest) {
    latest = await AppRelease.findOne({ platform })
      .sort({ versionCode: -1 })
      .lean();
  }
  return latest;
}

// Latest Android APK for download links (no auth) — college login, marketing
commonRoutes.get("/app/download", async (req, res) => {
  try {
    const platform = String(req.query.platform || "android").toLowerCase();
    const latest = await getLatestAppRelease(platform);

    if (!latest) {
      return res.json({
        status: true,
        data: { available: false },
      });
    }

    return res.json({
      status: true,
      data: {
        available: true,
        versionCode: latest.versionCode,
        versionName: latest.versionName,
        downloadUrl: latest.apkUrl,
        releaseNotes: latest.releaseNotes || "",
        fileSizeBytes: latest.fileSizeBytes,
      },
    });
  } catch (err) {
    console.error("App download info error:", err);
    return res.status(500).json({
      status: false,
      message: err.message || "Failed to fetch app download",
    });
  }
});

// Direct APK download redirect (home page, marketing links)
commonRoutes.get("/app/download/apk", async (req, res) => {
  try {
    const platform = String(req.query.platform || "android").toLowerCase();
    const latest = await getLatestAppRelease(platform);
    if (!latest?.apkUrl) {
      return res.status(404).send(
        "No Android app available. Admin → App Release se APK upload karein.",
      );
    }
    return res.redirect(302, latest.apkUrl);
  } catch (err) {
    console.error("App APK redirect error:", err);
    return res.status(500).send(err.message || "Failed to download app");
  }
});

// Mobile app version check (no auth) — used by React Native app on launch
commonRoutes.get("/app/version", async (req, res) => {
  try {
    const platform = String(req.query.platform || "android").toLowerCase();
    const clientVersionCode = parseInt(req.query.versionCode, 10);

    if (!clientVersionCode || clientVersionCode < 1) {
      return res.status(400).json({
        status: false,
        message: "versionCode query param is required",
      });
    }

    const latest = await AppRelease.findOne({
      platform,
      isActive: true,
    })
      .sort({ versionCode: -1 })
      .lean();

    if (!latest || clientVersionCode >= latest.versionCode) {
      return res.json({
        status: true,
        data: {
          updateRequired: false,
          forceUpdate: false,
          currentVersionCode: clientVersionCode,
          latestVersionCode: latest?.versionCode || clientVersionCode,
        },
      });
    }

    return res.json({
      status: true,
      data: {
        updateRequired: true,
        forceUpdate: latest.forceUpdate !== false,
        currentVersionCode: clientVersionCode,
        latestVersionCode: latest.versionCode,
        versionName: latest.versionName,
        downloadUrl: latest.apkUrl,
        releaseNotes: latest.releaseNotes || "",
        fileSizeBytes: latest.fileSizeBytes,
      },
    });
  } catch (err) {
    console.error("App version check error:", err);
    return res.status(500).json({
      status: false,
      message: err.message || "Failed to check app version",
    });
  }
});

commonRoutes.post("/sendOtptoAddLead", commonFunc.sendOtptoAddLead);
commonRoutes.post("/otpCollegeLogin", commonFunc.loginAsCollege);
commonRoutes.post("/otpTrainerLogin", commonFunc.loginAsTrainer);
commonRoutes.post("/otpClubLogin", commonFunc.loginAsClub);
commonRoutes.post("/clubLogin", commonFunc.clubLogin);
commonRoutes.post("/clubRegister", commonFunc.clubRegister);
commonRoutes.post("/sendCandidateOtp", commonFunc.sendCandidateOtp);
commonRoutes.post("/checkCandidateMobile", commonFunc.checkCandidateMobile);
commonRoutes.post("/publicApply", commonFunc.publicApply);
commonRoutes.get("/onboarded-colleges", async (req, res) => {
  try {
    const colleges = await College.find({
      status: true,
      isDeleted: { $ne: true },
    }).select("_id name").sort({ name: 1 }).lean();
    return res.json({ status: true, data: colleges });
  } catch (error) {
    return res.status(500).json({ status: false, message: "Internal server error" });
  }
});
commonRoutes.get("/sectorList", commonFunc.sectorList);
commonRoutes.get("/centerList", commonFunc.centerList);
commonRoutes.get("/boards", commonFunc.educationBoardList);
commonRoutes.get("/educationslist", commonFunc.education);
commonRoutes.get("/jobApplyRules/:id", commonFunc.jobApplyRules);
commonRoutes.post("/jobFieldCheck/:id", commonFunc.jobFieldCheck);
commonRoutes.get("/courselist/:qualificationId", commonFunc.educationCoursesList);
commonRoutes.get("/specializations/:courseId", commonFunc.courseSpecializationsList);

commonRoutes.post("/postfiles", postFunc.uploadPostFiles);
commonRoutes.post("/editpost", postFunc.editPost);
commonRoutes.post("/uploadPostVideoFile", postFunc.uploadPostVideoFile);
commonRoutes.post("/sendCompanyOtp",commonFunc.sendCompanyOtp);
commonRoutes.post("/sendOtp",commonFunc.sendOtp);
commonRoutes.post("/sendOtptoRegisterCandidate", commonFunc.sendOtptoRegisterCandidate);
commonRoutes.post("/sendOtptoRegisterCompany", commonFunc.sendOtptoRegisterCompany);
commonRoutes.post("/sendOtptoRegister", commonFunc.sendOtptoRegister);
commonRoutes.post("/verifyOtp", commonFunc.verifyOtp);
commonRoutes.post("/verifyInstituteOtp", commonFunc.verifyInstituteOtp);
commonRoutes.post("/verifyPass", commonFunc.verifyPass);
commonRoutes.get("/resendOTP",commonFunc.resendOTP);
commonRoutes.post("/resendOTP",commonFunc.resendOTP);
commonRoutes.get("/currentUserWebapp", commonFunc.getProfileDetail);
commonRoutes.get("/logout", commonFunc.logout);
commonRoutes.get("/streams", authenti, commonFunc.streams);
commonRoutes.post("/loginCommon", commonFunc.loginCommon);
commonRoutes.post("/loginAs", isAdmin, commonFunc.loginAs)
commonRoutes.post("/loginAsCandidate", isAdmin, commonFunc.loginAsCandidate)
commonRoutes.post("/otpCandidateLogin",commonFunc.otpCandidateLogin);
commonRoutes.post("/otpCompanyLogin",commonFunc.otpCompanyLogin);
commonRoutes.post("/otpLogin",commonFunc.otpLogin);
commonRoutes.get("/subStreams/:id", authenti, commonFunc.subStreams);
commonRoutes.get("/skills", authenti, commonFunc.getAllSkills);
commonRoutes.get("/university", authenti, commonFunc.university);
commonRoutes.get("/country", commonFunc.country);
commonRoutes.get("/state", commonFunc.state);
commonRoutes.get("/city", commonFunc.city);
commonRoutes.post("/getUploadUrl", [authenti, isCandidate], imageFunc.getUploadUrl);
commonRoutes.post("/uploadSingleFile", [authenti], imageFunc.uploadSingleImage);
commonRoutes.post("/uploadSingleFile/:filename", [authenti], imageFunc.uploadSingleImage);
commonRoutes.post("/uploadAdminFile", [auth1], imageFunc.uploadSingleImage);
commonRoutes.post("/uploadMultipleFiles", [authenti], imageFunc.uploadMultipleFiles);
commonRoutes.post("/uploadMultiFiles", [auth1], imageFunc.uploadAdminMultipleFiles);
commonRoutes.post("/uploadVideo", [authenti], imageFunc.uploadVideoFile);
commonRoutes.post("/uploadJD", [authenti], imageFunc.uploadJd);
commonRoutes.post("/deleteSingleFile", [authenti], imageFunc.deleteSingleFile);
commonRoutes.post("/deletefile", [auth1], imageFunc.deleteSingleFile);
commonRoutes.get(
	"/getDashboardWidgets",
	authCommon,
	commonFunc.getDashboardData
);

// Google OAuth Token Route
commonRoutes.post("/getgoogleauth", async (req, res) => {
  try {
    const { code, redirectUri, user } = req.body;
    
    if (!code) {
      return res.status(400).json({ 
        error: 'Authorization code is required' 
      });
    }

    const userData = await getGoogleAuthToken(req.body);

	if (userData.error) {
		return res.status(400).json({ 
			error: userData.error 
		});
	}
	

	

    res.json({ 
      success: true, 
      data: userData 
    });
    
  } catch (error) {
    console.error('Google OAuth Error:', error);
    res.status(500).json({ 
      error: 'Failed to exchange authorization code',
      message: error.message 
    });
  }
});


commonRoutes.post("/gettrainergoogleauth", async (req, res) => {
  try {
    const { code, redirectUri, user } = req.body;

    if (!code) {
      return res.status(400).json({
        error: 'Authorization code is required'
      });
    }

    const payload = {
      ...req.body,
      redirectUri,
      user: (user && user._id) ? user : req.user
    };

    const userData = await getGoogleAuthToken(payload);

	if (userData.error) {
		return res.status(400).json({
			error: userData.error
		});
	}

    res.json({
      success: true,
      data: userData
    });

  } catch (error) {
    console.error('Google OAuth Error:', error);
    res.status(500).json({
      error: 'Failed to exchange authorization code',
      message: error.message
    });
  }
});

commonRoutes.get("/live-class/:id", async (req, res) => {
  try {
    const liveClass = await TrainerTimeTable.findOne({
      _id: req.params.id,
      isDeleted: { $ne: true }
    }).select(
      "title subject date startTime endTime trainerId courseId courseName batchId batchName roomName liveClassPlatform googleMeetLink joinPath status"
    ).populate("trainerId", "name");

    if (!liveClass) {
      return res.status(404).json({
        status: false,
        message: "Live class not found"
      });
    }

    return res.status(200).json({
      status: true,
      data: {
        ...liveClass.toObject(),
        trainerName: liveClass?.trainerId?.name || "",
        joinPath: liveClass.joinPath || `/live-class/${liveClass._id}`
      }
    });
  } catch (error) {
    console.error("Error fetching live class details:", error);
    return res.status(500).json({
      status: false,
      message: "Error fetching live class details",
      error: error.message
    });
  }
});

commonRoutes.post("/getgooglecalendarevents", async (req, res) => {
	try {
		const { user,accessToken, startDate, endDate } = req.body;

		if (!accessToken) {
			return res.status(400).json({ 
				success: false,
				error: 'Access token is required' 
			});
		}

		// Set default date range if not provided
		const timeMin = startDate ? new Date(startDate) : new Date();
		const timeMax = endDate ? new Date(endDate) : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // 30 days from now

		const events = await getAllGoogleCalendarEvents({
			user,
			startDate: timeMin.toISOString(),
			endDate: timeMax.toISOString(),
		});

		if (events.error) {
			return res.status(400).json({ 
				success: false,
				error: events.error 
			});
		}

		res.json({ 
			success: true, 
			data: events 
		});
	} catch (error) {
		console.error('Google Calendar Events Error:', error);
		res.status(500).json({ 
			success: false,
			error: 'Failed to get Google calendar events',
			message: error.message 
		});
	}
});

commonRoutes.post("/creategooglecalendarevent", async (req, res) => {
	try {
		const { user, event } = req.body;

		// Check if access token and event exist
		if (!user || !event) {
			return res.status(400).json({ 
				success: false,
				error: 'Access token and event are required' 
			});
		}

				// Create data object for Google service
				const calendarData = {
					user: user,
					event: event
				};

		const newEvent = await createGoogleCalendarEvent(calendarData);

		if (newEvent.error) {
			return res.status(400).json({ 
				success: false,
				error: newEvent.error 
			});
		}

		res.json({ 
			success: true, 
			data: newEvent 
		});
	} catch (error) {
		console.error('Google Calendar Event Error:', error);
		res.status(500).json({ 
			success: false,
			error: 'Failed to create Google calendar event',
			message: error.message 
		});
	}
});

// Get B2B followup events from Google Calendar
commonRoutes.post("/getb2bcalendarevents", async (req, res) => {
	try {
		const {user, accessToken, startDate, endDate } = req.body;

		if (!accessToken) {
			return res.status(400).json({ 
				success: false,
				error: 'Access token is required' 
			});
		}

		// Set default date range if not provided
		const timeMin = startDate ? new Date(startDate) : new Date();
		const timeMax = endDate ? new Date(endDate) : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // 30 days from now

		const b2bEvents = await getAllGoogleCalendarEvents(req.body);
		
		if (b2bEvents.error) {
			return res.status(400).json({ 
				success: false,
				error: b2bEvents.error 
			});
		}

		// Filter events that are B2B related
		const filteredB2BEvents = b2bEvents.events?.filter(event => {
			const summary = event.summary?.toLowerCase() || '';
			const description = event.description?.toLowerCase() || '';
			return summary.includes('b2b') || 
				   summary.includes('follow-up') || 
				   summary.includes('followup') ||
				   description.includes('b2b') ||
				   description.includes('follow-up') ||
				   description.includes('followup');
		}) || [];

		res.json({ 
			success: true, 
			data: {
				events: filteredB2BEvents,
				totalEvents: filteredB2BEvents.length,
				dateRange: {
					start: timeMin,
					end: timeMax
				}
			}
		});
	} catch (error) {
		console.error('B2B Calendar Events Error:', error);
		res.status(500).json({ 
			success: false,
			error: 'Failed to get B2B calendar events',
			message: error.message 
		});
	}
});

// Update calendar event (complete/reschedule)
commonRoutes.post("/updatecalendarevent", async (req, res) => {
	try {
		const { user, eventId, action, newStartTime, newEndTime, notes } = req.body;

		if (!user || !eventId || !action) {
			return res.status(400).json({ 
				success: false,
				error: 'Missing required parameters (user, eventId, action)' 
			});
		}

		// Validate that user has Google auth token
		if (!user.googleAuthToken) {
			return res.status(400).json({ 
				success: false,
				error: 'User does not have Google authentication token' 
			});
		}

		// Validate environment variables
		if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
			console.error('Missing Google OAuth environment variables');
			return res.status(500).json({ 
				success: false,
				error: 'Google OAuth configuration missing' 
			});
		}

		// Use the validateAndRefreshGoogleToken function to handle token refresh
		let tokenData;
		try {
			tokenData = await validateAndRefreshGoogleToken(user);
		} catch (error) {
			console.error('Token validation/refresh error:', error);
			return res.status(401).json({ 
				success: false,
				error: 'Failed to validate or refresh Google token: ' + error.message 
			});
		}

		// Create OAuth2 client
		const oauth2Client = new google.auth.OAuth2(
			process.env.GOOGLE_CLIENT_ID,
			process.env.GOOGLE_CLIENT_SECRET,
			process.env.GOOGLE_REDIRECT_URI
		);

		// Set credentials with refreshed token data
		const credentials = {
			access_token: tokenData.accessToken,
			refresh_token: tokenData.refreshToken,
		};

		// Add expiry_date if we have a valid timestamp
		if (tokenData.expiresAt && tokenData.expiresAt > 0) {
			credentials.expiry_date = tokenData.expiresAt;
		}

		oauth2Client.setCredentials(credentials);

		const calendar = google.calendar({ 
			version: 'v3', 
			auth: oauth2Client
		});

		if (action === 'complete') {
			// Mark event as completed by updating description
			const event = await calendar.events.get({
				calendarId: 'primary',
				eventId: eventId
			});

			const updatedDescription = event.data.description 
				? `${event.data.description}\n\n✅ COMPLETED: ${notes || 'Marked as completed'}`
				: `✅ COMPLETED: ${notes || 'Marked as completed'}`;

			await calendar.events.update({
				calendarId: 'primary',
				eventId: eventId,
				resource: {
					...event.data,
					description: updatedDescription,
					colorId: '9' // Green color for completed events
				}
			});

			res.json({ 
				success: true, 
				message: 'Event marked as completed successfully' 
			});

		} else if (action === 'reschedule') {
			// Reschedule event
			if (!newStartTime || !newEndTime) {
				return res.status(400).json({ 
					success: false,
					error: 'New start and end times are required for rescheduling' 
				});
			}

			const event = await calendar.events.get({
				calendarId: 'primary',
				eventId: eventId
			});

			const updatedDescription = event.data.description 
				? `${event.data.description}\n\n🔄 RESCHEDULED: ${notes || 'Event rescheduled'}`
				: `🔄 RESCHEDULED: ${notes || 'Event rescheduled'}`;

			await calendar.events.update({
				calendarId: 'primary',
				eventId: eventId,
				resource: {
					...event.data,
					start: {
						dateTime: newStartTime,
						timeZone: 'Asia/Kolkata'
					},
					end: {
						dateTime: newEndTime,
						timeZone: 'Asia/Kolkata'
					},
					description: updatedDescription
				}
			});

			res.json({ 
				success: true, 
				message: 'Event rescheduled successfully' 
			});

		} else {
			res.status(400).json({ 
				success: false,
				error: 'Invalid action. Use "complete" or "reschedule"' 
			});
		}

	} catch (error) {
		console.error('Update Calendar Event Error:', error);
		res.status(500).json({ 
			success: false,
			error: 'Failed to update calendar event',
			message: error.message 
		});
	}
});

imageRoutes.post("/uploadFile", authenti, imageFunc.uploadImageAndroid);

candidateRoutes.get("/profileDetail", authenti, candidateFunc.getProfileDetail);
candidateRoutes.post("/register", authenti, candidateFunc.register);
candidateRoutes.post("/changeMobile", authenti, candidateFunc.changeMobile);
candidateRoutes.post("/changeImage", authenti, candidateFunc.changeImage);
candidateRoutes.post(
	"/completeProfile",
	authenti,
	candidateFunc.completeProfile
);
candidateRoutes.get("/profile", authenti, candidateFunc.profileDetail);
candidateRoutes.get(
	"/getCareerObjective",
	authenti,
	candidateFunc.getCareerObjective
);
candidateRoutes.post(
	"/updateCareerObjective",
	authenti,
	candidateFunc.updateCareerObjective
);
candidateRoutes.get("/getSkill", authenti, candidateFunc.getSkill);
candidateRoutes.post("/updateSkill", authenti, candidateFunc.updateSkill);
candidateRoutes.get("/getInterest", authenti, candidateFunc.getInterest);
candidateRoutes.post("/updateInterest", authenti, candidateFunc.updateInterest);

collegeTodoRoutes.get("/", authCollege, collegeTodoFunc.getList);
collegeTodoRoutes.get("/:id", authCollege, collegeTodoFunc.todoData);
collegeTodoRoutes.post("/", authCollege, collegeTodoFunc.addTodo);
collegeTodoRoutes.put("/", authCollege, collegeTodoFunc.updateTodo);

smsTemplateRoutes.get("/", authCollege, smsTemplateFunc.getList);
smsTemplateRoutes.get("/:id", authCollege, smsTemplateFunc.smsData);
smsTemplateRoutes.post("/", authCollege, smsTemplateFunc.addSms);
smsTemplateRoutes.put("/", authCollege, smsTemplateFunc.updateSms);
smsTemplateRoutes.patch("/", authCollege, smsTemplateFunc.updateStatus);

qualificationAdminRoutes.get("/", authCommon, qualificationAdminFunc.getList);
qualificationAdminRoutes.get(
	"/:id",
	authCommon,
	qualificationAdminFunc.qualificationData
);
qualificationAdminRoutes.post(
	"/",
	authCommon,
	qualificationAdminFunc.addQualification
);
qualificationAdminRoutes.put(
	"/",
	authCommon,
	qualificationAdminFunc.updateQualification
);
qualificationAdminRoutes.patch(
	"/",
	authCommon,
	qualificationAdminFunc.updateStatus
);

subQualificationAdminRoutes.get(
	"/",
	authCommon,
	subQualificationAdminFunc.getList
);
subQualificationAdminRoutes.get(
	"/:id",
	authCommon,
	subQualificationAdminFunc.subQualificationData
);
subQualificationAdminRoutes.post(
	"/",
	authCommon,
	subQualificationAdminFunc.addSubQualification
);
subQualificationAdminRoutes.put(
	"/",
	authCommon,
	subQualificationAdminFunc.updateSubQualification
);
subQualificationAdminRoutes.patch(
	"/",
	authCommon,
	subQualificationAdminFunc.updateStatus
);

collegeCandidateRoutes.post(
	"/add",
	authCollege,
	collegeCandidateFunc.addCandidate
);
collegeCandidateRoutes.get(
	"/",
	authCollege,
	collegeCandidateFunc.getActiveCandidate
);
collegeCandidateRoutes.patch(
	"/",
	authCollege,
	collegeCandidateFunc.candidateStatus
);
collegeCandidateRoutes.get(
	"/:id",
	authCollege,
	collegeCandidateFunc.candidateData
);
collegeCandidateRoutes.get(
	"/InactiveCandidate",
	authCollege,
	collegeCandidateFunc.getInactiveCandidate
);
collegeCandidateRoutes.put(
	"/",
	authCollege,
	collegeCandidateFunc.candidateUpdate
);

collegeCompanyRoutes.get("/", authCollege, collegeCompanyFunc.allCompanies);

qualificationRoutes.get("/", authenti, qualificationFunc.getQualification);
qualificationRoutes.post("/add", authenti, qualificationFunc.addQualification);
qualificationRoutes.get(
	"/:id",
	authenti,
	qualificationFunc.qualificationDetail
);
qualificationRoutes.post(
	"/update",
	authenti,
	qualificationFunc.qualificationUpdate
);
qualificationRoutes.delete(
	"/delete/:id",
	authenti,
	qualificationFunc.qualificationDelete
);

careerRoutes.get("/", authenti, careerFunc.getCareers);
careerRoutes.post("/add", authenti, careerFunc.addCareer);
careerRoutes.get("/:id", authenti, careerFunc.careerDetail);
careerRoutes.post("/update", authenti, careerFunc.careerUpdate);
careerRoutes.delete("/delete/:id", authenti, careerFunc.careerDelete);
careerRoutes.get("/all/careerObjectives", authenti, careerFunc.getAllCareer);

projectRoutes.get("/", authenti, projectFunc.getProjects);
projectRoutes.post("/add", authenti, projectFunc.addProject);
projectRoutes.get("/:id", authenti, projectFunc.projectDetail);
projectRoutes.post("/update", authenti, projectFunc.projectUpdate);
projectRoutes.delete("/delete/:id", authenti, projectFunc.projectDelete);

referenceRoutes.get("/", authenti, referenceFunc.getReferences);
referenceRoutes.post("/add", authenti, referenceFunc.addReference);
referenceRoutes.get("/:id", authenti, referenceFunc.referenceDetail);
referenceRoutes.post("/update", authenti, referenceFunc.referenceUpdate);
referenceRoutes.delete("/delete/:id", authenti, referenceFunc.referenceDelete);

apiRoutes.use("/", commonRoutes);
apiRoutes.use("/image", imageRoutes);
apiRoutes.use("/candidate", candidateRoutes);
apiRoutes.use("/career", careerRoutes);
apiRoutes.use("/project", projectRoutes);
apiRoutes.use("/reference", referenceRoutes);
apiRoutes.use("/collegeTodo", collegeTodoRoutes);
apiRoutes.use("/collegeCandidate", collegeCandidateRoutes);
apiRoutes.use("/collegeCompanies", collegeCompanyRoutes);
apiRoutes.use("/qualification", qualificationRoutes);
apiRoutes.use("/qualificationAdmin", qualificationAdminRoutes);
apiRoutes.use("/subQualificationAdmin", subQualificationAdminRoutes);
apiRoutes.use("/smsTemplates", smsTemplateRoutes);

module.exports = apiRoutes;
