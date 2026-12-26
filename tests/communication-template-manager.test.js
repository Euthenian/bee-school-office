import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { selectClassEmailTemplates } from "../lib/class-mail.js";
import {
  buildDuplicateTemplateDraft,
  buildTemplatePreview,
  filterTemplates,
  findTemplateVariables,
  getEmailTemplateAvailability,
  getTemplateVariableRules,
  normalizeTemplateVariables,
  selectStudentEmailTemplates,
  studentEmailTemplateVariables,
  systemTemplateVariableRules,
  trialLessonEmailTemplateVariables,
  templatePreviewSamples,
  templateVariableLabels,
  validateTemplateDraft
} from "../lib/communication-templates.js";
import { saveCommunicationTemplate, setCommunicationTemplateStatus } from "../lib/data.js";
import { OFFICIAL_EMAIL_SIGNATURE } from "../lib/email-signature.js";
import {
  communicationTemplateCategories,
  getCommunicationTemplateCategory,
  groupCommunicationTemplates
} from "../lib/communication-template-categories.js";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const migration = read("../supabase/migrations/20261126002000_email_template_manager.sql");
const reminderMigration = read("../supabase/migrations/20261225001000_school_closure_reminder_automation.sql");
const availabilityMigration = read("../supabase/migrations/20261130001000_trial_template_availability.sql");
const categoryMigration = read("../supabase/migrations/20261130002000_communication_template_categories.sql");
const manager = read("../components/CommunicationTemplateManager.js");
const center = read("../app/(app)/communications/page.js");
const composers = [read("../components/StudentTemplateComposer.js"), read("../components/StudentProfileEmailComposer.js")];
const classProfile = read("../app/(app)/classes/profile/page.js");
const selector = read("../components/EmailTemplateSelector.js");

const automationKeys = [
  "trial_lesson_confirmation", "no_show_follow_up", "monthly_calendar_reminder",
  "student_departure_confirmation", "ai_eigo_student_invitation", "school_closure_reminder"
];

function parseSqlArray(text) {
  return [...text.matchAll(/'([a-z_]+)'/g)].map((match) => match[1]);
}

test("system template rules in JS mirror the SQL rules exactly", () => {
  const rows = [...reminderMigration.matchAll(/\('([a-z_]+)',\s*array\[([^\]]*)\]::text\[\],\s*array\[([^\]]*)\]::text\[\]\)/g)];
  const sqlRules = Object.fromEntries(rows.map(([, key, allowed, required]) => [key, {
    allowed: parseSqlArray(allowed), required: parseSqlArray(required)
  }]));
  assert.deepEqual(Object.keys(sqlRules), automationKeys);
  assert.deepEqual(sqlRules, systemTemplateVariableRules);
  assert.match(migration, /v_allowed := array\['student_name', 'student_email', 'recipient_name', 'school_name'\]/);
  assert.deepEqual(studentEmailTemplateVariables, ["student_name", "student_email", "recipient_name", "school_name"]);
  assert.match(availabilityMigration, /'prospect_name', 'student_japanese_name', 'confirmed_date', 'confirmed_date_jp'/);
  assert.ok(trialLessonEmailTemplateVariables.includes("confirmed_time"));
  for (const key of Object.values(systemTemplateVariableRules).flatMap((rule) => rule.allowed)) {
    assert.ok(templateVariableLabels[key], `${key} has a label`);
    assert.ok(templatePreviewSamples[key], `${key} has a preview sample`);
  }
});

test("one eligibility rule drives Communication Center, Student Profile, and Class Profile pickers", () => {
  const template = (template_key, overrides = {}) => ({
    id: template_key, template_key, status: "active", channel: "email", variable_keys: [], ...overrides
  });
  const rows = [
    template("custom_abc", { variable_keys: ["student_name"] }),
    template("no_lessons_today"),
    template("custom_off", { status: "inactive" }),
    template("trial_lesson_confirmation", { variable_keys: ["confirmed_date_jp"] }),
    template("student_departure_confirmation", { variable_keys: [] }),
    template("sms", { channel: "phone" })
  ];
  assert.deepEqual(selectStudentEmailTemplates(rows).map((row) => row.template_key), ["custom_abc", "no_lessons_today"]);
  assert.equal(selectClassEmailTemplates, selectStudentEmailTemplates);
  for (const source of composers) {
    assert.match(source, /selectStudentEmailTemplates\(data \|\| \[\]\)/);
    assert.doesNotMatch(source, /supportedVariables/);
  }
  assert.match(classProfile, /selectClassEmailTemplates\(data \|\| \[\]\)/);
});

