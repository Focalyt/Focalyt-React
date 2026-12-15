const express = require('express');
const mongoose = require('mongoose');
const {
  isCompany,
  checkCompanyPermission,
  hasCompanyPermission,
  findCompanyByUserId,
  generatePassword,
  getAllTeamMembers,
} = require('../../../helpers');
const { User, Company } = require('../../models');

const router = express.Router();

const COMPANY_CUSTOM_KEYS = [
  'can_view_jobs',
  'can_add_jobs',
  'can_edit_jobs',
  'can_delete_jobs',
  'can_view_candidates',
  'can_search_candidates',
  'can_view_interested_candidates',
  'can_view_nearby_candidates',
  'can_shortlist_candidates',
  'can_unmask_candidates',
  'can_manage_company_status',
  'can_manage_company_milestones',
  'can_view_notifications',
  'can_view_coins',
  'can_view_users',
  'can_add_users',
  'can_edit_users',
  'can_delete_users',
];

function pickCustomPermissions(source = {}) {
  const out = {};
  COMPANY_CUSTOM_KEYS.forEach((key) => {
    out[key] = source[key] === true;
  });
  return out;
}

function mapAccessLevel(access_level, permissions) {
  switch (access_level) {
    case 'admin':
      return { permissionType: 'Admin', customPermissions: {} };
    case 'view_only':
      return { permissionType: 'View Only', customPermissions: {} };
    case 'custom':
      return {
        permissionType: 'Custom',
        customPermissions: pickCustomPermissions(permissions || {}),
      };
    default:
      return null;
  }
}

function companyMemberIds(company) {
  const ids = new Set();
  if (company?._concernPerson) ids.add(String(company._concernPerson));
  (company?.companyUsers || []).forEach((entry) => {
    if (entry?._id) ids.add(String(entry._id));
  });
  return [...ids];
}

async function ensureCompanyUsersBackfill(company) {
  if (!company) return company;
  if (company._concernPerson) {
    const exists = (company.companyUsers || []).some(
      (entry) => String(entry._id) === String(company._concernPerson)
    );
    if (!exists) {
      await Company.findByIdAndUpdate(company._id, {
        $addToSet: {
          companyUsers: { _id: company._concernPerson, defaultAdmin: true },
        },
      });
      return findCompanyByUserId(company._concernPerson);
    }
  }
  return company;
}

function isDefaultAdmin(company, userId) {
  if (String(company?._concernPerson) === String(userId)) return true;
  return (company?.companyUsers || []).some(
    (entry) => String(entry._id) === String(userId) && entry.defaultAdmin === true
  );
}

// Current user's permissions (sidebar / runtime refresh)
router.get('/permission', isCompany, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select(
      'permissions reporting_managers my_team designation name email mobile'
    );
    return res.status(200).json({
      status: true,
      data: {
        permissions: user?.permissions || { permission_type: 'Admin' },
        reporting_managers: user?.reporting_managers || [],
        my_team: user?.my_team || [],
        companyId: req.company?._id,
        companyName: req.company?.name,
        defaultAdmin: isDefaultAdmin(req.company, req.user._id),
      },
    });
  } catch (error) {
    console.error('Company permission fetch error:', error);
    return res.status(500).json({ status: false, message: 'Failed to fetch permissions' });
  }
});

// List company users
router.get('/', [isCompany, checkCompanyPermission('can_view_users')], async (req, res) => {
  try {
    let company = req.company || (await findCompanyByUserId(req.user._id));
    company = await ensureCompanyUsersBackfill(company);
    if (!company) {
      return res.status(404).json({ status: false, message: 'Company not found' });
    }

    const memberIds = companyMemberIds(company);
    const users = await User.find({
      _id: { $in: memberIds },
      role: 1,
      isDeleted: { $ne: true },
    })
      .select(
        'name email mobile designation description status permissions reporting_managers my_team createdAt updatedAt'
      )
      .populate('reporting_managers', 'name email mobile')
      .lean();

    const data = users.map((u) => ({
      ...u,
      role_designation: u.designation,
      access_level:
        u.permissions?.permission_type === 'Admin'
          ? 'admin'
          : u.permissions?.permission_type === 'View Only'
            ? 'view_only'
            : 'custom',
      defaultAdmin: isDefaultAdmin(company, u._id),
    }));

    return res.status(200).json({ status: true, data });
  } catch (error) {
    console.error('List company users error:', error);
    return res.status(500).json({ status: false, message: 'Failed to list users' });
  }
});

