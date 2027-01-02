// server.js
const express = require("express");
const mongoose = require('mongoose');
const cors = require('cors');
const router = express.Router();

const { isCollege, auth1, authenti, logUserActivity, getAllTeamMembers, generatePassword } = require("../../../helpers");
const {
  CLUB_ROLE_FLAGS,
  cmsRoleFromFlags,
  cloneStoredClubPermissions,
  clubAccessWouldChange,
  presentClubPermissions,
  sanitizeSavedClubPermissions,
} = require("../../../helpers/clubAssignablePermissions");




// Status Model
const User = require('../../models/users');
const College = require('../../models/college');
const Courses = require('../../models/courses');
const Center = require('../../models/center');
const Batch = require('../../models/batch');
const Vertical = require('../../models/verticals');
const Project = require('../../models/Project');
const University = require('../../models/university');
const Qualification = require('../../models/qualification');
const AppliedCourses = require('../../models/appliedCourses');
const Source = require('../../models/source');
const Partner = require('../../models/partners');
const B2BDepartment = require('../../models/b2b/b2bDepartment');
const B2BProject = require('../../models/b2b/b2bProject');

// Permission Checker Utility Function
const hasPermission = (user, permission) => {
  const permissionType = user.permissions?.permission_type;
  if (permissionType === 'Admin') return true;

  if (permissionType === 'View Only') {
    const viewPermissions = [
      'can_view_leads', 'can_view_kyc', 'can_view_training',
      'can_view_users', 'can_bulk_export'
    ];
    return viewPermissions.includes(permission);
  }

  if (permissionType === 'Custom' && user.permissions?.custom_permissions) {
    return user.permissions.custom_permissions[permission] || false;
  }

  return false;
};

// Middleware to check if user has permission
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

const CAMPUS_SELECT = 'name type location address place status isDeleted _concernPerson';

const asObjectId = (id) => {
  if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
  return new mongoose.Types.ObjectId(id);
};

const concernEntries = (college) => {
  if (!college?._concernPerson) return [];
  return Array.isArray(college._concernPerson) ? college._concernPerson : [college._concernPerson];
};

const userOnCollege = (college, userId) =>
  concernEntries(college).some((cp) => String(cp?._id) === String(userId));

const userIsDefaultAdminOn = (college, userId) =>
  concernEntries(college).some((cp) => String(cp?._id) === String(userId) && cp.defaultAdmin);

const mapCampus = (college, targetUserId, managedIds) => ({
  _id: college._id,
  name: college.name,
  type: college.type || '',
  city: college.location?.city || '',
  state: college.location?.state || '',
  address: college.location?.fullAddress || college.address || college.place || '',
  defaultAdmin: userIsDefaultAdminOn(college, targetUserId),
  managedByYou: managedIds.has(String(college._id)),
});

const collegesForUser = (userId) =>
  College.find({
    isDeleted: { $ne: true },
    // _concernPerson is [{ _id, defaultAdmin }] — do not query `{ _concernPerson: userId }`
    // (casts string → EmbeddedDocument and throws ObjectParameterError).
    _concernPerson: { $elemMatch: { _id: userId } },
  })
    .select(CAMPUS_SELECT)
    .sort({ name: 1 })
    .lean();

const escapeRegex = (value) => String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const realCampusQuery = (search = '') => {
  const query = {
    isDeleted: { $ne: true },
    name: { $exists: true, $nin: [null, ''] },
  };
  const q = String(search || '').trim();
  if (q) query.name = { $regex: escapeRegex(q), $options: 'i' };
  return query;
};

const assignableColleges = async (req, excludeIds = [], search = '') => {
  const exclude = excludeIds.map((id) => asObjectId(id)).filter(Boolean);
  const query = realCampusQuery(search);
  if (exclude.length) query._id = { $nin: exclude };
  if (req.user?.permissions?.permission_type !== 'Admin') {
    const managed = await collegesForUser(req.user._id);
    query._id = query._id
      ? { ...query._id, $in: managed.map((college) => college._id) }
      : { $in: managed.map((college) => college._id) };
  }
  return College.find(query).select(CAMPUS_SELECT).sort({ name: 1 }).limit(500).lean();
};

const canControlCampus = (req, college) => {
  if (req.user?.permissions?.permission_type === 'Admin') return true;
  return userOnCollege(college, req.user._id);
};

const canAssignCampuses = (user) => user?.permissions?.permission_type === 'Admin';

const isMainInstituteAdmin = (user) => user?.permissions?.permission_type === 'Admin';

