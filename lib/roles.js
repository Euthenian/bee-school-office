export const roles = [
  "super_admin",
  "franchise_owner",
  "school_manager",
  "office_staff",
  "teacher"
];

export const roleLabels = {
  super_admin: "Super Admin",
  franchise_owner: "Franchise Owner",
  school_manager: "School Manager",
  office_staff: "Office Staff",
  teacher: "Teacher"
};

export const navigationItems = [
  {
    href: "/dashboard/",
    label: "Dashboard",
    roles
  },
  {
    href: "/students/",
    label: "Students",
    roles
  },
  {
    href: "/questions/",
    label: "Questions",
    roles: ["super_admin", "franchise_owner", "school_manager", "office_staff"]
  },
  {
    href: "/trial-lessons/",
    label: "Trial Lessons",
    roles
  },
  {
    href: "/schools/",
    label: "Schools",
    roles: ["super_admin", "franchise_owner", "school_manager", "office_staff"]
  },
  {
    href: "/school-calendar/",
    label: "School Calendar",
    roles: ["super_admin", "franchise_owner", "school_manager", "office_staff"]
  },
  {
    href: "/staff/",
    label: "Staff",
    roles: ["super_admin", "franchise_owner", "school_manager", "office_staff"]
  },
  {
    href: "/teachers/",
    label: "Teachers",
    roles: ["super_admin", "franchise_owner", "school_manager", "office_staff"]
  },
  {
    href: "/classes/",
    label: "Classes",
    roles: ["super_admin", "franchise_owner", "school_manager", "office_staff"]
  },
  {
    href: "/communications/",
    label: "Communication Center",
    icon: "mail",
    roles,
    canAccess: canManageCommunications
  },
  {
    href: "/automations/",
    label: "Automations",
    roles: ["super_admin", "franchise_owner"],
    canAccess: canViewAutomations
  },
  {
    href: "/finance/",
    label: "Finance",
    roles: ["super_admin"]
  },
  {
    href: "/payroll/",
    label: "Payroll",
    roles: ["super_admin"]
  },
  {
    href: "/billing/",
    label: "Billing",
    roles: ["super_admin"]
  },
  {
    href: "/expenses/",
    label: "Expenses",
    roles: ["super_admin"]
  },
  {
    href: "/expenses/financial-docs/",
    label: "Financial docs to check",
    roles: ["super_admin"]
  },
  {
    href: "/todo/",
    label: "To Do",
    roles: ["super_admin", "franchise_owner", "school_manager", "office_staff"]
  },
  {
    href: "/users/",
    label: "Users",
    roles: ["super_admin", "franchise_owner", "school_manager"]
  },
  {
    href: "/settings/",
    label: "Settings",
    roles: ["super_admin", "franchise_owner", "school_manager", "office_staff"]
  }
];

export function getRoleSet(profile) {
  const roleSet = new Set();

  for (const membership of profile?.organization_memberships || []) {
    if (membership?.role) roleSet.add(membership.role);
  }

  for (const membership of profile?.school_memberships || []) {
    if (membership?.role) roleSet.add(membership.role);
  }

  return roleSet;
}

export function getHighestRole(profile) {
  const roleSet = getRoleSet(profile);
  return roles.find((role) => roleSet.has(role)) || "";
}

export function getVisibleNavigation(profile) {
  const roleSet = getRoleSet(profile);

  if (!roleSet.size) {
    return navigationItems.filter((item) => item.href === "/dashboard/");
  }

  return navigationItems.filter(
    (item) => item.roles.some((role) => roleSet.has(role)) && (!item.canAccess || item.canAccess(profile))
  );
}

export function canCreateStudents(profile) {
  const roleSet = getRoleSet(profile);
  return ["super_admin", "franchise_owner", "school_manager", "office_staff"].some((role) => roleSet.has(role));
}

export function canManageTrialLessons(profile) {
  return canCreateStudents(profile);
}

export function canManageStudentQuestions(profile) {
  return canCreateStudents(profile);
}

export function canManageAiEigoInvitations(profile) {
  return canCreateStudents(profile);
}

export function canManageCommunications(profile) {
  return canCreateStudents(profile);
}

export function canViewAutomations(profile) {
  const roleSet = getRoleSet(profile);
  return roleSet.has("super_admin") || roleSet.has("franchise_owner");
}

export function canManageStaff(profile) {
  return canCreateStudents(profile);
}

export function canManageClasses(profile) {
  return canCreateStudents(profile);
}

export function canManageSchoolCalendarSchool(profile, school) {
  if (!school?.id || !school?.organization_id) return false;
  if (getRoleSet(profile).has("super_admin")) return true;
  if ((profile?.organization_memberships || []).some((membership) =>
    membership.organization_id === school.organization_id && ["franchise_owner", "office_staff"].includes(membership.role))) return true;
  return (profile?.school_memberships || []).some((membership) =>
    membership.school_id === school.id && ["school_manager", "office_staff"].includes(membership.role));
}

export function canManagePayroll(profile) {
  return getRoleSet(profile).has("super_admin");
}

export function canManageBilling(profile) {
  return getRoleSet(profile).has("super_admin");
}

export function canManageExpenses(profile) {
  return getRoleSet(profile).has("super_admin");
}

export function canManageFinancialDocuments(profile) {
  return canManageExpenses(profile);
}

export function canManageOfficeTodos(profile) {
  const roleSet = getRoleSet(profile);
  return ["super_admin", "franchise_owner", "school_manager", "office_staff"].some((role) => roleSet.has(role));
}

export function canManageFinance(profile) {
  return getRoleSet(profile).has("super_admin");
}

export function canViewStudentFinance(profile) {
  const roleSet = getRoleSet(profile);
  return ["super_admin", "franchise_owner", "school_manager", "office_staff"].some((role) => roleSet.has(role));
}

export function canViewStudentBankDetails(profile) {
  const roleSet = getRoleSet(profile);
  return ["super_admin", "franchise_owner", "school_manager"].some((role) => roleSet.has(role));
}

export function canEditStudentFinance(profile) {
  return canViewStudentFinance(profile);
}

export function canEditStudentBankDetails(profile) {
  return canViewStudentBankDetails(profile);
}


