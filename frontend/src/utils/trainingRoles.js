export const hasAcademicCoordinatorFlag = (customPermissions = {}) =>
  Boolean(customPermissions?.can_be_academic_coordinator) ||
  Boolean(customPermissions?.can_be_mis);

export const canUseAcademicCoordinatorAccess = (permissions) => {
  if (!permissions) return false;
  if (permissions.permission_type === 'Admin') return true;
  return hasAcademicCoordinatorFlag(permissions.custom_permissions);
};

export const canManageTrainingFlag = (permissions, flag) => {
  if (canUseAcademicCoordinatorAccess(permissions)) return true;
  return permissions?.permission_type === 'Custom' && Boolean(permissions?.custom_permissions?.[flag]);
};
