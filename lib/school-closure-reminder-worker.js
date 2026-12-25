import { buildSchoolClosureReminderPreview, followingWeek, japanNowParts, nextReminderRun } from "./school-closure-reminder.js";

function api(baseUrl, key, token = key) {
  const headers = { apikey: key, Authorization: `Bearer ${token}` };
  async function request(path, { method = "GET", body } = {}) {
    const response = await fetch(`${baseUrl}/rest/v1/${path}`, {
      method, headers: { ...headers, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    if (!response.ok) throw new Error(`School Closure Reminder database request failed (${response.status}): ${await response.text()}`);
    return response.json();
  }
  async function all(table, columns, filters = {}) {
    const result = [];
    const orderColumn = table === "school_weekly_closures" ? "school_id"
      : table === "school_closure_reminder_delivery_students" ? "student_id" : "id";
    for (let offset = 0; ; offset += 1000) {
      const query = new URLSearchParams({ select: columns, ...filters,
        order: `${orderColumn}.asc`, limit: "1000", offset: String(offset) });
      const rows = await request(`${table}?${query}`);
      result.push(...rows);
      if (rows.length < 1000) return result;
    }
  }
  const rpc = (name, body) => request(`rpc/${name}`, { method: "POST", body });
  return { all, rpc };
}

async function factsForSchool(db, schoolId, organizationId, weekStart, templateKey) {
  const weekEnd = new Date(`${weekStart}T00:00:00Z`);
  weekEnd.setUTCDate(weekEnd.getUTCDate() + 6);
  const weekEndText = weekEnd.toISOString().slice(0, 10);
  const schoolFilter = { school_id: `eq.${schoolId}`, organization_id: `eq.${organizationId}` };
  const [schools, closures, weekly, students, enrollments, classes, billingProfiles, billingPlans, templates, deliveries] = await Promise.all([
    db.all("schools", "id,organization_id,name,status", { id: `eq.${schoolId}`, organization_id: `eq.${organizationId}` }),
    db.all("school_closures", "organization_id,school_id,closure_date,scope,reason", {
      ...schoolFilter, closure_date: `gte.${weekStart}`, and: `(closure_date.lte.${weekEndText})`
    }),
    db.all("school_weekly_closures", "closed_weekdays", schoolFilter),
    db.all("students", "id,organization_id,school_id,first_name,last_name,preferred_name,status,start_date,last_lesson_date", schoolFilter),
    db.all("student_enrollments", "id,organization_id,school_id,student_id,class_id,status,start_date,end_date", schoolFilter),
    db.all("classes", "id,organization_id,school_id,lesson_day,lesson_time,lesson_type,status", schoolFilter),
    db.all("student_billing_profiles", "id,student_id,billing_plan_id,billing_start_date,billing_end_date", schoolFilter),
    db.all("billing_plans", "id,lesson_type", { organization_id: `eq.${organizationId}`, or: `(school_id.eq.${schoolId},school_id.is.null)` }),
    db.all("communication_templates", "template_key,subject_template,body_template,status", { template_key: `eq.${templateKey}`, status: "eq.active" }),
    db.all("school_closure_reminder_deliveries", "id,recipient_normalized", {
      ...schoolFilter, week_start: `eq.${weekStart}`
    })
  ]);
  if (schools.length !== 1 || templates.length !== 1) throw new Error("School or active template unavailable.");
  const contacts = [];
  for (let i = 0; i < students.length; i += 100) {
    const ids = students.slice(i, i + 100).map((row) => row.id);
    contacts.push(...await db.all("student_contacts", "student_id,contact_type,value,is_primary", {
      student_id: `in.(${ids.join(",")})`
    }));
  }
  const existingDeliveries = [];
  for (let i = 0; i < deliveries.length; i += 100) {
    const batch = deliveries.slice(i, i + 100);
    const links = await db.all("school_closure_reminder_delivery_students", "delivery_id,student_id", {
      delivery_id: `in.(${batch.map((row) => row.id).join(",")})`
    });
    existingDeliveries.push(...batch.map((row) => ({ ...row,
      student_ids: links.filter((link) => link.delivery_id === row.id).map((link) => link.student_id) })));
  }
  return { school: schools[0], closures, weeklyDays: weekly[0]?.closed_weekdays || [], students,
    enrollments, classes, billingProfiles, billingPlans, contacts, existingDeliveries, template: templates[0] };
}

export async function previewSchoolClosureReminder({ supabaseUrl, anonKey, serviceRoleKey, userToken, schoolId, now = new Date() }) {
  if (!schoolId || !userToken || !anonKey) throw new Error("A school and signed-in administrator are required.");
  // PostgREST validates this user token. The RPC checks organization role and
  // returns only the requested school's setting before service-role reads.
  const settings = await api(supabaseUrl, anonKey, userToken).rpc("school_closure_reminder_settings_status", { p_school_id: schoolId });
  const next = nextReminderRun(now, settings.send_weekday, settings.send_time);
  if (!next) throw new Error("Invalid reminder schedule.");
  const facts = await factsForSchool(api(supabaseUrl, serviceRoleKey), schoolId,
    settings.organization_id, next.week.start, settings.template_key);
  return { ...buildSchoolClosureReminderPreview({ ...facts, weekStart: next.week.start }),
    next_run_at: next.runAt, read_only: true };
}

export async function runSchoolClosureReminders({ supabaseUrl, serviceRoleKey, now = new Date() }) {
  const db = api(supabaseUrl, serviceRoleKey);
  const due = await db.rpc("due_school_closure_reminder_settings", { p_now: now.toISOString() });
  const week = followingWeek(japanNowParts(now).date);
  const results = [];
  for (const setting of due) {
    try {
      const facts = await factsForSchool(db, setting.school_id, setting.organization_id, week.start, setting.template_key);
      const preview = buildSchoolClosureReminderPreview({ ...facts, weekStart: week.start });
      const queued = preview.total_emails
        ? await db.rpc("queue_school_closure_reminders", {
          p_school_id: setting.school_id, p_week_start: week.start, p_recipients: preview.recipients
        }) : { queued: 0, duplicates: 0 };
      results.push({ school_id: setting.school_id, week_start: week.start,
        eligible: preview.total_emails, excluded: preview.excluded.length, ...queued });
    } catch (error) {
      results.push({ school_id: setting.school_id, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return { due_schools: due.length, results };
}
