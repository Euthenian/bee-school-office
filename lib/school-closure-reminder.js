const zone = "Asia/Tokyo";
const weekdaysJa = ["日", "月", "火", "水", "木", "金", "土"];
const weekdaysEn = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function dateParts(date) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ""));
  if (!match) return null;
  const value = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (value.toISOString().slice(0, 10) !== date) return null;
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]), weekday: value.getUTCDay() };
}

export function addLocalDays(date, days) {
  const parts = dateParts(date);
  if (!parts) return null;
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days)).toISOString().slice(0, 10);
}

export function japanNowParts(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).formatToParts(now).filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

export function followingWeek(date) {
  const parts = dateParts(date);
  if (!parts) return null;
  const monday = addLocalDays(date, -(parts.weekday === 0 ? 6 : parts.weekday - 1) + 7);
  return { start: monday, end: addLocalDays(monday, 6) };
}

export function nextReminderRun(now, weekday = 7, time = "10:00") {
  const match = /^(\d{2}):(\d{2})/.exec(String(time || ""));
  if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7 || !match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  const today = japanNowParts(now).date;
  for (let offset = 0; offset <= 7; offset += 1) {
    const localDate = addLocalDays(today, offset);
    const parts = dateParts(localDate);
    if ((parts.weekday || 7) !== weekday) continue;
    const runAt = new Date(Date.UTC(parts.year, parts.month - 1, parts.day, hour - 9, minute));
    if (runAt > now) return { runAt: runAt.toISOString(), week: followingWeek(localDate) };
  }
  return null;
}

export function japaneseClosureDate(date) {
  const parts = dateParts(date);
  return parts ? `${parts.year}年${parts.month}月${parts.day}日（${weekdaysJa[parts.weekday]}）` : "";
}

function normalizedEmail(contacts) {
  const valid = (contacts || []).filter((row) => row.contact_type === "email")
    .map((row) => ({ value: String(row.value || "").trim().toLowerCase(), primary: Boolean(row.is_primary) }))
    .filter((row) => emailPattern.test(row.value));
  const primary = [...new Set(valid.filter((row) => row.primary).map((row) => row.value))];
  const all = [...new Set(valid.map((row) => row.value))];
  if (primary.length === 1) return { email: primary[0], reason: null };
  if (primary.length > 1 || all.length > 1) return { email: null, reason: "ambiguous_email" };
  if (all.length === 1) return { email: all[0], reason: null };
  return { email: null, reason: "missing_email" };
}

function effectiveOn(row, date, start = "start_date", end = "end_date") {
  return (!row[start] || row[start] <= date) && (!row[end] || row[end] >= date);
}

function resolveLessonType({ classRow, studentId, date, enrollments, billingProfiles, billingPlans }) {
  const activeClasses = new Set(enrollments.filter((row) => row.student_id === studentId
    && row.status === "active" && row.class_id && effectiveOn(row, date)).map((row) => row.class_id));
  const relevantProfiles = billingProfiles.filter((row) => row.student_id === studentId
    && effectiveOn(row, date, "billing_start_date", "billing_end_date"));
  const planIds = [...new Set(relevantProfiles.map((row) => row.billing_plan_id).filter(Boolean))];
  const planType = planIds.length === 1 ? billingPlans.find((row) => row.id === planIds[0])?.lesson_type : null;
  const classType = classRow.lesson_type;
  if (classType === "group" || classType === "private") {
    if (planIds.length > 1 || (planType && planType !== classType)) return null;
    return classType;
  }
  return activeClasses.size === 1 && planIds.length === 1 && ["group", "private"].includes(planType)
    ? planType : null;
}

function studentName(student) {
  return [student.last_name, student.first_name].map((part) => String(part || "").trim()).filter(Boolean).join(" ")
    || student.preferred_name || "Student";
}

