const express = require('express');
const mongoose = require('mongoose');
const {
  isCompany,
  hasCompanyPermission,
  findCompanyByUserId,
  generatePassword,
} = require('../../../helpers');
const { User, Company } = require('../../models');

const router = express.Router();

const accessManagementPath = (suffix = '') =>
  `${process.env.MIPIE_BACKEND_URL || ''}/company/accessManagement${suffix}`;

const COMPANY_CUSTOM_KEYS = [
  'can_view_jobs', 'can_add_jobs', 'can_edit_jobs', 'can_delete_jobs',
  'can_view_candidates', 'can_search_candidates', 'can_view_interested_candidates',
  'can_view_nearby_candidates', 'can_shortlist_candidates', 'can_unmask_candidates',
  'can_manage_company_status',
  'can_manage_company_milestones', 'can_view_notifications', 'can_view_coins',
  'can_view_users', 'can_add_users', 'can_edit_users', 'can_delete_users',
];

function pickCustomPermissions(source = {}) {
  const out = {};
  COMPANY_CUSTOM_KEYS.forEach((key) => {
    // form checkboxes arrive as array of keys or single key
    if (Array.isArray(source)) {
      out[key] = source.includes(key);
    } else if (typeof source === 'object' && source !== null) {
      out[key] = source[key] === true || source[key] === 'on' || source[key] === 'true';
    } else {
      out[key] = false;
    }
  });
  return out;
}