const sanitizeClubRoleFlags = (customPermissions = {}, { actorIsAdmin, previousCustom = {} } = {}) => {
  const next = { ...(customPermissions || {}) };
  if (!actorIsAdmin) {
    CLUB_ROLE_FLAGS.forEach((flag) => {
      next[flag] = Boolean(previousCustom[flag]);
    });
    next.club_permissions = cloneStoredClubPermissions(previousCustom.club_permissions);
    return next;
  }
  const selected = CLUB_ROLE_FLAGS.filter((flag) => next[flag]);
  if (selected.length > 1) {
    const keep = next.can_be_club_admin
      ? 'can_be_club_admin'
      : next.can_be_club_sse
        ? 'can_be_club_sse'
        : 'can_be_club_se';
    CLUB_ROLE_FLAGS.forEach((flag) => {
      next[flag] = flag === keep;
    });
  }
  const cmsRole = cmsRoleFromFlags(next);
  next.club_permissions = cmsRole
    ? sanitizeSavedClubPermissions(next.club_permissions, cmsRole)
    : [];
  return next;
};

const rejectUnauthorizedClubAccessChange = (req, res, incomingCustom, previousCustom, { isSelfEdit } = {}) => {
  const actorIsAdmin = isMainInstituteAdmin(req.user);
  if (actorIsAdmin && !isSelfEdit) return false;
  if (!clubAccessWouldChange(incomingCustom || {}, previousCustom || {})) return false;
  res.status(403).json({
    success: false,
    message: isSelfEdit
      ? 'You cannot change your own Club role or permissions.'
      : 'Only the main Institute Admin can assign Club roles and permissions.',
  });
  return true;
};

const clubStaffRoleLabel = (user) => {
  const type = user?.permissions?.permission_type;
  const custom = user?.permissions?.custom_permissions || {};
  if (type === 'Admin' || custom.can_be_club_admin) return 'Club Administrator';
  if (custom.can_be_club_sse) return 'Senior Sales Engineer';
  if (custom.can_be_club_se) return 'Sales Engineer';
  return '';
};

const isClubStaffUser = (user) => Boolean(clubStaffRoleLabel(user));

const requireCampusAssigner = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ success: false, message: 'Authentication required' });
  }
  if (!canAssignCampuses(req.user)) {
    return res.status(403).json({
      success: false,
      message: 'Only the main Institute Admin can assign Club campuses.',
    });
  }
  next();
};

const assignUserToCampus = async (collegeId, targetUserId) =>
  College.updateOne(
    { _id: collegeId, '_concernPerson._id': { $ne: targetUserId } },
    { $push: { _concernPerson: { _id: targetUserId, defaultAdmin: false } } }
  );

const unassignUserFromCampus = async (collegeId, targetUserId) =>
  College.updateOne(
    { _id: collegeId },
    { $pull: { _concernPerson: { _id: targetUserId } } }
  );

/**
 * @route   POST /api/users/add
 * @desc    Add new user
 * @access  Private (requires can_add_users permission)
 * 
 * 
 */

router.get('/', isCollege, async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(500, Math.max(1, parseInt(req.query.limit, 10) || 200));
    const user = req.user;
    const includeTeam = String(req.query.includeTeam || '') === '1';

    // Fast path: collect concern-person IDs, then one User.find (no N+1 team recursion).
    const colleges = await College.find({ '_concernPerson._id': user._id })
      .select('_concernPerson')
      .lean();

    const userIdSet = new Set();
    colleges.forEach((college) => {
      const rows = Array.isArray(college._concernPerson)
        ? college._concernPerson
        : college._concernPerson
          ? [college._concernPerson]
          : [];
      rows.forEach((row) => {
        const id = row?._id || row;
        if (id) userIdSet.add(String(id));
      });
    });

    const allUserIds = [...userIdSet].filter((id) => mongoose.Types.ObjectId.isValid(id));
    const totalCount = allUserIds.length;
    const start = (page - 1) * limit;
    const pageIds = allUserIds.slice(start, start + limit);

    let users = await User.find({ _id: { $in: pageIds } })
      .select('name email mobile designation permissions reporting_managers createdAt status my_team isDeleted')
      .sort({ name: 1 })
      .lean();

    // Preserve request order loosely by name already; optional heavy team expand only when asked.
    if (includeTeam) {
      users = await Promise.all(
        users.map(async (listedUser) => {
          const teamIds = await getAllTeamMembers(listedUser._id);
          return { ...listedUser, my_team: teamIds };
        })
      );
    }

    res.json({
      success: true,
      data: {
        users,
        pagination: {
          currentPage: page,
          totalPages: Math.max(1, Math.ceil(totalCount / limit)),
          totalUsers: totalCount,
          limit
        }
      }
    });

  } catch (err) {
    console.error('Error in GET /users:', err);
    res.status(500).json({
      success: false,
      message: "Server Error"
    });
  }
});

