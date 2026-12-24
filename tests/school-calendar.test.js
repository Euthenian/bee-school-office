import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  addSchoolClosures, calendarDate, calendarIsoWeekday, defaultSchoolCalendarYear,
  deleteSchoolClosure, fetchSchoolClosures, fetchSchoolWeeklyClosures,
  isCalendarDate, japanCalendarYear, monthCells, normalizeClosureDates,
  normalizeRegularWeekdays, readSchoolCalendarPreferences, regularWeekdays,
  saveSchoolWeeklyClosures, schoolCalendarDay, toggleClosureDate, updateSchoolClosure,
  schoolCalendarMaxYear, schoolCalendarMinYear, schoolCalendarYearOptions,
  writeSchoolCalendarPreferences
} from "../lib/school-calendar.js";
import { canManageSchoolCalendarSchool, getVisibleNavigation } from "../lib/roles.js";

const migration = readFileSync(new URL("../supabase/migrations/20261223001000_school_calendar_closures.sql", import.meta.url), "utf8");
const weeklyMigration = readFileSync(new URL("../supabase/migrations/20261224001000_school_weekly_closures.sql", import.meta.url), "utf8");
const page = readFileSync(new URL("../app/(app)/school-calendar/page.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

test("annual grid uses local date strings, including leap day and year boundaries", () => {
  assert.equal(calendarDate(2028, 2, 29), "2028-02-29");
  assert.equal(isCalendarDate("2028-02-29"), true);
  assert.equal(isCalendarDate("2027-02-29"), false);
  assert.equal(isCalendarDate("2028-13-01"), false);
  assert.equal(monthCells(2028, 2).filter(Boolean).length, 29);
  assert.equal(monthCells(2027, 2).filter(Boolean).length, 28);
  assert.deepEqual(monthCells(2026, 1).filter(Boolean).slice(0, 1), ["2026-01-01"]);
  assert.equal(japanCalendarYear(new Date("2026-12-31T15:30:00Z")), 2027);
});

test("year selection includes only 2026 through 2037 and defaults to the Japan calendar year", () => {
  assert.equal(schoolCalendarMinYear, 2026);
  assert.equal(schoolCalendarMaxYear, 2037);
  assert.deepEqual(schoolCalendarYearOptions, Array.from({ length: 12 }, (_, index) => 2026 + index));
  assert.equal(defaultSchoolCalendarYear(new Date("2026-12-31T14:59:59Z")), 2026);
  assert.equal(defaultSchoolCalendarYear(new Date("2026-12-31T15:00:00Z")), 2027);
});

test("multi-date selection toggles, sorts and removes invalid or wrong-year dates", () => {
  let selected = [];
  selected = toggleClosureDate(selected, "2027-12-31");
  selected = toggleClosureDate(selected, "2027-01-01");
  selected = toggleClosureDate(selected, "2027-12-31");
  assert.deepEqual(selected, ["2027-01-01"]);
  assert.deepEqual(normalizeClosureDates(["2027-02-03", "2027-02-03", "2028-01-01", "bad"], 2027), ["2027-02-03"]);
});

test("weekly rules use ISO weekdays across the supported years without creating dated exceptions", () => {
  assert.deepEqual(regularWeekdays.map((day) => day.label), [
    "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"
  ]);
  assert.deepEqual(normalizeRegularWeekdays([7, 1, 7, 3, 0, 8, "2", null]), [1, 3, 7]);
  assert.equal(calendarIsoWeekday("2028-02-29"), 2);
  assert.equal(calendarIsoWeekday("bad"), null);
  for (const year of schoolCalendarYearOptions) {
    const dates = monthCells(year, 1).filter(Boolean);
    assert.equal(dates.length, 31);
    assert.equal(dates.filter((date) => schoolCalendarDay(date, [1, 7]).kind === "regular").length,
      dates.filter((date) => [1, 7].includes(calendarIsoWeekday(date))).length);
    assert.equal(schoolCalendarDay(`${year}-01-01`, []).kind, "open");
  }
});

test("a dated exception on a regular closure stays visible but is never reminder eligible", () => {
  const exceptional = { id: "closure-1", scope: "private", reason: "Special closure" };
  assert.deepEqual(schoolCalendarDay("2027-01-03", [7], exceptional), {
    kind: "regular", exceptionalScope: "private", exceptionalClosure: exceptional,
    exceptionalReminderEligible: false
  });
  assert.equal(schoolCalendarDay("2027-01-04", [7], exceptional).kind, "exceptional");
  assert.equal(schoolCalendarDay("2027-01-04", [7], exceptional).exceptionalReminderEligible, true);
  assert.equal(schoolCalendarDay("2027-01-04", [7]).kind, "open");
});

test("year and school preference survive a page reload", () => {
  const values = new Map();
  const storage = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  assert.deepEqual(readSchoolCalendarPreferences(storage, 2026), { year: 2026, schoolId: "" });
  writeSchoolCalendarPreferences(storage, { year: 2028, schoolId: "school-a" });
  assert.deepEqual(readSchoolCalendarPreferences(storage, 2026), { year: 2028, schoolId: "school-a" });
  for (const invalidYear of ["2025", "2038", "not-a-year", "2026.5"]) {
    storage.setItem("bee-school-calendar-year", invalidYear);
    assert.equal(readSchoolCalendarPreferences(storage, 2027).year, 2027);
  }
  storage.setItem("bee-school-calendar-year", "2037");
  assert.equal(readSchoolCalendarPreferences(storage, 2027).year, 2037);
});

test("school picker applies existing management roles to the matching school only", () => {
  const schoolA = { id: "school-a", organization_id: "org-a" };
  const schoolB = { id: "school-b", organization_id: "org-b" };
  const manager = { school_memberships: [{ school_id: "school-a", role: "school_manager" }] };
  const owner = { organization_memberships: [{ organization_id: "org-a", role: "franchise_owner" }] };
  assert.equal(canManageSchoolCalendarSchool(manager, schoolA), true);
  assert.equal(canManageSchoolCalendarSchool(manager, schoolB), false);
  assert.equal(canManageSchoolCalendarSchool(owner, schoolA), true);
  assert.equal(canManageSchoolCalendarSchool(owner, schoolB), false);
  assert.equal(canManageSchoolCalendarSchool({ school_memberships: [{ school_id: "school-a", role: "teacher" }] }, schoolA), false);
  assert.equal(getVisibleNavigation(manager).some((item) => item.href === "/school-calendar/"), true);
});

test("client CRUD requests keep school and organization filters and preserve date strings", async () => {
  const calls = [];
  const builder = {
    select(...args) { calls.push(["select", ...args]); return this; },
    eq(...args) { calls.push(["eq", ...args]); return this; },
    gte(...args) { calls.push(["gte", ...args]); return this; },
    lt(...args) { calls.push(["lt", ...args]); return this; },
    order(...args) { calls.push(["order", ...args]); return Promise.resolve({ data: [] }); },
    update(...args) { calls.push(["update", ...args]); return this; },
    delete() { calls.push(["delete"]); return this; },
    single() { calls.push(["single"]); return Promise.resolve({ data: { id: "closure-1" } }); }
  };
  const supabase = {
    from(table) { calls.push(["from", table]); return builder; },
    rpc(name, args) { calls.push(["rpc", name, args]); return Promise.resolve({ data: { inserted: 2 } }); }
  };

  await fetchSchoolClosures(supabase, { organizationId: "org-a", schoolId: "school-a", year: 2028 });
  assert.ok(calls.some((call) => call[0] === "gte" && call[2] === "2028-01-01"));
  assert.ok(calls.some((call) => call[0] === "lt" && call[2] === "2029-01-01"));
  await addSchoolClosures(supabase, { schoolId: "school-a", dates: ["2028-02-29", "2028-12-25"], scope: "group", reason: " Break " });
  assert.deepEqual(calls.find((call) => call[0] === "rpc"), ["rpc", "add_school_closures_bulk", {
    p_school_id: "school-a", p_dates: ["2028-02-29", "2028-12-25"], p_scope: "group", p_reason: "Break"
  }]);
  await updateSchoolClosure(supabase, { id: "closure-1", organizationId: "org-a", schoolId: "school-a", date: "2028-03-01", scope: "all", reason: "" });
  await deleteSchoolClosure(supabase, { id: "closure-1", organizationId: "org-a", schoolId: "school-a" });
  assert.equal(calls.filter((call) => call[0] === "eq" && call[1] === "organization_id" && call[2] === "org-a").length, 3);
  assert.equal(calls.filter((call) => call[0] === "eq" && call[1] === "school_id" && call[2] === "school-a").length, 3);
  assert.ok(calls.some((call) => call[0] === "update" && call[1].closure_date === "2028-03-01"));
  assert.ok(calls.some((call) => call[0] === "delete"));
});

test("weekly settings fetch and save are scoped to one organization and school", async () => {
  const calls = [];
  const builder = {
    select(...args) { calls.push(["select", ...args]); return this; },
    eq(...args) { calls.push(["eq", ...args]); return this; },
    maybeSingle() { calls.push(["maybeSingle"]); return Promise.resolve({ data: null, error: null }); },
    upsert(...args) { calls.push(["upsert", ...args]); return this; },
    single() { calls.push(["single"]); return Promise.resolve({ data: { closed_weekdays: [1, 7] }, error: null }); }
  };
  const supabase = { from(table) { calls.push(["from", table]); return builder; } };
  await fetchSchoolWeeklyClosures(supabase, { organizationId: "org-a", schoolId: "school-a" });
  await saveSchoolWeeklyClosures(supabase, {
    organizationId: "org-a", schoolId: "school-a", closedWeekdays: [7, 1, 7]
  });
  assert.deepEqual(calls.filter((call) => call[0] === "from"), [
    ["from", "school_weekly_closures"], ["from", "school_weekly_closures"]
  ]);
  assert.ok(calls.some((call) => call[0] === "eq" && call[1] === "organization_id" && call[2] === "org-a"));
  assert.ok(calls.some((call) => call[0] === "eq" && call[1] === "school_id" && call[2] === "school-a"));
  assert.deepEqual(calls.find((call) => call[0] === "upsert"), ["upsert", {
    organization_id: "org-a", school_id: "school-a", closed_weekdays: [1, 7]
  }, { onConflict: "school_id" }]);
});

test("weekly migration isolates schools, validates weekdays, and leaves exceptional closures alone", () => {
  assert.match(weeklyMigration, /create table public\.school_weekly_closures/);
  assert.match(weeklyMigration, /school_id uuid primary key/);
  assert.match(weeklyMigration, /foreign key \(school_id, organization_id\)/);
  assert.match(weeklyMigration, /closed_weekdays integer\[\] not null default '\{\}'::integer\[\]/);
  assert.match(weeklyMigration, /array\[1, 2, 3, 4, 5, 6, 7\]/);
  assert.match(weeklyMigration, /enable row level security/);
  for (const operation of ["select", "insert", "update", "delete"]) {
    assert.match(weeklyMigration, new RegExp(`create policy school_weekly_closures_${operation}_management`));
  }
  assert.match(weeklyMigration, /public\.can_manage_school\(school_id\)/);
  assert.doesNotMatch(weeklyMigration, /insert into public\.school_closures|alter table public\.school_closures/i);
});

test("local HTTP Supabase access is limited to development; production requires HTTPS", async () => {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const originalMode = process.env.NODE_ENV;
  try {
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-public-key";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321";
    process.env.NODE_ENV = "development";
    const local = await import(`../lib/supabase.js?weekly-local-${Date.now()}`);
    assert.equal(local.isSupabaseConfigured(), true);
    process.env.NODE_ENV = "production";
    assert.equal(local.isSupabaseConfigured(), false);
    process.env.NODE_ENV = "test";
    assert.equal(local.isSupabaseConfigured(), false);

    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://example.com";
    process.env.NODE_ENV = "development";
    const remoteHttp = await import(`../lib/supabase.js?weekly-remote-${Date.now()}`);
    assert.equal(remoteHttp.isSupabaseConfigured(), false);

    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NODE_ENV = "production";
    const https = await import(`../lib/supabase.js?weekly-https-${Date.now()}`);
    assert.equal(https.isSupabaseConfigured(), true);
  } finally {
    if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalKey;
    if (originalMode === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalMode;
  }
});

test("migration enforces school isolation, one closure per date, and permission-checked CRUD", () => {
  assert.match(migration, /closure_date date not null/);
  assert.match(migration, /scope in \('all', 'group', 'private'\)/);
  assert.match(migration, /foreign key \(school_id, organization_id\)/);
  assert.match(migration, /unique \(school_id, closure_date\)/);
  assert.match(migration, /enable row level security/);
  for (const operation of ["select", "insert", "update", "delete"]) {
    assert.match(migration, new RegExp(`create policy school_closures_${operation}_management`));
  }
  assert.match(migration, /on conflict \(school_id, closure_date\) do nothing/);
  assert.match(migration, /public\.can_manage_school\(p_school_id\)/);
  assert.match(migration, /p_dates date\[\]/);
  assert.doesNotMatch(migration, /at time zone|timestamptz not null,\s*scope/i);
});

test("page includes annual calendar, bulk and single entry, edit, delete, and mobile layout", () => {
  assert.match(page, /monthLabels\.map/);
  assert.match(page, /aria-label="Bulk closure entry"/);
  assert.match(page, /aria-label="Add one closure"/);
  assert.match(page, /Edit closure/);
  assert.match(page, /Delete the closure/);
  assert.match(css, /\.school-calendar-months \{ grid-template-columns: repeat\(2/);
  assert.match(css, /\.school-calendar-months, \.school-calendar-entry-grid \{ grid-template-columns: 1fr/);
  assert.match(page, /Regular Weekly Closures/);
  assert.match(page, /regularWeekdays\.map/);
  assert.match(page, /saveSchoolWeeklyClosures/);
  assert.match(page, /schoolCalendarDay\(date, weeklyState\.days, closure\)/);
  assert.match(css, /\.school-calendar-day\.is-regular/);
  assert.match(css, /\.school-calendar-weekday-options \{ grid-template-columns: repeat\(2/);
});
