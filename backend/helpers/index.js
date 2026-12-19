const express = require("express");
const axios = require("axios");
const jwt = require('jsonwebtoken');
const crypto = require('crypto');

const ObjectId = require("mongodb").ObjectID;
const { verify } = require('jsonwebtoken')
const {
  City,
  State,
  SubIndustry,
  SubQualification,
  QualificationCourse,
  Candidate,
  UserActivityLog,
  User,
  College,
  Company,
  University,
  Qualification,
  Industry,
  Skill
} = require("../controllers/models");

const { msgApikey, authKey, msg91SmsUrl, jwtSecret, chat_service_api } = require("../config");
const qualification = require("../controllers/models/qualification");
const { default: mongoose } = require("mongoose");

const msg91Options = {
  method: "POST",
  hostname: "api.msg91.com",
  port: null,
  path: "/api/v2/sendsms",
  headers: {
    authkey: msgApikey,
    "content-type": "application/json",
  },
};

const router = express.Router({ mergeParams: true });

router.route("/getcity").post(async (req, res) => {
  try {
    const { stateId } = req.body
    const state = await State.findById(stateId)
    const cities = await City.find({ stateId: state.stateId });
    res.send(cities);
  } catch (err) {
    req.flash("error", "Something went wrong!");
  }
});

router.route("/getstate").post(async (req, res) => {
  try {
    const states = await State.find(req.body);
    res.send(states);
  } catch (err) {
    req.flash("error", "Something went wrong!");
  }
});

router.route("/getsubInd").post(async (req, res) => {
  try {
    const inds = await SubIndustry.find(req.body).select("name");
    res.send(inds);
  } catch (err) {
    req.flash("error", "Something went wrong!");
  }
});

router.route("/getsubQual").post(async (req, res) => {
  try {
    const inds = await SubQualification.find(req.body);
    res.send(inds);
  } catch (err) {
    req.flash("error", "Something went wrong!");
  }
});

router.route("/qualificationCourses").post(async (req, res) => {
  try {
    const courses = await QualificationCourse.find({
      _qualification: req.body._qualification,
    })
      .select("name")
      .sort({ name: 1 })
      .lean();
    res.send(courses);
  } catch (err) {
    console.error("Error fetching qualification courses:", err);
    res.status(500).send([]);
  }
});

module.exports = router;

module.exports.isAdmin = async (req, res, next) => {
  try {
    const error = req.ykError("You are not authorized",);

    const { user } = req.session;
    if (!user) {
      throw error;
    } else if (user.role != 0 && user.role != 10) {
      throw error;
    }
    return next();
  } catch (err) {
    const userAgent = req.get('User-Agent');
    const ipAddress = req.header('x-forwarded-for') || req.socket.remoteAddress;
    console.log("--- ERROR Admin ", ipAddress, userAgent, err);
    req.flash("error", err.message);
    return res.redirect("/admin/login");
  }
};

module.exports.isCollege = async (req, res, next) => {
  try {
    const error = req.ykError("You are not authorized");
    let user = null;
    // ✅ Else check for token in headers (for React SPA project)
    const token = req.header('x-auth');
    if (!token) throw error;
    const decoded = jwt.verify(token, process.env.MIPIE_JWT_SECRET);

    user = await User.findById(decoded.id);
    if (!user || user.role !== 2) throw error;

    const college = await College.findOne({ '_concernPerson._id': user._id })
    req.user = user
    req.college = college
    user.college = college

    return next();
  } catch (err) {
    const userAgent = req.get('User-Agent');
    const ipAddress = req.header('x-forwarded-for') || req.socket.remoteAddress;
    console.log("--- ERROR College", ipAddress, userAgent, err);
    if (req.header('x-auth')) {
      return res.status(401).json({ status: false, message: err.message || 'You are not authorized' });
    }
    req.flash("error", err.message);
    return res.redirect("/college/login");
  }
};

