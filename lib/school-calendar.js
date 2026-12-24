export const closureScopes = [
  { value: "all", label: "All lessons" },
  { value: "group", label: "Group lessons" },
  { value: "private", label: "Private lessons" }
];

export const weekDayLabels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const regularWeekdays = [
  { value: 1, label: "Monday" }, { value: 2, label: "Tuesday" },
  { value: 3, label: "Wednesday" }, { value: 4, label: "Thursday" },
  { value: 5, label: "Friday" }, { value: 6, label: "Saturday" },
  { value: 7, label: "Sunday" }
];
export const monthLabels = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];

export const schoolCalendarMinYear = 2026;
export const schoolCalendarMaxYear = 2037;
export const schoolCalendarYearOptions = Array.from(
  { length: schoolCalendarMaxYear - schoolCalendarMinYear + 1 },
  (_, index) => schoolCalendarMinYear + index
);

export function japanCalendarYear(now = new Date()) {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", year: "numeric" }).format(now));
}

export function defaultSchoolCalendarYear(now = new Date()) {
  return Math.min(schoolCalendarMaxYear, Math.max(schoolCalendarMinYear, japanCalendarYear(now)));
}

export function calendarDate(year, month, day) {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function daysInMonth(year, month) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return 0;
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function isCalendarDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || "");
  if (!match) return false;
  const [, year, month, day] = match.map(Number);
  return day >= 1 && day <= daysInMonth(year, month);
}

export function normalizeRegularWeekdays(days) {
  return [...new Set(Array.isArray(days) ? days : [])]
    .filter((day) => Number.isInteger(day) && day >= 1 && day <= 7).sort((a, b) => a - b);
}

export function calendarIsoWeekday(date) {
  if (!isCalendarDate(date)) return null;
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

// A dated exception can coexist with a regular closure, but the regular rule
// takes precedence: that day must not produce an exceptional-closure reminder.
export function schoolCalendarDay(date, closedWeekdays = [], exceptionalClosure = null) {
  const weekday = calendarIsoWeekday(date);
  if (weekday === null) return null;
  const regular = closedWeekdays.includes(weekday);
  return {
    kind: regular ? "regular" : exceptionalClosure ? "exceptional" : "open",
    exceptionalScope: exceptionalClosure?.scope || null,
    exceptionalClosure,
    exceptionalReminderEligible: !regular && Boolean(exceptionalClosure)
  };
}

// UTC is used only for Gregorian grid arithmetic. Closure dates remain YYYY-MM-DD strings.
export function monthCells(year, month) {
  const count = daysInMonth(year, month);
  if (!count) return [];
  const leading = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  return [
    ...Array(leading).fill(null),
    ...Array.from({ length: count }, (_, index) => calendarDate(year, month, index + 1))
  ];
}

export function toggleClosureDate(selected, date) {
  if (!isCalendarDate(date)) return selected;
  return selected.includes(date) ? selected.filter((item) => item !== date)
    : [...selected, date].sort();
}

export function normalizeClosureDates(dates, year) {
  return [...new Set(dates)].filter((date) => isCalendarDate(date) && Number(date.slice(0, 4)) === year).sort();
}

export function readSchoolCalendarPreferences(storage, fallbackYear) {
  const storedYear = Number(storage?.getItem("bee-school-calendar-year"));
  return {
    year: Number.isInteger(storedYear) && storedYear >= schoolCalendarMinYear && storedYear <= schoolCalendarMaxYear
      ? storedYear : fallbackYear,
    schoolId: storage?.getItem("bee-school-calendar-school") || ""
  };
}

export function writeSchoolCalendarPreferences(storage, { year, schoolId }) {
  storage?.setItem("bee-school-calendar-year", String(year));
  storage?.setItem("bee-school-calendar-school", schoolId || "");
}

export async function fetchSchoolClosures(supabase, { organizationId, schoolId, year }) {
  return supabase.from("school_closures")
    .select("id,organization_id,school_id,closure_date,scope,reason,created_at,updated_at")
    .eq("organization_id", organizationId)
    .eq("school_id", schoolId)
    .gte("closure_date", calendarDate(year, 1, 1))
    .lt("closure_date", calendarDate(year + 1, 1, 1))
    .order("closure_date", { ascending: true });
}

export async function fetchSchoolWeeklyClosures(supabase, { organizationId, schoolId }) {
  return supabase.from("school_weekly_closures")
    .select("school_id,organization_id,closed_weekdays,created_at,updated_at")
    .eq("organization_id", organizationId)
    .eq("school_id", schoolId)
    .maybeSingle();
}

export async function saveSchoolWeeklyClosures(supabase, { organizationId, schoolId, closedWeekdays }) {
  return supabase.from("school_weekly_closures")
    .upsert({ organization_id: organizationId, school_id: schoolId,
      closed_weekdays: normalizeRegularWeekdays(closedWeekdays) }, { onConflict: "school_id" })
    .select("school_id,closed_weekdays")
    .single();
}

export async function addSchoolClosures(supabase, { schoolId, dates, scope, reason }) {
  return supabase.rpc("add_school_closures_bulk", {
    p_school_id: schoolId,
    p_dates: dates,
    p_scope: scope,
    p_reason: reason?.trim() || null
  });
}

export async function updateSchoolClosure(supabase, { id, organizationId, schoolId, date, scope, reason }) {
  return supabase.from("school_closures")
    .update({ closure_date: date, scope, reason: reason?.trim() || null })
    .eq("id", id).eq("organization_id", organizationId).eq("school_id", schoolId)
    .select("id").single();
}

export async function deleteSchoolClosure(supabase, { id, organizationId, schoolId }) {
  return supabase.from("school_closures")
    .delete().eq("id", id).eq("organization_id", organizationId).eq("school_id", schoolId)
    .select("id").single();
}
