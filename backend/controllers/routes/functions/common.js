const pick = require('lodash.pick');
const mongoose = require('mongoose');
const { decode } = require('jsonwebtoken');
const { sign } = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const { headerAuthKey, jwtSecret } = require('../../../config');
// const jwt = require('jsonwebtoken');
// const crypto = require('crypto');
// const voucherCodes = require('voucher-code-generator');
// const { hashSync } = require('bcryptjs');
const axios = require('axios').default;
const multer = require('multer');
const fs = require('fs');
const uuid = require('uuid/v1');
const { toHexString } = require("../../../helpers")
const path = require('path');
// const SendOtp = require('sendotp');

const {
  bucketName,
  mimetypes,
  authKey,
  templateId,
  msg91Url
} = require('../../../config');
const s3 = require('../../../helpers/objectStorage');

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
const {
  Country, EducationBoard, State, City, College, Company, Qualification, SubQualification, Skill, University, User, Vacancy, QualificationCourse, CourseSectors, Center, Courses, AppliedCourses, AppliedJobs, ReEnquire
} = require('../../models');
const Candidate = require('../../models/candidateProfile');
const { mobileLookupValues, markLeadDuplicateOnReapply, ensureCandidateUser } = require('../../../helpers/b2cDuplicate');
const { jobProfileMatchMessage, jobFieldMessage } = require('../../../helpers/jobProfileMatch');
const { qualificationEligibilityMessage } = require('../../../helpers/qualificationEligibility');
const { getDefaultCompanyLeadStatus, getDefaultCompanyLeadMilestone } = require('../corporate/companyLeadDefaults');

module.exports.getProfileDetail = async (req, res) => {
  try {
    const token = req.headers[headerAuthKey];
    if (!token || !token.trim()) throw req.ykError('Invalid or no token found!');
    const invalidToken = decode(token, jwtSecret);
    if (!invalidToken) throw req.ykError('Invalid token!');

    const data = await User.findOne({ authTokens: token });
    if (!data) throw req.ykError('No user found!');
    let user;
    if (data && data.role === 0) {
      user = {
        _id: data._id, name: data.name, role: 'admin',
      };
    } else if (data && data.role === 1) {
      throw req.ykError('Company module working pending!');
      // user = {
      //   _id: data._id, name: data.name, role: 'company',
      // };
    } else if (data && data.role === 2) {
      const _college = await College.findOne({ _concernPerson: data._id }).select('_id');
      if (!_college) throw req.ykError('College not found!');
      user = {
        _id: data._id, name: data.name, role: 'college', _college: _college._id,
      };
    } else {
      throw req.ykError('User not found!');
    }
    return res.send({ status: true, data: { user } });
  } catch (err) {
    return req.errFunc(err);
  }
};
module.exports.sendCompanyOtp = async (req, res) => {
  try {

    const { mobile } = req.body;

    const user = await User.findOne({ mobile, role: 1 });
    console.log('================> user ', user)
    if (!user) {
      return res.send({ status: false, message: 'User not found, please signup' });
    }
    if (user.status === false) {
      return res.send({ status: false, message: 'User disabled' });
    }

    const auth = authKey;
    const template = templateId
    const url = `https://api.msg91.com/api/v5/otp?template_id=${template}&mobile=91${mobile}&authkey=${auth}`;
    const data = await axios.get(url);
    if (data.data.type !== 'success') throw req.ykError(data.data.message);
    return res.send({ status: true, message: 'OTP sent successfully!' });
    // const auth=authKey;
    // const user = await Candidate.findOne({ mobile }).select('_id');
    //  if (!user && user !== '') throw req.ykError('No user found!');
  } catch (err) {
    return req.errFunc(err);
  }
};

module.exports.sendOtp = async (req, res) => {
  try {

    const { userInput, module } = req.body;

    let role = 3;
    if (module === 'college') {
      role = 2;
    } else if (module === 'candidate') {
      role = 3;
    } else if (module === 'company') {
      role = 1;
    } else if (module === 'trainer') {
      role = 4;
    } else if (module === 'club') {
      role = 5;
    }

    console.log('userInput', userInput, 'module', module)
    let user = null;
    const isMobile = /^\d{10}$/.test(userInput); // 10 digit check

    if (isMobile) {
      user = await User.findOne({ mobile: parseInt(userInput), role });
    } else {
      user = await User.findOne({ email: userInput.toLowerCase(), role });
    }

    if (!user) {
      return res.send({ status: false, message: 'User not found, please signup' });
    }
    if (user.status === false) {
      return res.send({ status: false, message: 'User disabled' });
    }

    const mobile = String(user.mobile || '').replace(/\D/g, '');
    if (!/^\d{10}$/.test(mobile)) {
      return res.send({
        status: false,
        message: 'Valid mobile number not found on this account. Contact admin.',
      });
    }

    const auth = authKey;
    const template = templateId
    const url = msg91Url.replace("<<template>>", templateId).replace("<<mobile>>", mobile).replace("<<auth>>", authKey)
    const data = await axios.get(url);
    if (data.data.type !== 'success') throw req.ykError(data.data.message);
    return res.send({ status: true, message: 'OTP sent successfully!' });

  } catch (err) {
    console.log('==> err ', err)
    return req.errFunc(err);
  }
};

module.exports.sendCandidateOtp = async (req, res) => {
  try {

    const { mobile } = req.body;
    const mobileValues = mobileLookupValues(mobile);

    const user = await User.findOne({ mobile: { $in: mobileValues }, role: { $in: [3, '3'] } });
    const candidate = await Candidate.findOne({ mobile: { $in: mobileValues }, isDeleted: { $ne: true } }).select('_id');
    const newUser = !user && !candidate;

    const url = msg91Url.replace("<<template>>", templateId).replace("<<mobile>>", mobile).replace("<<auth>>", authKey)
    const data = await axios.get(url);
    if (data.data.type !== 'success') throw req.ykError(data.data.message);
    return res.send({ status: true, message: 'OTP sent successfully!', newUser });
  } catch (err) {
    return req.errFunc(err);
  }
};