// WHATSAPP_PARTNER_API_KEYS format: "<apiKey>:<collegeId>,<apiKey2>:<collegeId2>"
const findPartnerCollegeId = (apiKey) => {
  const entries = String(process.env.WHATSAPP_PARTNER_API_KEYS || '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

  const given = Buffer.from(String(apiKey));
  for (const entry of entries) {
    const sep = entry.lastIndexOf(':');
    if (sep <= 0) continue;
    const key = Buffer.from(entry.slice(0, sep));
    const collegeId = entry.slice(sep + 1);
    if (key.length === given.length && crypto.timingSafeEqual(key, given)) {
      return collegeId;
    }
  }
  return null;
};

module.exports.isCollegeOrPartner = async (req, res, next) => {
  const apiKey = req.header('x-api-key');
  if (!apiKey) return module.exports.isCollege(req, res, next);

  try {
    const collegeId = findPartnerCollegeId(apiKey);
    if (!collegeId || !mongoose.Types.ObjectId.isValid(collegeId)) {
      return res.status(401).json({ success: false, message: 'Invalid API key' });
    }

    const college = await College.findById(collegeId);
    if (!college) {
      return res.status(401).json({ success: false, message: 'Invalid API key' });
    }

    req.college = college;
    req.collegeId = college._id;
    req.authType = 'partner';
    req.body = { ...(req.body || {}), collegeId: String(college._id) };

    return next();
  } catch (err) {
    console.log("--- ERROR Partner API key", req.header('x-forwarded-for') || req.socket.remoteAddress, err);
    return res.status(500).json({ success: false, message: 'Failed to authenticate API key' });
  }
};

const checkPermission = (permission) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required'
      });
    }

    if (!hasPermission(req.user, permission)) {
      return res.status(403).json({
        success: false,
        message: 'Insufficient permissions'
      });
    }

    next();
  };
};

/** Find company for a user (primary concern person OR team member in companyUsers). */
module.exports.findCompanyByUserId = async (userId, select) => {
  if (!userId) return null;
  const query = Company.findOne({
    $or: [
      { _concernPerson: userId },
      { 'companyUsers._id': userId }
    ]
  });
  if (select) query.select(select);
  return query;
};

module.exports.companyUserMatch = (userId) => ({
  $or: [
    { _concernPerson: userId },
    { 'companyUsers._id': userId }
  ]
});

module.exports.hasCompanyPermission = (user, permission) => {
  const permissionType = user?.permissions?.permission_type;
  if (permissionType === 'Admin' || !permissionType) return true;

  if (permissionType === 'View Only') {
    const viewPermissions = [
      'can_view_jobs',
      'can_view_candidates',
      'can_search_candidates',
      'can_view_interested_candidates',
      'can_view_nearby_candidates',
      'can_view_ongoing_hiring',
      'can_view_notifications',
      'can_view_users',
      'can_view_coins'
    ];
    return viewPermissions.includes(permission);
  }

  if (permissionType === 'Custom' && user.permissions?.custom_permissions) {
    return user.permissions.custom_permissions[permission] === true;
  }

  return false;
};

module.exports.checkCompanyPermission = (permission) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required'
      });
    }
    if (!module.exports.hasCompanyPermission(req.user, permission)) {
      return res.status(403).json({
        success: false,
        message: 'Insufficient permissions'
      });
    }
    return next();
  };
};

module.exports.isCompany = async (req, res, next) => {
  try {
    const error = req.ykError("You are not authorized");
    const token = req.header('x-auth') || req.session?.user?.token;
    console.log("token", token);
    if (!token) throw error;
    const decoded = jwt.verify(token, process.env.MIPIE_JWT_SECRET);
    const user = await User.findById(decoded.id);
    if (!user || user.role !== 1) throw error;
    const company = await module.exports.findCompanyByUserId(user._id);
    if (!company) throw error;
    req.companyUser = user._id;
    req.user = user;
    req.company = company;
    user.company = company;
    // Keep EJS leftpane permission gating in sync with DB
    if (req.session?.user) {
      req.session.user.permissions = user.permissions || { permission_type: 'Admin' };
      req.session.user.companyId = company._id;
    }
    return next();
  } catch (err) {
    const userAgent = req.get('User-Agent');
    const ipAddress = req.header('x-forwarded-for') || req.socket.remoteAddress;
    console.log("--- ERROR Company", ipAddress, userAgent, err);
    if (req.header('x-auth')) {
      return res.status(401).json({ status: false, message: err.message || 'You are not authorized' });
    }
    req.flash("error", err.message);
    return res.redirect(`${process.env.MIPIE_BACKEND_URL}/company/login`);
  }
};