// User details
router.get(
  '/users-details/:userId',
  [isCompany, checkCompanyPermission('can_view_users')],
  async (req, res) => {
    try {
      const company = req.company || (await findCompanyByUserId(req.user._id));
      if (!company) {
        return res.status(404).json({ status: false, message: 'Company not found' });
      }

      const memberIds = companyMemberIds(company);
      if (!memberIds.includes(String(req.params.userId))) {
        return res.status(404).json({ status: false, message: 'User not found in this company' });
      }

      const user = await User.findOne({
        _id: req.params.userId,
        role: 1,
        isDeleted: { $ne: true },
      })
        .select(
          'name email mobile designation description status permissions reporting_managers my_team createdAt'
        )
        .populate('reporting_managers', 'name email mobile')
        .lean();

      if (!user) {
        return res.status(404).json({ status: false, message: 'User not found' });
      }

      return res.status(200).json({
        status: true,
        data: {
          ...user,
          role_designation: user.designation,
          access_level:
            user.permissions?.permission_type === 'Admin'
              ? 'admin'
              : user.permissions?.permission_type === 'View Only'
                ? 'view_only'
                : 'custom',
          defaultAdmin: isDefaultAdmin(company, user._id),
        },
      });
    } catch (error) {
      console.error('Company user details error:', error);
      return res.status(500).json({ status: false, message: 'Failed to fetch user' });
    }
  }
);

// Add user
router.post('/add', [isCompany, checkCompanyPermission('can_add_users')], async (req, res) => {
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
    } = req.body;

    const company = req.company || (await findCompanyByUserId(req.user._id));
    if (!company) {
      return res.status(404).json({ status: false, message: 'Company not found' });
    }

    if (!name || !email || !mobile || !role_designation || !access_level) {
      return res.status(400).json({
        status: false,
        message:
          'Please provide all required fields: name, email, mobile, role_designation, access_level',
      });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({ status: false, message: 'Please provide a valid email address' });
    }
    if (!/^[0-9]{10}$/.test(String(mobile))) {
      return res.status(400).json({ status: false, message: 'Mobile number must be exactly 10 digits' });
    }

    const mapped = mapAccessLevel(access_level, permissions);
    if (!mapped) {
      return res.status(400).json({
        status: false,
        message: 'Invalid access level. Must be admin, view_only, or custom',
      });
    }

    const existingEmail = await User.findOne({
      email: email.toLowerCase(),
      role: 1,
      isDeleted: false,
    });
    if (existingEmail) {
      return res.status(400).json({ status: false, message: 'User with this email already exists' });
    }

    const existingMobile = await User.findOne({
      mobile: parseInt(mobile, 10),
      role: 1,
      isDeleted: false,
    });
    if (existingMobile) {
      return res
        .status(400)
        .json({ status: false, message: 'User with this mobile number already exists' });
    }

    const memberIds = companyMemberIds(company);
    let validReportingManagers = [];
    if (Array.isArray(reporting_managers) && reporting_managers.length > 0) {
      const managers = await User.find({
        _id: { $in: reporting_managers },
        role: 1,
        isDeleted: false,
        status: true,
      }).select('_id');
      validReportingManagers = managers
        .map((m) => m._id)
        .filter((id) => memberIds.includes(String(id)));
    }

    const temporaryPassword = await generatePassword();
    const newUser = new User({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      mobile: parseInt(mobile, 10),
      designation: role_designation.trim(),
      description: description ? description.trim() : '',
      reporting_managers: validReportingManagers,
      role: 1,
      permissions: {
        permission_type: mapped.permissionType,
        custom_permissions: mapped.customPermissions,
      },
      status: true,
      password: temporaryPassword,
      isDeleted: false,
      userAddedby: req.user._id,
    });

    const savedUser = await newUser.save();

    await Promise.all(
      validReportingManagers.map(async (managerId) => {
        await User.findByIdAndUpdate(managerId, {
          $addToSet: { my_team: savedUser._id },
        });
      })
    );

    await Company.findByIdAndUpdate(company._id, {
      $addToSet: { companyUsers: { _id: savedUser._id, defaultAdmin: false } },
    });

    return res.status(200).json({
      status: true,
      message: `User "${name}" added successfully with ${access_level} access`,
      data: {
        id: savedUser._id,
        name: savedUser.name,
        email: savedUser.email,
        mobile: savedUser.mobile,
        designation: savedUser.designation,
        access_level,
        permission_type: mapped.permissionType,
        reporting_managers: validReportingManagers,
        temporaryPassword,
      },
    });
  } catch (error) {
    console.error('Add company user error:', error);
    return res.status(500).json({ status: false, message: 'Failed to add user' });
  }
});