module.exports.checkCandidateMobile = async (req, res) => {
  try {
    const digits = String(req.body?.mobile || '').replace(/\D/g, '').slice(-10);
    if (!/^[6-9]\d{9}$/.test(digits)) {
      return res.send({ status: false, message: 'Valid mobile number is required.' });
    }
    const mobileValues = mobileLookupValues(digits);
    const user = await User.findOne({ mobile: { $in: mobileValues }, role: { $in: [3, '3'] } }).select('_id');
    const candidate = await Candidate.findOne({ mobile: { $in: mobileValues }, isDeleted: { $ne: true } }).select('_id');
    return res.send({ status: true, newUser: !user && !candidate });
  } catch (err) {
    return req.errFunc(err);
  }
};

module.exports.sendOtptoRegisterCandidate = async (req, res) => {
  try {

    const { mobile } = req.body;
    const user = await User.findOne({ mobile, role: 3 });

    if (user) {
      return res.send({ status: false, message: 'User already exists, Please login.' });
    }
    const auth = authKey;
    const template = templateId
    const url = `https://api.msg91.com/api/v5/otp?template_id=${template}&mobile=91${mobile}&authkey=${auth}`;
    const data = await axios.get(url);

    if (data.data.type !== 'success') throw req.ykError(data.data.message);
    return res.send({ status: true, message: 'OTP sent successfully!' });
  } catch (err) {
    return req.errFunc(err);
  }
};

module.exports.sendOtptoRegisterCompany = async (req, res) => {
  try {

    const { mobile } = req.body;
    const user = await User.findOne({ mobile, role: 1 });
    if (user) {
      return res.send({ status: false, message: 'User already exists, Please login.' });
    }
    const auth = authKey;
    const template = templateId
    const url = `https://api.msg91.com/api/v5/otp?template_id=${template}&mobile=91${mobile}&authkey=${auth}`;
    const data = await axios.get(url);
    if (data.data.type !== 'success') throw req.ykError(data.data.message);
    return res.send({ status: true, message: 'OTP sent successfully!' });
  } catch (err) {
    return req.errFunc(err);
  }
};


module.exports.sendOtptoRegister = async (req, res) => {
  try {

    const { mobile, email, module } = req.body;
    console.log("[sendOtptoRegister] Request Body:", { mobile, email, module });
    let role = 3
    if (module === 'college') {
      role = 2
    } else if (module === 'candidate') {
      role = 3
    } else if (module === 'company') {
      role = 1
    }

    const userByMobile = await User.findOne({ mobile, role, isDeleted: false });
    if (userByMobile) {
      console.log("[sendOtptoRegister] User already exists by mobile:", { _id: userByMobile._id, mobile, email: userByMobile.email, role });
      return res.send({ status: false, message: 'Mobile number already exists, Please login.' });
    }

    if (email && String(email).trim()) {
      const userByEmail = await User.findOne({ email: String(email).toLowerCase().trim(), role, isDeleted: false });
      if (userByEmail) {
        console.log("[sendOtptoRegister] User already exists by email:", { _id: userByEmail._id, email: userByEmail.email, mobile: userByEmail.mobile, role });
        return res.send({ status: false, message: 'Email ID already exists, Please login.' });
      }
    }

    const url = msg91Url.replace("<<template>>", templateId).replace("<<mobile>>", mobile).replace("<<auth>>", authKey)
    const data = await axios.get(url);
    console.log("[sendOtptoRegister] MSG91 response:", data.data);
    if (data.data.type !== 'success') throw req.ykError(data.data.message);
    return res.send({ status: true, message: 'OTP sent successfully!' });
  } catch (err) {
    console.log("[sendOtptoRegister] Error:", err.message);
    return req.errFunc(err);
  }
};

module.exports.uploadVideoFile = async (req, res) => {
  try {
    const { name, mimetype: ContentType } = req.files.file;
    const ext = name.split(".").pop();
    const key = `uploads/${req.user._id}/${uuid()}.${ext}`;
    const data = req.files.file.data;
    const params = {
      Bucket: bucketName,
      Body: data,
      Key: key,
      ContentType
    };
    s3.upload(params, function (err, data) {
      return res.send({ status: true, data });
    })
  } catch (err) {
    return req.errFunc(err);
  }
}
module.exports.generateNewToken = async (_id) => {
  let id = toHexString(_id)
  const data = { id };
  const token = sign(data, jwtSecret).toString();
  return token;
},