export function buildSchoolClosureReminderPreview({
  school, weekStart, closures = [], weeklyDays = [], students = [], enrollments = [],
  classes = [], contacts = [], billingProfiles = [], billingPlans = [],
  existingDeliveries = [], template
}) {
  if (!school?.id || !dateParts(weekStart) || (dateParts(weekStart).weekday || 7) !== 1) {
    throw new Error("Choose a school and a Monday week start.");
  }
  if (!template?.subject_template || !template?.body_template
    || !template.body_template.includes("{{closure_dates_jp}}")) {
    throw new Error("An active School Closure Reminder template is required.");
  }
  const weekEnd = addLocalDays(weekStart, 6);
  const scopedClosures = closures.filter((row) => row.school_id === school.id
    && row.organization_id === school.organization_id
    && row.closure_date >= weekStart && row.closure_date <= weekEnd)
    .map((row) => ({ ...row, regularOverlap: weeklyDays.includes(dateParts(row.closure_date).weekday || 7) }))
    .sort((a, b) => a.closure_date.localeCompare(b.closure_date));
  const byClass = new Map(classes.filter((row) => row.school_id === school.id
    && row.organization_id === school.organization_id).map((row) => [row.id, row]));
  const byStudent = new Map(students.filter((row) => row.school_id === school.id
    && row.organization_id === school.organization_id).map((row) => [row.id, row]));
  const contactsByStudent = new Map();
  for (const row of contacts) {
    if (!byStudent.has(row.student_id)) continue;
    contactsByStudent.set(row.student_id, [...(contactsByStudent.get(row.student_id) || []), row]);
  }
  const excluded = [];
  const eligible = [];
  const seen = new Set();
  for (const closure of scopedClosures.filter((row) => !row.regularOverlap)) {
    const weekday = weekdaysEn[dateParts(closure.closure_date).weekday];
    for (const enrollment of enrollments) {
      if (enrollment.school_id !== school.id || enrollment.organization_id !== school.organization_id) continue;
      const student = byStudent.get(enrollment.student_id);
      const classRow = byClass.get(enrollment.class_id);
      if (!student || !classRow || classRow.lesson_day !== weekday) continue;
      if ((enrollment.status !== "active" || !effectiveOn(enrollment, closure.closure_date))
        && enrollments.some((other) => other !== enrollment && other.student_id === enrollment.student_id
          && other.class_id === enrollment.class_id && other.status === "active"
          && effectiveOn(other, closure.closure_date))) continue;
      const key = `${closure.closure_date}:${student.id}:${classRow.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      let reason = null;
      if (student.status !== "active" || !effectiveOn(student, closure.closure_date, "start_date", "last_lesson_date")) reason = "student_not_active_on_date";
      else if (enrollment.status !== "active" || !effectiveOn(enrollment, closure.closure_date)) reason = "enrollment_not_active_on_date";
      else if (classRow.status !== "active") reason = "class_inactive";
      const lessonType = resolveLessonType({ classRow, studentId: student.id, date: closure.closure_date,
        enrollments, billingProfiles, billingPlans });
      if (!reason && closure.scope !== "all" && !lessonType) reason = "lesson_type_unresolved";
      if (!reason && closure.scope !== "all" && closure.scope !== lessonType) reason = "scope_not_affected";
      const address = normalizedEmail(contactsByStudent.get(student.id));
      if (!reason && address.reason) reason = address.reason;
      const lesson = { date: closure.closure_date, date_jp: japaneseClosureDate(closure.closure_date),
        class_id: classRow.id, student_id: student.id, student_name: studentName(student),
        lesson_type: lessonType, lesson_time: String(classRow.lesson_time || "").slice(0, 5) };
      if (reason) excluded.push({ ...lesson, reason });
      else eligible.push({ ...lesson, email: address.email });
    }
  }
  if (scopedClosures.some((row) => !row.regularOverlap)) {
    for (const enrollment of enrollments) {
      if (enrollment.school_id !== school.id || enrollment.organization_id !== school.organization_id
        || enrollment.class_id || enrollment.status !== "active") continue;
      const student = byStudent.get(enrollment.student_id);
      if (student?.status === "active") excluded.push({ student_id: student.id,
        student_name: studentName(student), reason: "missing_class_schedule" });
    }
  }
  const grouped = new Map();
  for (const lesson of eligible) {
    grouped.set(lesson.email, [...(grouped.get(lesson.email) || []), lesson]);
  }
  const candidateRecipients = [...grouped].sort(([a], [b]) => a.localeCompare(b)).map(([email, lessons]) => {
    lessons.sort((a, b) => a.date.localeCompare(b.date) || a.student_name.localeCompare(b.student_name)
      || a.lesson_time.localeCompare(b.lesson_time) || a.class_id.localeCompare(b.class_id));
    const lines = lessons.map((lesson) => `${lesson.date_jp}　${lesson.student_name}：${lesson.lesson_type === "private" ? "プライベートレッスン" : lesson.lesson_type === "group" ? "グループレッスン" : "レッスン"} ${lesson.lesson_time}`);
    const subject = template.subject_template.replaceAll("{{closure_dates_jp}}", lines.join("\n"));
    const body = template.body_template.replaceAll("{{closure_dates_jp}}", lines.join("\n"));
    if (/\{\{|\}\}/.test(`${subject}\n${body}`)) throw new Error("The reminder template contains an unresolved variable.");
    return { email, student_ids: [...new Set(lessons.map((row) => row.student_id))].sort(),
      lessons, subject, body };
  });
  const recipients = candidateRecipients.filter((recipient) => {
    const duplicate = existingDeliveries.some((delivery) => delivery.recipient_normalized === recipient.email
      || delivery.student_ids?.some((id) => recipient.student_ids.includes(id)));
    if (duplicate) excluded.push(...recipient.lessons.map((lesson) => ({ ...lesson,
      reason: "already_queued_for_week" })));
    return !duplicate;
  });
  const affectedLessons = [...eligible, ...excluded.filter((row) => ["missing_email", "ambiguous_email"].includes(row.reason))];
  const affectedClasses = new Map();
  for (const lesson of affectedLessons) {
    const key = `${lesson.date}:${lesson.class_id}`;
    const current = affectedClasses.get(key) || { date: lesson.date, class_id: lesson.class_id,
      lesson_time: lesson.lesson_time, students: [] };
    current.students.push({ id: lesson.student_id, name: lesson.student_name });
    affectedClasses.set(key, current);
  }
  return { school_id: school.id, organization_id: school.organization_id, week_start: weekStart,
    week_end: weekEnd, closures: scopedClosures, affected_classes: [...affectedClasses.values()],
    recipients, excluded, total_emails: recipients.length };
}