module.exports.isCandidate = async (req, res, next) => {
  try {
    const error = req.ykError("You are not authorized");
    let user = null;

    // ✅ Else check for token in headers (for React SPA project)
    const token = req.header('x-auth');
    if (!token) throw error;
    const decoded = jwt.verify(token, process.env.MIPIE_JWT_SECRET);
    user = await User.findById(decoded.id);

    req.user = user;

    if (!user || user.role !== 3) throw error;
    return next();
  } catch (err) {
    const userAgent = req.get('User-Agent');
    const ipAddress = req.header('x-forwarded-for') || req.socket.remoteAddress;
    console.log("--- ERROR Candidate ", ipAddress, userAgent, err);
    // For SPA/XHR/API calls return JSON instead of redirecting to HTML login page.
    const accept = (req.get('accept') || '').toLowerCase();
    const wantsJson =
      req.xhr ||
      accept.includes('application/json') ||
      (req.originalUrl || '').startsWith('/candidate/');

    if (wantsJson) {
      return res.status(401).json({
        success: false,
        message: err?.message || "You are not authorized",
      });
    }

    req.flash("error", err.message);
    // ✅ Preserve refCode in redirect URL if present
    const refCode = req.query.refCode || req.body.refCode;
    const redirectUrl = refCode ? `/candidate/login?refCode=${refCode}` : "/candidate/login";
    return res.redirect(redirectUrl);
  }
};

module.exports.isTrainer = async (req, res, next) => {
  try {
    const error = req.ykError("You are not authorized");
    let user = null;
    // ✅ Else check for token in headers (for React SPA project)
    const token = req.header('x-auth');
    if (!token) throw error;
    const decoded = jwt.verify(token, process.env.MIPIE_JWT_SECRET);

    user = await User.findById(decoded.id);
    if (!user || user.role !== 4) throw error;
    const college = await College.findOne({ trainers: user._id })
    req.user = user
    req.college = college
    user.college = college
console.log('user' , user)

console.log('college' , college)
    return next();
  } catch (err) {
    const userAgent = req.get('User-Agent');
    const ipAddress = req.header('x-forwarded-for') || req.socket.remoteAddress;
    console.log("--- ERROR Trainer", ipAddress, userAgent, err);
    req.flash("error", err.message);
    return res.redirect("/institute/login");
  }
};

module.exports.isClub = async (req, res, next) => {
  try {
    const error = req.ykError("You are not authorized");
    let user = null;
    // ✅ Else check for token in headers (for React SPA project)
    const token = req.header('x-auth');
    if (!token) throw error;
    const decoded = jwt.verify(token, process.env.MIPIE_JWT_SECRET);

    user = await User.findById(decoded.id);
    if (!user || user.role !== 5) throw error;
    const college = await College.findOne({ '_concernPerson._id': user._id })
    req.user = user
    req.college = college
    user.college = college
    console.log('user', user)
    console.log('college', college)
    return next();
  } catch (err) {
    const userAgent = req.get('User-Agent');
    const ipAddress = req.header('x-forwarded-for') || req.socket.remoteAddress;
    console.log("--- ERROR Club", ipAddress, userAgent, err);
    req.flash("error", err.message);
    return res.redirect("/club/login");
  }
};

module.exports.isClubAdmin = async (req, res, next) => {
  try {
    const error = req.ykError("You are not authorized");
    let user = req.session?.user || null;

    if (!user) {
      const token = req.header('x-auth');
      if (token) {
        const decoded = jwt.verify(token, process.env.MIPIE_JWT_SECRET);
        user = await User.findById(decoded.id);
      }
    }

    if (!user || user.role != 5) {
      throw error;
    }
    req.user = user;
    return next();
  } catch (err) {
    const userAgent = req.get('User-Agent');
    const ipAddress = req.header('x-forwarded-for') || req.socket.remoteAddress;
    console.log("--- ERROR ClubAdmin ", ipAddress, userAgent, err);
    req.flash("error", err.message);
    return res.redirect("/club-admin/login");
  }
};