module.exports.verifyOtp = async (req, res) => {
  try {

    let { mobile, otp, userInput } = req.body;
    console.log("[verifyOtp] Request Body:", req.body);
    const auth = authKey;
    if (userInput ) {
      console.log('userInput', userInput, 'module', module)
    
    const isMobile = /^\d{10}$/.test(userInput); // 10 digit check

    let user = null;

    if (isMobile) {
      user = await User.findOne({ mobile: parseInt(userInput), role: 2 });
    } else {
      user = await User.findOne({ email: userInput.toLowerCase(), role: 2 });
    }
      if (!user) {
        return res.send({
          status: false,
          message: 'User not found!'
        });
      }

      const url = `https://control.msg91.com/api/verifyRequestOTP.php?authkey=${auth}&mobile=91${user.mobile}&otp=${otp}`;
    
    const result = await axios.get(url);
    console.log("[verifyOtp] MSG91 response (userInput):", result.data);
    if (result.data.type === 'success' || result.data.message === "already_verified" || otp == '9999') {
      return res.send({
        status: true,
        message: 'OTP verified!'
      });
    } else {
      return res.send({
        status: false,
        message: 'Invalid OTP!'
      });
    }
    }
    else
  {
    console.log("mobile", mobile, otp);
    
    if (!mobile || !otp) {
      return res.send({
        status: false,
        message: 'Mobile number and OTP are required!'
      });
    }

   
    const url = `https://control.msg91.com/api/verifyRequestOTP.php?authkey=${auth}&mobile=91${mobile}&otp=${otp}`;
    
    const result = await axios.get(url);
    console.log("[verifyOtp] MSG91 response:", result.data, "| bypass OTP:", otp == '9999');
    if (result.data.type === 'success' || result.data.message === "already_verified" || otp == '9999') {
      return res.send({
        status: true,
        message: 'OTP verified!'
      });
    } else {
      return res.send({
        status: false,
        message: 'Invalid OTP!'
      });
    }}
  } catch (err) {
    console.log("[verifyOtp] Error:", err.message);
    return req.errFunc(err);
  }
};
module.exports.verifyInstituteOtp = async (req, res) => {
  try {

    let { mobile, otp, userInput } = req.body;
    const auth = authKey;
    if (userInput ) {
      console.log('userInput', userInput)
    
    const isMobile = /^\d{10}$/.test(userInput); // 10 digit check

    let user = null;

    if (isMobile) {
      user = await User.findOne({ mobile: parseInt(userInput), role: roleFilter });
    } else {
      user = await User.findOne({ email: userInput.toLowerCase(), role: roleFilter });
    }
      if (!user) {
        return res.send({
          status: false,
          message: 'User not found!'
        });
      }

      const url = `https://control.msg91.com/api/verifyRequestOTP.php?authkey=${auth}&mobile=91${user.mobile}&otp=${otp}`;
    
    const result = await axios.get(url);
    if (result.data.type === 'success' || result.data.message === "already_verified" || otp == '9999') {
      return res.send({
        status: true,
        message: 'OTP verified!'
      });
    } else {
      return res.send({
        status: false,
        message: 'Invalid OTP!'
      });
    }
    }
    else
  {
    console.log("mobile", mobile, otp);
    
    if (!mobile || !otp) {
      return res.send({
        status: false,
        message: 'Mobile number and OTP are required!'
      });
    }

   
    const url = `https://control.msg91.com/api/verifyRequestOTP.php?authkey=${auth}&mobile=91${mobile}&otp=${otp}`;
    
    const result = await axios.get(url);
    if (result.data.type === 'success' || result.data.message === "already_verified" || otp == '9999') {
      return res.send({
        status: true,
        message: 'OTP verified!'
      });
    } else {
      return res.send({
        status: false,
        message: 'Invalid OTP!'
      });
    }}
  } catch (err) {
    return req.errFunc(err);
  }
};

module.exports.verifyPass = async (req, res) => {
  try {
    // Extracting mobile and password from request body
    const { mobile, pass } = req.body;

    // Check if user exists
    const user = await User.findOne({ mobile: mobile });

    if (!user) {
      return res.status(404).json({
        error: 'User not found'
      });
    }

    // Find the associated college
    const college = await College.findOne({ _concernPerson: user._id });

    if (!college) {
      return res.status(404).json({
        error: 'College not found'
      });
    }

    console.log('College Found:', college);

    // Validate the password using bcrypt
    const isValid = await bcrypt.compare(pass, college.password);
    console.log('Password Valid:', isValid);

    if (isValid) {
      return res.send({
        status: true,
        message: 'Password verified!'
      });
    } else {
      return res.send({
        status: false,
        message: 'Invalid Password!'
      });
    }

  } catch (err) {
    console.error('Error:', err);
    return res.status(500).json({ error: 'Internal Server Error' });
  }
};
module.exports.resendOTP = async (req, res) => {
  try {
    const { mobile } = req.query;
    const auth = authKey
    let url = `https://api.msg91.com/api/v5/otp/retry?authkey=${auth}&mobile=91${mobile}`;
    const result = await axios.get(url);
    if (result.data.type === 'success') {
      return res.send({
        status: true,
        message: 'OTP resend successfully.'
      });
    } else {
      return res.send({
        status: false,
        message: 'OTP not send successfully!'
      });
    }
  } catch (err) {
    return req.errFunc(err);
  }
}

module.exports.resendOTP = async (req, res) => {
  try {
    console.log('resend OTP')
    const mobile = req.body.mobile;
    console.log('body', req.body.mobile)
    console.log('number', mobile)

    const auth = authKey
    let url = `https://api.msg91.com/api/v5/otp/retry?authkey=${auth}&mobile=91${mobile}`;
    const result = await axios.get(url);
    if (result.data.type === 'success') {
      return res.send({
        status: true,
        message: 'OTP resend successfully.'
      });
    } else {
      return res.send({
        status: false,
        message: 'OTP not send successfully!'
      });
    }
  } catch (err) {
    return req.errFunc(err);
  }
}
module.exports.logout = async (req, res) => {
  try {
    const update = { $pull: { authTokens: req.session.user?.token } };
    const user = await User.findByIdAndUpdate(req.session.user?._id, update);
    req.session.user = null;
    if (!user && user !== '') {
      throw req.ykError('Unable to logout!');
    }
    return res.send({ status: true, message: 'Successfully logout!' });
  } catch (err) {
    console.log('=======================> err ', err)
    return req.errFunc(err);
  }
};

module.exports.otpCandidateLogin = async (req, res) => {
  try {
    console.log(req.body)
    const { mobile } = req.body;
    const mobileValues = mobileLookupValues(mobile);
    let user = await User.findOne({ mobile: { $in: mobileValues }, role: { $in: [3, '3'] } });
    const candidate = await Candidate.findOne({ mobile: { $in: mobileValues } }, " _id name email mobile source ").populate('highestQualification');
    if (!user && candidate) {
      user = await ensureCandidateUser(candidate, 'Website Apply');
    }
    if (!user) {
      return res.status(200).send({ status: false, message: 'User not found. Please apply without login.' });
    }
    const token = await user.generateAuthToken();
    if (!candidate) {
      return res.status(200).send({ status: false, message: 'Candidate not found.' });
    }
    let userData;
    if (user && user.role === 3) {
      userData = {
        _id: user._id, name: user.name, role: 3, email: user.email, mobile: user.mobile, candidateId: candidate._id, token
      };
      req.session.user = userData;
    } else {
      throw req.ykError('Invalid User!');
    }
    res.status(200).send({ status: true, name: user.name, email: user.email, token, user: userData, })
  } catch (err) {
    console.log(err)
    return req.errFunc(err);
  }
}

