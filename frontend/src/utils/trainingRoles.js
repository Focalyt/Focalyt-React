export const hasAcademicCoordinatorFlag = (customPermissions = {}) =>
  customPermissions?.can_be_academic_coordinator === true ||
  customPermissions?.can_be_mis === true;

export const canUseAcademicCoordinatorAccess = (permissions) => {
  if (!permissions) return false;
  if (permissions.permission_type === 'Admin') return true;
  return hasAcademicCoordinatorFlag(permissions.custom_permissions);
};
