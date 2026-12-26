import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildAutomationAssociations, filterByTemplateUsage, isCompatibleAutomationTemplate,
  nextMonthlyReminderRun, templateUsage
} from "../lib/automation-template-management.js";

const migration = readFileSync(new URL("../supabase/migrations/20261226001000_automation_template_management.sql", import.meta.url), "utf8");
const monthly = readFileSync(new URL("../components/AutomatedCommunications.js", import.meta.url), "utf8");
const closure = readFileSync(new URL("../components/SchoolClosureReminderAutomation.js", import.meta.url), "utf8");
const manager = readFileSync(new URL("../components/CommunicationTemplateManager.js", import.meta.url), "utf8");
const page = readFileSync(new URL("../app/(app)/automations/page.js", import.meta.url), "utf8");
const center = readFileSync(new URL("../app/(app)/communications/page.js", import.meta.url), "utf8");
const data = readFileSync(new URL("../lib/data.js", import.meta.url), "utf8");

const calendar = { template_key: "calendar_custom", channel: "email", status: "active",
  category: "general_communication", subcategory: "calendar_updates", variable_keys: ["student_name"],
  body_template: "Calendar https://beeschool.jp/calendar" };
const closureTemplate = { template_key: "closure_custom", channel: "email", status: "active",
  category: "school_closures_holidays", variable_keys: ["closure_dates_jp"], body_template: "{{closure_dates_jp}}" };

test("only automation compatible templates can be assigned", () => {
  assert.equal(isCompatibleAutomationTemplate(calendar, "monthly_calendar_reminder"), true);
  assert.equal(isCompatibleAutomationTemplate(closureTemplate, "school_closure_reminder"), true);
  assert.equal(isCompatibleAutomationTemplate(calendar, "school_closure_reminder"), false);
  assert.equal(isCompatibleAutomationTemplate(closureTemplate, "monthly_calendar_reminder"), false);
  assert.equal(isCompatibleAutomationTemplate({ ...calendar, variable_keys: ["prospect_name"] }, "monthly_calendar_reminder"), false);
  assert.equal(isCompatibleAutomationTemplate({ ...calendar, body_template: "[Calendar URL]" }, "monthly_calendar_reminder"), false);
  assert.equal(isCompatibleAutomationTemplate({ ...closureTemplate, variable_keys: ["closure_dates_jp", "student_name"] }, "school_closure_reminder"), false);
  assert.equal(isCompatibleAutomationTemplate({ ...closureTemplate, status: "inactive" }, "school_closure_reminder"), false);
});

test("usage follows sending paths and associations, including disabled ones", () => {
  const assigned = [{ enabled: false }];
  assert.deepEqual(templateUsage(calendar, assigned), { manual: true, automated: true, label: "Manual & Automated" });
  assert.deepEqual(templateUsage(closureTemplate), { manual: false, automated: true, label: "Automated" });
  assert.deepEqual(filterByTemplateUsage([calendar, closureTemplate], "manual", { calendar_custom: assigned }), [calendar]);
  assert.deepEqual(filterByTemplateUsage([calendar, closureTemplate], "automated", { calendar_custom: assigned }), [calendar, closureTemplate]);
});

test("multiple school and organization assignments retain scope, state and navigation", () => {
  const schools = [
    { id: "school-a", organization_id: "org-a", name: "School A", organizations: { name: "Organization A" } },
    { id: "school-b", organization_id: "org-a", name: "School B", organizations: { name: "Organization A" } }
  ];
  const associations = buildAutomationAssociations(
    [{ organization_id: "org-a", template_key: "shared", enabled: false }],
    [{ school_id: "school-a", organization_id: "org-a", template_key: "shared", enabled: true },
      { school_id: "school-b", organization_id: "org-a", template_key: "shared", enabled: false }], schools
  );
  assert.equal(associations.shared.length, 3);
  assert.equal(associations.shared.filter((item) => item.enabled).length, 1);
  assert.match(associations.shared[1].href, /schoolId=school-a/);
  assert.equal(associations.shared[2].scope, "School B");
});

test("unsaved disabled defaults remain linked in both directions", () => {
  const schools = [{ id: "school-a", organization_id: "org-a", name: "School A",
    status: "active", organizations: { name: "Organization A" } }];
  const associations = buildAutomationAssociations([], [], schools, ["org-a"]);
  assert.equal(associations.monthly_calendar_reminder[0].enabled, false);
  assert.equal(associations.school_closure_reminder[0].enabled, false);
  assert.match(associations.school_closure_reminder[0].href, /schoolId=school-a/);
});

test("monthly next execution uses Japan local day, including year rollover", () => {
  assert.equal(nextMonthlyReminderRun("2026-12-25T00:00:00Z", 26, "10:00"), "2026-12-26T01:00:00.000Z");
  assert.equal(nextMonthlyReminderRun("2026-12-26T01:00:00Z", 26, "10:00"), "2027-01-26T01:00:00.000Z");
  assert.equal(nextMonthlyReminderRun("2026-12-25T00:00:00Z", 29, "10:00"), null);
});

test("saved assignment drives monthly preview, queue and disabled dispatch protection", () => {
  assert.match(data, /p_template_key: input\.template_key/);
  assert.match(monthly, /status\.template_key, studentId/);
  assert.match(migration, /template_key = excluded\.template_key/);
  assert.match(migration, /c\.communication_type = 'monthly_calendar_reminder' and not coalesce\(m\.enabled, false\)/);
  assert.match(migration, /c\.communication_type = 'monthly_calendar_reminder'\s+and c\.source = 'automated'/);
  assert.match(migration, /v_template\.variable_keys <@ array\[/);
  assert.match(migration, /guard_email_automation_template_mvp/);
});

test("email automations are separate from technical services and links work both ways", () => {
  assert.match(page, /Email Automations/);
  assert.match(page, /System Services/);
  assert.match(page, /school-closure-reminder/);
  assert.match(monthly, /Edit template/);
  assert.match(closure, /Edit template/);
  assert.match(manager, /Linked Automation/);
  assert.match(manager, /aria-label="Usage"/);
  assert.match(manager, /association\.href/);
  assert.doesNotMatch(center, /<AutomatedCommunications/);
  assert.match(monthly, /Unsaved changes/);
  assert.match(closure, /Unsaved changes/);
});