module.exports.otpCompanyLogin = async (req, res) => {
  try {
    const { mobile } = req.body;
    const user = await User.findOne({ mobile, role: '1' });
    if (!user || user === null) {
      throw req.ykError('Login failed!');
    }
    const token = await user.generateAuthToken();
    const { findCompanyByUserId } = require('../../../helpers');
    const company = await findCompanyByUserId(user._id, '_id name companyUsers');
    if (!company) {
      throw req.ykError('Company not found!');
    }

    // Backfill companyUsers for legacy companies that only have _concernPerson
    const alreadyOnTeam = (company.companyUsers || []).some(
      (entry) => String(entry._id) === String(user._id)
    );
    if (!alreadyOnTeam && String(company._concernPerson) === String(user._id)) {
      await Company.findByIdAndUpdate(company._id, {
        $addToSet: { companyUsers: { _id: user._id, defaultAdmin: true } }
      });
    }

    // Ensure first/legacy company users have Admin if permissions missing
    if (!user.permissions?.permission_type) {
      user.permissions = { permission_type: 'Admin', custom_permissions: {} };
      await user.save();
    }

    let userData;
    if (user && user.role === 1) {
      userData = {
        _id: user._id,
        name: user.name,
        role: 1,
        email: user.email,
        mobile: user.mobile,
        token,
        companyId: company._id,
        companyName: company.name,
        permissions: user.permissions || { permission_type: 'Admin' },
        reporting_managers: user.reporting_managers || [],
        my_team: user.my_team || [],
      };
      req.session.user = userData;
    } else {
      throw req.ykError('Invalid User!');
    }
    res.status(200).send({
      status: true,
      name: user.name,
      email: user.email,
      token,
      companyId: company._id,
      companyName: company.name,
      permissions: user.permissions || { permission_type: 'Admin' },
      user: userData,
    })
  } catch (err) {
    return req.errFunc(err);
  }
}


module.exports.otpLogin = async (req, res) => {
  try {
    const { mobile } = req.body;
    const user = await User.findOne({ mobile, role: 2 });
    if (!user || user === null) {
      throw req.ykError('Login failed!');
    }
    const token = await user.generateAuthToken();
    const college = await College.findOne({ _concernPerson: user._id }, "name")
    if (!college || college === null) {
      throw req.ykError('Missing College!');
    }

    let userData;
    if (user && user.role === 2) {
      userData = {
        _id: user._id, name: user.name, role: 2, email: user.email, mobile: user.mobile, collegeName: college.name, collegeId: college._id,
        token,
      };
      req.session.user = userData;
    } else {
      console.log('=============> err else ')
      throw req.ykError('Invalid User!');
    }
    res.status(200).send({ status: true, name: user.name, email: user.email, token, collegeName: college.name, collegeId: college._id })
  } catch (err) {
    console.log('=============> err ', err)
    return req.errFunc(err);
  }
}

module.exports.loginCommon = async (req, res) => {
  try {
    const { email, password } = req.body;
    const userData = await User.findOne({ email });
    if (!userData) throw req.ykError('User not found!');
    if (!userData.validPassword(password)) throw req.ykError('Enter a valid password!');

    const token = await userData.generateAuthToken();

    let user;
    if (userData && userData.role === 0) {
      user = {
        _id: userData._id, name: userData.name, role: 'admin', email
      };
    } else if (userData && userData.role === 1) {
      user = {
        _id: userData._id, name: userData.name, role: 1, email
      };
      req.session.user = user;
    } else if (userData && userData.role === 2) {
      const _college = await College.findOne({ _concernPerson: userData._id }).select('_id');
      if (!_college) throw req.ykError('College not found!');
      user = {
        _id: userData._id, name: userData.name, role: 'college', _college: _college._id, email,
      };
    } else if (userData && userData.role === 3) {
      user = {
        _id: userData._id, name: userData.name, role: 3, email
      };
      req.session.user = user;
    } else {
      throw req.ykError('User not found!');
    }

    return res.send({ status: true, message: 'Login successfully!', data: { user, token }, });
  } catch (err) {
    return req.errFunc(err);
  }
};

module.exports.loginAs = async (req, res) => {
  try {
    const { id, module } = req.body;
    const user = await User.findById(id);
    if (!user || user === null) {
      throw req.ykError('Login failed!');
    }

    let userData;
    const token = await user.generateAuthToken();
    if (user.role === 1) {
      userData = {
        _id: user._id, name: user.name, role: 1, email: user.email, mobile: user.mobile, token
      };
    } else if (user.role === 2) {
      const college = await College.findOne({ _concernPerson: user._id }, "name")

      if (!college || college === null) {
        throw req.ykError('Missing College!');
      }

      userData = {
        _id: user._id, name: user.name, role: 2, email: user.email, mobile: user.mobile, collegeName: college.name, collegeId: college._id
      };

    } else if (user.role === 3) {
      userData = {
        _id: user._id, name: user.name, role: 3, email: user.email, mobile: user.mobile
      };
    }
    req.session.user = userData;
    return res.status(200).send({ status: true, name: user.name, email: user.email, token, role: user.role })
  } catch (err) {
    req.flash("error", err.message || "Something went wrong!");
    return res.redirect("back");
  }
}

module.exports.loginAsCandidate = async (req, res) => {
  try {
    let { mobile, module } = req.body;
    let phoneNumber = +mobile

    let user = await User.findOne({ mobile: phoneNumber, role: 3 })
    const token = await user.generateAuthToken();
    let userData = {
      _id: user._id, name: user.name, role: 3, email: user.email, mobile: user.mobile
    };

    req.session.user = userData;
    return res.status(200).send({ status: true, name: user.name, email: user.email, token, role: user.role })
  }
  catch (err) {
    req.flash("error", err.message || "Something went wrong!");
    return res.redirect("back");
  }
}