test("categories group existing rows without changing eligibility", () => {
  assert.deepEqual(communicationTemplateCategories.map((category) => category.key), [
    "school_closures_holidays", "payments_billing", "trial_lessons_follow_up",
    "student_enrollment_departure", "online_learning_ai_eigo", "general_communication"
  ]);
  const rows = [
    { id: "1", category: "payments_billing", status: "active", channel: "email", variable_keys: [] },
    { id: "2", category: "school_closures_holidays", status: "inactive", channel: "email", variable_keys: [] },
    { id: "3", status: "active", channel: "email", variable_keys: [] }
  ];
  assert.deepEqual(groupCommunicationTemplates(rows).map((group) => [group.key, group.templates.length]), [
    ["school_closures_holidays", 1], ["payments_billing", 1], ["general_communication", 1]
  ]);
  assert.equal(getCommunicationTemplateCategory(rows[2]).key, "general_communication");
  assert.equal(getEmailTemplateAvailability(rows[0]).destinations.length, 4);
  assert.deepEqual(getEmailTemplateAvailability(rows[1]).destinations, []);
  for (const key of ["no_lessons_today", "payment_information", "trial_reminder", "welcome_enrollment", "ai_eigo_student_invitation"]) {
    assert.ok(categoryMigration.includes(`'${key}'`), `${key} is assigned by key`);
  }
  assert.match(categoryMigration, /where category is null;/);
  assert.match(categoryMigration, /p_category text/);
  assert.match(categoryMigration, /public\.save_student_email_template_mvp\(\s*p_template_id, p_name, p_subject, p_body, p_status\s*\)/);
});