// Update user
router.post(
  '/update/:userId',
  [isCompany, checkCompanyPermission('can_edit_users')],
  async (req, res) => {
    try {
      const company = req.company || (await findCompanyByUserId(req.user._id));
      if (!company) {
        return res.status(404).json({ status: false, message: 'Company not found' });
      }

      const memberIds = companyMemberIds(company);
      if (!memberIds.includes(String(req.params.userId))) {
        return res.status(404).json({ status: false, message: 'User not found in this company' });
      }

      const editUser = await User.findOne({
        _id: req.params.userId,
        role: 1,
        isDeleted: { $ne: true },
      });
      if (!editUser) {
        return res.status(404).json({ status: false, message: 'User not found' });
      }

      const {
        name,
        email,
        mobile,
        role_designation,
        description,
        reporting_managers,
        access_level,
        permissions,
        status,
      } = req.body;

      if (name) editUser.name = name.trim();
      if (role_designation) editUser.designation = role_designation.trim();
      if (description !== undefined) editUser.description = String(description).trim();
      if (status !== undefined) editUser.status = status === true || status === 'active';

      if (email) {
        const emailTaken = await User.findOne({
          email: email.toLowerCase().trim(),
          role: 1,
          isDeleted: false,
          _id: { $ne: editUser._id },
        });
        if (emailTaken) {
          return res.status(400).json({ status: false, message: 'Email already in use' });
        }
        editUser.email = email.toLowerCase().trim();
      }

      if (mobile) {
        if (!/^[0-9]{10}$/.test(String(mobile))) {
          return res
            .status(400)
            .json({ status: false, message: 'Mobile number must be exactly 10 digits' });
        }
        const mobileTaken = await User.findOne({
          mobile: parseInt(mobile, 10),
          role: 1,
          isDeleted: false,
          _id: { $ne: editUser._id },
        });
        if (mobileTaken) {
          return res.status(400).json({ status: false, message: 'Mobile already in use' });
        }
        editUser.mobile = parseInt(mobile, 10);
      }

      if (access_level) {
        const mapped = mapAccessLevel(access_level, permissions);
        if (!mapped) {
          return res.status(400).json({ status: false, message: 'Invalid access level' });
        }
        // Protect default admin from being demoted accidentally unless actor is also default admin
        if (
          isDefaultAdmin(company, editUser._id) &&
          mapped.permissionType !== 'Admin' &&
          !isDefaultAdmin(company, req.user._id)
        ) {
          return res.status(403).json({
            status: false,
            message: 'Only a default admin can change the main company admin access level',
          });
        }
        const previousCustom = editUser.permissions?.custom_permissions || {};
        editUser.permissions = {
          permission_type: mapped.permissionType,
          custom_permissions:
            mapped.permissionType === 'Custom'
              ? {
                  ...mapped.customPermissions,
                  can_view_ongoing_hiring: !!previousCustom.can_view_ongoing_hiring,
                  can_manage_hiring_status: !!previousCustom.can_manage_hiring_status,
                }
              : mapped.customPermissions,
        };
      } else if (permissions && editUser.permissions?.permission_type === 'Custom') {
        const previousCustom = editUser.permissions?.custom_permissions || {};
        editUser.permissions.custom_permissions = {
          ...pickCustomPermissions(permissions),
          can_view_ongoing_hiring: !!previousCustom.can_view_ongoing_hiring,
          can_manage_hiring_status: !!previousCustom.can_manage_hiring_status,
        };
      }

      if (Array.isArray(reporting_managers)) {
        const previousManagers = (editUser.reporting_managers || []).map(String);
        const managers = await User.find({
          _id: { $in: reporting_managers },
          role: 1,
          isDeleted: false,
          status: true,
        }).select('_id');
        const validReportingManagers = managers
          .map((m) => m._id)
          .filter((id) => memberIds.includes(String(id)) && String(id) !== String(editUser._id));

        // Remove from old managers' my_team
        await User.updateMany(
          { _id: { $in: previousManagers } },
          { $pull: { my_team: editUser._id } }
        );
        // Add to new managers' my_team
        await User.updateMany(
          { _id: { $in: validReportingManagers } },
          { $addToSet: { my_team: editUser._id } }
        );
        editUser.reporting_managers = validReportingManagers;
      }

      editUser.userUpdatedby = req.user._id;
      await editUser.save();

      return res.status(200).json({
        status: true,
        message: 'User updated successfully',
        data: {
          id: editUser._id,
          name: editUser.name,
          permissions: editUser.permissions,
        },
      });
    } catch (error) {
      console.error('Update company user error:', error);
      return res.status(500).json({ status: false, message: 'Failed to update user' });
    }
  }
);

