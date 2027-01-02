import React, { useState, useEffect } from 'react';
import axios from 'axios'
import { isMainInstituteAdmin } from '../../../../../../config/club/clubAuthSession';
import { clubPermissionsToMap } from '../../../../../../config/club/clubAssignablePermissions';
import {
  ClubManagementRoles,
  applyClubPermissionToggle,
  applyClubPermissionsPatch,
  applyClubRoleChange,
} from './ClubManagementRoles';

const EditUserModal = ({ onClose, onEditUser, users = [], entities = {}, editUser = null }) => {
  const backendUrl = process.env.REACT_APP_MIPIE_BACKEND_URL;
  const userData = JSON.parse(sessionStorage.getItem("user") || "{}");
  const token = userData.token;
  const [userDetails, setUserDetails] = useState(null);

  useEffect(() => {
    console.log(editUser, 'editUser')
  }, [editUser])

  const user = JSON.parse(sessionStorage.getItem('user'));
  const isMainAdmin = isMainInstituteAdmin(userData);
  const [b2bDepartments, setB2bDepartments] = useState([]);
  const [b2bProjects, setB2bProjects] = useState([]);
  const [b2cVerticals, setB2cVerticals] = useState([]);
  const [b2cProjects, setB2cProjects] = useState([]);
  const [departmentsLoading, setDepartmentsLoading] = useState(false);
  const [b2cAccessLoading, setB2cAccessLoading] = useState(false);
  // useEffect(() => {
  //   setUserForm({
  //     name: editUser?.name || '',
  //     email: editUser?.email || '',
  //     mobile: editUser?.mobile || '',
  //     role_designation: editUser?.role_designation || '',
  //     description: editUser?.description || '',
  //   });
  // }, [editUser]);

  // useEffect(async () => {
  //   if (editUser) {
  //     try {
  //       const response = await axios.get(`${backendUrl}/college/users-details/${editUser.user_id}`, {
  //         headers: {
  //           'x-auth': token
  //         }
  //       })
  //       setUserDetails(response.data.data);
  //       console.log(response.data.data, 'userDetails');
  //     } catch (error) {
  //       console.error('Error fetching user details:', error);
  //     }
  //   }
  // }, [editUser]);

  const fetchUserDetails = async () => {
    try {
      const response = await axios.get(`${backendUrl}/college/users/users-details/${editUser.user_id}`, {
        headers: {
          'x-auth': token
        }
      })
      setUserDetails(response.data.data);
      const savedPermissions = response.data.data.permissions?.custom_permissions || {};
      const savedDepartments = (response.data.data.departments_access || []).map((d) =>
        typeof d === 'object' && d !== null ? d._id : d
      );
      const savedProjects = (response.data.data.projects_access || []).map((p) =>
        typeof p === 'object' && p !== null ? p._id : p
      );
      const savedVerticals = (response.data.data.verticals_access || []).map((v) =>
        typeof v === 'object' && v !== null ? v._id : v
      );
      const savedB2cProjects = (response.data.data.b2c_projects_access || []).map((p) =>
        typeof p === 'object' && p !== null ? p._id : p
      );
      setUserForm((prev) => ({
        name: response.data.data.name,
        email: response.data.data.email,
        mobile: response.data.data.mobile,
        role_designation: response.data.data.designation,
        description: response.data.data.description,
        reporting_managers: response.data.data.reporting_managers,
        my_team: response.data.data.my_team,
        centers_access: response.data.data.centers_access,
        departments_access: savedDepartments,
        projects_access: savedProjects,
        verticals_access: savedVerticals,
        b2c_projects_access: savedB2cProjects,
        permissions: {
          ...prev.permissions,
          ...savedPermissions,
          can_be_academic_coordinator: !!savedPermissions.can_be_academic_coordinator,
          can_be_senior_trainer: !!savedPermissions.can_be_senior_trainer,
          can_be_trainer: !!savedPermissions.can_be_trainer,
          can_be_mis: !!savedPermissions.can_be_mis,
          can_view_clubs: !!savedPermissions.can_view_clubs,
          can_be_club_admin: !!savedPermissions.can_be_club_admin,
          can_be_club_sse: !!savedPermissions.can_be_club_sse,
          can_be_club_se: !!savedPermissions.can_be_club_se,
          club_permissions: clubPermissionsToMap(savedPermissions.club_permissions),
          can_create_clubs: !!savedPermissions.can_create_clubs,
          can_edit_clubs: !!savedPermissions.can_edit_clubs,
          can_manage_club_members: !!savedPermissions.can_manage_club_members,
          can_manage_club_positions: !!savedPermissions.can_manage_club_positions,
          can_manage_club_budgets: !!savedPermissions.can_manage_club_budgets,
          can_manage_club_activities: !!savedPermissions.can_manage_club_activities,
        },
        access_level: response.data.data.permissions.permission_type === 'Admin' ? 'admin' : response.data.data.permissions.permission_type === 'View Only' ? 'view_only' : 'custom',
      }));
      console.log(response.data.data, 'user details');
    } catch (error) {
      console.error('Error fetching user details:', error);
    }
  }



  useEffect(() => {
    console.log(editUser, 'editUser');
    fetchUserDetails();
  }, [editUser]);

  const getProjectDepartmentIds = (project) => {
    const ids = [];
    if (Array.isArray(project?.departments)) {
      project.departments.forEach((d) => {
        const id = d?._id || d;
        if (id) ids.push(String(id));
      });
    }
    if (project?.department) {
      ids.push(String(project.department?._id || project.department));
    }
    return [...new Set(ids.filter(Boolean))];
  };

  const getProjectsForDepartment = (departmentId) =>
    b2bProjects.filter((project) =>
      getProjectDepartmentIds(project).includes(String(departmentId))
    );

  const getB2cProjectsForVertical = (verticalId) =>
    b2cProjects.filter((project) =>
      String(project?.vertical?._id || project?.vertical) === String(verticalId)
    );

  useEffect(() => {
    const fetchB2bDepartments = async () => {
      try {
        setDepartmentsLoading(true);
        const [deptRes, projectRes] = await Promise.all([
          axios.get(`${backendUrl}/college/b2b/b2b-departments`, {
            headers: { 'x-auth': token }
          }),
          axios.get(`${backendUrl}/college/b2b/b2b-projects`, {
            headers: { 'x-auth': token }
          })
        ]);
        if (deptRes.data?.status) {
          setB2bDepartments((deptRes.data.data || []).filter((d) => d.isActive !== false));
        }
        if (projectRes.data?.status) {
          setB2bProjects((projectRes.data.data || []).filter((p) => p.isActive !== false));
        }
      } catch (error) {
        console.error('Error fetching B2B departments/projects:', error);
      } finally {
        setDepartmentsLoading(false);
      }
    };

    if (token) {
      fetchB2bDepartments();
    }
  }, [backendUrl, token]);

  useEffect(() => {
    const fetchB2cAccessOptions = async () => {
      try {
        setB2cAccessLoading(true);
        const [verticalRes, projectRes] = await Promise.all([
          axios.get(`${backendUrl}/college/getVerticals`, {
            headers: { 'x-auth': token }
          }),
          axios.get(`${backendUrl}/college/list_all_projects`, {
            headers: { 'x-auth': token }
          })
        ]);
        const verticalData = verticalRes.data?.data || [];
        const projectData = projectRes.data?.data || [];
        setB2cVerticals(verticalData.filter((v) => v.status !== false));
        setB2cProjects(projectData.filter((p) => p.status === 'active' || p.status === true));
      } catch (error) {
        console.error('Error fetching B2C verticals/projects:', error);
      } finally {
        setB2cAccessLoading(false);
      }
    };

    if (token) {
      fetchB2cAccessOptions();
    }
  }, [backendUrl, token]);

  const [userForm, setUserForm] = useState({
    name: '',
    email: '',
    mobile: '',
    role_designation: '',
    description: '',
    my_team: [],
    reporting_managers: [],
    access_level: '', // New field for access level selection
    centers_access: '',
    departments_access: [],
    projects_access: [],
    verticals_access: [],
    b2c_projects_access: [],
    permissions: {
      // Lead Management (B2B)
      can_view_leads_b2b: false,
      can_add_leads_b2b: false,
      can_edit_leads_b2b: false,
      can_assign_leads_b2b: false,
      can_delete_leads_b2b: false,
      can_approve_leads_b2b: false,
      can_change_lead_status_b2b: false,
      can_edit_lead_source_b2b: false,
      can_edit_lead_type_b2b: false,
      can_edit_b2b_project: false,
      can_edit_b2b_department: false,

      // Lead Management
      can_view_leads: false,
      can_add_leads: false,
      can_edit_leads: false,
      can_assign_leads: false,
      can_approve_leads: false,
      can_change_lead_status: false,
      can_delete_leads: false,

      // KYC Verification
      can_view_kyc: false,
      can_verify_reject_kyc: false,
      can_request_kyc: false,

      // Training Management
      can_view_training: false,
      can_add_vertical: false,
      can_add_project: false,
      can_add_center: false,
      can_add_course: false,
      can_add_batch: false,
      can_assign_batch: false,

      // Academic Coordinator
      can_be_academic_coordinator: false,
      can_be_senior_trainer: false,
      can_be_trainer: false,
      can_be_mis: false,

      // Club Management
      can_view_clubs: false,
      can_be_club_admin: false,
      can_be_club_sse: false,
      can_be_club_se: false,
      club_permissions: {},
      can_create_clubs: false,
      can_edit_clubs: false,
      can_manage_club_members: false,
      can_manage_club_positions: false,
      can_manage_club_budgets: false,
      can_manage_club_activities: false,

      // User Management
      can_view_users: false,
      can_add_users: false,
      can_edit_users: false,
      can_delete_users: false,
      can_manage_roles: false,

      // Bulk Actions
      can_bulk_import: false,
      can_bulk_export: false,
      can_bulk_update: false,
      can_bulk_delete: false,
      can_bulk_communication: false
    }
  });

  useEffect(() => {
    console.log(userForm, 'userForm');
  }, [userForm]);





  // Predefined access levels
  const accessLevels = {
    admin: {
      label: '👑 Admin Access (Full Control)',
      description: 'Complete access to all features and permissions',
      permissions: {
        can_view_leads_b2b: true,
        can_add_leads_b2b: true,
        can_edit_leads_b2b: true,
        can_assign_leads_b2b: true,
        can_delete_leads_b2b: true,
        can_approve_leads_b2b: true,
        can_change_lead_status_b2b: true,
        can_edit_lead_source_b2b: true,
        can_edit_lead_type_b2b: true,
        can_edit_b2b_project: true,
        can_edit_b2b_department: true,

        can_view_leads: true,
        can_add_leads: true,
        can_edit_leads: true,
        can_assign_leads: true,
        can_approve_leads: true,
        can_change_lead_status: true,
        can_delete_leads: true,
        can_view_kyc: true,
        can_verify_reject_kyc: true,
        can_request_kyc: true,
        can_view_training: true,
        can_add_vertical: true,
        can_add_project: true,
        can_add_center: true,
        can_add_course: true,
        can_add_batch: true,
        can_assign_batch: true,
        can_be_academic_coordinator: true,
        can_be_senior_trainer: true,
        can_be_trainer: true,
        can_be_mis: true,
        can_view_clubs: true,
        can_be_club_admin: true,
        can_be_club_sse: true,
        can_be_club_se: true,
        can_create_clubs: true,
        can_edit_clubs: true,
        can_manage_club_members: true,
        can_manage_club_positions: true,
        can_manage_club_budgets: true,
        can_manage_club_activities: true,
        can_view_users: true,
        can_add_users: true,
        can_edit_users: true,
        can_delete_users: true,
        can_manage_roles: true,
        can_bulk_import: true,
        can_bulk_export: true,
        can_bulk_update: true,
        can_bulk_delete: true,
        can_bulk_communication: true
      }
    },
    view_only: {
      label: '👀 View Only Access',
      description: 'Read-only access to view information without modification rights',
      permissions: {
        can_view_leads_b2b: true,
        can_view_leads: true,
        can_add_leads: false,
        can_edit_leads: false,
        can_assign_leads: false,
        can_approve_leads: false,
        can_change_lead_status: false,
        can_delete_leads: false,
        can_view_kyc: true,
        can_verify_reject_kyc: false,
        can_request_kyc: false,
        can_view_training: true,
        can_add_vertical: false,
        can_add_project: false,
        can_add_center: false,
        can_add_course: false,
        can_add_batch: false,
        can_assign_batch: false,
        can_be_academic_coordinator: false,
        can_be_senior_trainer: false,
        can_be_trainer: false,
        can_be_mis: false,
        can_view_clubs: true,
        can_be_club_admin: false,
        can_be_club_sse: false,
        can_be_club_se: false,
        can_create_clubs: false,
        can_edit_clubs: false,
        can_manage_club_members: false,
        can_manage_club_positions: false,
        can_manage_club_budgets: false,
        can_manage_club_activities: false,
        can_view_users: true,
        can_add_users: false,
        can_edit_users: false,
        can_delete_users: false,
        can_manage_roles: false,
        can_bulk_import: false,
        can_bulk_export: true,
        can_bulk_update: false,
        can_bulk_delete: false,
        can_bulk_communication: false
      }
    },
    custom: {
      label: '⚙️ Custom Access',
      description: 'Manually configure specific permissions as needed',
      permissions: {} // Will be set manually
    }
  };

  const handleAccessLevelChange = (level) => {
    setUserForm(prev => ({
      ...prev,
      access_level: level,
      permissions: level === 'custom' ? prev.permissions : accessLevels[level].permissions,
      departments_access: level === 'admin'
        ? b2bDepartments.map((d) => d._id)
        : (level === 'custom' ? prev.departments_access : []),
      projects_access: level === 'admin'
        ? b2bProjects.map((p) => p._id)
        : (level === 'custom' ? prev.projects_access : []),
      verticals_access: level === 'admin'
        ? b2cVerticals.map((v) => v._id)
        : (level === 'custom' ? prev.verticals_access : []),
      b2c_projects_access: level === 'admin'
        ? b2cProjects.map((p) => p._id)
        : (level === 'custom' ? prev.b2c_projects_access : [])
    }));
  };

  const handleDepartmentAccessChange = (departmentId, isChecked) => {
    setUserForm((prev) => {
      const updatedDepts = isChecked
        ? [...prev.departments_access, departmentId]
        : prev.departments_access.filter((id) => String(id) !== String(departmentId));

      const deptProjectIds = getProjectsForDepartment(departmentId).map((p) => p._id);
      let updatedProjects = prev.projects_access || [];
      if (isChecked) {
        const existing = new Set(updatedProjects.map((id) => String(id)));
        deptProjectIds.forEach((pid) => {
          if (!existing.has(String(pid))) updatedProjects.push(pid);
        });
      } else {
        updatedProjects = updatedProjects.filter(
          (id) => !deptProjectIds.some((pid) => String(pid) === String(id))
        );
      }

      return {
        ...prev,
        departments_access: updatedDepts,
        projects_access: updatedProjects
      };
    });
  };

  const handleProjectAccessChange = (projectId, isChecked) => {
    setUserForm((prev) => {
      const updated = isChecked
        ? [...(prev.projects_access || []), projectId]
        : (prev.projects_access || []).filter((id) => String(id) !== String(projectId));
      return { ...prev, projects_access: updated };
    });
  };

  const handleB2cVerticalAccessChange = (verticalId, isChecked) => {
    setUserForm((prev) => {
      const updatedVerticals = isChecked
        ? [...(prev.verticals_access || []), verticalId]
        : (prev.verticals_access || []).filter((id) => String(id) !== String(verticalId));

      const verticalProjectIds = getB2cProjectsForVertical(verticalId).map((p) => p._id);
      let updatedProjects = prev.b2c_projects_access || [];
      if (isChecked) {
        const existing = new Set(updatedProjects.map((id) => String(id)));
        verticalProjectIds.forEach((pid) => {
          if (!existing.has(String(pid))) updatedProjects.push(pid);
        });
      } else {
        updatedProjects = updatedProjects.filter(
          (id) => !verticalProjectIds.some((pid) => String(pid) === String(id))
        );
      }

      return {
        ...prev,
        verticals_access: updatedVerticals,
        b2c_projects_access: updatedProjects
      };
    });
  };

  const handleB2cProjectAccessChange = (projectId, isChecked) => {
    setUserForm((prev) => {
      const updated = isChecked
        ? [...(prev.b2c_projects_access || []), projectId]
        : (prev.b2c_projects_access || []).filter((id) => String(id) !== String(projectId));
      return { ...prev, b2c_projects_access: updated };
    });
  };

  const handleReportingManagerChange = (userId, isChecked) => {
    const updatedManagers = isChecked
      ? [...userForm.reporting_managers, userId]
      : userForm.reporting_managers.filter(id => id !== userId);

    setUserForm(prevForm => ({
      ...prevForm,
      reporting_managers: updatedManagers
    }));
  };

  const handlePermissionChange = (permission, value) => {
    let updatedPermissions = {
      ...userForm.permissions,
      [permission]: value
    };

    // KYC Dependencies
    if (permission === 'can_verify_reject_kyc' && value === true) {
      updatedPermissions.can_view_kyc = true;
    }
    if (permission === 'can_request_kyc' && value === true) {
      updatedPermissions.can_view_kyc = true;
    }
    if (permission === 'can_view_kyc' && value === false) {
      updatedPermissions.can_verify_reject_kyc = false;
      updatedPermissions.can_request_kyc = false;
    }

    // Lead Management Dependencies
    if (['can_add_leads', 'can_edit_leads', 'can_assign_leads', 'can_delete_leads', 'can_approve_leads', 'can_change_lead_status'].includes(permission) && value === true) {
      updatedPermissions.can_view_leads = true;
    }
    if (permission === 'can_view_leads' && value === false) {
      updatedPermissions.can_add_leads = false;
      updatedPermissions.can_edit_leads = false;
      updatedPermissions.can_assign_leads = false;
      updatedPermissions.can_approve_leads = false;
      updatedPermissions.can_change_lead_status = false;
      updatedPermissions.can_delete_leads = false;
    }

    // Training Management Dependencies
    if (['can_add_vertical', 'can_add_project', 'can_add_center', 'can_add_course', 'can_add_batch', 'can_assign_batch'].includes(permission) && value === true) {
      updatedPermissions.can_view_training = true;
    }
    if (permission === 'can_view_training' && value === false) {
      updatedPermissions.can_add_vertical = false;
      updatedPermissions.can_add_project = false;
      updatedPermissions.can_add_center = false;
      updatedPermissions.can_add_course = false;
      updatedPermissions.can_add_batch = false;
      updatedPermissions.can_assign_batch = false;
    }

    // Club Management roles are handled by ClubManagementRoles.

    // User Management Dependencies
    if (['can_add_users', 'can_edit_users', 'can_delete_users', 'can_manage_roles'].includes(permission) && value === true) {
      updatedPermissions.can_view_users = true;
    }
    if (permission === 'can_view_users' && value === false) {
      updatedPermissions.can_add_users = false;
      updatedPermissions.can_edit_users = false;
      updatedPermissions.can_delete_users = false;
      updatedPermissions.can_manage_roles = false;
    }

    
    if (['can_add_leads_b2b', 'can_edit_leads_b2b', 'can_assign_leads_b2b', 'can_delete_leads_b2b', 'can_approve_leads_b2b', 'can_change_lead_status_b2b', 'can_edit_lead_source_b2b', 'can_edit_lead_type_b2b', 'can_edit_b2b_project', 'can_edit_b2b_department'].includes(permission) && value === true) {
      updatedPermissions.can_view_leads_b2b = true;
    }
    if (permission === 'can_view_leads_b2b' && value === false) {
      updatedPermissions.can_add_leads_b2b = false;
      updatedPermissions.can_edit_leads_b2b = false;
      updatedPermissions.can_assign_leads_b2b = false;
      updatedPermissions.can_delete_leads_b2b = false;
      updatedPermissions.can_approve_leads_b2b = false;
      updatedPermissions.can_change_lead_status_b2b = false;
      updatedPermissions.can_edit_lead_source_b2b = false;
      updatedPermissions.can_edit_lead_type_b2b = false;
      updatedPermissions.can_edit_b2b_project = false;
      updatedPermissions.can_edit_b2b_department = false;
    }

    setUserForm({
      ...userForm,
      permissions: updatedPermissions
    });
  };

  const handleClubRoleChange = (flag, checked) => {
    if (!isMainAdmin) return;
    setUserForm((prev) => ({
      ...prev,
      permissions: applyClubRoleChange(prev.permissions, flag, checked),
    }));
  };

  const handleClubPermissionToggle = (key, checked) => {
    if (!isMainAdmin) return;
    setUserForm((prev) => ({
      ...prev,
      permissions: applyClubPermissionToggle(prev.permissions, key, checked),
    }));
  };

  const handleClubPermissionsPatch = (patch) => {
    if (!isMainAdmin) return;
    setUserForm((prev) => ({
      ...prev,
      permissions: applyClubPermissionsPatch(prev.permissions, patch),
    }));
  };

  const handleSubmit = async () => {
    // Basic validation
    if (!userForm.name || !userForm.email || !userForm.mobile || !userForm.role_designation) {
      alert('Please fill all required fields (Name, Email, Mobile, Role/Designation)');
      return;
    }

    if (!userForm.access_level) {
      alert('Please select an access level');
      return;
    }

    // Email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(userForm.email)) {
      alert('Please enter a valid email address');
      return;
    }

    // Mobile validation
    if (userForm.mobile.toString().trim().length !== 10) {
      alert(`Please enter a valid 10-digit mobile number: ${userForm.mobile}`);
      return;
    }


    try {
      const reponse = await axios.post(`${backendUrl}/college/users/update/${editUser.user_id}`, userForm, {
        headers: {
          'x-auth': token
        }
      })
      if (reponse.status) {
        alert('User updated successfully')
        onEditUser()
      }
      else {
        alert('Error updating user: ' + reponse.data.error)
      }

    } catch (error) {
      console.error('Error updating user:', error);
      alert('Error updating user: ' + error.response.data.message);
    }
  };

  return (
    <div className="fixed-top d-flex align-items-center justify-content-center"
      style={{ backgroundColor: 'rgba(0,0,0,0.5)', height: '100vh', zIndex: 1050 }}>
      <div className="bg-white rounded shadow-lg" style={{ width: '90%', maxWidth: '800px', maxHeight: '90vh', overflow: 'auto' }}>

        {/* Header */}
        <div className="d-flex justify-content-between align-items-center p-4 border-bottom">
          <h4 className="mb-0">👤 Update User</h4>
          <button type="button" className="btn-close" onClick={onClose}></button>
        </div>

        {/* Body */}
        <div className="p-4">

          {/* Basic Information */}
          <div className="mb-4">
            <h5 className="text-primary mb-3">📝 Basic Information</h5>
            <div className="row g-3">
              <div className="col-md-6">
                <label className="form-label">Name *</label>
                <input
                  type="text"
                  className="form-control"
                  value={userForm.name}
                  onChange={(e) => setUserForm({ ...userForm, name: e.target.value })}
                  placeholder="Enter full name"
                />
              </div>
              <div className="col-md-6">
                <label className="form-label">Email *</label>
                <input
                  type="email"
                  className="form-control"
                  value={userForm.email}
                  onChange={(e) => setUserForm({ ...userForm, email: e.target.value })}
                  placeholder="user@company.com"
                />
              </div>
              <div className="col-md-6">
                <label className="form-label">Mobile *</label>
                <input
                  type="text"
                  className="form-control"
                  value={userForm.mobile}
                  onChange={(e) => {
                    const value = e.target.value;
                    if (/^[0-9]{0,10}$/.test(value)) {
                      setUserForm({ ...userForm, mobile: value });
                    }
                  }}
                  placeholder="1234567890"
                  maxLength="10"
                />
              </div>
              <div className="col-md-6">
                <label className="form-label">Role/Designation *</label>
                <input
                  type="text"
                  className="form-control"
                  value={userForm.role_designation}
                  onChange={(e) => setUserForm({ ...userForm, role_designation: e.target.value })}
                  placeholder="e.g. Sales Manager, Team Lead, Admin"
                />
              </div>
              <div className="col-12">
                <label className="form-label">Description</label>
                <textarea
                  className="form-control"
                  rows="2"
                  value={userForm.description}
                  onChange={(e) => setUserForm({ ...userForm, description: e.target.value })}
                  placeholder="Brief description about the user"
                />
              </div>
            </div>
          </div>

          {/* Reporting Managers Section */}
          <div className="mb-4">
            <h5 className="text-info mb-3">👨‍💼 Reporting Managers</h5>

            {users.length === 0 ? (
              <div className="card">
                <div className="card-body text-center py-4">
                  <div className="text-muted">
                    <div className="mb-2" style={{ fontSize: '2rem' }}>👥</div>
                    <h6>No existing users found</h6>
                    <p className="small mb-0">Add some users first to assign reporting managers for new users</p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="card">
                <div className="card-header d-flex justify-content-between align-items-center">
                  <span className="fw-bold">Select Reporting Managers ({users.filter(u => u.status === true || u.status === 'true' || u.status === "active").length} available)</span>
                  <div>
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-primary me-2"
                      onClick={() => {
                        setUserForm(prev => ({
                          ...prev,
                          reporting_managers: users
                            .filter(user =>
                              user.status === true || user.status === 'true' || user.status === "active" &&
                              user.user_id !== editUser?.user_id &&
                              !(editUser.my_team || []).includes(user.user_id.toString())
                            )
                            .map(u => u.user_id)
                        }));
                      }}
                    >
                      Select All
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-secondary"
                      onClick={() => {
                        setUserForm(prev => ({ ...prev, reporting_managers: [] }));
                      }}
                    >
                      Clear All
                    </button>
                  </div>
                </div>
                <div className="card-body" style={{ maxHeight: '250px', overflowY: 'auto' }}>
                  {users
                    .filter(user =>
                      user.status === true || user.status === 'true' || user.status === "active" &&
                      user.user_id !== editUser?.user_id &&
                      !(editUser.my_team || []).includes(user.user_id.toString())
                    )
                    .map(user => {
                      const isSelected = userForm.reporting_managers.includes(user.user_id);

                      return (
                        <div key={user.user_id} className="form-check mb-3 p-2 border-bottom">
                          <input
                            className="form-check-input"
                            type="checkbox"
                            checked={isSelected}
                            onChange={(e) => handleReportingManagerChange(user.user_id, e.target.checked)}
                            id={`manager_${user.user_id}`}
                          />
                          <label className="form-check-label w-100" htmlFor={`manager_${user.user_id}`}>
                            <div className="d-flex justify-content-between align-items-start">
                              <div>
                                <div className="fw-bold text-dark">{user.name}</div>
                                <div className="small text-primary">{user.designation || user.role_designation || 'No designation'}</div>
                                {user.email && <div className="small text-muted">📧 {user.email}</div>}
                                {user.mobile && <div className="small text-muted">📱 {user.mobile}</div>}
                              </div>
                              <div className="text-end">
                                <span className="badge bg-success">Active</span>
                              </div>
                            </div>
                          </label>
                        </div>
                      );
                    })}
                </div>

                {userForm.reporting_managers.length > 0 && (
                  <div className="card-footer bg-light">
                    <div className="small">
                      <strong>✅ Selected Managers: {userForm.reporting_managers.length}</strong>
                      <div className="mt-1">
                        {userForm.reporting_managers.map(managerId => {
                          const manager = users.find(u => u.user_id === managerId);
                          return manager ? (
                            <span key={managerId} className="badge bg-primary me-1 mb-1">
                              {manager.name}
                            </span>
                          ) : (
                            <span key={managerId} className="badge bg-warning me-1 mb-1">
                              Unknown (ID: {managerId})
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Access Level Selection */}
          <div className="mb-4">
            <h5 className="text-warning mb-3">🔒 Access Level Selection *</h5>
            <div className="alert alert-info py-2 mb-3">
              <small>💡 <strong>Important:</strong> Select the appropriate access level. You can choose predefined levels or customize permissions manually.</small>
            </div>

            <div className="row g-3">
              {Object.entries(accessLevels).map(([key, level]) => (
                <div key={key} className="col-12">
                  <div className={`card border ${userForm.access_level === key ? 'border-primary bg-primary bg-opacity-10' : ''}`}>
                    <div className="card-body">
                      <div className="form-check">
                        <input
                          className="form-check-input"
                          type="radio"
                          name="access_level"
                          value={userForm.access_level}
                          id={`access_${key}`}
                          checked={userForm.access_level === key}
                          onChange={() => handleAccessLevelChange(key)}
                        />
                        <label className="form-check-label w-100" htmlFor={`access_${key}`}>
                          <div className="d-flex justify-content-between align-items-start">
                            <div>
                              <h6 className="mb-1">{level.label}</h6>
                              <p className="text-muted mb-0 small">{level.description}</p>
                              {key !== 'custom' && (
                                <div className="mt-2">
                                  <small className="text-success">
                                    ✅ {Object.values(level.permissions).filter(Boolean).length} permissions enabled
                                  </small>
                                </div>
                              )}
                            </div>
                            {userForm.access_level === key && (
                              <span className="badge bg-primary">Selected</span>
                            )}
                          </div>
                        </label>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Custom Permissions - Only show if Custom Access is selected */}
          {userForm.access_level === 'custom' && (
            <div className="mb-4">
              <h5 className="text-danger mb-3">⚙️ Custom Permissions Configuration</h5>
              <div className="alert alert-warning py-2 mb-3">
                <small>⚠️ <strong>Custom Mode:</strong> Configure individual permissions as needed. Dependencies will be automatically handled.</small>
              </div>

              {/* Lead Management B2B */}
              <div className="card mb-3">
                <div className="card-header bg-primary text-white">
                  <h6 className="mb-0">🎯 Lead Management (B2B)</h6>
                </div>
                <div className="card-body">
                  <div className="row g-2">
                    {Object.entries({
                      can_view_leads_b2b: '👀 View Leads',
                      can_add_leads_b2b: '➕ Add New Leads',
                      can_edit_leads_b2b: '✏️ Edit Leads',
                      can_assign_leads_b2b: '🔄 Assign Leads',
                      can_approve_leads_b2b: '🔄 Approve Leads',
                      // can_change_lead_status_b2b: '🔄 Change Lead Status',
                      can_delete_leads_b2b: '🗑️ Delete Leads',
                      can_edit_lead_source_b2b: '🏷️ Edit Lead Source',
                      can_edit_lead_type_b2b: '🧩 Edit Lead Type',
                      can_edit_b2b_project: '📋 Edit B2B Project',
                      can_edit_b2b_department: '🏢 Edit B2B Department'
                    }).map(([permission, label]) => (
                      <div key={permission} className="col-md-6">
                        <div className="form-check">
                          <input
                            className="form-check-input"
                            type="checkbox"
                            checked={userForm.permissions[permission]}
                            onChange={(e) => handlePermissionChange(permission, e.target.checked)}
                            id={`perm_${permission}`}
                          />
                          <label className="form-check-label" htmlFor={`perm_${permission}`}>
                            {label}
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* B2B Department Access - with nested project access */}
              <div className="card mb-3">
                <div className="card-header bg-primary text-white d-flex justify-content-between align-items-center">
                  <h6 className="mb-0">🏢 B2B Department Access</h6>
                  {b2bDepartments.length > 0 && (
                    <div>
                      <button
                        type="button"
                        className="btn btn-sm btn-light me-2"
                        onClick={() => {
                          setUserForm((prev) => ({
                            ...prev,
                            departments_access: b2bDepartments.map((d) => d._id),
                            projects_access: b2bProjects.map((p) => p._id)
                          }));
                        }}
                      >
                        Select All
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-light"
                        onClick={() => {
                          setUserForm((prev) => ({
                            ...prev,
                            departments_access: [],
                            projects_access: []
                          }));
                        }}
                      >
                        Clear
                      </button>
                    </div>
                  )}
                </div>
                <div className="card-body">
                  {departmentsLoading ? (
                    <div className="text-muted small">Loading departments...</div>
                  ) : b2bDepartments.length === 0 ? (
                    <div className="text-muted small">
                      No B2B departments found. Add departments from Settings → B2B Department first.
                    </div>
                  ) : (
                    <div className="row g-2">
                      {b2bDepartments.map((department) => {
                        const deptId = department._id;
                        const isSelected = userForm.departments_access.some(
                          (id) => String(id) === String(deptId)
                        );
                        const deptProjects = getProjectsForDepartment(deptId);
                        return (
                          <div key={deptId} className="col-md-6">
                            <div className="form-check">
                              <input
                                className="form-check-input"
                                type="checkbox"
                                checked={isSelected}
                                onChange={(e) => handleDepartmentAccessChange(deptId, e.target.checked)}
                                id={`edit_dept_${deptId}`}
                              />
                              <label className="form-check-label" htmlFor={`edit_dept_${deptId}`}>
                                🏢 {department.name}
                                {department.description ? (
                                  <small className="text-muted d-block">{department.description}</small>
                                ) : null}
                              </label>
                            </div>
                            {isSelected && (
                              <div className="ms-4 mt-1 ps-2 border-start">
                                {deptProjects.length === 0 ? (
                                  <small className="text-muted">No projects in this department</small>
                                ) : (
                                  deptProjects.map((project) => {
                                    const projectId = project._id;
                                    const isProjectSelected = (userForm.projects_access || []).some(
                                      (id) => String(id) === String(projectId)
                                    );
                                    return (
                                      <div key={projectId} className="form-check">
                                        <input
                                          className="form-check-input"
                                          type="checkbox"
                                          checked={isProjectSelected}
                                          onChange={(e) =>
                                            handleProjectAccessChange(projectId, e.target.checked)
                                          }
                                          id={`edit_proj_${projectId}`}
                                        />
                                        <label className="form-check-label" htmlFor={`edit_proj_${projectId}`}>
                                          📋 {project.name}
                                        </label>
                                      </div>
                                    );
                                  })
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Lead Management (B2C) */}
              <div className="card mb-3">
                <div className="card-header bg-primary text-white">
                  <h6 className="mb-0">🎯 Lead Management (B2C)</h6>
                </div>
                <div className="card-body">
                  <div className="row g-2">
                    {Object.entries({
                      can_view_leads: '👀 View Leads',
                      can_add_leads: '➕ Add New Leads',
                      can_edit_leads: '✏️ Edit Leads',
                      can_assign_leads: '🔄 Assign Leads',
                      can_approve_leads: '🔄 Approve Leads',
                      can_change_lead_status: '🔄 Change Lead Status',
                      can_delete_leads: '🗑️ Delete Leads'
                    }).map(([permission, label]) => (
                      <div key={permission} className="col-md-6">
                        <div className="form-check">
                          <input
                            className="form-check-input"
                            type="checkbox"
                            checked={userForm.permissions[permission]}
                            onChange={(e) => handlePermissionChange(permission, e.target.checked)}
                            id={`perm_${permission}`}
                          />
                          <label className="form-check-label" htmlFor={`perm_${permission}`}>
                            {label}
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* B2C Department Access - with nested project access */}
              <div className="card mb-3">
                <div className="card-header bg-primary text-white d-flex justify-content-between align-items-center">
                  <h6 className="mb-0">🏢 B2C Department Access</h6>
                  {b2cVerticals.length > 0 && (
                    <div>
                      <button
                        type="button"
                        className="btn btn-sm btn-light me-2"
                        onClick={() => {
                          setUserForm((prev) => ({
                            ...prev,
                            verticals_access: b2cVerticals.map((v) => v._id),
                            b2c_projects_access: b2cProjects.map((p) => p._id)
                          }));
                        }}
                      >
                        Select All
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-light"
                        onClick={() => {
                          setUserForm((prev) => ({
                            ...prev,
                            verticals_access: [],
                            b2c_projects_access: []
                          }));
                        }}
                      >
                        Clear
                      </button>
                    </div>
                  )}
                </div>
                <div className="card-body">
                  {b2cAccessLoading ? (
                    <div className="text-muted small">Loading departments...</div>
                  ) : b2cVerticals.length === 0 ? (
                    <div className="text-muted small">
                      No B2C departments found. Add verticals from Settings first.
                    </div>
                  ) : (
                    <div className="row g-2">
                      {b2cVerticals.map((vertical) => {
                        const verticalId = vertical._id;
                        const isSelected = (userForm.verticals_access || []).some(
                          (id) => String(id) === String(verticalId)
                        );
                        const verticalProjects = getB2cProjectsForVertical(verticalId);
                        return (
                          <div key={verticalId} className="col-md-6">
                            <div className="form-check">
                              <input
                                className="form-check-input"
                                type="checkbox"
                                checked={isSelected}
                                onChange={(e) => handleB2cVerticalAccessChange(verticalId, e.target.checked)}
                                id={`edit_b2c_vert_${verticalId}`}
                              />
                              <label className="form-check-label" htmlFor={`edit_b2c_vert_${verticalId}`}>
                                🏢 {vertical.name}
                              </label>
                            </div>
                            {isSelected && (
                              <div className="ms-4 mt-1 ps-2 border-start">
                                {verticalProjects.length === 0 ? (
                                  <small className="text-muted">No projects in this department</small>
                                ) : (
                                  verticalProjects.map((project) => {
                                    const projectId = project._id;
                                    const isProjectSelected = (userForm.b2c_projects_access || []).some(
                                      (id) => String(id) === String(projectId)
                                    );
                                    return (
                                      <div key={projectId} className="form-check">
                                        <input
                                          className="form-check-input"
                                          type="checkbox"
                                          checked={isProjectSelected}
                                          onChange={(e) =>
                                            handleB2cProjectAccessChange(projectId, e.target.checked)
                                          }
                                          id={`edit_b2c_proj_${projectId}`}
                                        />
                                        <label className="form-check-label" htmlFor={`edit_b2c_proj_${projectId}`}>
                                          📋 {project.name}
                                        </label>
                                      </div>
                                    );
                                  })
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* KYC Verification */}
              <div className="card mb-3">
                <div className="card-header bg-success text-white">
                  <h6 className="mb-0">📋 KYC Verification</h6>
                </div>
                <div className="card-body">
                  <div className="row g-2">
                    {Object.entries({
                      can_view_kyc: '👀 View KYC Documents',
                      can_verify_reject_kyc: '✅ Verify/Reject KYC',
                      can_request_kyc: '📄 Request KYC Documents'
                    }).map(([permission, label]) => (
                      <div key={permission} className="col-md-6">
                        <div className="form-check">
                          <input
                            className="form-check-input"
                            type="checkbox"
                            checked={userForm.permissions[permission]}
                            onChange={(e) => handlePermissionChange(permission, e.target.checked)}
                            id={`perm_${permission}`}
                          />
                          <label className="form-check-label" htmlFor={`perm_${permission}`}>
                            {label}
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Training Management */}
              <div className="card mb-3">
                <div className="card-header bg-info text-white">
                  <h6 className="mb-0">🎓 Training Management</h6>
                </div>
                <div className="card-body">
                  <div className="row g-2">
                    {Object.entries({
                      can_view_training: '👀 View Training System',
                      can_add_vertical: '🏢 Add Vertical',
                      can_add_project: '📋 Add Project',
                      can_add_center: '🏫 Add Center',
                      can_add_course: '📚 Add Course',
                      can_add_batch: '👥 Add Batch',
                      can_assign_batch: '🎯 Assign Batch'
                    }).map(([permission, label]) => (
                      <div key={permission} className="col-md-6">
                        <div className="form-check">
                          <input
                            className="form-check-input"
                            type="checkbox"
                            checked={userForm.permissions[permission]}
                            onChange={(e) => handlePermissionChange(permission, e.target.checked)}
                            id={`perm_${permission}`}
                          />
                          <label className="form-check-label" htmlFor={`perm_${permission}`}>
                            {label}
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Academic Coordinator */}
              <div className="card mb-3">
                <div className="card-header text-white" style={{ backgroundColor: '#7c3aed' }}>
                  <h6 className="mb-0">🧭 Academic Coordinator</h6>
                </div>
                <div className="card-body">
                  <div className="row g-2">
                    {Object.entries({
                      can_be_academic_coordinator: '👔 Academic Coordinator',
                      can_be_senior_trainer: '🛡️ Senior Trainer',
                      can_be_trainer: '👨‍🏫 Trainer',
                      can_be_mis: '📊 MIS'
                    }).map(([permission, label]) => (
                      <div key={permission} className="col-md-6">
                        <div className="form-check">
                          <input
                            className="form-check-input"
                            type="checkbox"
                            checked={userForm.permissions[permission]}
                            onChange={(e) => handlePermissionChange(permission, e.target.checked)}
                            id={`perm_${permission}`}
                          />
                          <label className="form-check-label" htmlFor={`perm_${permission}`}>
                            {label}
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <ClubManagementRoles
                permissions={userForm.permissions}
                isMainAdmin={isMainAdmin}
                onRoleChange={handleClubRoleChange}
                onPermissionToggle={handleClubPermissionToggle}
                onPermissionsPatch={handleClubPermissionsPatch}
              />

              {/* User Management */}
              <div className="card mb-3">
                <div className="card-header bg-warning text-dark">
                  <h6 className="mb-0">👥 User Management</h6>
                </div>
                <div className="card-body">
                  <div className="row g-2">
                    {Object.entries({
                      can_view_users: '👀 View Users',
                      can_add_users: '➕ Add New Users',
                      can_edit_users: '✏️ Edit Users',
                      can_delete_users: '🗑️ Delete Users',
                      can_manage_roles: '🎭 Manage User Roles'
                    }).map(([permission, label]) => (
                      <div key={permission} className="col-md-6">
                        <div className="form-check">
                          <input
                            className="form-check-input"
                            type="checkbox"
                            checked={userForm.permissions[permission]}
                            onChange={(e) => handlePermissionChange(permission, e.target.checked)}
                            id={`perm_${permission}`}
                          />
                          <label className="form-check-label" htmlFor={`perm_${permission}`}>
                            {label}
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Bulk Actions */}
              <div className="card mb-3">
                <div className="card-header bg-danger text-white">
                  <h6 className="mb-0">📦 Bulk Actions</h6>
                </div>
                <div className="card-body">
                  <div className="row g-2">
                    {Object.entries({
                      can_bulk_import: '📥 Bulk Import Data',
                      can_bulk_export: '📤 Bulk Export Data',
                      can_bulk_update: '🔄 Bulk Update Records',
                      can_bulk_delete: '🗑️ Bulk Delete Records',
                      can_bulk_communication: '📱 Bulk Communication'
                    }).map(([permission, label]) => (
                      <div key={permission} className="col-md-6">
                        <div className="form-check">
                          <input
                            className="form-check-input"
                            type="checkbox"
                            checked={userForm.permissions[permission]}
                            onChange={(e) => handlePermissionChange(permission, e.target.checked)}
                            id={`perm_${permission}`}
                          />
                          <label className="form-check-label" htmlFor={`perm_${permission}`}>
                            {label}
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Summary */}
          <div className="alert alert-info">
            <h6 className="alert-heading">📋 Summary</h6>
            <div className="small">
              <strong>Name:</strong> {userForm.name || 'Not set'}<br />
              <strong>Role/Designation:</strong> {userForm.role_designation || 'Not set'}<br />
              <strong>Access Level:</strong> {userForm.access_level ? accessLevels[userForm.access_level].label : 'Not selected'}<br />
              <strong>Total Permissions:</strong> {Object.values(userForm.permissions).filter(Boolean).length}<br />
              <strong>Departments:</strong> {userForm.departments_access.length} selected<br />
              <strong>Projects:</strong> {(userForm.projects_access || []).length} selected<br />
              <strong>B2C Departments:</strong> {(userForm.verticals_access || []).length} selected<br />
              <strong>B2C Projects:</strong> {(userForm.b2c_projects_access || []).length} selected<br />
              <strong>Reporting Managers:</strong> {userForm.reporting_managers.length} selected
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="d-flex justify-content-end gap-2 p-4 border-top">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-success"
            onClick={handleSubmit}
            disabled={!userForm.name || !userForm.email || !userForm.mobile || !userForm.role_designation || !userForm.access_level}
          >
            ✅ Update User
          </button>
        </div>
      </div>
    </div>
  );
};

export default EditUserModal;
