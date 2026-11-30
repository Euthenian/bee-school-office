export const DEFAULT_COMMUNICATION_TEMPLATE_CATEGORY = "general_communication";

export const communicationTemplateCategories = [
  { key: "school_closures_holidays", label: "School Closures & Holidays" },
  { key: "payments_billing", label: "Payments & Billing" },
  { key: "trial_lessons_follow_up", label: "Trial Lessons & Follow-up" },
  { key: "student_enrollment_departure", label: "Student Enrollment & Departure" },
  { key: "online_learning_ai_eigo", label: "Online Learning & AI-EIGO" },
  { key: DEFAULT_COMMUNICATION_TEMPLATE_CATEGORY, label: "General Communication" }
];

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