module.exports.logUserActivity = (action) => {
  return async (req, res, next) => {
    try {
      let user = null;

      // ✅ Else check for token in headers (for React SPA project)
      const token = req.header('x-auth');
      if (!token) throw error;
      const decoded = jwt.verify(token, process.env.MIPIE_JWT_SECRET);
      user = await User.findById(decoded.id);
      user = req.user; // `req.user` middleware में पहले से populated होना चाहिए
      if (!user || !user._id) return next(); // अगर user login नहीं है, तो आगे बढ़ जाएं

      const ip = req.header('x-forwarded-for') || req.socket.remoteAddress;
      const userAgent = req.get('User-Agent');
      const page = req.originalUrl;

      await UserActivityLog.create({
        user: user._id,
        action: action || 'visit',  // 👈 yahi pe default use ho raha hai,
        meta: {
          ip,
          userAgent,
          page
        }
      });
    } catch (err) {
      console.error("Failed to log user activity:", err.message);
    }
    next();
  };
}



// module.exports.sendSms = async (data) => {
//   try {
//     const { authkey } = msg91Options.headers;
//     const headers = { authkey, "Content-Type": "application/json" };
//     const url = "http://api.msg91.com/api/v2/sendsms";
//     await axios.post(url, data, { headers });
//   } catch (err) {
//     throw err;
//   }
// };

module.exports.authenti = async (req, res, next) => {
  try {
    const token = req.header("x-auth");
    if (!token) throw req.ykError("Missing Token");
    const user = await User.findOne({ authTokens: token });
    if (!user) throw req.ykError("User not found in authenti");
    req.user = user;
    req.token = token;
    return next();  
  } catch (err) {
    return req.errFunc(err);
  }
};
module.exports.authentiAdmin = async (req, res, next) => {
  try {
    const token = req.user.token
    if (!token) throw req.ykError("Missing Token");
    const { _id } = verify(token, jwtSecret)
    const user = await User.findOne({ _id });
    if (!user) throw req.ykError("User not found in authenti");
    if (user.role == 0) {
      req.user = user;
      req.token = token;
      return next();
    }
  } catch (err) {
    return req.errFunc(err);
  }
};
module.exports.toHexString = (str) => {
  let hex = '';
  for (let i = 0; i < str.length; i++) {
    hex += str.charCodeAt(i).toString(16);
  }
  return hex;
}

module.exports.authCollege = async (req, res, next) => {
  try {
    const token = req.header("x-auth");
    const college = await User.findOne({ authTokens: token }).select(
      "_id name mobile"
    );
    if (!college) throw req.ykError("User not found");
    const coll = await College.findOne({
      _concernPerson: college._id,
    }).select("_id");
    if (!coll) throw req.ykError("College User not found");
    req.user = {
      _id: college._id,
      name: college.name,
      mobile: college.mobile,
      _college: coll._id,
    };
    req.token = token;
    return next();
  } catch (err) {
    return req.errFunc(err);
  }
};
module.exports.authTrainer = async(req , res , next)=>{
  
}
module.exports.auth1 = async (req, res, next) => {
  try {
    const user = await User.findOne({
      _id: req.session.user._id,
      status: false,
    });
    if (user) {
      rePath = res.redirect("/admin/login");
      return rePath;
    }
    return next();
  } catch (err) {
    console.log('==================> auth1 not', err)
    //  return req.errFunc(err);
  }
};
// module.exports.auth1 = async (req, res, next) => {
//     try {
//         console.log(req.session.user._id);
//         const user = await User.findOne({
//             _id: req.session.user._id,
//         });
//         if (user.status == false) {
//             rePath = res.redirect(/admin/login);
//             return rePath;
//         }
//         if (user.isDeleted == true) {
//             rePath = res.redirect(/admin/login);
//             return rePath;
//         }
//         console.log(user, "user");
//         if (user) {
//             console.log(user, "user");
//             rePath = res.redirect(/admin/login);
//             return rePath;
//         }
//         return next();
//     } catch (err) {
//         //  return req.errFunc(err);
//     }
// };
module.exports.authCommon = async (req, res, next) => {
  try {
    const token = req.header("x-auth");
    const college = await User.findOne({ authTokens: token }).select(
      "_id name mobile role"
    );
    if (!college) throw req.ykError("User not found!");
    if (college && college.role === 0) {
      req.user = {
        _id: college._id,
        name: college.name,
        mobile: college.mobile,
        role: "admin",
      };
    } else if (college && college.role === 1) {
      throw req.ykError("Work on progress!");
    } else if (college && college.role === 2) {
      const coll = await College.findOne({
        _concernPerson: college._id,
      }).select("_id");
      if (!coll) throw req.ykError("User not found!");
      req.user = {
        _id: college._id,
        name: college.name,
        mobile: college.mobile,
        _college: coll._id,
        role: "college",
      };
    } else {
      throw req.ykError("User not found!");
    }
    req.token = token;
    return next();
  } catch (err) {
    return req.errFunc(err);
  }
};