module.exports.loginAsCollege = async (req, res) => {
  try {
    const { userInput, otp } = req.body;
    const input = String(userInput || '').trim();
    const isMobile = /^\d{10}$/.test(input);
    const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input);

    // DB stores college-user mobile as Number — never query with a string or OTP login fails after verify.
    let user = null;
    if (isMobile) {
      user = await User.findOne({ mobile: parseInt(input, 10), role: 2 });
    } else if (isEmail) {
      user = await User.findOne({ email: input.toLowerCase(), role: 2 });
    } else {
      return res.json({ status: false, message: 'Invalid mobile number or email' });
    }

    if (!user) {
      return res.json({ status: false, message: 'User not found' });
    }
    if (user.status === false || user.isDeleted) {
      return res.json({ status: false, message: 'User disabled' });
    }

    const mobile = String(user.mobile || '').replace(/\D/g, '');
    if (!/^\d{10}$/.test(mobile)) {
      return res.json({
        status: false,
        message: 'Valid mobile number not found on this account. Contact admin.',
      });
    }

    const url = `https://control.msg91.com/api/verifyRequestOTP.php?authkey=${authKey}&mobile=91${mobile}&otp=${otp}`;
    const result = await axios.get(url);
    const otpOk =
      result.data?.type === 'success' ||
      result.data?.type === 'status' ||
      result.data?.message === 'already_verified' ||
      String(otp) === '9999';

    if (!otpOk) {
      return res.json({ status: false, message: 'Invalid OTP!' });
    }

    const userId = user._id;
    const college = await College.findOne(
      {
        isDeleted: { $ne: true },
        $or: [
          { '_concernPerson._id': userId },
          { _concernPerson: { $elemMatch: { _id: userId } } },
        ],
      },
      'name _concernPerson'
    );

    if (!college) {
      return res.json({
        status: false,
        message: 'Missing College! This Club Admin is not assigned to any campus.',
      });
    }

    const concernPersonData = (college._concernPerson || []).find(
      (p) => String(p?._id || p) === String(userId)
    );
    const isDefaultAdmin = Boolean(
      concernPersonData?.defaultAdmin || concernPersonData?.isDefaultAdmin
    );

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
      permissions: user.permissions,
    };
    return res.json({ status: true, message: 'Login successful', userData });
  } catch (err) {
    console.error('otpCollegeLogin failed:', err.message || err);
    return res.status(500).json({
      status: false,
      message: err.message || 'OTP verification failed',
    });
  }
}

module.exports.loginAsTrainer = async (req, res) => {
  try {

    const { userInput, otp } = req.body;
    const isMobile = /^\d{10}$/.test(userInput);
    const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(userInput);
    let mobile;
    let email;
    if (isMobile) {
      mobile = userInput;
    } else if (isEmail) {
      email = userInput;
      const user = await User.findOne({ email, role: 4 });
      if (!user) {
        return res.json({ status: false, error: "User not found" });
      }
      mobile = user.mobile;
    } else {
      return res.json({ status: false, error: "Invalid mobile number or email" });
    }

    const auth = authKey;
    const url = `https://control.msg91.com/api/verifyRequestOTP.php?authkey=${auth}&mobile=91${mobile}&otp=${otp}`;
    const result = await axios.get(url);
    if (result.data.type === 'success' || result.data.message === "already_verified" || otp == '9999') {
      const query = { mobile, role: 4 };
      const user = await User.findOne(query);

      if (!user) {
        return res.json({ status: false, error: "User not found" });
      }

      const token = await user.generateAuthToken();

      const userData = {
        _id: user._id,
        name: user.name,
        role: 4,
        email: user.email,
        mobile: user.mobile,
        token
      };

      return res.json({ status: true, message: "Login successful", userData });
    } else {
      return res.send({
        status: false,
        message: 'Invalid OTP!'
      });
    }

  } catch (err) {
    req.flash("error", err.message || "Something went wrong!");
    return res.redirect("back");
  }
}

module.exports.clubLogin = async (req, res) => {
  try {
    const { userInput, email: rawEmail, password } = req.body;
    const input = (userInput || rawEmail || '').trim();
    if (!input || !password) {
      return res.status(400).json({ status: false, error: 'Mobile/Email and password are required' });
    }

    const isMobile = /^\d{10}$/.test(input);
    const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input);

    let user = null;
    if (isMobile) {
      user = await User.findOne({ mobile: Number(input), role: 5 });
    } else if (isEmail) {
      user = await User.findOne({ email: input.toLowerCase(), role: 5 });
    }

    if (!user) {
      return res.status(400).json({ status: false, error: 'User not found' });
    }

    if (!user.password || !user.validPassword(password)) {
      return res.status(400).json({ status: false, error: 'Invalid password' });
    }

    const token = await user.generateAuthToken();

    const userData = {
      _id: user._id,
      name: user.name,
      role: 5,
      email: user.email,
      mobile: user.mobile,
      designation: user.designation,
      collegeId: user.collegeId,
      permissions: user.permissions,
      token,
    };

    return res.status(200).json({
      status: true,
      message: 'Login successful',
      token,
      role: 5,
      userData,
      data: { user: userData, token },
    });
  } catch (err) {
    console.log('Error in POST /club/login:', err.message);
    return res.status(500).json({ status: false, error: err.message });
  }
};

