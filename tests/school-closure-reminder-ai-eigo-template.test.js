import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildSchoolClosureReminderPreview } from "../lib/school-closure-reminder.js";
import { createResendSenderClient, processQueuedCommunicationActions,
  renderSchoolClosureReminderHtml } from "../lib/communications-worker.js";

const migration = readFileSync(new URL(
  "../supabase/migrations/20261226002000_school_closure_reminder_ai_eigo_link.sql", import.meta.url), "utf8");
const manager = readFileSync(new URL("../components/SchoolClosureReminderAutomation.js", import.meta.url), "utf8");
const body = migration.match(/\$body\$([\s\S]*?)\$body\$/)?.[1];
const url = "https://ai-eigo.com/dashboard";

test("new migration updates only the existing closure template with the approved copy", () => {
  assert.equal(body, [
    "いつもお世話になっております。",
    "来週は、下記の日程のレッスンがお休みとなります。",
    "{{closure_dates_jp}}",
    "お間違えのないよう、よろしくお願いいたします。",
    "レッスンがお休みの日も、ぜひAI-EIGOで楽しく英語の学習を続けましょう！",
    url,
    "Bee School"
  ].join("\n\n"));
  assert.match(migration, /update public\.communication_templates\s+set body_template/);
  assert.match(migration, /where template_key = 'school_closure_reminder'/);
  assert.match(migration, /subject_template = '来週のレッスン休講のお知らせ'/);
  assert.match(migration, /category = 'school_closures_holidays'/);
  assert.match(migration, /variable_keys = array\['closure_dates_jp'\]/);
  assert.doesNotMatch(migration, /insert into public\.communication_templates|set subject_template|set category/i);
});

test("personalized preview retains every affected date and the dashboard URL", () => {
  const school = { id: "school", organization_id: "org" };
  const result = buildSchoolClosureReminderPreview({
    school, weekStart: "2027-01-11", template: { subject_template: "来週のレッスン休講のお知らせ", body_template: body },
    weeklyDays: [7], existingDeliveries: [], billingProfiles: [], billingPlans: [],
    closures: ["2027-01-13", "2027-01-15"].map((closure_date) => ({
      school_id: "school", organization_id: "org", closure_date, scope: "all"
    })),
    classes: [
      { id: "wednesday", school_id: "school", organization_id: "org", lesson_day: "wednesday", lesson_time: "16:00", lesson_type: "group", status: "active" },
      { id: "friday", school_id: "school", organization_id: "org", lesson_day: "friday", lesson_time: "17:00", lesson_type: "group", status: "active" }
    ],
    students: [{ id: "student", school_id: "school", organization_id: "org", first_name: "Hana", last_name: "Family", status: "active" }],
    enrollments: ["wednesday", "friday"].map((class_id) => ({
      class_id, student_id: "student", school_id: "school", organization_id: "org", status: "active"
    })),
    contacts: [{ student_id: "student", contact_type: "email", value: "family@example.test", is_primary: true }]
  });
  assert.equal(result.total_emails, 1);
  assert.equal(result.recipients[0].subject, "来週のレッスン休講のお知らせ");
  assert.match(result.recipients[0].body, /2027年1月13日（水）/);
  assert.match(result.recipients[0].body, /2027年1月15日（金）/);
  assert.equal(result.recipients[0].body.match(/https:\/\/ai-eigo\.com\/dashboard/g)?.length, 1);
  assert.doesNotMatch(result.recipients[0].body, /\{\{|\}\}/);
  assert.match(manager, /href=\{dashboardUrl\}/);
});

test("dispatcher supplies a safe clickable HTML URL and plain URL to Resend", async () => {
  let dispatched;
  const result = await processQueuedCommunicationActions({
    config: { maxActions: 1, beeSchoolResendApiKey: "simulated-key", beeSchoolEmailFrom: "Bee School <test@example.test>" },
    repository: {
      async enqueueDueNoShowFollowUps() { return []; },
      async claimPendingIntegrationActions() { return [{
        idempotency_key: "test-closure", claim_token: "test-claim", provider: "resend", action_type: "send_email",
        request_payload: { communication_type: "school_closure_reminder", template_key: "school_closure_reminder",
          recipient: "family@example.test", subject: "来週のレッスン休講のお知らせ",
          body: body.replace("{{closure_dates_jp}}", "2027年1月13日（水）") }
      }]; },
      async recordActionResult() {}
    },
    resendProvider: { async sendEmail(payload) { dispatched = payload; return { status: "succeeded", externalId: "simulated-id" }; } },
    logger: { error() {} }
  });
  assert.equal(result.succeeded, 1);
  assert.equal(dispatched.text.includes(url), true);
  assert.match(dispatched.html, /href="https:\/\/ai-eigo\.com\/dashboard"/);
  assert.match(dispatched.html, /2027年1月13日（水）/);
  assert.doesNotMatch(renderSchoolClosureReminderHtml("<script>alert(1)</script>"), /<script>/);

  let request;
  const resend = createResendSenderClient({ apiKey: "simulated-key", from: "Bee School <test@example.test>" },
    async (_url, options) => { request = JSON.parse(options.body); return { ok: true, async text() { return '{"id":"simulated-id"}'; } }; });
  await resend.sendEmail(dispatched);
  assert.match(request.html, /<a href="https:\/\/ai-eigo\.com\/dashboard"/);
  assert.equal(request.text.includes(url), true);
});
