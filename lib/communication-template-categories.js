export const DEFAULT_COMMUNICATION_TEMPLATE_CATEGORY = "general_communication";

export const communicationTemplateCategories = [
  { key: "school_closures_holidays", label: "School Closures & Holidays" },
  { key: "payments_billing", label: "Payments & Billing" },
  { key: "trial_lessons_follow_up", label: "Trial Lessons & Follow-up" },
  { key: "student_enrollment_departure", label: "Student Enrollment & Departure" },
  { key: "online_learning_ai_eigo", label: "Online Learning & AI-EIGO" },
  { key: DEFAULT_COMMUNICATION_TEMPLATE_CATEGORY, label: "General Communication" }
];

export const communicationTemplateSubcategories = {
  school_closures_holidays: [
    { key: "group_lessons", label: "Group Lessons" },
    { key: "private_lessons", label: "Private Lessons" },
    { key: "seasonal_holidays", label: "Seasonal Holidays" }
  ],
  payments_billing: [{ key: "payment_information", label: "Payment Information" }],
  trial_lessons_follow_up: [
    { key: "bookings", label: "Bookings" },
    { key: "reminders", label: "Reminders" },
    { key: "follow_up", label: "Follow-up" }
  ],
  student_enrollment_departure: [
    { key: "enrollment", label: "Enrollment" },
    { key: "departures", label: "Departures" }
  ],
  online_learning_ai_eigo: [{ key: "invitations", label: "Invitations" }],
  general_communication: [
    { key: "general_messages", label: "General Messages" },
    { key: "schedule_updates", label: "Schedule Updates" },
    { key: "calendar_updates", label: "Calendar Updates" }
  ]
};

export function getCommunicationTemplateSubcategories(category) {
  return communicationTemplateSubcategories[category] || [];
}

export function getCommunicationTemplateCategory(template) {
  return communicationTemplateCategories.find((category) => category.key === template?.category)
    || communicationTemplateCategories[communicationTemplateCategories.length - 1];
}

export function groupCommunicationTemplates(templates = []) {
  return communicationTemplateCategories.map((category) => ({
    ...category,
    templates: templates.filter((template) => getCommunicationTemplateCategory(template).key === category.key)
  })).filter((category) => category.templates.length);
}

export function groupManagerTemplates(templates = [], schoolOrders = []) {
  const orderByTemplateId = new Map(schoolOrders.map((row) => [row.template_id, row]));
  function compareInGroup(a, b) {
    const aOrder = orderByTemplateId.get(a.id);
    const bOrder = orderByTemplateId.get(b.id);
    const aRank = aOrder?.category === a.category && aOrder?.subcategory === a.subcategory
      ? aOrder.display_order : null;
    const bRank = bOrder?.category === b.category && bOrder?.subcategory === b.subcategory
      ? bOrder.display_order : null;
    if (aRank != null && bRank != null) return aRank - bRank;
    if (aRank != null) return -1;
    if (bRank != null) return 1;
    return (a.created_at || "").localeCompare(b.created_at || "")
      || (a.name || "").localeCompare(b.name || "") || a.id.localeCompare(b.id);
  }

  return groupCommunicationTemplates(templates).map((category) => {
    const active = category.templates.filter((template) => template.status === "active");
    const validSubcategories = getCommunicationTemplateSubcategories(category.key);
    const subgroups = validSubcategories.map((subgroup) => ({
      ...subgroup,
      templates: active.filter((template) => template.subcategory === subgroup.key).sort(compareInGroup)
    })).filter((subgroup) => subgroup.templates.length);
    const knownKeys = new Set(validSubcategories.map((subgroup) => subgroup.key));
    const uncategorized = active.filter((template) => !knownKeys.has(template.subcategory)).sort(compareInGroup);
    if (uncategorized.length) {
      subgroups.push({ key: "", label: "Other Templates", templates: uncategorized });
    }
    return {
      ...category,
      subgroups,
      inactiveTemplates: category.templates.filter((template) => template.status !== "active").sort(compareInGroup)
    };
  });
}