router.post('/add', [isCollege, checkPermission('can_add_users'), logUserActivity((req) => `Add user: ${req.body.name}`)], async (req, res) => {

  try {

    const {
      name,
      email,
      mobile,
      role_designation,
      description,
      reporting_managers,
      access_level,
      permissions,
      departments_access,
      projects_access,
      verticals_access,
      b2c_projects_access
    } = req.body;

    const user = req.user
    const college = user.college

    if (!college) {
      return res.status(400).json({
        status: false,
        message: 'College not found'
      });
    }

    // Basic validation
    if (!name || !email || !mobile || !role_designation || !access_level) {
      return res.status(400).json({
        success: false,
        message: 'Please provide all required fields: name, email, mobile, role_designation, access_level'
      });
    }

    // Email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid email address'
      });
    }

    // Mobile validation (10 digits)
    if (!/^[0-9]{10}$/.test(mobile.toString())) {
      return res.status(400).json({
        success: false,
        message: 'Mobile number must be exactly 10 digits'
      });
    }

    // Check if email already exists
    const existingUser = await User.findOne({
      email: email.toLowerCase(),
      role: 2,
      isDeleted: false
    });

    if (existingUser) {
      return res.status(400).json({
        success: false,
        message: 'User with this email already exists'
      });
    }

    // Check if mobile already exists
    const existingMobile = await User.findOne({
      mobile: parseInt(mobile),
      role: 2,
      isDeleted: false
    });

    if (existingMobile) {
      return res.status(400).json({
        success: false,
        message: 'User with this mobile number already exists'
      });
    }

    // Map access level to permissions (role will always be 2 for college users)
    let permissionType;
    let customPermissions = {};

    switch (access_level) {
      case 'admin':
        permissionType = 'Admin';
        customPermissions = {};
        break;

      case 'view_only':
        permissionType = 'View Only';
        customPermissions = {};
        break;

      case 'custom':
        permissionType = 'Custom';
        if (rejectUnauthorizedClubAccessChange(req, res, permissions || {}, {}, { isSelfEdit: false })) {
          return;
        }
        customPermissions = sanitizeClubRoleFlags(permissions || {}, {
          actorIsAdmin: isMainInstituteAdmin(user),
        });
        break;

      default:
        return res.status(400).json({
          success: false,
          message: 'Invalid access level. Must be admin, view_only, or custom'
        });
    }

    // Validate reporting managers if provided
    let validReportingManagers = [];
    if (reporting_managers && reporting_managers.length > 0) {
      const managers = await User.find({
        _id: { $in: reporting_managers },
        isDeleted: false,
        status: true
      });

      validReportingManagers = managers.map(manager => manager._id);

      if (validReportingManagers.length !== reporting_managers.length) {
        return res.status(400).json({
          success: false,
          message: 'One or more reporting managers not found or inactive'
        });
      }
    }

    // Validate department access IDs if provided
    let validDepartmentsAccess = [];
    if (departments_access && Array.isArray(departments_access) && departments_access.length > 0) {
      const validIds = departments_access.filter((id) => mongoose.Types.ObjectId.isValid(id));
      if (validIds.length > 0) {
        const departments = await B2BDepartment.find({
          _id: { $in: validIds },
          isActive: true
        }).select('_id');
        validDepartmentsAccess = departments.map((d) => d._id);
      }
    }

    // Validate project access IDs if provided
    let validProjectsAccess = [];
    if (projects_access && Array.isArray(projects_access) && projects_access.length > 0) {
      const validIds = projects_access.filter((id) => mongoose.Types.ObjectId.isValid(id));
      if (validIds.length > 0) {
        const projects = await B2BProject.find({
          _id: { $in: validIds },
          isActive: true
        }).select('_id');
        validProjectsAccess = projects.map((p) => p._id);
      }
    }

    // Validate B2C vertical access IDs if provided
    let validVerticalsAccess = [];
    if (verticals_access && Array.isArray(verticals_access) && verticals_access.length > 0) {
      const validIds = verticals_access.filter((id) => mongoose.Types.ObjectId.isValid(id));
      if (validIds.length > 0) {
        const verticals = await Vertical.find({
          _id: { $in: validIds },
          status: true
        }).select('_id');
        validVerticalsAccess = verticals.map((v) => v._id);
      }
    }

    // Validate B2C project access IDs if provided
    let validB2cProjectsAccess = [];
    if (b2c_projects_access && Array.isArray(b2c_projects_access) && b2c_projects_access.length > 0) {
      const validIds = b2c_projects_access.filter((id) => mongoose.Types.ObjectId.isValid(id));
      if (validIds.length > 0) {
        const projects = await Project.find({
          _id: { $in: validIds },
          status: 'active'
        }).select('_id');
        validB2cProjectsAccess = projects.map((p) => p._id);
      }
    }

    // Generate temporary password (shown once to the creator; never use a shared default)
    const temporaryPassword = await generatePassword();
    const currentUserId = req.user ? req.user.id : null;

    // Create user object (role is always 2 for college users)
    const newUser = new User({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      mobile: parseInt(mobile),
      designation: role_designation.trim(),
      description: description ? description.trim() : '',
      reporting_managers: validReportingManagers,
      departments_access: validDepartmentsAccess,
      projects_access: validProjectsAccess,
      verticals_access: validVerticalsAccess,
      b2c_projects_access: validB2cProjectsAccess,
      role: 2, // Always 2 for college users
      permissions: {
        permission_type: permissionType,
        custom_permissions: customPermissions
      },
      status: true,
      password: temporaryPassword,
      isDeleted: false,
      userAddedby: currentUserId
    });

    // Save user to database
    const savedUser = await newUser.save();

    validReportingManagers.map(async (manager) => {
      const managerUser = await User.findOne({ _id: manager });
      if (managerUser) {
        managerUser.my_team.push(savedUser._id);
        await managerUser.save();
      }
    });



    // Return success response (temporaryPassword only once — share with the new user securely)
    const userResponse = {
      id: savedUser._id,
      name: savedUser.name,
      email: savedUser.email,
      mobile: savedUser.mobile,
      designation: savedUser.designation,
      description: savedUser.description,
      role: savedUser.role,
      access_level: access_level,
      permission_type: permissionType,
      reporting_managers: validReportingManagers,
      departments_access: validDepartmentsAccess,
      projects_access: validProjectsAccess,
      verticals_access: validVerticalsAccess,
      b2c_projects_access: validB2cProjectsAccess,
      status: savedUser.status,
      created_at: savedUser.createdAt,
      temporaryPassword,
    };


    const updatedCollege = await College.findOneAndUpdate(
      { _id: college._id },
      { $push: { _concernPerson: { _id: savedUser._id, defaultAdmin: false } } },
      { new: true }
    )
    // console.log('updatedCollege', updatedCollege)

    res.status(200).json({
      status: true,
      message: `User "${name}" added successfully with ${access_level} access`,
      data: userResponse
    });

  } catch (error) {
    console.error('Add User Error:', error);

    if (error.name === 'ValidationError') {
      const validationErrors = Object.values(error.errors).map(err => err.message);
      return res.status(400).json({
        status: false,
        message: 'Validation failed',
        errors: validationErrors
      });
    }

    if (error.code === 11000) {
      const field = Object.keys(error.keyPattern)[0];
      return res.status(400).json({
        success: false,
        message: `User with this ${field} already exists`
      });
    }

    res.status(500).json({
      success: false,
      message: 'Internal server error while adding user',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

//update User

router.post('/update/:userId', [isCollege, checkPermission('can_update_users'), logUserActivity((req) => `Update user: ${req.body.name}`)], async (req, res) => {
  try {

    let body = req.body;

    body.permission = body.permissions;
    // console.log(body, 'body')


    let user = req.user
    let { userId } = req.params;
    if (!userId) {
      return res.status(400).json({
        success: false,
        message: 'User ID is required'
      });
    }
    if (typeof userId === 'string') {
      userId = new mongoose.Types.ObjectId(userId);
    }

    let editUser = await User.findById(userId);
    if (!editUser) {
      return res.status(400).json({
        success: false,
        message: 'User not found'
      });
    }


    if (body.email) {

      // Email validation
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(body.email)) {
        return res.status(400).json({
          success: false,
          message: 'Please provide a valid email address'
        });
      }
    }

    if (body.mobile) {
      // Mobile validation (10 digits)
      if (!/^[0-9]{10}$/.test(body.mobile.toString())) {
        return res.status(400).json({
          success: false,
          message: 'Mobile number must be exactly 10 digits'
        });
      }
    }

    // Check if email already exists

    if (body.email && body.email !== editUser.email) {
      const existingUser = await User.findOne({
        email: body.email.toLowerCase(),
        role: 2,
        isDeleted: false,
        _id: { $ne: userId }
      });

      if (existingUser) {
        return res.status(400).json({
          success: false,
          message: 'User with this email already exists'
        });
      }
    }


    if (body.mobile && body.mobile !== editUser.mobile) {
      // Check if mobile already exists
      const existingMobile = await User.findOne({
        mobile: parseInt(body.mobile),
        role: 2,
        isDeleted: false,
        _id: { $ne: userId }
      });

      if (existingMobile) {
        return res.status(400).json({
          success: false,
          message: 'User with this mobile number already exists'
        });
      }


    }

    // Map access level to permissions (role will always be 2 for college users)


    if (body.access_level) {

      switch (body.access_level) {
        case 'admin':
          body.permissions = {}
          body.permissions.permission_type = 'Admin';
          body.permissions.custom_permissions = {};
          break;

        case 'view_only':
          body.permissions = {}
          body.permissions.permission_type = 'View Only';
          body.permissions.custom_permissions = {};
          break;

        case 'custom': {
          const incomingCustom = body.permission || body.permissions || {};
          const previousCustom = editUser.permissions?.custom_permissions || {};
          const isSelfEdit = String(editUser._id) === String(user._id);
          if (rejectUnauthorizedClubAccessChange(req, res, incomingCustom, previousCustom, { isSelfEdit })) {
            return;
          }
          body.permissions = {}
          body.permissions.permission_type = 'Custom';
          body.permissions.custom_permissions = sanitizeClubRoleFlags(incomingCustom, {
            actorIsAdmin: isMainInstituteAdmin(user) && !isSelfEdit,
            previousCustom,
          });
          break;
        }

        default:
          return res.status(400).json({
            success: false,
            message: 'Invalid access level. Must be admin, view_only, or custom'
          });
      }
      delete body.access_level;
    }

    if (body.reporting_managers) {
      const oldReportingManagers = editUser.reporting_managers.map(manager => manager.toString());
      const newReportingManagers = body.reporting_managers.map(manager => manager.toString());

      const removedManagers = oldReportingManagers.filter(manager =>
        !newReportingManagers.includes(manager)  // Ensure you're comparing the correct format (e.g., ObjectId as string)
      );

      // console.log('Removed Managers:', removedManagers);

      for (let removedManager of removedManagers) {
        removedManager = new mongoose.Types.ObjectId(removedManager);
        await User.updateOne(
          { _id: removedManager },  // Find the manager by ID
          { $pull: { my_team: userId } }  // Remove the userId from the 'my_team' array
        );
      }

      body.reporting_managers = await Promise.all(
        body.reporting_managers.map(async (manager) => {
          // Always convert to ObjectId if string
          if (typeof manager === 'string') {
            manager = new mongoose.Types.ObjectId(manager);
          }

          // console.log('manager', manager)
          // console.log('userId', userId)

          // Update the reporting manager and add userId to their my_team array if it's not already there
          const updateMyTeam = await User.findOneAndUpdate(
            { _id: manager },
            { $addToSet: { my_team: userId } },  // Using $addToSet to avoid duplicates
            { new: true }
          );


          return updateMyTeam._id;
        })
      );
    }

    // Validate / normalize department access if provided
    if (body.departments_access !== undefined) {
      if (!Array.isArray(body.departments_access)) {
        body.departments_access = [];
      } else {
        const validIds = body.departments_access.filter((id) => mongoose.Types.ObjectId.isValid(id));
        if (validIds.length > 0) {
          const departments = await B2BDepartment.find({
            _id: { $in: validIds },
            isActive: true
          }).select('_id');
          body.departments_access = departments.map((d) => d._id);
        } else {
          body.departments_access = [];
        }
      }
    }

    // Validate / normalize project access if provided
    if (body.projects_access !== undefined) {
      if (!Array.isArray(body.projects_access)) {
        body.projects_access = [];
      } else {
        const validIds = body.projects_access.filter((id) => mongoose.Types.ObjectId.isValid(id));
        if (validIds.length > 0) {
          const projects = await B2BProject.find({
            _id: { $in: validIds },
            isActive: true
          }).select('_id');
          body.projects_access = projects.map((p) => p._id);
        } else {
          body.projects_access = [];
        }
      }
    }

    // Validate / normalize B2C vertical access if provided
    if (body.verticals_access !== undefined) {
      if (!Array.isArray(body.verticals_access)) {
        body.verticals_access = [];
      } else {
        const validIds = body.verticals_access.filter((id) => mongoose.Types.ObjectId.isValid(id));
        if (validIds.length > 0) {
          const verticals = await Vertical.find({
            _id: { $in: validIds },
            status: true
          }).select('_id');
          body.verticals_access = verticals.map((v) => v._id);
        } else {
          body.verticals_access = [];
        }
      }
    }

    // Validate / normalize B2C project access if provided
    if (body.b2c_projects_access !== undefined) {
      if (!Array.isArray(body.b2c_projects_access)) {
        body.b2c_projects_access = [];
      } else {
        const validIds = body.b2c_projects_access.filter((id) => mongoose.Types.ObjectId.isValid(id));
        if (validIds.length > 0) {
          const projects = await Project.find({
            _id: { $in: validIds },
            status: 'active'
          }).select('_id');
          body.b2c_projects_access = projects.map((p) => p._id);
        } else {
          body.b2c_projects_access = [];
        }
      }
    }

    // Generate temporary password
    const currentUserId = req.user ? req.user.id : null;

    if (currentUserId) {
      body.userUpdatedby = currentUserId;
    }




    // Save user to database
    const updatedUser = await User.findByIdAndUpdate(
      userId,
      { $set: body },
      { new: true }
    );

    res.status(200).json({
      status: true,
      message: `User "${body.name}" updated successfully with ${body.permission.permissionType} access`,
      data: updatedUser
    });

  } catch (error) {
    console.error('Update User Error:', error);

    if (error.name === 'ValidationError') {
      const validationErrors = Object.values(error.errors).map(err => err.message);
      return res.status(400).json({
        status: false,
        message: 'Validation failed',
        errors: validationErrors
      });
    }

    if (error.code === 11000) {
      const field = Object.keys(error.keyPattern)[0];
      return res.status(400).json({
        success: false,
        message: `User with this ${field} already exists`
      });
    }

    res.status(500).json({
      success: false,
      message: 'Internal server error while updating user',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});


router.get('/reporting-managers', checkPermission('can_view_users'), async (req, res) => {
  try {
    const users = await User.find({
      status: true,
      isDeleted: false
    })
      .select('name email designation mobile')
      .sort({ name: 1 });

    const formattedUsers = users.map(user => ({
      user_id: user._id,
      name: user.name,
      email: user.email,
      designation: user.designation,
      mobile: user.mobile
    }));

    res.status(200).json({
      success: true,
      data: formattedUsers
    });

  } catch (error) {
    console.error('Get Reporting Managers Error:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching reporting managers'
    });
  }
});



router.put('/:userId/status', [isCollege, checkPermission('can_edit_users')], async (req, res) => {
  try {
    const { userId } = req.params;
    const { status } = req.body;

    if (!['active', 'inactive'].includes(status)) {
      return res.status(400).json({
        success: false,
        message: 'Status must be either active or inactive'
      });
    }

    const user = await User.findOneAndUpdate(
      { _id: userId, isDeleted: false },
      {
        status: status === 'active',
        userUpdatedby: req.user ? req.user.id : null
      },
      { new: true }
    ).select('-password -authTokens');

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    res.status(200).json({
      success: true,
      message: `User status updated to ${status}`,
      data: {
        id: user._id,
        name: user.name,
        status: user.status ? 'active' : 'inactive'
      }
    });

  } catch (error) {
    console.error('Update User Status Error:', error);
    res.status(500).json({
      success: false,
      message: 'Error updating user status'
    });
  }
});

/**
 * @route   DELETE /api/users/:userId
 * @desc    Soft delete user
 * @access  Private (requires can_delete_users permission)
 */
router.delete('/:userId', [isCollege, checkPermission('can_delete_users'), logUserActivity((req) => `Delete user: ${req.body.name}`)], async (req, res) => {
  try {
    let { userId } = req.params;
    if (typeof userId === 'string') {
      userId = new mongoose.Types.ObjectId(userId);
    }
    // Remove this user from other users' reporting_managers arrays
    await User.updateMany(
      { reporting_managers: userId },
      { $pull: { reporting_managers: userId } }
    );

    const user = await User.findOneAndUpdate(
      { _id: userId, isDeleted: false },
      {
        isDeleted: true,
        status: false,
        userUpdatedby: req.user.id
      },
      { new: true }
    ).select('name email');

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    res.status(200).json({
      success: true,
      message: `User "${user.name}" deleted successfully`,
      data: {
        id: user._id,
        name: user.name,
        email: user.email
      }
    });

  } catch (error) {
    console.error('Delete User Error:', error);
    res.status(500).json({
      success: false,
      message: 'Error deleting user'
    });
  }
});

router.post('/restore/:userId', [isCollege, checkPermission('can_delete_users'), logUserActivity((req) => `Restore user: ${req.body.name}`)], async (req, res) => {
  try {
    let { userId } = req.params;
    // console.log('userId', userId)
    if (typeof userId === 'string') {
      userId = new mongoose.Types.ObjectId(userId);
    }
    const user = await User.findOneAndUpdate(
      { _id: userId, isDeleted: true },
      { isDeleted: false, status: true, userUpdatedby: req.user.id },
      { new: true }
    );
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }
    res.status(200).json({
      success: true,
      message: `User "${user.name}" restored successfully`,
      data: user
    });
  } catch (error) {
    console.error('Restore User Error:', error);
  }
});

/**
 * @route   GET /api/users/permissions/matrix
 * @desc    Get permissions matrix for all users
 * @access  Private (requires can_view_users permission)
 */
router.get('/permissions/matrix', checkPermission('can_view_users'), async (req, res) => {
  try {
    const users = await User.find({
      isDeleted: false,
      status: true
    })
      .select('name email designation role permissions')
      .sort({ name: 1 });

    const permissionsList = [
      'can_view_leads', 'can_add_leads', 'can_edit_leads', 'can_assign_leads', 'can_delete_leads',
      'can_view_kyc', 'can_verify_reject_kyc', 'can_request_kyc',
      'can_view_training', 'can_add_vertical', 'can_add_project', 'can_add_center',
      'can_add_course', 'can_add_batch', 'can_assign_batch',
      'can_be_academic_coordinator', 'can_be_senior_trainer', 'can_be_trainer', 'can_be_mis',
      'can_view_users', 'can_add_users', 'can_edit_users', 'can_delete_users', 'can_manage_roles',
      'can_bulk_import', 'can_bulk_export', 'can_bulk_update', 'can_bulk_delete', 'can_bulk_communication'
    ];

    const matrix = users.map(user => {
      const userPermissions = {};

      permissionsList.forEach(permission => {
        userPermissions[permission] = hasPermission(user, permission);
      });

      return {
        id: user._id,
        name: user.name,
        email: user.email,
        designation: user.designation,
        role: user.role,
        access_level: user.permissions?.permission_type === 'Admin' ? 'admin' :
          user.permissions?.permission_type === 'View Only' ? 'view_only' : 'custom',
        permissions: userPermissions
      };
    });

    res.status(200).json({
      success: true,
      data: {
        users: matrix,
        permission_list: permissionsList
      }
    });

  } catch (error) {
    console.error('Get Permissions Matrix Error:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching permissions matrix'
    });
  }
});

router.post('/reset-password', async (req, res) => {
  try {
    const { module, userInput, password } = req.body;

    // console.log('userInput', userInput, 'module', module)
    let user = null;
    const isMobile = /^\d{10}$/.test(userInput); // 10 digit check

    if (isMobile) {
      user = await User.findOne({ mobile: parseInt(userInput), role: 2 });
    } else {
      user = await User.findOne({ email: userInput.toLowerCase(), role: 2 });
    }

    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    user.password = password;
    await user.save();
    res.json({
      status: true,
      message: 'Password reset successfully',
      data: user
    });
  } catch (err) {
    console.error('Error in POST /add-user:', err);
    res.status(500).json({
      status: false,
      message: "Server Error"
    });
  }
});
router.post('/reset-trainer-password', async (req, res) => {
  try {
    const { module, userInput, password } = req.body;

    // console.log('userInput', userInput, 'module', module)
    let user = null;
    const isMobile = /^\d{10}$/.test(userInput); // 10 digit check

    if (isMobile) {
      user = await User.findOne({ mobile: parseInt(userInput), role: 4 });
    } else {
      user = await User.findOne({ email: userInput.toLowerCase(), role: 4 });
    }

    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    user.password = password;
    await user.save();
    res.json({
      status: true,
      message: 'Password reset successfully',
      data: user
    });
  } catch (err) {
    console.error('Error in POST /add-user:', err);
    res.status(500).json({
      status: false,
      message: "Server Error"
    });
  }
});

router.get('/users-details/:userId', [isCollege, checkPermission('can_view_users')], async (req, res) => {
  try {
    const { userId } = req.params;

    let user = await User.findOne({
      _id: userId,
    })
    const my_team = await getAllTeamMembers(userId)
    // console.log('my_team', my_team)
    user.my_team = my_team
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }
    const data = user.toObject ? user.toObject() : user;
    data.my_team = my_team;
    if (data.permissions?.custom_permissions) {
      data.permissions.custom_permissions = presentClubPermissions(data.permissions.custom_permissions);
    }
    res.status(200).json({
      status: true,
      data
    });
  } catch (error) {
    console.error('Get User Details Error:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching user details'
    });
  }
});


