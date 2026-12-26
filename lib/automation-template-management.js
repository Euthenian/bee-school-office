import { getEmailTemplateAvailability } from "./communication-templates.js";

const monthlyVariables = new Set(["student_name", "student_email", "recipient_name", "school_name"]);
const automaticTemplateKeys = new Set([
  "school_closure_reminder", "monthly_calendar_reminder", "trial_lesson_confirmation", "no_show_follow_up"
]);
const manualDestinations = new Set(["Communication Center", "Student Profile", "Class Profile", "Trial Lessons"]);
const manualDedicatedKeys = new Set(["ai_eigo_student_invitation", "student_departure_confirmation"]);

export function isCompatibleAutomationTemplate(template, automation, { requireReady = true } = {}) {
  if (!template || template.channel !== "email" || (requireReady && template.status !== "active")) return false;
  const keys = template.variable_keys || [];
  if (automation === "school_closure_reminder") {
    return template.category === "school_closures_holidays"
      && keys.length === 1 && keys[0] === "closure_dates_jp";
  }
  if (automation === "monthly_calendar_reminder") {
    return template.category === "general_communication" && template.subcategory === "calendar_updates"
      && keys.every((key) => monthlyVariables.has(key))
      && (!requireReady || (template.body_template?.includes("[Calendar URL]") === false
        && /https?:\/\/[^\s]+/i.test(template.body_template || "")));
  }
  return false;
}

export function templateUsage(template, associations = []) {
  const destinations = getEmailTemplateAvailability({ ...template, status: "active" }).destinations;
  const manual = destinations.some((destination) => manualDestinations.has(destination))
    || manualDedicatedKeys.has(template.template_key);
  const automated = associations.length > 0 || automaticTemplateKeys.has(template.template_key)
    || isCompatibleAutomationTemplate(template, "school_closure_reminder", { requireReady: false })
    || isCompatibleAutomationTemplate(template, "monthly_calendar_reminder", { requireReady: false });
  return { manual, automated, label: manual && automated ? "Manual & Automated" : automated ? "Automated" : "Manual" };
}

export function filterByTemplateUsage(templates, usage, associationsByKey) {
  if (usage === "all") return templates;
  return templates.filter((template) => templateUsage(template, associationsByKey[template.template_key] || [])[usage]);
}

export function buildAutomationAssociations(monthlyRows = [], closureRows = [], schools = [], organizationIds = []) {
  const byKey = {};
  const schoolById = new Map(schools.map((school) => [school.id, school]));
  const organizations = [...new Set([...organizationIds, ...schools.map((school) => school.organization_id)])];
  const monthlyByOrganization = new Map(monthlyRows.map((row) => [row.organization_id, row]));
  const closureBySchool = new Map(closureRows.map((row) => [row.school_id, row]));
  const effectiveMonthly = organizations.map((organizationId) => monthlyByOrganization.get(organizationId) || {
    organization_id: organizationId, template_key: "monthly_calendar_reminder", enabled: false
  });
  const effectiveClosure = schools.map((school) => closureBySchool.get(school.id)
    || (school.status === "inactive" ? null : {
      school_id: school.id, organization_id: school.organization_id,
      template_key: "school_closure_reminder", enabled: false
    })).filter(Boolean);
  for (const row of effectiveMonthly) {
    const association = {
      key: "monthly_calendar_reminder", label: "Monthly Calendar Reminder",
      scope: schools.find((school) => school.organization_id === row.organization_id)?.organizations?.name || "Organization",
      enabled: row.enabled,
      href: `/automations/?automation=monthly_calendar_reminder&organizationId=${encodeURIComponent(row.organization_id)}#monthly-calendar-reminder`
    };
    (byKey[row.template_key] ||= []).push(association);
  }
  for (const row of effectiveClosure) {
    const association = {
      key: "school_closure_reminder", label: "School Closure Reminder",
      scope: schoolById.get(row.school_id)?.name || "School", enabled: row.enabled,
      href: `/automations/?automation=school_closure_reminder&organizationId=${encodeURIComponent(row.organization_id)}&schoolId=${encodeURIComponent(row.school_id)}#school-closure-reminder`
    };
    (byKey[row.template_key] ||= []).push(association);
  }
  return byKey;
}

export function nextMonthlyReminderRun(now, day, time) {
  const match = /^(\d{2}):(\d{2})$/.exec(String(time || ""));
  if (!Number.isInteger(Number(day)) || Number(day) < 1 || Number(day) > 28
    || !match || Number(match[1]) > 23 || Number(match[2]) > 59) return null;
  const date = new Date(now);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Tokyo", year: "numeric", month: "numeric", day: "numeric"
  }).formatToParts(date);
  const year = Number(parts.find((part) => part.type === "year")?.value);
  const month = Number(parts.find((part) => part.type === "month")?.value);
  for (let offset = 0; offset <= 1 && month + offset <= 12; offset += 1) {
    const candidate = new Date(`${year}-${String(month + offset).padStart(2, "0")}-${String(day).padStart(2, "0")}T${time}:00+09:00`);
    if (!Number.isNaN(candidate.getTime()) && candidate > date) return candidate.toISOString();
  }
  const next = new Date(`${year + 1}-01-${String(day).padStart(2, "0")}T${time}:00+09:00`);
  return next.toISOString();
}
