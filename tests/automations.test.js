import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildAutomationOverview, formatCronScheduleJst, nextCronRunUtc } from "../lib/automations.js";
import { canViewAutomations, getVisibleNavigation } from "../lib/roles.js";
import { groupVisibleNavigation } from "../lib/navigation-sections.js";

const migration = readFileSync(new URL("../supabase/migrations/20261210001000_automation_cron_overview.sql", import.meta.url), "utf8");
const panel = readFileSync(new URL("../components/AutomatedCommunications.js", import.meta.url), "utf8");
const center = readFileSync(new URL("../app/(app)/communications/page.js", import.meta.url), "utf8");
const page = readFileSync(new URL("../app/(app)/automations/page.js", import.meta.url), "utf8");

test("Automations navigation is limited to organization administrators", () => {
  for (const role of ["super_admin", "franchise_owner"]) {
    const profile = { organization_memberships: [{ role }] };
    assert.equal(canViewAutomations(profile), true);
    assert.equal(getVisibleNavigation(profile).some((item) => item.href === "/automations/"), true);
    assert.equal(groupVisibleNavigation(getVisibleNavigation(profile)).find((group) => group.label === "Communication")
      .items.some((item) => item.href === "/automations/"), true);
  }
  for (const role of ["school_manager", "office_staff", "teacher"]) {
    const profile = { school_memberships: [{ role }] };
    assert.equal(canViewAutomations(profile), false);
    assert.equal(getVisibleNavigation(profile).some((item) => item.href === "/automations/"), false);
  }
  assert.match(center, /href="\/automations\/"/);
});

test("cron states preserve Active, Paused, Missing and Unknown without guessing", () => {
  const rows = buildAutomationOverview({
    cronRows: [
      { automation_key: "monthly_calendar_reminder", cron_state: "Active", schedule_utc: "* * * * *", last_run_at: "2026-12-10T01:00:00Z", last_trigger_result: "succeeded" },
      { automation_key: "communications_dispatch", cron_state: "Paused", schedule_utc: "0 1 * * *", last_trigger_result: "failed" },
      { automation_key: "gmail_trial_booking_poll", cron_state: "Missing" }
    ],
    monthlyStatus: { enabled: true, scheduled_day: 5, scheduled_time: "10:00:00", last_execution_at: "2026-12-05T01:00:00Z", run_completed_at: "2026-12-05T01:02:00Z", sent_count: 3, failed_count: 1, skipped_count: 2 },
    trialHealth: { last_result: "http_200_function_unhealthy" }
  }).filter((row) => row.key !== "school_closure_reminder");
  assert.deepEqual(rows.map((row) => row.cronState), ["Active", "Paused", "Missing", "Unknown"]);
  assert.equal(rows[0].triggerResult, "Triggered successfully");
  assert.equal(rows[0].processingResult, "3 sent · 1 failed · 2 skipped");
  assert.equal(rows[0].configuredScheduleJst, "Day 5 at 10:00 JST");
  assert.equal(rows[1].triggerResult, "Trigger failed");
  assert.equal(rows[2].processingResult, "Worker reported a problem");
  assert.equal(rows[3].processingResult, "Unknown — no per-run receipt");
  assert.deepEqual(buildAutomationOverview({ cronRows: rows, cronError: true })
    .filter((row) => row.key !== "school_closure_reminder").map((row) => row.cronState),
    ["Unknown", "Unknown", "Unknown", "Unknown"]);
});

test("the scheduler expression is displayed in Japan time when it can be decoded", () => {
  assert.equal(formatCronScheduleJst("* * * * *"), "Every minute (JST)");
  assert.equal(formatCronScheduleJst("*/15 * * * *"), "Every 15 minutes (JST)");
  assert.equal(formatCronScheduleJst("30 16 * * *"), "Daily at 01:30 JST");
  assert.equal(formatCronScheduleJst("0 15 5 * *"), "Day 6 at 00:00 JST");
  assert.equal(formatCronScheduleJst("unrecognized"), "Unknown Japan time");
});

test("next cron execution follows the GMT schedule and crosses Japan dates correctly", () => {
  const now = new Date("2026-12-10T23:58:35Z");
  assert.equal(nextCronRunUtc("* * * * *", now), "2026-12-10T23:59:00.000Z");
  assert.equal(nextCronRunUtc("*/15 * * * *", now), "2026-12-11T00:00:00.000Z");
  assert.equal(nextCronRunUtc("0 15 5 * *", now), "2027-01-05T15:00:00.000Z");
  assert.equal(nextCronRunUtc("0 23 * * 5", now), "2026-12-11T23:00:00.000Z");
  assert.equal(nextCronRunUtc("0 0 1 * 0", new Date("2026-12-05T12:00:00Z")), "2026-12-06T00:00:00.000Z");
  assert.equal(nextCronRunUtc("every 5 seconds", now), null);
  assert.equal(nextCronRunUtc("0 0 31 2 *", now), null);
});

test("only active crons receive a next execution", () => {
  const now = new Date("2026-12-10T00:00:00Z");
  const rows = buildAutomationOverview({ now, cronRows: [
    { automation_key: "monthly_calendar_reminder", cron_state: "Active", schedule_utc: "*/15 * * * *" },
    { automation_key: "communications_dispatch", cron_state: "Paused", schedule_utc: "* * * * *" },
    { automation_key: "gmail_trial_booking_poll", cron_state: "Missing" }
  ] }).filter((row) => row.key !== "school_closure_reminder");
  assert.equal(rows[0].nextCronRunAt, "2026-12-10T00:15:00.000Z");
  assert.equal(rows[1].nextCronRunAt, null);
  assert.equal(rows[2].nextCronRunAt, null);
  assert.equal(rows[3].nextCronRunAt, null);
  assert.match(page, /Next cron run \(JST\)/);
  assert.match(page, /Paused — no upcoming run/);
});

test("scheduler RPC is read-only, permission checked and returns no command or secret", () => {
  assert.match(migration, /public\.is_super_admin\(\)/);
  assert.match(migration, /om\.role = 'franchise_owner'/);
  assert.match(migration, /cron\.job_run_details/);
  assert.match(migration, /cron_state := 'Missing'/);
  assert.match(migration, /cron_state := 'Unknown'/);
  assert.match(migration, /revoke all on function public\.get_bee_automation_cron_overview_mvp\(\)/);
  const returnedColumns = migration.split("returns table (")[1].split(")")[0];
  assert.doesNotMatch(returnedColumns, /command|header|secret|response/);
});

test("the existing monthly preview and delivery counters remain available", () => {
  assert.match(panel, /previewStudentTemplateCommunication/);
  assert.match(panel, /Recipient preview/);
  for (const count of ["sent_count", "failed_count", "skipped_count"]) assert.match(panel, new RegExp(count));
  assert.match(panel, /saveMonthlyCalendarReminderSettings/);
});