router.post("/addSource", isCollege, async (req, res) => {
  try {
  
    const { name, mobile } = req.body;
    // console.log("source data" , req.body)
    const source = new Source({ name, mobile });
    // console.log("source" , source)
    await source.save();
    res.status(200).json({
      success: true,
      message: 'Source added successfully',
      data: source
    });
  } catch (error) {
    console.log(error);
  }
});

router.get('/sources', isCollege, async (req, res) => {
  try {
    const sources = await Source.find({});
    res.status(200).json({
      success: true,
      data: sources
    });
  } catch (error) {
    console.log(error);
  }
});

router.put('/updateSource/:sourceId', isCollege, async (req, res) => {
  try {
    const { sourceId } = req.params;
    const { name, mobile } = req.body;
    const source = await Source.findByIdAndUpdate(sourceId, { name, mobile }, { new: true });
    res.status(200).json({
      success: true,
      message: 'Source updated successfully',
      data: source
    });
  } catch (error) {
    console.log(error);
  }
});

router.post("/addPartner", isCollege, async (req, res) => {
  try {
    const { name } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Partner name is required',
      });
    }

    const partner = new Partner({ name: name.trim() });
    await partner.save();

    res.status(200).json({
      success: true,
      message: 'Partner added successfully',
      data: partner,
    });
  } catch (error) {
    console.error('Add Partner Error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to add partner',
    });
  }
});