module.exports.authChat = async (req, res, next) => {
  try {
    const token = req.header("x-auth");
    if (!token) throw req.ykError("Not Authorized request");
    if (token === chat_service_api) {
      return next();
    } else {
      throw req.ykError("Invalid request");
    }

  } catch (err) {
    return req.errFunc(err);
  }
};


module.exports.sendMails = async (subject, message, email, options = {}) => {
  const nodemailer = require("nodemailer");

  const transporter = nodemailer.createTransport({
    host: "smtp.gmail.com",
    secure: true,
    port: 465,
    auth: {
      user: "focalytportal@gmail.com",
      pass: "sowb abdi lhpc kfbc ",
      // pass: "sgymepbsvctmday",
      // pass: "mcsmzquieeevemdt",
    },
    tls: { rejectUnauthorized: false },
  });

  const mailOptions = {
    from: options.from || "Focalyt Portal <focalytportal@gmail.com>",
    to: email,
    subject,
    html: message,
  };

  if (options.cc) {
    mailOptions.cc = options.cc;
  }
  if (options.bcc) {
    mailOptions.bcc = options.bcc;
  }
  if (options.attachments) {
    mailOptions.attachments = options.attachments;
  }

  try {
    const info = await transporter.sendMail(mailOptions);
    console.log("[sendMails] Email sent:", info.response || info);
    return info;
  } catch (error) {
    console.log("[sendMails] Error:", error.message);
    throw error;
  }
};

module.exports.sendMail = async (subject, message, email) => {
  const nodemailer = require("nodemailer");
  var transporter = nodemailer.createTransport({
    host: "smtp.gmail.com",
    // ignoreTLS: true,
    secure: true,
    port: 465,
    auth: {
      user: "focalytportal@gmail.com",
      pass: "sowb abdi lhpc kfbc",
    },
    tls: { rejectUnauthorized: false },
  });

  var mailOptions = {
    from: "Focalyt Portal<focalytportal@gmail.com>",
    to: email,
    subject: subject,
    html: message,
  };

  console.log("[sendMail] Attempting send →", email, "| subject:", subject);

  return new Promise((resolve, reject) => {
    transporter.sendMail(mailOptions, function (error, info) {
      if (error) {
        console.error("[sendMail] FAILED →", email, "|", error.message || error);
        reject(error);
        return;
      }
      console.log("[sendMail] SUCCESS →", email, "|", info.response || info.messageId || "sent");
      resolve(info);
    });
  });
};

module.exports.sendPartnerMail = async (subject, message, email) => {
  const nodemailer = require("nodemailer");

  const transporter = nodemailer.createTransport({
    host: "smtp.gmail.com",
    secure: true,
    port: 465,
    auth: {
      user: "focalytportal@gmail.com",
      pass: "sowb abdi lhpc kfbc",
    },
    tls: { rejectUnauthorized: false },
  });

  const mailOptions = {
    from: "Focalyt Portal<focalytportal@gmail.com>",
    to: email,
    subject,
    html: message,
  };

  try {
    const info = await transporter.sendMail(mailOptions);
    console.log("[sendPartnerMail] Email sent:", info.response || info);
    return info;
  } catch (error) {
    console.log("[sendPartnerMail] Error:", error.message);
    throw error;
  }
};

module.exports.generatePassword = async () => {
  var chars =
    "0123456789abcdefghijklmnopqrstuvwxyz!@#$%&ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  var passwordLength = 8;
  var password = "";
  for (var i = 0; i <= passwordLength; i++) {
    var randomNumber = Math.floor(Math.random() * chars.length);
    password += chars.substring(randomNumber, randomNumber + 1);
  }
  return password;
};

