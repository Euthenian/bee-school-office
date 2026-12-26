import { formatLessonTime, formatLessonType, formatTeacherName } from "./class-details.js";
import { groupStudentContacts } from "./contacts.js";
import { formatDate, formatPersonName } from "./format.js";
import { formatParticipantName, formatProspectName, getPrimaryParticipant } from "./trial-lessons.js";
import { withOfficialEmailSignature } from "./email-signature.js";
import { DEFAULT_COMMUNICATION_TEMPLATE_CATEGORY, getCommunicationTemplateCategory } from "./communication-template-categories.js";

export function renderTemplate(template, context = {}) {
  return String(template || "").replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key) => {
    const value = context[key];
    return value === null || value === undefined ? "" : String(value);
  });
}

export function buildStudentCommunicationContext(student) {
  const studentName = formatPersonName(student);

  return {
    recipient_name: studentName,
    student_name: studentName,
    prospect_name: "",
    confirmed_date: "",
    confirmed_time: "",
    school_name: student?.schools?.name || "Bee School",
    lesson_type: "",
    teacher: ""
  };
}

export function buildTrialLessonCommunicationContext(trialLesson) {
  const prospect = trialLesson?.prospects;
  const participant = getPrimaryParticipant(trialLesson);
  const prospectName = formatProspectName(prospect);
  const studentName = participant ? formatParticipantName(participant) : prospectName;
  const dateParts = formatJapaneseTrialDate(trialLesson?.trial_date);
  const bookingImport = Array.isArray(trialLesson?.booking_import)
    ? trialLesson.booking_import[0]
    : trialLesson?.booking_import;

  return {
    recipient_name: prospectName,
    prospect_name: prospectName,
    student_name: studentName,
    student_japanese_name: participant?.japanese_name?.trim() || prospect?.japanese_name?.trim() || studentName,
    confirmed_date: formatDate(trialLesson?.trial_date),
    confirmed_date_jp: dateParts.date,
    confirmed_weekday_jp: dateParts.weekday,
    confirmed_time: formatLessonTime(trialLesson?.trial_time),
    course_name: bookingImport?.course?.trim() || trialLesson?.class_levels?.label || "",
    school_name: trialLesson?.schools?.name || "Bee School",
    lesson_type: formatLessonType(trialLesson?.lesson_type),
    teacher: formatTeacherName(trialLesson?.assigned_teacher)
  };
}

function formatJapaneseTrialDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || "").slice(0, 10));
  if (!match) return { date: "", weekday: "" };

  const date = new Date(`${match[0]}T00:00:00+09:00`);
  if (Number.isNaN(date.getTime())) return { date: "", weekday: "" };
  const parts = new Intl.DateTimeFormat("ja-JP", {
    day: "numeric", month: "numeric", timeZone: "Asia/Tokyo"
  }).formatToParts(date);
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;

  return {
    date: `${month}月${day}日`,
    weekday: new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", weekday: "short" }).format(date)
  };
}

export function getDefaultStudentEmail(student) {
  const groups = groupStudentContacts(student?.student_contacts || []);
  return groups.emails[0]?.value || "";
}

export function getDefaultTrialLessonEmail(trialLesson) {
  return getPreferredContactValue(trialLesson?.prospects?.prospect_contacts || [], "email");
}

export function getDefaultTrialLessonPhone(trialLesson) {
  return getPreferredContactValue(trialLesson?.prospects?.prospect_contacts || [], "phone");
}

function getPreferredContactValue(contacts, type) {
  return [...contacts]
    .filter((contact) => contact.contact_type === type && contact.value)
    .sort((a, b) => Number(Boolean(b.is_primary)) - Number(Boolean(a.is_primary)))[0]?.value || "";
}

// Variables the student email RPCs fill in without trial lesson context.
export const studentEmailTemplateVariables = ["student_name", "student_email", "recipient_name", "school_name"];
export const trialLessonEmailTemplateVariables = [
  ...studentEmailTemplateVariables, "prospect_name", "student_japanese_name",
  "confirmed_date", "confirmed_date_jp", "confirmed_weekday_jp", "confirmed_time",
  "course_name", "lesson_type", "teacher"
];

// Mirrors public.system_communication_template_rules_mvp
// (supabase/migrations/20261126002000_email_template_manager.sql), which the
// save RPC enforces. `required` placeholders must stay for the automation to work.
export const systemTemplateVariableRules = {
  trial_lesson_confirmation: {
    allowed: [
      "recipient_name", "prospect_name", "student_name", "student_japanese_name",
      "confirmed_date", "confirmed_date_jp", "confirmed_weekday_jp", "confirmed_time",
      "course_name", "school_name", "lesson_type", "teacher"
    ],
    required: ["confirmed_date_jp", "confirmed_time"]
  },
  no_show_follow_up: { allowed: ["recipient_name", "student_name"], required: [] },
  monthly_calendar_reminder: { allowed: [...studentEmailTemplateVariables], required: [] },
  student_departure_confirmation: {
    allowed: [
      "student_greeting_name", "departure_month", "last_billing_month",
      "student_name", "recipient_name", "student_email", "school_name"
    ],
    required: ["departure_month", "last_billing_month"]
  },
  ai_eigo_student_invitation: {
    allowed: ["student_name", "school_name", "invitation_link", "expires_at"],
    required: ["invitation_link"]
  },
  school_closure_reminder: {
    allowed: ["closure_dates_jp"],
    required: ["closure_dates_jp"]
  }
};

