import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildSchoolClosureReminderPreview, followingWeek, japaneseClosureDate,
  nextReminderRun } from "../lib/school-closure-reminder.js";

const migration = readFileSync(new URL("../supabase/migrations/20261225001000_school_closure_reminder_automation.sql", import.meta.url), "utf8");
const school = { id: "school-a", organization_id: "org-a" };
const template = { subject_template: "来週のレッスン休講のお知らせ", body_template: "いつもお世話になっております。\n\n{{closure_dates_jp}}\n\nBee School" };
const student = (id, email) => ({ id, school_id: school.id, organization_id: school.organization_id,
  first_name: id, last_name: "Family", status: "active", email });
const classRow = (id, lesson_day, lesson_type = null) => ({ id, school_id: school.id,
  organization_id: school.organization_id, lesson_day, lesson_time: "16:00:00", lesson_type, status: "active" });
const enrollment = (id, class_id, extra = {}) => ({ student_id: id, class_id,
  school_id: school.id, organization_id: school.organization_id, status: "active", ...extra });
const closure = (date, scope = "all", extra = {}) => ({ school_id: school.id,
  organization_id: school.organization_id, closure_date: date, scope, ...extra });
function facts(extra = {}) {
  const students = [student("a", "family@example.com")];
  return { school, weekStart: "2027-01-11", template, weeklyDays: [7],
    closures: [closure("2027-01-13")], classes: [classRow("wed", "wednesday", "group")],
    students, enrollments: [enrollment("a", "wed")],
    contacts: [{ student_id: "a", contact_type: "email", value: " FAMILY@example.com ", is_primary: true }],
    billingProfiles: [], billingPlans: [], ...extra };
}

test("Sunday at 10:00 JST targets the following Monday through Sunday", () => {
  assert.deepEqual(followingWeek("2027-01-10"), { start: "2027-01-11", end: "2027-01-17" });
  assert.deepEqual(nextReminderRun(new Date("2027-01-10T00:59:00Z")), {
    runAt: "2027-01-10T01:00:00.000Z", week: { start: "2027-01-11", end: "2027-01-17" }
  });
  assert.equal(nextReminderRun(new Date("2027-01-10T01:00:00Z")).week.start, "2027-01-18");
  assert.equal(japaneseClosureDate("2027-01-13"), "2027年1月13日（水）");
});

test("regular Sunday and exceptional overlap never produce recipients", () => {
  const result = buildSchoolClosureReminderPreview(facts({ closures: [closure("2027-01-17")],
    classes: [classRow("sun", "sunday", "group")], enrollments: [enrollment("a", "sun")] }));
  assert.equal(result.total_emails, 0);
  assert.equal(result.closures[0].regularOverlap, true);
  assert.equal(buildSchoolClosureReminderPreview(facts({ closures: [] })).total_emails, 0);
});

test("regular closed weekday comes from each school's setting", () => {
  const saturday = facts({ closures: [closure("2027-01-16")],
    classes: [classRow("sat", "saturday", "group")], enrollments: [enrollment("a", "sat")] });
  assert.equal(buildSchoolClosureReminderPreview({ ...saturday, weeklyDays: [6] }).total_emails, 0);
  assert.equal(buildSchoolClosureReminderPreview({ ...saturday, weeklyDays: [7] }).total_emails, 1);
});

test("all, group and private scopes use explicit lesson type and exclude mismatches", () => {
  for (const [scope, expected] of [["all", 2], ["group", 1], ["private", 1]]) {
    const result = buildSchoolClosureReminderPreview(facts({
      closures: [closure("2027-01-13", scope)],
      classes: [classRow("g", "wednesday", "group"), classRow("p", "wednesday", "private")],
      enrollments: [enrollment("a", "g"), enrollment("a", "p")]
    }));
    assert.equal(result.recipients[0].lessons.length, expected);
    assert.equal(result.total_emails, 1);
  }
});