const calculateExperience = (fromDate = "", toDate = "") => {
  let experience = "";
  const start = new Date(fromDate);
  const end = new Date(toDate);
  const diff_In_Time = end.getTime() - start.getTime();
  let no_of_Days = diff_In_Time / (1000 * 3600 * 24);
  year = no_of_Days >= 365 ? Math.floor(no_of_Days / 365) : 0;
  no_of_Days = year ? no_of_Days - year * 365 : no_of_Days;
  months = no_of_Days >= 30 ? Math.floor((no_of_Days % 365) / 30) : 0;
  no_of_Days = months ? no_of_Days - months * 30 : no_of_Days;
  return year + " year" + months + " month";
};
module.exports.getTotalExperience = async (expArray) => {
  let year = 0;
  let exp = "";
  let requiredMonth = 0;
  for (let i = 0; i < expArray.length; i++) {
    let exp = expArray[i].split(" ");
    year += +exp[0];
    let month = exp[1].split(" ");
    requiredMonth += +month[0].replace("year", "");
  }
  if (requiredMonth % 12 === 0) {
    exp = year + requiredMonth / 12 + " year";
  } else if (requiredMonth % 12 !== 0) {
    exp =
      year +
      Math.floor(requiredMonth / 12) +
      " year" +
      (requiredMonth % 12) +
      " month";
  } else {
    exp = year + " year" + requiredMonth + " month";
  }
  return exp;
};
module.exports.getTechSkills = async (techSkillArray) => {
  const finalArray = [];
  for (let i = 0; i < techSkillArray.length; i++) {
    if (techSkillArray[i].skillId.length && techSkillArray[i].upload_url) {
      finalArray.push({
        id: ObjectId(techSkillArray[i].skillId),
        URL: techSkillArray[i].upload_url,
      });
    }
  }

  return finalArray;
};
module.exports.getNonTechSkills = async (nonTechSkillArray) => {
  const finalArray = [];
  for (let i = 0; i < nonTechSkillArray.length; i++) {
    if (nonTechSkillArray[i].skillId.length && nonTechSkillArray[i].upload_url) {
      finalArray.push({
        id: ObjectId(nonTechSkillArray[i].skillId),
        URL: nonTechSkillArray[i].upload_url,
      });
    }
  }

  return finalArray;
};
module.exports.getDistanceFromLatLonInKm = (first, second) => {
  var R = 6371;
  var dLat = deg2rad(second.lat2 - first.lat1);
  var dLon = deg2rad(second.long2 - first.long1);
  var a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(deg2rad(first.lat1)) * Math.cos(deg2rad(second.lat2)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2)
    ;
  var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  var d = R * c;
  return d;
}

function deg2rad(deg) {
  return deg * (Math.PI / 180)
}
module.exports.sendSms = async (body) => {
  try {
    let headers = { 'authkey': authKey, 'content-type': "application/json" }
    let result
    if (process.env.NODE_ENV.toLowerCase() === 'production') {
      result = await axios.post(msg91SmsUrl, body, { headers: headers });
      if (result.data.type !== 'success') return result.data.message;
    }
    else {
      result = false
    }
    return result.data
  }
  catch (err) {
    console.log(err)
    throw err
  }
}

module.exports.getAllTeamMembers = async (userId, allUserIds = []) => {
  try {
    // Convert allUserIds to string for comparison
    const userIdStr = userId.toString();
    if (allUserIds.map(id => id.toString()).includes(userIdStr)) {
      // Already visited, skip to prevent infinite loop
      return allUserIds;
    }


    // Find the user by userId and populate their 'my_team' field to get their team members
    const user = await User.findById(userId).populate('my_team');
    if (!user) {
      return allUserIds;
    }

    // Add the current user's userId to the array
    allUserIds.push(user._id);

    // Recursively add all team members to the array
    for (const teamMember of user.my_team) {
      await module.exports.getAllTeamMembers(teamMember._id, allUserIds); // Recurse for each team member
    }

    return allUserIds;
  } catch (error) {
    console.error("❌ Error in fetching team members:", error);
    return allUserIds;
  }
}