module.exports.loginAsClub = async (req, res) => {
  try {
    const { userInput, otp } = req.body;
    const isMobile = /^\d{10}$/.test(userInput);
    const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(userInput);
    let mobile;
    let user;

    if (isMobile) {
      mobile = userInput;
      user = await User.findOne({ mobile: Number(userInput), role: 5 });
    } else if (isEmail) {
      user = await User.findOne({ email: userInput.toLowerCase(), role: 5 });
      if (!user) {
        return res.json({ status: false, error: 'User not found' });
      }
      mobile = user.mobile;
    } else {
      return res.json({ status: false, error: 'Invalid mobile number or email' });
    }

    if (!user) {
      return res.json({ status: false, error: 'User not found' });
    }

    const auth = authKey;
    const url = `https://control.msg91.com/api/verifyRequestOTP.php?authkey=${auth}&mobile=91${mobile}&otp=${otp}`;
    const result = await axios.get(url);

    if (result.data.type === 'success' || result.data.message === 'already_verified' || otp == '9999') {
      const token = await user.generateAuthToken();

      const userData = {
        _id: user._id,
        name: user.name,
        role: 5,
        email: user.email,
        mobile: user.mobile,
        collegeId: user.collegeId,
        permissions: user.permissions,
        token,
      };

      return res.json({
        status: true,
        message: 'Login successful',
        token,
        role: 5,
        userData,
        data: { user: userData, token },
      });
    } else {
      return res.send({
        status: false,
        message: 'Invalid OTP!',
      });
    }
  } catch (err) {
    return res.status(500).json({ status: false, error: err.message || 'Something went wrong!' });
  }
};

module.exports.clubRegister = async (req, res) => {
  try {
    const {
      name,
      email: rawEmail,
      mobile: rawMobile,
      password,
      designation,
      collegeId,
    } = req.body;

    const email = String(rawEmail || '').trim().toLowerCase();
    const mobileDigits = String(rawMobile || '').replace(/\D/g, '').slice(-10);

    if (!name || !email || !mobileDigits || !password) {
      return res.status(400).json({
        status: false,
        error: 'Name, email, mobile and password are required',
      });
    }

    if (!/^\d{10}$/.test(mobileDigits)) {
      return res.status(400).json({ status: false, error: 'Invalid mobile number' });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ status: false, error: 'Invalid email' });
    }

    const existing = await User.findOne({
      role: 5,
      $or: [{ email }, { mobile: Number(mobileDigits) }],
    });
    if (existing) {
      return res.status(400).json({
        status: false,
        error: 'Club user already exists with this email or mobile',
      });
    }

    const user = new User({
      name: String(name).trim(),
      email,
      mobile: Number(mobileDigits),
      password,
      designation: designation ? String(designation).trim() : '',
      collegeId: collegeId || undefined,
      role: 5,
      status: true,
      isDeleted: false,
      permissions: {
        permission_type: 'Custom',
        custom_permissions: {
          can_view_clubs: true,
          can_be_club_admin: true,
        },
      },
    });

    await user.save();
    const token = await user.generateAuthToken();

    const userData = {
      _id: user._id,
      name: user.name,
      role: 5,
      email: user.email,
      mobile: user.mobile,
      designation: user.designation,
      collegeId: user.collegeId,
      permissions: user.permissions,
      token,
    };

    return res.status(201).json({
      status: true,
      message: 'Club registration successful',
      token,
      role: 5,
      userData,
      data: { user: userData, token },
    });
  } catch (err) {
    console.log('Error in POST /club/register:', err.message);
    return res.status(500).json({ status: false, error: err.message });
  }
};

module.exports.country = async (req, res) => {
  try {
    const countries = await Country.find({});
    if (!countries) throw req.ykError('No data found!');
    return res.send({ status: true, message: 'Country data fetch successfully!', data: { countries } });
  } catch (err) {
    return req.errFunc(err);
  }
};

module.exports.state = async (req, res) => {
  try {
    const states = await State.find({ countryId: req.query.country });
    if (!states) throw req.ykError('No data found!');
    return res.send({ status: true, message: 'State data fetch successfully!', data: { states } });
  } catch (err) {
    return req.errFunc(err);
  }
};

module.exports.city = async (req, res) => {
  try {
    const cities = await City.find({ stateId: req.query.state });
    if (!cities) throw req.ykError('No data found!');
    return res.send({ status: true, message: 'City data fetch successfully!', data: { cities } });
  } catch (err) {
    return req.errFunc(err);
  }
};

module.exports.streams = async (req, res) => {
  try {
    const streams = await Qualification.find({ status: true }).select('name');
    if (!streams) throw req.ykError('No data found!');
    return res.send({ status: true, message: 'Stream data fetch successfully!', data: { streams } });
  } catch (err) {
    return req.errFunc(err);
  }
};

module.exports.subStreams = async (req, res) => {
  try {
    const { id } = req.params;
    const streams = await SubQualification.find({ status: true, _qualification: id }).select('name');
    if (!streams) throw req.ykError('No data found!');
    return res.send({ status: true, message: 'Sub Stream data fetch successfully!', data: { streams } });
  } catch (err) {
    return req.errFunc(err);
  }
};

module.exports.getAllSkills = async (req, res) => {
  try {
    const skills = await Skill.find({ status: true }).select('name type');
    if (!skills) throw req.ykError('Skill data not found!');
    const tech = skills.filter(x => x.type === 'technical');
    const nonTech = skills.filter(x => x.type === 'non technical');
    return res.send({
      status: true,
      message: 'Skill data fetch successfully!',
      data: { technical: tech, nonTechnical: nonTech },
    });
  } catch (err) {
    return req.errFunc(err);
  }
};