router.get('/partners', isCollege, async (req, res) => {
  try {
    const partners = await Partner.find({}).sort({ createdAt: -1 });
    res.status(200).json({
      success: true,
      data: partners,
    });
  } catch (error) {
    console.error('Get Partners Error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch partners',
    });
  }
});

router.put('/updatePartner/:partnerId', isCollege, async (req, res) => {
  try {
    const { partnerId } = req.params;
    const { name, status } = req.body;

    const updateData = {};
    if (name !== undefined) updateData.name = name;
    if (status !== undefined) updateData.status = status;

    const partner = await Partner.findByIdAndUpdate(partnerId, updateData, { new: true });

    if (!partner) {
      return res.status(404).json({
        success: false,
        message: 'Partner not found',
      });
    }

    res.status(200).json({
      success: true,
      message: 'Partner updated successfully',
      data: partner,
    });
  } catch (error) {
    console.error('Update Partner Error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update partner',
    });
  }
});

router.get('/b2b-users', isCollege, async (req, res) => {

  try {

    const user = req.user;
    console.log('👥 [BACKEND] /b2b-users - Request from user:', {
      userId: user._id.toString(),
      userName: user.name,
      permissionType: user.permissions?.permission_type
    });

    // Find college where current user is concern person
    const college = await College.findOne({ "_concernPerson._id": new mongoose.Types.ObjectId(user._id) });
    
    if (!college) {
      console.log('⚠️ [BACKEND] No college found for user');
      return res.status(200).json({
        success: true,
        data: []
      });
    }

    console.log('🏫 [BACKEND] College found:', {
      collegeId: college._id.toString(),
      concernPersonsCount: college._concernPerson?.length || 0
    });

    // Get all concern persons from college
    const concernPersonIds = college._concernPerson?.map(cp => cp._id) || [];
    console.log('👤 [BACKEND] Concern Person IDs:', concernPersonIds.map(id => id.toString()));

    // Fetch all users who are concern persons
    const allConcernPersons = await User.find({
      _id: { $in: concernPersonIds },
      status: true,
      isDeleted: false
    }).select('_id name email permissions status departments_access projects_access').lean();

    console.log('📋 [BACKEND] All Concern Persons:', {
      total: allConcernPersons.length,
      users: allConcernPersons.map(u => ({
        id: u._id.toString(),
        name: u.name,
        hasPermission: u.permissions?.custom_permissions?.can_view_leads_b2b || false,
        permissionType: u.permissions?.permission_type,
        isAdmin: u.permissions?.permission_type === 'Admin'
      }))
    });

    // Filter: Users with can_view_leads_b2b permission OR Admin users
    const finalUsers = allConcernPersons
      .filter(u => {
        const hasPermission = u.permissions?.custom_permissions?.can_view_leads_b2b || false;
        const isAdmin = u.permissions?.permission_type === 'Admin';
        return hasPermission || isAdmin;
      })
      .map(u => ({
        _id: u._id,
        name: u.name,
        permission_type: u.permissions?.permission_type || 'Custom',
        departments_access: u.departments_access || [],
        projects_access: u.projects_access || []
      }));

    console.log('✅ [BACKEND] Filtered Users (can_view_leads_b2b OR Admin):', {
      total: finalUsers.length,
      users: finalUsers.map(u => ({
        id: u._id.toString(),
        name: u.name
      }))
    });

    console.log('📊 [BACKEND] Final Users List:', {
      total: finalUsers.length,
      users: finalUsers.map(u => ({
        id: u._id.toString(),
        name: u.name
      }))
    });

    res.status(200).json({
      success: true,
      data: finalUsers
    });

  }

  catch (err) {

    console.error('❌ [BACKEND] Error fetching b2b users:', err);

    res.status(500).json({
      success: false,
      message: 'Error fetching b2b users'
    });
  }
});