test("all manual composers share the searchable category selector", () => {
  const sources = [center, ...composers, classProfile,
    read("../components/CommunicationComposer.js"), read("../app/(app)/trial-lessons/page.js")];
  for (const source of sources) {
    // The Communication Center opens StudentTemplateComposer rather than rendering the selector itself.
    if (source === center) continue;
    assert.match(source, /<EmailTemplateSelector/);
  }
  assert.match(selector, /type="search"/);
  assert.match(selector, /subject_template/);
  assert.match(selector, /<optgroup/);
  assert.match(selector, /freeWriteLabel/);
  assert.match(manager, /groupManagerTemplates\(shownTemplates, schoolOrders\)/);
  assert.match(manager, /updateFilter\("category"/);
});

test("availability explains dedicated, trial-only, inactive, and compatible custom templates", () => {
  const row = (template_key, variable_keys = [], overrides = {}) => ({
    template_key, variable_keys, status: "active", channel: "email", is_system: false, ...overrides
  });
  assert.deepEqual(getEmailTemplateAvailability(row("custom_new", ["recipient_name"])).destinations,
    ["Communication Center", "Student Profile", "Class Profile", "Trial Lessons"]);
  assert.deepEqual(getEmailTemplateAvailability(row("custom_trial", ["confirmed_date"])).destinations,
    ["Trial Lessons"]);
  assert.deepEqual(getEmailTemplateAvailability(row("trial_reminder", ["confirmed_time"])).destinations,
    ["Trial Lessons"]);
  assert.deepEqual(getEmailTemplateAvailability(row("trial_lesson_confirmation", ["confirmed_time"], { is_system: true })).destinations,
    ["Trial Lessons", "Dedicated workflow"]);
  assert.deepEqual(getEmailTemplateAvailability(row("ai_eigo_student_invitation", ["invitation_link"])).destinations,
    ["Dedicated workflow"]);
  assert.deepEqual(getEmailTemplateAvailability(row("student_departure_confirmation", ["departure_month"])).destinations,
    ["Dedicated workflow"]);
  assert.deepEqual(getEmailTemplateAvailability(row("monthly_calendar_reminder", ["student_name"], { is_system: true })).destinations,
    ["Communication Center", "Student Profile", "Class Profile", "Dedicated workflow"]);
  assert.deepEqual(getEmailTemplateAvailability(row("custom_off", [], { status: "inactive" })),
    { destinations: [], reason: "Inactive" });
  assert.match(manager, /<th>Available in<\/th>/);
  assert.match(manager, /getEmailTemplateAvailability\(template\)/);
});

test("variables are detected, normalized, and checked before saving", () => {
  assert.equal(normalizeTemplateVariables("{{ student_name }}様"), "{{student_name}}様");
  assert.deepEqual(findTemplateVariables("{{school_name}} {{ student_name }}", "{{student_name}}"), ["school_name", "student_name"]);

  const custom = { is_system: false };
  const draft = (subject, body, name = "休校のお知らせ") => ({ name, subject_template: subject, body_template: body });
  assert.equal(validateTemplateDraft(draft("件名", "{{student_name}}様\n\n本文"), custom), "");
  assert.equal(validateTemplateDraft(draft("件名", "{{course_name}}"), custom), "");
  assert.match(validateTemplateDraft(draft("件名", "{{invitation_link}}"), custom), /^Unsupported variable \{\{invitation_link\}\}\./);
  assert.match(validateTemplateDraft(draft("件名", "{{student_name}"), custom), /^Malformed variable/);
  assert.match(validateTemplateDraft(draft("", "本文"), custom), /required/);
  assert.match(validateTemplateDraft(draft("件名", "本文", " "), custom), /required/);
  assert.match(validateTemplateDraft(draft("件名\n二行目", "本文"), custom), /single line/);

  const trial = { is_system: true, template_key: "trial_lesson_confirmation" };
  assert.deepEqual(getTemplateVariableRules(trial), systemTemplateVariableRules.trial_lesson_confirmation);
  assert.equal(validateTemplateDraft(draft("確認", "{{confirmed_date_jp}} {{confirmed_time}} {{teacher}}"), trial), "");
  assert.match(validateTemplateDraft(draft("確認", "{{confirmed_date_jp}}のみ"), trial), /must keep \{\{confirmed_time\}\}/);
  assert.match(validateTemplateDraft(draft("確認", "{{confirmed_date_jp}} {{confirmed_time}} {{invitation_link}}"), trial), /Unsupported/);
});

test("duplicates are inactive custom copies; search and filters narrow the list", () => {
  const system = { id: "1", template_key: "no_show_follow_up", category: "trial_lessons_follow_up", is_system: true, name: "No-show follow-up", subject_template: "Follow-up", body_template: "Hello", status: "active" };
  assert.deepEqual(buildDuplicateTemplateDraft(system), {
    id: null, is_system: false, category: "trial_lessons_follow_up", subcategory: null, name: "No-show follow-up (copy)", subject_template: "Follow-up", body_template: `Hello\n\n${OFFICIAL_EMAIL_SIGNATURE}`, status: "inactive"
  });

  const templates = [
    system,
    { id: "2", is_system: false, name: "No Lessons Today", subject_template: "本日の休校について", status: "active" },
    { id: "3", is_system: false, name: "Old notice", subject_template: "Spring break", status: "inactive" }
  ];
  const ids = (filters) => filterTemplates(templates, filters).map((template) => template.id);
  assert.deepEqual(ids({}), ["1", "2", "3"]);
  assert.deepEqual(ids({ type: "system" }), ["1"]);
  assert.deepEqual(ids({ type: "custom" }), ["2", "3"]);
  assert.deepEqual(ids({ status: "inactive" }), ["3"]);
  assert.deepEqual(ids({ category: "trial_lessons_follow_up", status: "active" }), ["1"]);
  assert.deepEqual(ids({ search: "休校" }), ["2"]);
  assert.deepEqual(ids({ search: "spring" }), ["3"]);
  assert.deepEqual(ids({ search: "no", type: "custom", status: "active" }), ["2"]);
});

test("new templates start with the official signature and duplicates do not double it", () => {
  assert.match(manager, /body_template: `\\n\\n\$\{OFFICIAL_EMAIL_SIGNATURE\}`/);
  const existing = { name: "Notice", subject_template: "Subject", body_template: `本文\n\n${OFFICIAL_EMAIL_SIGNATURE}` };
  const first = buildDuplicateTemplateDraft(existing);
  const second = buildDuplicateTemplateDraft(first);
  assert.equal(first.body_template, existing.body_template);
  assert.equal(second.body_template, existing.body_template);
});

test("preview renders sample values and keeps Japanese paragraph breaks", () => {
  const body = "{{student_name}}様\n\nいつもお世話になっております。\nBEE SCHOOLでございます。\n\n本日は休校日です。";
  const preview = buildTemplatePreview({ subject_template: "{{ school_name }}より", body_template: body });
  assert.equal(preview.subject, "BEE SCHOOLより");
  assert.equal(preview.body, `山田 花子様\n\nいつもお世話になっております。\nBEE SCHOOLでございます。\n\n本日は休校日です。`);
  assert.match(manager, /<pre className="communication-preview-body">\{preview\.body\}<\/pre>/);
});

test("the browser sends category with template content; keys are generated server-side", async () => {
  const calls = [];
  const supabase = { rpc(name, args) { calls.push({ name, args }); return { data: "id", error: null }; } };
  await saveCommunicationTemplate(supabase, { id: null, name: "A", category: "payments_billing", subject_template: "S", body_template: "B", status: "inactive" });
  await saveCommunicationTemplate(supabase, { id: "t1", name: "A", category: "trial_lessons_follow_up", subject_template: null, body_template: null });
  await setCommunicationTemplateStatus(supabase, "t1", "active");
  assert.deepEqual(calls, [
    { name: "save_student_email_template_mvp", args: { p_template_id: null, p_name: "A", p_subject: "S", p_body: "B", p_status: "inactive", p_category: "payments_billing" } },
    { name: "save_student_email_template_mvp", args: { p_template_id: "t1", p_name: "A", p_subject: null, p_body: null, p_status: null, p_category: "trial_lessons_follow_up" } },
    { name: "save_student_email_template_mvp", args: { p_template_id: "t1", p_name: null, p_subject: null, p_body: null, p_status: "active", p_category: null } }
  ]);
  assert.match(migration, /'custom_' \|\| substr\(replace\(gen_random_uuid\(\)::text, '-', ''\), 1, 12\)/);
  assert.match(migration, /coalesce\(p_status, 'active'\)/);
});

test("the database protects system templates, keys, and rows", () => {
  assert.match(migration, /drop function if exists public\.save_student_email_template_mvp\(uuid, text, text, text, text, text\[\], text\);/);
  assert.match(migration, /security definer/);
  assert.match(migration, /if auth\.uid\(\) is null or not public\.is_super_admin\(\) then\s+raise exception 'Only super admins can manage templates\.';/);
  assert.match(migration, /if v_template\.is_system and v_template\.status = 'active' and p_status = 'inactive' then\s+raise exception 'System templates cannot be deactivated/);
  assert.match(migration, /before update of template_key on public\.communication_templates/);
  assert.match(migration, /before delete on public\.communication_templates/);
  assert.match(migration, /before truncate on public\.communication_templates/);
  assert.match(migration, /set is_system = exists \(select 1 from public\.system_communication_template_rules_mvp\(t\.template_key\)\)/);
  assert.match(migration, /This system template must keep \{\{%\}\}/);
  assert.match(migration, /\[CTA: 利用を開始する\]/);
  assert.match(migration, /monthly_calendar_reminder_settings s where s\.enabled/);
  assert.doesNotMatch(migration, /\bcreate table\b|\bdelete from\b|create policy|alter table/i);
  assert.doesNotMatch(migration, /communications_worker|resend|queue_communication_mvp/i);
});

test("the manager offers each action to the right people and templates", () => {
  assert.match(center, /<CommunicationTemplateManager canEdit=\{mayEditTemplates\} profile=\{profile\} session=\{session\} templateKey=\{templateKey\} \/>/);
  assert.match(center, /const mayEditTemplates = canManageBilling\(profile\);/);
  assert.match(manager, /\{canEdit \? \(\s*<button className="primary-button button-with-icon email-template-create" onClick=\{\(\) => openForm\("create"\)\} type="button">\s*<ActionIcon name="plus" \/> Create template/);
  // Preview for everyone; Edit, Duplicate and the status action only for super admins.
  assert.match(manager, /<ActionIcon name="eye" \/> Preview\s*<\/button>\s*\{canEdit \? <>/);
  assert.match(manager, /<TemplateRowActions\s+busy=\{Boolean\(statusActionId\) \|\| reorderBusy\}\s+canEdit=\{canEdit\}/);
  assert.match(manager, /className="secondary-button button-with-icon template-row-action" disabled=\{busy\}/);
  assert.match(manager, /template\.status === "inactive" \|\| !template\.is_system \? <button/);
  assert.match(manager, /aria-label=\{`Edit \$\{template\.name\}`\}/);
  assert.match(manager, /aria-label=\{`More actions for \$\{template\.name\}`\}/);
  assert.match(manager, /onOpenForm\("duplicate", template\)/);
  assert.match(manager, /<StatusBadge value=\{template\.status\} \/>/);
  assert.match(manager, /<StatusBadge value=\{template\.is_system \? "system" : "custom"\} \/>/);
  assert.match(manager, /<DataSurface aria-label="Templates" className="communication-center-section redesigned-list-surface email-template-manager">/);
  assert.match(manager, /<div className="email-template-filter-panel">/);
  assert.match(manager, /<div className="email-template-results">/);
  for (const label of ["Template name", "Email subject", "Message body", "Insert variable"]) {
    assert.match(manager, new RegExp(`<span>${label}</span>`));
  }
  assert.doesNotMatch(manager, /template_key: event|<span>Key<\/span>|type="checkbox"/);
});