function parsePermissionsFromBody(body) {
  let selected = body.permissions;
  if (!selected) return {};
  if (!Array.isArray(selected)) selected = [selected];
  const out = {};
  COMPANY_CUSTOM_KEYS.forEach((key) => {
    out[key] = selected.includes(key);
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
      return { permissionType: 'Custom', customPermissions: permissions || {} };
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

function isDefaultAdmin(company, userId) {
  if (String(company?._concernPerson) === String(userId)) return true;
  return (company?.companyUsers || []).some(
    (entry) => String(entry._id) === String(userId) && entry.defaultAdmin === true
  );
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

async function loadCompanyUsers(company) {
  const memberIds = companyMemberIds(company);
  const users = await User.find({
    _id: { $in: memberIds },
    role: 1,
    isDeleted: { $ne: true },
  })
    .select(
      'name email mobile designation description status permissions reporting_managers my_team createdAt'
    )
    .populate('reporting_managers', 'name email mobile')
    .lean();

  return users.map((u) => ({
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
}

function syncSessionPermissions(req, userDoc) {
  if (req.session?.user && String(req.session.user._id) === String(userDoc._id)) {
    req.session.user.permissions = userDoc.permissions;
  }
}

// List page
router.get('/accessManagement', isCompany, async (req, res) => {
  try {
    if (!hasCompanyPermission(req.user, 'can_view_users')) {
      req.flash('error', 'Insufficient permissions');
      return res.redirect(`${process.env.MIPIE_BACKEND_URL}/company/dashboard`);
    }

    let company = req.company || (await findCompanyByUserId(req.user._id));
    company = await ensureCompanyUsersBackfill(company);
    const users = await loadCompanyUsers(company);
    const managerOptions = users.filter((u) => u.status !== false);

    // Keep session permissions fresh for leftpane gating
    if (req.user?.permissions && req.session?.user) {
      req.session.user.permissions = req.user.permissions;
    }

    return res.render(`${req.vPath}/app/corporate/accessManagement`, {
      menu: 'accessManagement',
      company,
      users,
      managerOptions,
      canAddUsers: hasCompanyPermission(req.user, 'can_add_users'),
      canEditUsers: hasCompanyPermission(req.user, 'can_edit_users'),
      canDeleteUsers: hasCompanyPermission(req.user, 'can_delete_users'),
      notice: req.query.notice || req.flash('success')?.[0] || '',
      error: req.query.error || req.flash('error')?.[0] || '',
      temporaryPassword: req.query.temporaryPassword || '',
    });
  } catch (error) {
    console.error('Access Management page error:', error);
    req.flash('error', 'Unable to load Access Management');
    return res.redirect(`${process.env.MIPIE_BACKEND_URL}/company/dashboard`);
  }
});

// Edit page
router.get('/accessManagement/edit/:userId', isCompany, async (req, res) => {
  try {
    if (!hasCompanyPermission(req.user, 'can_edit_users')) {
      req.flash('error', 'Insufficient permissions');
      return res.redirect(accessManagementPath(``));
    }

    let company = req.company || (await findCompanyByUserId(req.user._id));
    company = await ensureCompanyUsersBackfill(company);
    const users = await loadCompanyUsers(company);
    const editUser = users.find((u) => String(u._id) === String(req.params.userId));
    if (!editUser) {
      req.flash('error', 'User not found');
      return res.redirect(accessManagementPath(``));
    }

    return res.render(`${req.vPath}/app/corporate/accessManagementEdit`, {
      menu: 'accessManagement',
      company,
      editUser,
      managerOptions: users.filter(
        (u) => String(u._id) !== String(editUser._id) && u.status !== false
      ),
      error: req.query.error || '',
    });
  } catch (error) {
    console.error('Access Management edit page error:', error);
    req.flash('error', 'Unable to load user');
    return res.redirect(accessManagementPath(``));
  }
});

// Add user (form post)
router.post('/accessManagement/add', isCompany, async (req, res) => {
  try {
    if (!hasCompanyPermission(req.user, 'can_add_users')) {
      return res.redirect(
        accessManagementPath(`?error=${encodeURIComponent('Insufficient permissions')}`)
      );
    }

    const {
      name,
      mobile,
      role_designation,
      description,
      access_level,
    } = req.body;
    const email = req.body.user_email || req.body.email;

    let reporting_managers = req.body.reporting_managers || [];
    if (!Array.isArray(reporting_managers)) reporting_managers = [reporting_managers];

    if (!name || !email || !mobile || !role_designation || !access_level) {
      return res.redirect(
        accessManagementPath(`?error=${encodeURIComponent('Please fill all required fields')}`)
      );
    }

    const mapped = mapAccessLevel(access_level, parsePermissionsFromBody(req.body));
    if (!mapped) {
      return res.redirect(
        accessManagementPath(`?error=${encodeURIComponent('Invalid access level')}`)
      );
    }

    let company = req.company || (await findCompanyByUserId(req.user._id));
    company = await ensureCompanyUsersBackfill(company);

    const existingEmail = await User.findOne({
      email: email.toLowerCase().trim(),
      role: 1,
      isDeleted: false,
    });
    if (existingEmail) {
      return res.redirect(
        accessManagementPath(`?error=${encodeURIComponent('Email already exists')}`)
      );
    }
    const existingMobile = await User.findOne({
      mobile: parseInt(mobile, 10),
      role: 1,
      isDeleted: false,
    });
    if (existingMobile) {
      return res.redirect(
        accessManagementPath(`?error=${encodeURIComponent('Mobile already exists')}`)
      );
    }

    const memberIds = companyMemberIds(company);
    const managers = await User.find({
      _id: { $in: reporting_managers },
      role: 1,
      isDeleted: false,
      status: true,
    }).select('_id');
    const validReportingManagers = managers
      .map((m) => m._id)
      .filter((id) => memberIds.includes(String(id)));

    const temporaryPassword = await generatePassword();
    const savedUser = await new User({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      mobile: parseInt(mobile, 10),
      designation: role_designation.trim(),
      description: description ? String(description).trim() : '',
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
    }).save();

    await Promise.all(
      validReportingManagers.map((managerId) =>
        User.findByIdAndUpdate(managerId, { $addToSet: { my_team: savedUser._id } })
      )
    );
    await Company.findByIdAndUpdate(company._id, {
      $addToSet: { companyUsers: { _id: savedUser._id, defaultAdmin: false } },
    });

    return res.redirect(
      accessManagementPath(`?notice=${encodeURIComponent('User added successfully')}&temporaryPassword=${encodeURIComponent(temporaryPassword)}`)
    );
  } catch (error) {
    console.error('Access Management add error:', error);
    return res.redirect(
      accessManagementPath(`?error=${encodeURIComponent('Failed to add user')}`)
    );
  }
});

// Update user (form post)
router.post('/accessManagement/update/:userId', isCompany, async (req, res) => {
  try {
    if (!hasCompanyPermission(req.user, 'can_edit_users')) {
      return res.redirect(
        accessManagementPath(`?error=${encodeURIComponent('Insufficient permissions')}`)
      );
    }

    let company = req.company || (await findCompanyByUserId(req.user._id));
    company = await ensureCompanyUsersBackfill(company);
    const memberIds = companyMemberIds(company);
    if (!memberIds.includes(String(req.params.userId))) {
      return res.redirect(
        accessManagementPath(`?error=${encodeURIComponent('User not found')}`)
      );
    }

    const editUser = await User.findOne({
      _id: req.params.userId,
      role: 1,
      isDeleted: { $ne: true },
    });
    if (!editUser) {
      return res.redirect(
        accessManagementPath(`?error=${encodeURIComponent('User not found')}`)
      );
    }

    const {
      name,
      mobile,
      role_designation,
      description,
      access_level,
    } = req.body;
    const email = req.body.user_email || req.body.email;

    let reporting_managers = req.body.reporting_managers || [];
    if (!Array.isArray(reporting_managers)) reporting_managers = reporting_managers ? [reporting_managers] : [];

    if (name) editUser.name = name.trim();
    if (role_designation) editUser.designation = role_designation.trim();
    if (description !== undefined) editUser.description = String(description).trim();

    if (email) {
      const emailTaken = await User.findOne({
        email: email.toLowerCase().trim(),
        role: 1,
        isDeleted: false,
        _id: { $ne: editUser._id },
      });
      if (emailTaken) {
        return res.redirect(
          accessManagementPath(`/edit/${editUser._id}?error=${encodeURIComponent('Email already in use')}`)
        );
      }
      editUser.email = email.toLowerCase().trim();
    }

    if (mobile) {
      const mobileTaken = await User.findOne({
        mobile: parseInt(mobile, 10),
        role: 1,
        isDeleted: false,
        _id: { $ne: editUser._id },
      });
      if (mobileTaken) {
        return res.redirect(
          accessManagementPath(`/edit/${editUser._id}?error=${encodeURIComponent('Mobile already in use')}`)
        );
      }
      editUser.mobile = parseInt(mobile, 10);
    }

    if (access_level) {
      const mapped = mapAccessLevel(access_level, parsePermissionsFromBody(req.body));
      if (!mapped) {
        return res.redirect(
          accessManagementPath(`/edit/${editUser._id}?error=${encodeURIComponent('Invalid access level')}`)
        );
      }
      if (
        isDefaultAdmin(company, editUser._id) &&
        mapped.permissionType !== 'Admin' &&
        !isDefaultAdmin(company, req.user._id)
      ) {
        return res.redirect(
          accessManagementPath(`/edit/${editUser._id}?error=${encodeURIComponent('Cannot demote default admin')}`)
        );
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
    }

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

    await User.updateMany(
      { _id: { $in: previousManagers } },
      { $pull: { my_team: editUser._id } }
    );
    await User.updateMany(
      { _id: { $in: validReportingManagers } },
      { $addToSet: { my_team: editUser._id } }
    );
    editUser.reporting_managers = validReportingManagers;
    editUser.userUpdatedby = req.user._id;
    await editUser.save();
    syncSessionPermissions(req, editUser);

    return res.redirect(
      accessManagementPath(`?notice=${encodeURIComponent('User updated successfully')}`)
    );
  } catch (error) {
    console.error('Access Management update error:', error);
    return res.redirect(
      accessManagementPath(`?error=${encodeURIComponent('Failed to update user')}`)
    );
  }
});

// Delete user (form post)
router.post('/accessManagement/delete/:userId', isCompany, async (req, res) => {
  try {
    if (!hasCompanyPermission(req.user, 'can_delete_users')) {
      return res.redirect(
        accessManagementPath(`?error=${encodeURIComponent('Insufficient permissions')}`)
      );
    }

    let company = req.company || (await findCompanyByUserId(req.user._id));
    if (isDefaultAdmin(company, req.params.userId)) {
      return res.redirect(
        accessManagementPath(`?error=${encodeURIComponent('Cannot delete default admin')}`)
      );
    }

    const memberIds = companyMemberIds(company);
    if (!memberIds.includes(String(req.params.userId))) {
      return res.redirect(
        accessManagementPath(`?error=${encodeURIComponent('User not found')}`)
      );
    }

    await User.findByIdAndUpdate(req.params.userId, {
      isDeleted: true,
      status: false,
      userUpdatedby: req.user._id,
    });
    await Company.findByIdAndUpdate(company._id, {
      $pull: { companyUsers: { _id: new mongoose.Types.ObjectId(req.params.userId) } },
    });

    return res.redirect(
      accessManagementPath(`?notice=${encodeURIComponent('User deleted successfully')}`)
    );
  } catch (error) {
    console.error('Access Management delete error:', error);
    return res.redirect(
      accessManagementPath(`?error=${encodeURIComponent('Failed to delete user')}`)
    );
  }
});

module.exports = router;