// prepare_ai_eigo_student_invitation_email_mvp sends fixed text; its template
// row only has to exist and be active, so edits do not change the email.
export const fixedCopyTemplateKeys = ["ai_eigo_student_invitation"];

export const templateVariableLabels = {
  student_name: "Student name",
  student_email: "Student email",
  recipient_name: "Recipient name",
  school_name: "School name",
  prospect_name: "Prospect name",
  student_japanese_name: "Student Japanese name",
  confirmed_date: "Lesson date",
  confirmed_date_jp: "Lesson date (Japanese)",
  confirmed_weekday_jp: "Weekday (Japanese)",
  confirmed_time: "Lesson time",
  course_name: "Course",
  lesson_type: "Lesson type",
  teacher: "Teacher",
  student_greeting_name: "Greeting name",
  departure_month: "Final lesson month",
  last_billing_month: "Final billing month",
  invitation_link: "Invitation link",
  expires_at: "Link expiry date",
  closure_dates_jp: "Affected closure dates and lessons (Japanese)"
};

// Sample values for previews in the Template Manager; real sends resolve on the server.
export const templatePreviewSamples = {
  student_name: "山田 花子",
  student_email: "parent@example.com",
  recipient_name: "山田 花子",
  school_name: "BEE SCHOOL",
  prospect_name: "Yamada Hanako",
  student_japanese_name: "山田 花子",
  confirmed_date: "2026-12-05",
  confirmed_date_jp: "12月5日",
  confirmed_weekday_jp: "土",
  confirmed_time: "16:00",
  course_name: "キッズ英会話",
  lesson_type: "Group",
  teacher: "Emma Smith",
  student_greeting_name: "山田 花子",
  departure_month: "2026年12月",
  last_billing_month: "2026年12月",
  invitation_link: "https://ai-eigo.com/invite/sample",
  expires_at: "2026-12-10",
  closure_dates_jp: "2027年1月13日（水）　山田 花子：グループレッスン 16:00"
};

// One source for the Manager's availability column and all manual email pickers.
// Dedicated workflows retain their own server-side checks and generated values.
export function getEmailTemplateAvailability(template) {
  if (template?.status !== "active") return { destinations: [], reason: "Inactive" };
  if (template.channel !== "email") return { destinations: [], reason: "Email only" };
  if (template.template_key === "ai_eigo_student_invitation") {
    return { destinations: ["Dedicated workflow"], reason: "AI-EIGO invitation link is generated by the invitation workflow" };
  }
  if (template.template_key === "student_departure_confirmation") {
    return { destinations: ["Dedicated workflow"], reason: "Departure dates come from Confirm Departure" };
  }
  if (template.template_key === "school_closure_reminder") {
    return { destinations: ["Dedicated workflow"], reason: "Affected lessons come from the School Calendar" };
  }

  const keys = template.variable_keys || [];
  const trialCompatible = template.template_key !== "monthly_calendar_reminder"
    && keys.every((key) => trialLessonEmailTemplateVariables.includes(key));
  const studentCompatible = !["trial_lesson_confirmation", "trial_reminder"].includes(template.template_key)
    && keys.every((key) => studentEmailTemplateVariables.includes(key));
  const destinations = [
    ...(studentCompatible ? ["Communication Center", "Student Profile", "Class Profile"] : []),
    ...(trialCompatible ? ["Trial Lessons"] : []),
    ...(["trial_lesson_confirmation", "monthly_calendar_reminder"].includes(template.template_key)
      ? ["Dedicated workflow"] : [])
  ];
  let reason = destinations.length ? "" : "Variables are unavailable in manual email composers";
  if (template.template_key === "trial_lesson_confirmation") {
    reason = "Requires trial booking details; booking confirmation also sends automatically";
  } else if (template.template_key === "trial_reminder") {
    reason = "Requires a trial lesson date and time";
  } else if (template.template_key === "monthly_calendar_reminder") {
    reason = "Monthly automation uses the enrolled-student calendar link";
  }
  return { destinations, reason };
}

export function isSelectableStudentEmailTemplate(template) {
  return getEmailTemplateAvailability(template).destinations.includes("Communication Center");
}

export function selectStudentEmailTemplates(templates = []) {
  return templates.filter(isSelectableStudentEmailTemplate);
}

export function selectTrialLessonEmailTemplates(templates = []) {
  return templates.filter((template) => getEmailTemplateAvailability(template).destinations.includes("Trial Lessons"));
}

