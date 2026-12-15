import React, { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Pencil, Plus, Shield, Trash2, Users, X } from 'lucide-react';

const EMPTY_PERMISSIONS = {
  can_view_jobs: false,
  can_add_jobs: false,
  can_edit_jobs: false,
  can_delete_jobs: false,
  can_view_candidates: false,
  can_search_candidates: false,
  can_view_interested_candidates: false,
  can_view_nearby_candidates: false,
  can_shortlist_candidates: false,
  can_unmask_candidates: false,
  can_manage_company_status: false,
  can_manage_company_milestones: false,
  can_view_notifications: false,
  can_view_coins: false,
  can_view_users: false,
  can_add_users: false,
  can_edit_users: false,
  can_delete_users: false,
};

const PERMISSION_GROUPS = [
  {
    title: '💼 Jobs',
    items: {
      can_view_jobs: '👀 View Jobs',
      can_add_jobs: '➕ Add Jobs',
      can_edit_jobs: '✏️ Edit Jobs',
      can_delete_jobs: '🗑️ Delete Jobs',
    },
  },
  {
    title: '👥 Candidates',
    items: {
      can_view_candidates: '👀 View / List Candidates',
      can_search_candidates: '🔍 Search Candidates',
      can_view_interested_candidates: '⭐ Interested Candidates',
      can_view_nearby_candidates: '📍 Candidates Near Me',
      can_shortlist_candidates: '✅ Shortlist Candidates',
      can_unmask_candidates: '🔓 Unmask Candidates',
    },
  },
  {
    title: '📌 Hiring & Status',
    items: {
      can_manage_company_status: '🎨 Manage Status Design',
      can_manage_company_milestones: '🏁 Manage Milestones',
    },
  },
  {
    title: '🔔 Other',
    items: {
      can_view_notifications: '🔔 View Notifications',
      can_view_coins: '🪙 View Coins',
    },
  },
  {
    title: '👤 User Management',
    items: {
      can_view_users: '👀 View Users',
      can_add_users: '➕ Add Users',
      can_edit_users: '✏️ Edit Users',
      can_delete_users: '🗑️ Delete Users',
    },
  },
];

const ACCESS_LEVELS = [
  {
    value: 'admin',
    title: '👑 Admin Access (Full Control)',
    desc: 'Complete access to all company modules and user management.',
  },
  {
    value: 'view_only',
    title: '👀 View Only Access',
    desc: 'Read-only access to jobs, candidates, hiring and notifications.',
  },
  {
    value: 'custom',
    title: '⚙️ Custom Access',
    desc: 'Manually configure specific permissions as needed.',
  },
];

const authHeaders = () => {
  const token = localStorage.getItem('token');
  return { headers: { 'x-auth': token } };
};

const getStoredCompanyUser = () => {
  try {
    return JSON.parse(
      sessionStorage.getItem('companyUser') ||
        localStorage.getItem('companyUser') ||
        '{}'
    );
  } catch (_) {
    return {};
  }
};

const applyPermissionDependencies = (permissions, key, value) => {
  const next = { ...permissions, [key]: value };

  const jobChildren = ['can_add_jobs', 'can_edit_jobs', 'can_delete_jobs'];
  if (jobChildren.includes(key) && value) next.can_view_jobs = true;
  if (key === 'can_view_jobs' && !value) {
    jobChildren.forEach((child) => {
      next[child] = false;
    });
  }

  const candidateChildren = [
    'can_search_candidates',
    'can_view_interested_candidates',
    'can_view_nearby_candidates',
    'can_shortlist_candidates',
    'can_unmask_candidates',
  ];
  if (candidateChildren.includes(key) && value) next.can_view_candidates = true;
  if (key === 'can_view_candidates' && !value) {
    candidateChildren.forEach((child) => {
      next[child] = false;
    });
  }

  const userChildren = ['can_add_users', 'can_edit_users', 'can_delete_users'];
  if (userChildren.includes(key) && value) next.can_view_users = true;
  if (key === 'can_view_users' && !value) {
    userChildren.forEach((child) => {
      next[child] = false;
    });
  }

  return next;
};

