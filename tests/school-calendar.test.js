import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  addSchoolClosures, calendarDate, defaultSchoolCalendarYear, deleteSchoolClosure, fetchSchoolClosures,
  isCalendarDate, japanCalendarYear, monthCells, normalizeClosureDates,
  readSchoolCalendarPreferences, toggleClosureDate, updateSchoolClosure,
  schoolCalendarMaxYear, schoolCalendarMinYear, schoolCalendarYearOptions,
  writeSchoolCalendarPreferences
} from "../lib/school-calendar.js";
import { canManageSchoolCalendarSchool, getVisibleNavigation } from "../lib/roles.js";

const migration = readFileSync(new URL("../supabase/migrations/20261223001000_school_calendar_closures.sql", import.meta.url), "utf8");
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
});