test("multiple dates, classes, siblings and normalized family email make one message", () => {
  const sibling = student("b", "family@example.com");
  const result = buildSchoolClosureReminderPreview(facts({
    closures: [closure("2027-01-13"), closure("2027-01-15")],
    students: [student("a", "family@example.com"), sibling],
    classes: [classRow("wed", "wednesday", "group"), classRow("fri", "friday", "private")],
    enrollments: [enrollment("a", "wed"), enrollment("a", "fri"), enrollment("b", "fri")],
    contacts: [
      { student_id: "a", contact_type: "email", value: " FAMILY@example.com ", is_primary: true },
      { student_id: "b", contact_type: "email", value: "family@EXAMPLE.com", is_primary: true }
    ]
  }));
  assert.equal(result.total_emails, 1);
  assert.deepEqual(result.recipients[0].student_ids, ["a", "b"]);
  assert.equal(result.recipients[0].lessons.length, 3);
  assert.match(result.recipients[0].body, /2027年1月13日（水）/);
  assert.match(result.recipients[0].body, /2027年1月15日（金）/);
  assert.match(result.recipients[0].body, /Family b/);
});

test("an already queued family or student is excluded from send count", () => {
  const input = facts();
  const byEmail = buildSchoolClosureReminderPreview({ ...input,
    existingDeliveries: [{ recipient_normalized: "family@example.com", student_ids: [] }] });
  assert.equal(byEmail.total_emails, 0);
  assert.equal(byEmail.excluded[0].reason, "already_queued_for_week");
  const byStudent = buildSchoolClosureReminderPreview({ ...input,
    existingDeliveries: [{ recipient_normalized: "old@example.com", student_ids: ["a"] }] });
  assert.equal(byStudent.total_emails, 0);
});

test("effective dates, inactive records, missing and ambiguous email are excluded", () => {
  const result = buildSchoolClosureReminderPreview(facts({
    students: [student("a"), student("b"), student("c"), student("d")],
    enrollments: [enrollment("a", "wed", { end_date: "2027-01-12" }),
      enrollment("b", "wed"), enrollment("c", "wed"), enrollment("d", "wed")],
    contacts: [{ student_id: "c", contact_type: "email", value: "one@example.com" },
      { student_id: "c", contact_type: "email", value: "two@example.com" },
      { student_id: "d", contact_type: "email", value: "valid@example.com" }]
  }));
  assert.equal(result.total_emails, 1);
  assert.deepEqual(new Set(result.excluded.map((row) => row.reason)),
    new Set(["enrollment_not_active_on_date", "missing_email", "ambiguous_email"]));
  assert.deepEqual(new Set(result.affected_classes[0].students.map((row) => row.id)), new Set(["b", "c", "d"]));
});

test("deprecated null class lesson type uses a unique plan only for a single active class", () => {
  const input = facts({ closures: [closure("2027-01-13", "private")],
    classes: [classRow("wed", "wednesday")],
    billingProfiles: [{ student_id: "a", billing_plan_id: "plan-private" }],
    billingPlans: [{ id: "plan-private", lesson_type: "private" }] });
  assert.equal(buildSchoolClosureReminderPreview(input).total_emails, 1);
  const ambiguous = buildSchoolClosureReminderPreview({ ...input,
    classes: [...input.classes, classRow("fri", "friday")],
    enrollments: [...input.enrollments, enrollment("a", "fri")] });
  assert.equal(ambiguous.total_emails, 0);
  assert.equal(ambiguous.excluded[0].reason, "lesson_type_unresolved");
  const conflicting = buildSchoolClosureReminderPreview({ ...input,
    classes: [classRow("wed", "wednesday", "group")] });
  assert.equal(conflicting.total_emails, 0);
  assert.equal(conflicting.excluded[0].reason, "lesson_type_unresolved");
});

test("other schools and organizations cannot contribute closures, students or classes", () => {
  const input = facts({ closures: [closure("2027-01-13"), closure("2027-01-14", "all", { school_id: "school-b" })],
    students: [student("a"), { ...student("foreign"), school_id: "school-b" }],
    enrollments: [enrollment("a", "wed"), enrollment("foreign", "wed")],
    contacts: [{ student_id: "a", contact_type: "email", value: "valid@example.com" }] });
  const result = buildSchoolClosureReminderPreview(input);
  assert.equal(result.total_emails, 1);
  assert.equal(result.closures.length, 1);
});

test("SQL enforces atomic uniqueness, role boundaries and disabled dispatch guard", () => {
  assert.match(migration, /unique \(school_id, week_start, recipient_normalized\)/);
  assert.match(migration, /for update;/);
  assert.match(migration, /on conflict \(school_id, week_start, recipient_normalized\) do nothing/);
  assert.match(migration, /auth\.role\(\) is distinct from 'service_role'/);
  assert.match(migration, /c\.communication_type = 'school_closure_reminder' and not coalesce\(s\.enabled, false\)/);
  assert.match(migration, /public\.has_org_role\(v_school\.organization_id/);
});