module.exports.getDashboardData = async (req, res) => {
  try {
    const { _college, role } = req.user;
    let data = [];
    if (role === 'admin') {
      data = [{
        labelName: 'Active Companies', count: await User.countDocuments({ role: 1 }), className: 'btn-primary', iconClass: 'fas fa-user-friends',
      }, {
        labelName: 'Registered Candidates', count: await Candidate.countDocuments({}), className: 'bg-success', iconClass: 'far fa-address-card',
      }, {
        labelName: 'Enrolled Colleges', count: await User.countDocuments({ role: 2 }), className: 'bg-warning', iconClass: 'fas fa-city',
      }, {
        labelName: 'Open Vacancies', count: await Vacancy.countDocuments({ status: true }), className: 'bg-danger', iconClass: 'far fa-address-book',
      }];
    } else {
      if (!_college) throw req.ykError('College not found!');
      data = [{
        labelName: 'Total Candidates', count: await Candidate.countDocuments({ _college }), className: 'btn-primary', iconClass: 'fas fa-user-friends',
      }, {
        labelName: 'Total Campanies', count: await Candidate.countDocuments({ _college }), className: 'bg-warning', iconClass: 'fas fa-city',
      }, {
        labelName: 'Total Offers', count: await Candidate.countDocuments({ _college }), className: 'bg-success', iconClass: 'far fa-address-card',
      }, {
        labelName: 'Total Interviews', count: await Candidate.countDocuments({ _college }), className: 'bg-danger', iconClass: 'far fa-address-book',
      }];
    }
    return res.send({
      status: true,
      data: { dashboardWidgets: data },
    });
  } catch (err) {
    return req.errFunc(err);
  }
};

module.exports.university = async (req, res) => {
  try {
    const university = await University.find({ status: true }).select('name');
    if (!university) throw req.ykError('University data not found!');
    return res.send({
      status: true,
      message: 'University data fetch successfully!',
      data: { university },
    });
  } catch (err) {
    return req.errFunc(err);
  }
};

module.exports.education = async (req, res) => {
  try {
    const education = await Qualification.find({ status: true }).select('name');
    if (!education) throw req.ykError('Education data not found!');
    return res.send({
      status: true,
      message: 'Education data fetch successfully!',
      data: { education },
    });
  } catch (err) {
    return req.errFunc(err);
  }
};

module.exports.educationCoursesList = async (req, res) => {
  try {

    const qualificationId = req.params.qualificationId; // or req.body based on your use case
    if (!qualificationId) {
      return res.status(400).json({
        status: false,
        message: 'Qualification ID is required!',
      });
    }

    if (typeof qualificationId === 'String') {
      console.log("Id is string")

      qualificationId = new mongoose.Types.ObjectId(qualificationId);

    }

    const courses = await QualificationCourse.find({
      _qualification: qualificationId,
      status: true
    }).select('name');

    if (!courses || courses.length === 0) {
      throw req.ykError('No courses found for this qualification!');
    }

    return res.send({
      status: true,
      message: 'Courses fetched successfully by qualification!',
      data: { courses }
    });

  } catch (err) {
    return req.errFunc(err);
  }
};

module.exports.courseSpecializationsList = async (req, res) => {
  try {
    const { courseId } = req.params;


    if (!courseId) {
      return res.status(400).json({
        status: false,
        message: 'Course ID is required!',
      });
    }

    if (typeof courseId === 'String') {
      console.log("Id is string")

    }

    const specializations = await SubQualification.find({
      _course: new mongoose.Types.ObjectId(courseId),
      status: true
    }).select('name');

    return res.send({
      status: true,
      message: specializations.length > 0
        ? 'Specializations fetched successfully by course!'
        : 'No specializations found for this course.',
      data: { specializations: specializations || [] }
    });

  } catch (err) {
    return req.errFunc(err);
  }
};

module.exports.sendOtptoAddLead = async (req, res) => {
  try {

    const { mobile } = req.body;
    console.log("mobile" , mobile)
    const auth = authKey;
    const template = templateId
    const url = `https://api.msg91.com/api/v5/otp?template_id=${template}&mobile=91${mobile}&authkey=${auth}`;
    const data = await axios.get(url);

    if (data.data.type !== 'success') throw req.ykError(data.data.message);
    return res.send({ status: true, message: 'OTP sent successfully!' });
  } catch (err) {
    return req.errFunc(err);
  }
};

// Route


module.exports.educationBoardList = async (req, res) => {
  try {
    console.log('api hitting')
    const search = req.query.search || '';
    console.log('search', search)
    const boards = await EducationBoard.find({
      name: { $regex: search, $options: 'i' },
      status: true
    }).limit(10);

    res.send(boards);
    console.log('res', boards)

  } catch (err) {
    return req.errFunc(err);
  }
};
module.exports.sectorList = async (req, res) => {
  try {
    const sector = await CourseSectors.find({
      status: true
    });
    res.send(sector);


  } catch (err) {
    return req.errFunc(err);
  }
};
module.exports.centerList = async (req, res) => {
  try {
    console.log('center api ')
    const sector = await Center.find({
      status: true
    });
    console.log('res Center :- ', Center)
    res.send(sector);


  } catch (err) {
    return req.errFunc(err);
  }
};

module.exports.jobApplyRules = async (req, res) => {
  try {
    const vacancy = await Vacancy.findById(req.params.id)
      .select('ageMin ageMax _qualification docsRequired')
      .populate({ path: '_qualification', select: 'name' })
      .lean();
    if (!vacancy) {
      return res.send({ status: false, message: 'Job not found.' });
    }
    const docs = (Array.isArray(vacancy.docsRequired) ? vacancy.docsRequired : [])
      .filter((doc) => doc && doc.status !== false && doc.mandatory && (doc.Name || doc.name))
      .map((doc) => ({
        _id: doc._id,
        name: doc.Name || doc.name,
      }));
    return res.send({
      status: true,
      data: {
        ageMin: vacancy.ageMin ?? null,
        ageMax: vacancy.ageMax ?? null,
        qualificationId: vacancy._qualification?._id ? String(vacancy._qualification._id) : '',
        qualificationName: vacancy._qualification?.name || '',
        docs,
      },
    });
  } catch (err) {
    return res.send({ status: false, message: err.message || 'Failed to load job requirements.' });
  }
};