export function buildTrialLessonTemplateDraft(template, trialLesson, overrides = {}) {
  const prospect = trialLesson?.prospects;
  const participant = getPrimaryParticipant(trialLesson);
  const recipientName = prospect?.japanese_name?.trim() || prospect?.alphabet_name?.trim() || "";
  const context = {
    ...buildTrialLessonCommunicationContext(trialLesson),
    recipient_name: recipientName,
    student_name: participant?.japanese_name?.trim() || participant?.alphabet_name?.trim() || recipientName,
    student_email: getDefaultTrialLessonEmail(trialLesson)
  };
  const subjectTemplate = normalizeTemplateVariables(overrides.subject ?? template?.subject_template).replace(/\r\n?/g, "\n");
  const bodyTemplate = normalizeTemplateVariables(overrides.body ?? template?.body_template).replace(/\r\n?/g, "\n");
  const variables = findTemplateVariables(subjectTemplate, bodyTemplate);
  const unsupported = variables.find((key) => !trialLessonEmailTemplateVariables.includes(key));
  const missing = variables.find((key) => !String(context[key] || "").trim());
  const subject = renderTemplate(subjectTemplate, context);
  const body = renderTemplate(bodyTemplate, context);
  const error = unsupported ? `Unsupported template variable: {{${unsupported}}}.`
    : missing ? `Missing recipient value for {{${missing}}}.`
      : /\{\{|\}\}/.test(`${subject}\n${body}`) ? "Unresolved template variable in email."
        : "";

  return {
    body,
    communicationType: template?.communication_type || "custom",
    error,
    subject,
    templateKey: template?.template_key || ""
  };
}

export function getTemplateVariableRules(template) {
  if (template?.is_system) {
    return systemTemplateVariableRules[template.template_key] || { allowed: [], required: [] };
  }
  return template?.category === "school_closures_holidays"
    ? { allowed: [...trialLessonEmailTemplateVariables, "closure_dates_jp"], required: [] }
    : { allowed: trialLessonEmailTemplateVariables, required: [] };
}

// The save RPC stores {{ name }} as {{name}}, the form automations replace.
export function normalizeTemplateVariables(text) {
  return String(text || "").replace(/\{\{\s*([a-z_]+)\s*\}\}/g, "{{$1}}");
}

export function findTemplateVariables(...texts) {
  const keys = [];
  for (const text of texts) {
    for (const match of normalizeTemplateVariables(text).matchAll(/\{\{([a-z_]+)\}\}/g)) {
      if (!keys.includes(match[1])) keys.push(match[1]);
    }
  }
  return keys;
}

// Client-side copy of the save RPC's variable checks, so staff see the problem
// before saving. Returns an error message, or "" when the draft can be saved.
export function validateTemplateDraft(draft, template) {
  const name = String(draft?.name || "").trim();
  const subject = normalizeTemplateVariables(draft?.subject_template).trim();
  const body = normalizeTemplateVariables(draft?.body_template).trim();
  if (!name || !subject || !body) return "Template name, email subject and message body are required.";
  if (name.length > 200) return "Template name must be at most 200 characters.";
  if (/[\r\n]/.test(subject)) return "Email subject must be a single line.";
  if (/\{\{|\}\}/.test(`${subject}\n${body}`.replace(/\{\{[a-z_]+\}\}/g, ""))) {
    return "Malformed variable. Write variables exactly as {{name}}, for example {{student_name}}.";
  }
  const { allowed, required } = getTemplateVariableRules(template);
  const used = findTemplateVariables(subject, body);
  const unsupported = used.filter((key) => !allowed.includes(key));
  if (unsupported.length) {
    return `Unsupported variable${unsupported.length === 1 ? "" : "s"} ${unsupported.map((key) => `{{${key}}}`).join(", ")}. This template can use: ${allowed.map((key) => `{{${key}}}`).join(", ")}.`;
  }
  const missing = required.filter((key) => !used.includes(key));
  if (missing.length) {
    return `This system template must keep ${missing.map((key) => `{{${key}}}`).join(", ")}. Its automation fills ${missing.length === 1 ? "it" : "them"} in.`;
  }
  return "";
}

export function buildTemplatePreview(template) {
  return {
    subject: renderTemplate(normalizeTemplateVariables(template?.subject_template), templatePreviewSamples),
    body: renderTemplate(normalizeTemplateVariables(template?.body_template), templatePreviewSamples)
  };
}

export function buildDuplicateTemplateDraft(template) {
  return {
    id: null,
    is_system: false,
    category: getCommunicationTemplateCategory(template).key,
    subcategory: template?.subcategory || null,
    name: `${template?.name || "Template"} (copy)`,
    subject_template: template?.subject_template || "",
    body_template: withOfficialEmailSignature(template?.body_template),
    status: "inactive"
  };
}

export function filterTemplates(templates = [], { search = "", type = "all", status = "all", category = "all" } = {}) {
  const query = search.trim().toLowerCase();
  return templates.filter((template) =>
    (type === "all" || (type === "system") === Boolean(template.is_system))
    && (status === "all" || template.status === status)
    && (category === "all" || (template.category || DEFAULT_COMMUNICATION_TEMPLATE_CATEGORY) === category)
    && (!query || `${template.name || ""}\n${template.subject_template || ""}`.toLowerCase().includes(query))
  );
}