router.get('/training-role-users', isCollege, async (req, res) => {
  try {
    const user = req.user;
    const roleType = String(req.query.roleType || '').toLowerCase();

    // Session assign dropdown needs Trainer OR Senior Trainer ticks.
    // Do not auto-include Admin users — only the explicit role checkboxes count.
    const permissionKeysByRole = {
      senior: ['can_be_senior_trainer'],
      trainer: ['can_be_trainer', 'can_be_senior_trainer'],
      session: ['can_be_trainer', 'can_be_senior_trainer'],
      academic: ['can_be_academic_coordinator'],
      coordinator: ['can_be_academic_coordinator'],
      mis: ['can_be_mis'],
    };

    const permissionKeys = permissionKeysByRole[roleType];
    if (!permissionKeys) {
      return res.status(400).json({
        success: false,
        message: 'roleType must be "senior", "trainer", "session", "academic", or "mis"',
      });
    }

    const college = await College.findOne({
      '_concernPerson._id': new mongoose.Types.ObjectId(user._id),
    });

    if (!college) {
      return res.status(200).json({ success: true, data: [] });
    }

    const concernPersonIds = college._concernPerson?.map((cp) => cp._id) || [];
    const roleFilter = permissionKeys.length === 1
      ? { [`permissions.custom_permissions.${permissionKeys[0]}`]: true }
      : { $or: permissionKeys.map((key) => ({ [`permissions.custom_permissions.${key}`]: true })) };

    const statusQuery = String(req.query.status || 'all').toLowerCase();
    const statusFilter = statusQuery === 'active'
      ? { status: true }
      : statusQuery === 'inactive'
        ? { status: false }
        : {};

    const concernPersons = await User.find({
      _id: { $in: concernPersonIds },
      role: 2,
      isDeleted: false,
      ...statusFilter,
      ...roleFilter,
    })
      .select('_id name email mobile designation status')
      .sort({ name: 1 })
      .lean();

    const filtered = concernPersons.map((u) => ({
      _id: u._id,
      name: u.name,
      email: u.email,
      mobile: u.mobile,
      designation: u.designation || '',
      status: u.status ? 'active' : 'inactive',
    }));

    return res.status(200).json({
      success: true,
      data: filtered,
      count: filtered.length,
    });
  } catch (err) {
    console.error('Error fetching training-role-users:', err);
    return res.status(500).json({
      success: false,
      message: 'Error fetching training role users',
    });
  }
});

module.exports = router;