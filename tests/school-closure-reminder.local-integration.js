// Run explicitly against an isolated local Supabase stack with externally
// supplied test records. No account, fixture, or credential is stored here.
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { runSchoolClosureReminders } from "../lib/school-closure-reminder-worker.js";

const url = process.env.LOCAL_SUPABASE_URL;
const anon = process.env.LOCAL_ANON_KEY;
const serviceKey = process.env.LOCAL_SERVICE_ROLE_KEY;
const schoolId = process.env.LOCAL_TEST_SCHOOL_ID;
const otherSchoolId = process.env.LOCAL_TEST_OTHER_SCHOOL_ID;
const foreignStudentId = process.env.LOCAL_TEST_FOREIGN_STUDENT_ID;
const runAt = process.env.LOCAL_TEST_RUN_AT;
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(url || "") || !anon || !serviceKey
  || !process.env.LOCAL_TEST_EMAIL || !process.env.LOCAL_TEST_PASSWORD || !schoolId
  || !otherSchoolId || !foreignStudentId || !runAt || Number.isNaN(new Date(runAt).getTime())) {
  throw new Error("Isolated localhost Supabase and explicit test fixture environment variables are required.");
}
const user = createClient(url, anon);
const service = createClient(url, serviceKey);
const login = await user.auth.signInWithPassword({
  email: process.env.LOCAL_TEST_EMAIL, password: process.env.LOCAL_TEST_PASSWORD
});
assert.ifError(login.error);
const otherSetting = await service.from("school_closure_reminder_settings")
  .select("school_id").eq("school_id", otherSchoolId);
assert.ifError(otherSetting.error);
assert.equal(otherSetting.data.length, 1, "the fixture must include another organization's school setting");
const visibleSettings = await user.from("school_closure_reminder_settings").select("school_id");
assert.ifError(visibleSettings.error);
assert.deepEqual(visibleSettings.data.map((row) => row.school_id), [schoolId]);
const anonymous = createClient(url, anon, { auth: { persistSession: false } });
const deniedSave = await anonymous.rpc("save_school_closure_reminder_settings", {
  p_school_id: schoolId, p_enabled: true, p_send_weekday: 7,
  p_send_time: "10:00", p_template_key: "school_closure_reminder"
});
assert.ok(deniedSave.error, "anonymous user must not change settings");
const existing = await service.from("school_closure_reminder_deliveries")
  .select("id", { count: "exact", head: true }).eq("school_id", schoolId);
assert.ifError(existing.error);
const before = existing.count;

const denied = await user.rpc("school_closure_reminder_settings_status", { p_school_id: otherSchoolId });
assert.ok(denied.error, "another organization's school must be denied");
const previewResponse = await user.functions.invoke("school-closure-reminder", {
  body: { mode: "preview", school_id: schoolId }
});
assert.ifError(previewResponse.error);
const preview = previewResponse.data;
assert.equal(preview.read_only, true);
assert.equal(preview.total_emails, before ? 0 : 1);
if (!before) assert.equal(preview.recipients[0].student_ids.length, 2);
assert.equal(preview.closures.filter((row) => row.regularOverlap).length, 1);
const exclusionReasons = new Set(preview.excluded.map((row) => row.reason));
assert.ok(exclusionReasons.has("missing_email"));
assert.ok(exclusionReasons.has("lesson_type_unresolved"));
if (before) assert.ok(exclusionReasons.has("already_queued_for_week"));
const afterPreview = await service.from("school_closure_reminder_deliveries")
  .select("id", { count: "exact", head: true }).eq("school_id", schoolId);
assert.equal(afterPreview.count, before, "preview must not queue a delivery");

const enable = await user.rpc("save_school_closure_reminder_settings", {
  p_school_id: schoolId, p_enabled: true, p_send_weekday: 7,
  p_send_time: "10:00", p_template_key: "school_closure_reminder"
});
assert.ifError(enable.error);
const options = { supabaseUrl: url, serviceRoleKey: serviceKey,
  now: new Date(runAt) };
const runs = await Promise.all([runSchoolClosureReminders(options), runSchoolClosureReminders(options)]);
assert.ok(runs.every((run) => run.due_schools === 1));
assert.ok(runs.every((run) => !run.results[0].error), JSON.stringify(runs));
const deliveries = await service.from("school_closure_reminder_deliveries")
  .select("id,communication_id,recipient_normalized").eq("school_id", schoolId);
assert.ifError(deliveries.error);
assert.equal(deliveries.data.length, 1, "concurrent executions must keep one delivery");
const links = await service.from("school_closure_reminder_delivery_students")
  .select("student_id").eq("delivery_id", deliveries.data[0].id);
assert.ifError(links.error);
assert.equal(links.data.length, 2, "both siblings remain linked to the delivery");
const actions = await service.from("communication_integration_actions")
  .select("id,status,communication_id").eq("communication_id", deliveries.data[0].communication_id);
assert.ifError(actions.error);
assert.equal(actions.data.length, 1);
if (!before) {
  const changedAddress = await service.rpc("queue_school_closure_reminders", {
    p_school_id: schoolId, p_week_start: preview.week_start,
    p_recipients: [{ ...preview.recipients[0], email: "changed@example.test" }]
  });
  assert.ifError(changedAddress.error);
  assert.equal(changedAddress.data.queued, 0, "address changes must not requeue an affected student");
  assert.equal(changedAddress.data.duplicates, 1);
  const foreignStudent = await service.rpc("queue_school_closure_reminders", {
    p_school_id: schoolId, p_week_start: preview.week_start,
    p_recipients: [{ ...preview.recipients[0], email: "other@example.test",
      student_ids: [foreignStudentId] }]
  });
  assert.ok(foreignStudent.error, "another school's student must be rejected in the queue transaction");
}

const disable = await user.rpc("save_school_closure_reminder_settings", {
  p_school_id: schoolId, p_enabled: false, p_send_weekday: 7,
  p_send_time: "10:00", p_template_key: "school_closure_reminder"
});
assert.ifError(disable.error);
const skipped = await service.from("communication_integration_actions")
  .select("status").eq("id", actions.data[0].id).single();
assert.equal(skipped.data.status, "skipped", "unclaimed action must be skipped on disable");
const communicationId = deliveries.data[0].communication_id;
for (const status of ["sent", "failed", "skipped"]) {
  const simulated = await service.from("communications").update({ delivery_status: status })
    .eq("id", communicationId);
  assert.ifError(simulated.error);
  const history = await user.rpc("school_closure_reminder_history", { p_school_id: schoolId, p_limit: 50 });
  assert.ifError(history.error);
  assert.equal(history.data[0].status, status);
  assert.equal(history.data[0].student_ids.length, 2);
}
const claimed = await service.rpc("claim_communication_integration_actions", { p_limit: 100 });
assert.ifError(claimed.error);
assert.equal(claimed.data.some((row) => row.id === actions.data[0].id), false);
console.log(JSON.stringify({ preview_emails: preview.total_emails,
  excluded: preview.excluded.map((row) => row.reason), concurrent_runs: runs.map((row) => row.results[0]),
  deliveries: deliveries.data.length, linked_students: links.data.length, disabled_action: skipped.data.status }));