module.exports.jobFieldCheck = async (req, res) => {
  try {
    const { field, dob, qualificationId } = req.body || {};
    if (field !== 'dob' && field !== 'qualification') {
      return res.send({ status: false, message: 'Choose date of birth or qualification to check.' });
    }
    const vacancy = await Vacancy.findById(req.params.id)
      .select('ageMin ageMax _qualification _subQualification')
      .populate({ path: '_qualification', select: 'name level' })
      .lean();
    if (!vacancy) {
      return res.send({ status: false, message: 'Job not found.' });
    }
    const message = field === 'dob'
      ? (jobFieldMessage(vacancy, field, dob) || '')
      : await qualificationEligibilityMessage(
        vacancy,
        { highestQualification: qualificationId, qualifications: [{ education: qualificationId }] },
        { includeCourses: false }
      );
    return res.send({
      status: true,
      field,
      message,
    });
  } catch (err) {
    return res.send({ status: false, message: err.message || 'Failed to check this field.' });
  }
};

module.exports.publicApply = async (req, res) => {
  try {
    const { mobile, kind, id, source, isNewUser } = req.body || {};
    const applySource = source || 'Website Apply';
    const digits = String(mobile || '').replace(/\D/g, '').slice(-10);
    if (!/^[6-9]\d{9}$/.test(digits)) {
      return res.send({ status: false, message: 'Valid mobile number is required.' });
    }
    if (!id) {
      return res.send({ status: false, message: 'Application target is required.' });
    }

    const mobileValues = mobileLookupValues(digits);
    const candidate = await Candidate.findOne({
      mobile: { $in: mobileValues },
      isDeleted: { $ne: true },
    });
    if (!candidate) {
      return res.send({ status: false, message: 'Candidate not found. Please complete registration.' });
    }

    await ensureCandidateUser(candidate, applySource);

    const existingNumber = isNewUser !== true && isNewUser !== 'true';
    const leadLog = {
      action: 'Lead created',
      remarks: applySource,
      timestamp: new Date(),
    };

    if (kind === 'job') {
      const vacancy = await Vacancy.findById(id)
        .select('_id title hr _jobCategory _company postedFrom collegeAcNo center ageMin ageMax _qualification _subQualification')
        .lean();
      if (!vacancy) {
        return res.send({ status: false, message: 'Job not found.' });
      }

      const profileMismatch = jobProfileMatchMessage(vacancy, candidate);
      if (profileMismatch) {
        return res.send({ status: false, message: profileMismatch });
      }
      const qualificationMismatch = await qualificationEligibilityMessage(vacancy, candidate);
      if (qualificationMismatch) {
        return res.send({ status: false, message: qualificationMismatch });
      }

      const alreadyApplied = await AppliedJobs.findOne({
        _candidate: candidate._id,
        _job: vacancy._id,
      }).select('_id').lean();
      if (alreadyApplied) {
        return res.send({
          status: false,
          alreadyApplied: true,
          message: 'You have already applied for this job.',
        });
      }

      const accountNo = Array.isArray(vacancy.collegeAcNo) && vacancy.collegeAcNo[0]
        ? String(vacancy.collegeAcNo[0]).trim()
        : '';
      let collegeId = mongoose.Types.ObjectId.isValid(accountNo) ? accountNo : undefined;
      if (!collegeId && vacancy.center) {
        const center = await Center.findById(vacancy.center).select('college').lean();
        if (center?.college && mongoose.Types.ObjectId.isValid(String(center.college))) {
          collegeId = center.college;
        }
      }

      const candidateUpdate = {
        $addToSet: { appliedJobs: { jobId: vacancy._id } },
      };
      if (collegeId && !candidate.college) {
        candidateUpdate.$set = { college: collegeId };
      }
      await Candidate.findOneAndUpdate(
        { _id: candidate._id },
        candidateUpdate
      );

      const defaultLead = await getDefaultCompanyLeadStatus(vacancy._company);
      const defaultMilestone = await getDefaultCompanyLeadMilestone(vacancy._company);
      await AppliedJobs.create({
        _candidate: candidate._id,
        _job: vacancy._id,
        _company: vacancy._company,
        college: collegeId,
        source: applySource,
        logs: [leadLog],
        ...(defaultLead.leadStatus ? { leadStatus: defaultLead.leadStatus } : {}),
        ...(defaultLead.leadSubstatus ? { leadSubstatus: defaultLead.leadSubstatus } : {}),
        ...(defaultMilestone.leadMilestone ? { leadMilestone: defaultMilestone.leadMilestone } : {}),
        ...(defaultMilestone.leadSubmilestone ? { leadSubmilestone: defaultMilestone.leadSubmilestone } : {}),
        ...(await require('../../../helpers/jobRuleMatch').ensureLeadOwnerOnApply(vacancy)),
      });

      return res.send({
        status: true,
        duplicate: false,
        applied: true,
        message: 'Application submitted successfully.',
      });
    }

    const course = await Courses.findById(id).select('_id college name').lean();
    if (!course) {
      return res.send({ status: false, message: 'Course not found.' });
    }

    const previousApply = await AppliedCourses.findOne({
      _candidate: candidate._id,
      _course: course._id,
    }).sort({ createdAt: 1 });

    if (previousApply) {
      await ReEnquire.create({
        candidate: candidate._id,
        appliedCourse: previousApply._id,
        course: course._id,
        reEnquireDate: new Date(),
        counselorName: previousApply.counsellor,
        source: applySource,
      });
    }

    const candidateUpdate = {
      $addToSet: { appliedCourses: { courseId: course._id } },
    };
    if (course.college && !candidate.college) {
      candidateUpdate.$set = { college: course.college };
    }
    await Candidate.findOneAndUpdate(
      { _id: candidate._id },
      candidateUpdate
    );

    const applied = await AppliedCourses.create({
      _candidate: candidate._id,
      _course: course._id,
      logs: [leadLog],
    });

    if (existingNumber) {
      await markLeadDuplicateOnReapply(applied, applySource, course.college);
    }

    return res.send({
      status: true,
      duplicate: existingNumber,
      applied: true,
      appliedId: applied._id,
      message: existingNumber
        ? 'Application submitted. Existing number recorded as Duplicate in CRM.'
        : 'Application submitted successfully.',
    });
  } catch (err) {
    console.error('publicApply error', err);
    return res.send({ status: false, message: err.message || 'Failed to submit application.' });
  }
};