const emptyForm = () => ({
  name: '',
  email: '',
  mobile: '',
  role_designation: '',
  description: '',
  reporting_managers: [],
  access_level: 'custom',
  permissions: { ...EMPTY_PERMISSIONS },
});

function UserFormModal({
  mode,
  initialForm,
  users,
  onClose,
  onSubmit,
  saving,
}) {
  const [form, setForm] = useState(initialForm || emptyForm());

  useEffect(() => {
    setForm(initialForm || emptyForm());
  }, [initialForm]);

  const managerOptions = useMemo(
    () =>
      (users || []).filter((u) => {
        if (mode === 'edit' && String(u._id) === String(initialForm?._id)) return false;
        return u.status !== false;
      }),
    [users, mode, initialForm]
  );

  const isSelectedManager = (id) =>
    form.reporting_managers.some((m) => String(m) === String(id));

  const toggleManager = (id, checked) => {
    setForm((prev) => {
      const exists = prev.reporting_managers.some((m) => String(m) === String(id));
      if (checked && !exists) {
        return { ...prev, reporting_managers: [...prev.reporting_managers, id] };
      }
      if (!checked && exists) {
        return {
          ...prev,
          reporting_managers: prev.reporting_managers.filter((m) => String(m) !== String(id)),
        };
      }
      return prev;
    });
  };

  const handlePermissionChange = (key, value) => {
    setForm((prev) => ({
      ...prev,
      permissions: applyPermissionDependencies(prev.permissions, key, value),
    }));
  };

  const selectedLevel = ACCESS_LEVELS.find((level) => level.value === form.access_level);
  const canSubmit =
    form.name.trim() &&
    form.email.trim() &&
    /^[0-9]{10}$/.test(String(form.mobile)) &&
    form.role_designation.trim() &&
    form.access_level;

  return (
    <div
      className="d-flex align-items-center justify-content-center"
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0,0,0,0.5)',
        zIndex: 2000,
      }}
      onClick={onClose}
    >
      <div
        className="bg-white rounded shadow-lg"
        style={{ width: '90%', maxWidth: '800px', maxHeight: '90vh', overflow: 'auto' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="d-flex justify-content-between align-items-center p-4 border-bottom">
          <h4 className="mb-0">
            {mode === 'edit' ? '👤 Edit User' : '👤 Add New User'}
          </h4>
          <button type="button" className="btn-close" onClick={onClose} />
        </div>

        <div className="p-4">
          <div className="mb-4">
            <h5 className="text-primary mb-3">📝 Basic Information</h5>
            <div className="row g-3">
              <div className="col-md-6">
                <label className="form-label">Name *</label>
                <input
                  type="text"
                  className="form-control"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Enter full name"
                />
              </div>
              <div className="col-md-6">
                <label className="form-label">Email *</label>
                <input
                  type="email"
                  className="form-control"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="user@company.com"
                />
              </div>
              <div className="col-md-6">
                <label className="form-label">Mobile *</label>
                <input
                  type="text"
                  className="form-control"
                  value={form.mobile}
                  onChange={(e) => {
                    const value = e.target.value;
                    if (/^[0-9]{0,10}$/.test(value)) {
                      setForm({ ...form, mobile: value });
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
                  value={form.role_designation}
                  onChange={(e) => setForm({ ...form, role_designation: e.target.value })}
                  placeholder="e.g. Sales Manager, Team Lead, Admin"
                />
              </div>
              <div className="col-12">
                <label className="form-label">Description</label>
                <textarea
                  className="form-control"
                  rows="2"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Brief description about the user"
                />
              </div>
            </div>
          </div>

          <div className="mb-4">
            <h5 className="text-info mb-3">👨‍💼 Reporting Managers</h5>
            {managerOptions.length === 0 ? (
              <div className="card">
                <div className="card-body text-center py-4">
                  <div className="text-muted">
                    <div className="mb-2" style={{ fontSize: '2rem' }}>👥</div>
                    <h6>No existing users found</h6>
                    <p className="small mb-0">
                      Add some users first to assign reporting managers for new users
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="card">
                <div className="card-header d-flex justify-content-between align-items-center">
                  <span className="fw-bold">
                    Select Reporting Managers ({managerOptions.length} available)
                  </span>
                  <div>
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-primary me-2"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          reporting_managers: managerOptions.map((u) => u._id),
                        }))
                      }
                    >
                      Select All
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-secondary"
                      onClick={() => setForm((prev) => ({ ...prev, reporting_managers: [] }))}
                    >
                      Clear All
                    </button>
                  </div>
                </div>
                <div className="card-body" style={{ maxHeight: '250px', overflowY: 'auto' }}>
                  {managerOptions.map((user) => {
                    const checked = isSelectedManager(user._id);
                    return (
                      <div key={user._id} className="form-check mb-3 p-2 border-bottom">
                        <input
                          className="form-check-input"
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => toggleManager(user._id, e.target.checked)}
                          id={`manager_${user._id}`}
                        />
                        <label className="form-check-label w-100" htmlFor={`manager_${user._id}`}>
                          <div className="d-flex justify-content-between align-items-start">
                            <div>
                              <div className="fw-bold text-dark">{user.name}</div>
                              <div className="small text-primary">
                                {user.designation || user.role_designation || 'No designation'}
                              </div>
                              {user.email && (
                                <div className="small text-muted">📧 {user.email}</div>
                              )}
                              {user.mobile && (
                                <div className="small text-muted">📱 {user.mobile}</div>
                              )}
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
                {form.reporting_managers.length > 0 && (
                  <div className="card-footer bg-light">
                    <div className="small">
                      <strong>✅ Selected Managers: {form.reporting_managers.length}</strong>
                      <div className="mt-1">
                        {form.reporting_managers.map((managerId) => {
                          const manager = managerOptions.find(
                            (u) => String(u._id) === String(managerId)
                          );
                          return manager ? (
                            <span key={managerId} className="badge bg-primary me-1 mb-1">
                              {manager.name}
                            </span>
                          ) : null;
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="mb-4">
            <h5 className="text-warning mb-3">🔒 Access Level Selection *</h5>
            <div className="alert alert-info py-2 mb-3">
              <small>
                💡 <strong>Important:</strong> Select the appropriate access level. You can
                choose predefined levels or customize permissions manually.
              </small>
            </div>
            <div className="row g-3">
              {ACCESS_LEVELS.map((level) => (
                <div key={level.value} className="col-12">
                  <div
                    className={`card border ${
                      form.access_level === level.value
                        ? 'border-primary bg-primary bg-opacity-10'
                        : ''
                    }`}
                  >
                    <div className="card-body">
                      <div className="form-check">
                        <input
                          className="form-check-input"
                          type="radio"
                          name="access_level"
                          id={`access_${level.value}`}
                          checked={form.access_level === level.value}
                          onChange={() => setForm({ ...form, access_level: level.value })}
                        />
                        <label className="form-check-label w-100" htmlFor={`access_${level.value}`}>
                          <div className="d-flex justify-content-between align-items-start">
                            <div>
                              <h6 className="mb-1">{level.title}</h6>
                              <p className="text-muted mb-0 small">{level.desc}</p>
                            </div>
                            {form.access_level === level.value && (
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

          {form.access_level === 'custom' && (
            <div className="mb-4">
              <h5 className="text-danger mb-3">⚙️ Custom Permissions Configuration</h5>
              <div className="alert alert-warning py-2 mb-3">
                <small>
                  ⚠️ <strong>Custom Mode:</strong> Configure individual permissions as needed.
                  Dependencies will be automatically handled.
                </small>
              </div>
              {PERMISSION_GROUPS.map((group) => (
                <div className="card mb-3" key={group.title}>
                  <div className="card-header bg-primary text-white">
                    <h6 className="mb-0">{group.title}</h6>
                  </div>
                  <div className="card-body">
                    <div className="row g-2">
                      {Object.entries(group.items).map(([key, label]) => (
                        <div className="col-md-6" key={key}>
                          <div className="form-check">
                            <input
                              className="form-check-input"
                              type="checkbox"
                              checked={!!form.permissions[key]}
                              onChange={(e) => handlePermissionChange(key, e.target.checked)}
                              id={`perm_${key}`}
                            />
                            <label className="form-check-label" htmlFor={`perm_${key}`}>
                              {label}
                            </label>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="alert alert-info">
            <h6 className="alert-heading">📋 Summary</h6>
            <div className="small">
              <strong>Name:</strong> {form.name || 'Not set'}
              <br />
              <strong>Role/Designation:</strong> {form.role_designation || 'Not set'}
              <br />
              <strong>Access Level:</strong> {selectedLevel ? selectedLevel.title : 'Not selected'}
              <br />
              <strong>Total Permissions:</strong>{' '}
              {Object.values(form.permissions).filter(Boolean).length}
              <br />
              <strong>Reporting Managers:</strong> {form.reporting_managers.length} selected
            </div>
          </div>
        </div>

        <div className="d-flex justify-content-end gap-2 p-4 border-top">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-success"
            disabled={saving || !canSubmit}
            onClick={() => onSubmit(form)}
          >
            {saving
              ? 'Saving...'
              : mode === 'edit'
                ? '✅ Update User'
                : '✅ Add User'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function AccessManagement() {
  const backendUrl = process.env.REACT_APP_MIPIE_BACKEND_URL;
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [editUser, setEditUser] = useState(null);
  const [tempPassword, setTempPassword] = useState('');
  const companyUser = getStoredCompanyUser();

  const canManage = useMemo(() => {
    const type = companyUser?.permissions?.permission_type;
    if (type === 'Admin' || !type) return true;
    return companyUser?.permissions?.custom_permissions?.can_view_users === true;
  }, [companyUser]);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await axios.get(`${backendUrl}/company/users`, authHeaders());
      if (res.data?.status) {
        setUsers(res.data.data || []);
      } else {
        setError(res.data?.message || 'Failed to load users');
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load users');
    } finally {
      setLoading(false);
    }
  }, [backendUrl]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const handleAdd = async (form) => {
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const res = await axios.post(
        `${backendUrl}/company/users/add`,
        form,
        authHeaders()
      );
      if (res.data?.status) {
        setSuccess(res.data.message);
        setTempPassword(res.data.data?.temporaryPassword || '');
        setShowAdd(false);
        await loadUsers();
      } else {
        setError(res.data?.message || 'Failed to add user');
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to add user');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdate = async (form) => {
    if (!editUser?._id) return;
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const res = await axios.post(
        `${backendUrl}/company/users/update/${editUser._id}`,
        form,
        authHeaders()
      );
      if (res.data?.status) {
        setSuccess(res.data.message);
        setEditUser(null);
        await loadUsers();
      } else {
        setError(res.data?.message || 'Failed to update user');
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to update user');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (user) => {
    if (user.defaultAdmin) {
      setError('Cannot delete the default company admin');
      return;
    }
    if (!window.confirm(`Delete user "${user.name}"?`)) return;
    setError('');
    try {
      const res = await axios.delete(
        `${backendUrl}/company/users/${user._id}`,
        authHeaders()
      );
      if (res.data?.status) {
        setSuccess(res.data.message);
        await loadUsers();
      } else {
        setError(res.data?.message || 'Failed to delete user');
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to delete user');
    }
  };

  const openEdit = async (user) => {
    try {
      const res = await axios.get(
        `${backendUrl}/company/users/users-details/${user._id}`,
        authHeaders()
      );
      const data = res.data?.data || user;
      setEditUser({
        ...data,
        _id: data._id,
        role_designation: data.role_designation || data.designation || '',
        reporting_managers: (data.reporting_managers || []).map((m) => m._id || m),
        access_level: data.access_level || 'custom',
        permissions: {
          ...EMPTY_PERMISSIONS,
          ...(data.permissions?.custom_permissions || {}),
        },
      });
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load user details');
    }
  };

  if (!canManage) {
    return (
      <div className="container-fluid py-4">
        <div className="alert alert-warning">
          You do not have permission to manage company users.
        </div>
      </div>
    );
  }

  return (
    <div className="container-fluid py-4">
      <div className="d-flex justify-content-between align-items-center mb-3">
        <div>
          <h3 className="mb-1">
            <Shield className="me-2" size={22} />
            Access Management
          </h3>
          <p className="text-muted mb-0">
            Manage company users, custom permissions, and team hierarchy.
          </p>
        </div>
        <button className="btn btn-danger" onClick={() => setShowAdd(true)}>
          <Plus size={16} className="me-1" />
          Add User
        </button>
      </div>

      {error && (
        <div className="alert alert-danger d-flex justify-content-between">
          <span>{error}</span>
          <button className="btn btn-sm btn-link" onClick={() => setError('')}>
            <X size={16} />
          </button>
        </div>
      )}
      {success && (
        <div className="alert alert-success d-flex justify-content-between">
          <span>{success}</span>
          <button className="btn btn-sm btn-link" onClick={() => setSuccess('')}>
            <X size={16} />
          </button>
        </div>
      )}
      {tempPassword && (
        <div className="alert alert-info">
          Temporary password for new user: <strong>{tempPassword}</strong>
          <button
            className="btn btn-sm btn-outline-secondary ms-2"
            onClick={() => setTempPassword('')}
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="card">
        <div className="card-header d-flex align-items-center gap-2">
          <Users size={18} />
          <strong>Company Users</strong>
          <span className="badge bg-secondary ms-2">{users.length}</span>
        </div>
        <div className="card-body p-0">
          {loading ? (
            <div className="p-4 text-muted">Loading users...</div>
          ) : users.length === 0 ? (
            <div className="p-4 text-muted">No users found.</div>
          ) : (
            <div className="table-responsive">
              <table className="table table-hover mb-0">
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Access</th>
                    <th>Status</th>
                    <th>Created</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((user) => (
                    <tr key={user._id}>
                      <td>
                        <div className="fw-semibold">{user.name}</div>
                        <small className="text-muted d-block">{user.email}</small>
                        <small className="text-muted">
                          {user.designation || user.role_designation || '-'}
                        </small>
                      </td>
                      <td>
                        <span className="badge bg-light text-dark border">
                          {user.permissions?.permission_type || 'Admin'}
                        </span>
                        {user.defaultAdmin && (
                          <span className="badge bg-danger ms-1">Default Admin</span>
                        )}
                      </td>
                      <td>
                        {user.status !== false ? (
                          <span className="badge bg-success">Active</span>
                        ) : (
                          <span className="badge bg-secondary">Inactive</span>
                        )}
                      </td>
                      <td>
                        {user.createdAt
                          ? new Date(user.createdAt).toLocaleDateString()
                          : '-'}
                      </td>
                      <td>
                        <div className="d-flex gap-1">
                          <button
                            className="btn btn-sm btn-outline-secondary"
                            title="View / Edit"
                            onClick={() => openEdit(user)}
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            className="btn btn-sm btn-outline-danger"
                            title="Delete"
                            disabled={!!user.defaultAdmin}
                            onClick={() => handleDelete(user)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {showAdd && (
        <UserFormModal
          mode="add"
          users={users}
          saving={saving}
          onClose={() => setShowAdd(false)}
          onSubmit={handleAdd}
        />
      )}

      {editUser && (
        <UserFormModal
          mode="edit"
          initialForm={editUser}
          users={users}
          saving={saving}
          onClose={() => setEditUser(null)}
          onSubmit={handleUpdate}
        />
      )}
    </div>
  );
}