// Soft delete
router.delete(
  '/:userId',
  [isCompany, checkCompanyPermission('can_delete_users')],
  async (req, res) => {
    try {
      const company = req.company || (await findCompanyByUserId(req.user._id));
      if (!company) {
        return res.status(404).json({ status: false, message: 'Company not found' });
      }

      if (isDefaultAdmin(company, req.params.userId)) {
        return res.status(403).json({
          status: false,
          message: 'Cannot delete the default company admin',
        });
      }

      const memberIds = companyMemberIds(company);
      if (!memberIds.includes(String(req.params.userId))) {
        return res.status(404).json({ status: false, message: 'User not found in this company' });
      }

      await User.findByIdAndUpdate(req.params.userId, {
        isDeleted: true,
        status: false,
        userUpdatedby: req.user._id,
      });

      await Company.findByIdAndUpdate(company._id, {
        $pull: { companyUsers: { _id: new mongoose.Types.ObjectId(req.params.userId) } },
      });

      return res.status(200).json({ status: true, message: 'User deleted successfully' });
    } catch (error) {
      console.error('Delete company user error:', error);
      return res.status(500).json({ status: false, message: 'Failed to delete user' });
    }
  }
);

// Team members under current user (hierarchy)
router.get('/my-team', isCompany, async (req, res) => {
  try {
    const teamIds = await getAllTeamMembers(req.user._id);
    const company = req.company || (await findCompanyByUserId(req.user._id));
    const memberIds = new Set(companyMemberIds(company));
    const scopedIds = (teamIds || []).filter((id) => memberIds.has(String(id)));

    const users = await User.find({
      _id: { $in: scopedIds },
      role: 1,
      isDeleted: { $ne: true },
    }).select('name email mobile designation status permissions');

    return res.status(200).json({ status: true, data: users });
  } catch (error) {
    console.error('Company my-team error:', error);
    return res.status(500).json({ status: false, message: 'Failed to fetch team' });
  }
});

// Expose helpers for other company routes
router.hasCompanyPermission = hasCompanyPermission;

module.exports = router;
