import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fetchTrialLessonDetails, fetchTrialLessons, updateTrialLessonDetails } from "../lib/data.js";
import {
  buildTrialLessonColumnFilterOptions,
  defaultTrialLessonColumnFilters,
  defaultTrialLessonSort,
  filterAndSortTrialLessons,
  formatUpcomingTrialLessonDate,
  getMissingTrialLessonConversionFields,
  getNearestUpcomingTrialLesson,
  getTrialLessonPersonSearchValue,
  getTrialLessonRowNames,
  hasActiveTrialLessonColumnFilters,
  hasActiveTrialLessonSort,
  resetTrialLessonTableFilters
} from "../lib/trial-lessons.js";

const trialLessonsPage = readFileSync(new URL("../app/(app)/trial-lessons/page.js", import.meta.url), "utf8");
const dataSource = readFileSync(new URL("../lib/data.js", import.meta.url), "utf8");
const today = "2026-09-09";

function trialLesson(id, overrides = {}) {
  return {
    id,
    trial_date: valueOrDefault(overrides, "trial_date", "2026-09-09"),
    trial_time: valueOrDefault(overrides, "trial_time", "16:30:00"),
    lesson_type: valueOrDefault(overrides, "lesson_type", "group"),
    status: valueOrDefault(overrides, "status", "booked"),
    converted_student_id: valueOrDefault(overrides, "converted_student_id", null),
    assigned_teacher: valueOrDefault(overrides, "assigned_teacher", {
      id: "teacher-a",
      full_name: "Aiko Teacher",
      email: "aiko@example.invalid"
    }),
    class_levels: valueOrDefault(overrides, "class_levels", { id: "level-a", label: "Elementary" }),
    prospects: valueOrDefault(overrides, "prospects", {
      japanese_name: "Yamada Taro",
      alphabet_name: "Taro Yamada",
      inquiry_methods: { id: "source-a", label: "Website" },
      acquisition_sources: { id: "source-b", label: "Friend" },
      prospect_contacts: []
    }),
    trial_lesson_participants: valueOrDefault(overrides, "trial_lesson_participants", [
      {
        id: `${id}-participant`,
        japanese_name: "Yamada Hanako",
        alphabet_name: "Hanako Yamada",
        age_override: 8,
        date_of_birth: null,
        converted_student_id: null,
        age_group: { id: "age-a", label: "Kids" },
        requested_level: { id: "level-a", label: "Elementary" }
      }
    ])
  };
}

function valueOrDefault(source, key, fallback) {
  return Object.hasOwn(source, key) ? source[key] : fallback;
}

function filteredIds(rows, columnFilters, sort = defaultTrialLessonSort) {
  return filterAndSortTrialLessons(rows, {
    columnFilters: { ...defaultTrialLessonColumnFilters, ...columnFilters },
    sort,
    today
  }).map((row) => row.id);
}

test("trial lesson date presets use real date windows and exclude future or missing dates", () => {
  const rows = [
    trialLesson("today", { trial_date: "2026-09-09" }),
    trialLesson("seven-day-window-start", { trial_date: "2026-09-03" }),
    trialLesson("before-seven-day-window", { trial_date: "2026-09-02" }),
    trialLesson("future", { trial_date: "2026-09-10" }),
    trialLesson("no-date", { trial_date: null })
  ];

  assert.deepEqual(filteredIds(rows, { datePreset: "last_7_days" }), ["seven-day-window-start", "today"]);
  assert.deepEqual(filteredIds(rows, { datePreset: "no_date" }), ["no-date"]);
});

test("trial lesson date filters cover 30-day, month, and custom ranges", () => {
  const rows = [
    trialLesson("thirty-day-window-start", { trial_date: "2026-08-11" }),
    trialLesson("before-thirty-day-window", { trial_date: "2026-08-10" }),
    trialLesson("three-month-window-start", { trial_date: "2026-06-09" }),
    trialLesson("before-three-month-window", { trial_date: "2026-06-08" }),
    trialLesson("future", { trial_date: "2026-10-01" })
  ];

  assert.deepEqual(filteredIds(rows, { datePreset: "last_30_days" }), ["thirty-day-window-start"]);
  assert.deepEqual(filteredIds(rows, { datePreset: "last_3_months" }), [
    "three-month-window-start",
    "before-thirty-day-window",
    "thirty-day-window-start"
  ]);
  assert.deepEqual(filteredIds(rows, { datePreset: "custom", dateFrom: "2026-08-01", dateTo: "2026-10-01" }), [
    "before-thirty-day-window",
    "thirty-day-window-start"
  ]);
});

test("trial lesson date and time sorting keep null values last", () => {
  const rows = [
    trialLesson("missing", { trial_date: null, trial_time: null }),
    trialLesson("older-late", { trial_date: "2026-08-20", trial_time: "18:00:00" }),
    trialLesson("newer-early", { trial_date: "2026-09-01", trial_time: "09:00:00" })
  ];

  assert.deepEqual(filteredIds(rows, {}, { column: "trial_date", direction: "asc" }), [
    "older-late",
    "newer-early",
    "missing"
  ]);
  assert.deepEqual(filteredIds(rows, {}, { column: "trial_date", direction: "desc" }), [
    "newer-early",
    "older-late",
    "missing"
  ]);
  assert.deepEqual(filteredIds(rows, {}, { column: "trial_time", direction: "asc" }), [
    "newer-early",
    "older-late",
    "missing"
  ]);
});

test("nearest upcoming trial lesson pill uses the next scheduled trial date and time", () => {
  const rows = [
    trialLesson("past", { trial_date: "2026-09-13", trial_time: "18:00:00" }),
    trialLesson("sep-20", { trial_date: "2026-09-20", trial_time: "09:00:00" }),
    trialLesson("sep-16-later", { trial_date: "2026-09-16", trial_time: "18:00:00" }),
    trialLesson("sep-16-earlier", { trial_date: "2026-09-16", trial_time: "10:00:00" })
  ];
  const nearest = getNearestUpcomingTrialLesson(rows, "2026-09-14");

  assert.equal(nearest.id, "sep-16-earlier");
  assert.equal(formatUpcomingTrialLessonDate(nearest), "Sep 16");
  assert.equal(getNearestUpcomingTrialLesson([trialLesson("past", { trial_date: "2026-09-13" })], "2026-09-14"), null);
  assert.match(trialLessonsPage, /getNearestUpcomingTrialLesson\(state\.trialLessons, todayKey\)/);
  assert.match(trialLessonsPage, /Upcoming Trial Lesson &middot;/);
});

test("upcoming trial lessons include Sep 25 set schedules and exclude past Sep 17 rows", () => {
  const rows = [
    trialLesson("past-preference", { trial_date: "2026-09-17", trial_time: "18:00:00" }),
    trialLesson("set-schedule", { trial_date: "2026-09-25", trial_time: "18:00:00" })
  ];
  const nearest = getNearestUpcomingTrialLesson(rows, "2026-09-18");

  assert.equal(nearest.id, "set-schedule");
  assert.equal(formatUpcomingTrialLessonDate(nearest), "Sep 25");
  assert.match(trialLessonsPage, /scope: \["upcoming", "needs_follow_up"\]\.includes\(statusFilter\) \? statusFilter : ""/);
  assert.match(dataSource, /if \(filters\.scope === "upcoming"\) \{\s+query = query\.gte\("trial_date", new Date\(\)\.toISOString\(\)\.slice\(0, 10\)\);/);
});

test("trial lesson name sorting and contains filter use displayed prospect and participant names", () => {
  const rows = [
    trialLesson("bravo", {
      prospects: { japanese_name: "Bravo Prospect", alphabet_name: "", inquiry_methods: null, acquisition_sources: null },
      trial_lesson_participants: [
        { id: "bravo-participant", japanese_name: "Shared Student", alphabet_name: "", requested_level: null, age_group: null }
      ]
    }),
    trialLesson("alpha", {
      prospects: { japanese_name: "Alpha Prospect", alphabet_name: "", inquiry_methods: null, acquisition_sources: null },
      trial_lesson_participants: [
        { id: "alpha-participant", japanese_name: "Needle Student", alphabet_name: "", requested_level: null, age_group: null }
      ]
    })
  ];

  assert.deepEqual(filteredIds(rows, {}, { column: "name", direction: "asc" }), ["alpha", "bravo"]);
  assert.deepEqual(filteredIds(rows, { nameSearch: "needle" }, { column: "name", direction: "asc" }), ["alpha"]);
});

test("trial lesson rows show one name for the same person and retain distinct contact and student names", () => {
  const samePerson = trialLesson("same-person", {
    prospects: { japanese_name: "西村 太郎", alphabet_name: "" },
    trial_lesson_participants: [{ id: "same-person-participant", japanese_name: "西村太郎", alphabet_name: "Taro Nishimura" }]
  });
  assert.deepEqual(getTrialLessonRowNames(samePerson), { primary: "西村 太郎 (Taro Nishimura)", secondary: "" });

  const contactAndStudent = trialLesson("different-people");
  assert.deepEqual(getTrialLessonRowNames(contactAndStudent), {
    primary: "Yamada Taro (Taro Yamada)",
    secondary: "Yamada Hanako (Hanako Yamada)"
  });

  assert.deepEqual(getTrialLessonRowNames(trialLesson("no-participant", { trial_lesson_participants: [] })), {
    primary: "Yamada Taro (Taro Yamada)",
    secondary: ""
  });
});

test("created trial lesson links initialize the editable search from the created prospect", () => {
  assert.equal(
    getTrialLessonPersonSearchValue(
      trialLesson("created", {
        prospects: { japanese_name: "柴田愛心", alphabet_name: "Aiko Shibata", inquiry_methods: null, acquisition_sources: null }
      })
    ),
    "柴田愛心"
  );
  assert.equal(
    getTrialLessonPersonSearchValue(
      trialLesson("participant-fallback", {
        prospects: { japanese_name: "", alphabet_name: "", inquiry_methods: null, acquisition_sources: null },
        trial_lesson_participants: [{ id: "participant-1", japanese_name: "Participant Name", alphabet_name: "" }]
      })
    ),
    "Participant Name"
  );
  assert.match(trialLessonsPage, /const searchParams = useSearchParams\(\)/);
  assert.match(trialLessonsPage, /const createdTrialLessonId = searchParams\.get\("created"\) \|\| ""/);
  assert.match(trialLessonsPage, /fetchTrialLessons\(supabase, \{ trialLessonId: createdTrialLessonId \}\)/);
  assert.match(trialLessonsPage, /const createdSearchValue = getTrialLessonPersonSearchValue\(data\?\.\[0\]\)/);
  assert.match(trialLessonsPage, /setSearch\(createdSearchValue\)/);
  assert.match(trialLessonsPage, /onChange=\{\(event\) => setSearch\(event\.target\.value\)\}/);
  assert.match(dataSource, /if \(filters\.trialLessonId\) \{\s+query = query\.eq\("id", filters\.trialLessonId\);/);
});

test("trial lesson status and teacher column filters combine", () => {
  const rows = [
    trialLesson("joined-a", { status: "joined", assigned_teacher: { id: "teacher-a", full_name: "Aiko Teacher" } }),
    trialLesson("booked-a", { status: "booked", assigned_teacher: { id: "teacher-a", full_name: "Aiko Teacher" } }),
    trialLesson("joined-b", { status: "joined", assigned_teacher: { id: "teacher-b", full_name: "Ben Teacher" } })
  ];

  assert.deepEqual(filteredIds(rows, { status: "joined", teacher: "teacher-a" }), ["joined-a"]);
});

test("trial lesson lesson-type and no-value filters handle canonical and null data", () => {
  const typeRows = [
    trialLesson("group", { lesson_type: "group" }),
    trialLesson("private", { lesson_type: "private" }),
    trialLesson("no-type", { lesson_type: null })
  ];
  const noValueRows = [
    trialLesson("no-teacher", { assigned_teacher: null }),
    trialLesson("no-source", {
      prospects: { japanese_name: "No Source", alphabet_name: "", inquiry_methods: null, acquisition_sources: null }
    })
  ];
  const rows = [...typeRows, ...noValueRows];
  const options = buildTrialLessonColumnFilterOptions(rows);
  const noLessonType = options.lessonTypes.find((option) => option.label === "No lesson type").value;
  const noTeacher = options.teachers.find((option) => option.label === "No teacher assigned").value;
  const noSource = options.inquirySources.find((option) => option.label === "No source").value;

  assert.deepEqual(filteredIds(typeRows, { lessonType: "group" }), ["group"]);
  assert.deepEqual(filteredIds(typeRows, { lessonType: "private" }), ["private"]);
  assert.deepEqual(filteredIds(typeRows, { lessonType: noLessonType }), ["no-type"]);
  assert.deepEqual(filteredIds(noValueRows, { teacher: noTeacher }), ["no-teacher"]);
  assert.deepEqual(filteredIds(noValueRows, { inquirySource: noSource }), ["no-source"]);
});

test("trial lesson clear-all resets column filters and primary sort", () => {
  assert.equal(hasActiveTrialLessonColumnFilters({ ...defaultTrialLessonColumnFilters, lessonType: "private" }), true);
  assert.equal(hasActiveTrialLessonSort({ column: "name", direction: "desc" }), true);

  const reset = resetTrialLessonTableFilters();

  assert.deepEqual(reset.columnFilters, defaultTrialLessonColumnFilters);
  assert.deepEqual(reset.sort, defaultTrialLessonSort);
  assert.equal(hasActiveTrialLessonColumnFilters(reset.columnFilters), false);
  assert.equal(hasActiveTrialLessonSort(reset.sort), false);
  assert.match(trialLessonsPage, /Clear all filters/);
});

test("trial lesson conversion details report only missing required fields", () => {
  assert.deepEqual(getMissingTrialLessonConversionFields(trialLesson("complete")), []);
  assert.deepEqual(
    getMissingTrialLessonConversionFields(trialLesson("missing-both", { lesson_type: null, class_levels: null, level_id: null })),
    ["lessonType", "levelId"]
  );
  assert.deepEqual(getMissingTrialLessonConversionFields(trialLesson("missing-type", { lesson_type: null })), ["lessonType"]);
  assert.deepEqual(getMissingTrialLessonConversionFields(trialLesson("missing-level", { class_levels: null, level_id: null })), ["levelId"]);
});

test("trial lesson column filters layer on fetched rows and leave actions unfiltered", () => {
  assert.match(trialLessonsPage, /filterAndSortTrialLessons\(state\.trialLessons/);
  assert.match(trialLessonsPage, /visibleTrialLessons\.map/);
  assert.match(trialLessonsPage, /<th>Actions<\/th>/);
  assert.match(trialLessonsPage, /onViewDetails=\{openTrialLessonDetails\}/);
  assert.match(trialLessonsPage, /View Details/);
  assert.match(trialLessonsPage, /const linkedStudentId = trialLesson\.converted_student_id \|\| convertedParticipant\?\.converted_student_id/);
  assert.match(trialLessonsPage, /aria-label="Open converted student profile"/);
  assert.match(trialLessonsPage, /<ActionIcon name="check" \/> Converted/);
  assert.match(trialLessonsPage, /<StatusBadge value=\{linkedStudentId \? "converted"/);
  assert.doesNotMatch(trialLessonsPage, /label="Actions"[\s\S]*ColumnFilterHeader/);
});

test("both trial lesson detail controls open the same dialog", () => {
  assert.match(trialLessonsPage, /className="trial-lesson-name-button" onClick=\{\(\) => onViewDetails\(trialLesson\)\}/);
  assert.match(trialLessonsPage, /<strong>\{rowNames\.primary\}<\/strong>/);
  assert.match(trialLessonsPage, /rowNames\.secondary \? <span>\{rowNames\.secondary\}<\/span> : null/);
  assert.match(trialLessonsPage, /onClick=\{\(\) => onViewDetails\(trialLesson\)\}[\s\S]*?<ActionIcon name="eye" \/> View Details/);
  assert.match(trialLessonsPage, /aria-modal="true" className="communication-modal trial-lesson-details-modal"/);
  assert.match(trialLessonsPage, /customer_request/);
  assert.match(trialLessonsPage, /internal_notes/);
});

test("trial lesson edits only notes and follow-up fields on the same school-scoped booking", async () => {
  const calls = { filters: [] };
  const supabase = {
    from(table) {
      assert.equal(table, "trial_lessons");
      return {
        update(patch) { calls.patch = patch; return this; },
        eq(column, value) { calls.filters.push([column, value]); return this; },
        select(columns) { calls.columns = columns; return this; },
        maybeSingle() { return Promise.resolve({ data: { id: "trial-1" }, error: null }); }
      };
    }
  };
  const result = await updateTrialLessonDetails(supabase, {
    trialLessonId: "trial-1",
    schoolId: "school-1",
    updatedAt: "2026-11-08T00:00:00Z",
    customerRequest: "Original request",
    internalNotes: "Booking note",
    trialFeedback: "Enjoyed the lesson",
    followUpNotes: "Call the parent",
    manualFollowUpDate: "2026-11-12",
    status: "joined",
    trialDate: "2026-11-13"
  });

  assert.equal(result.error, null);
  assert.deepEqual(calls.filters, [
    ["id", "trial-1"],
    ["school_id", "school-1"],
    ["updated_at", "2026-11-08T00:00:00Z"]
  ]);
  assert.equal(calls.columns, "id");
  assert.deepEqual(calls.patch, {
    customer_request: "Original request",
    internal_notes: "Booking note",
    trial_feedback: "Enjoyed the lesson",
    follow_up_notes: "Call the parent",
    manual_follow_up_date: "2026-11-12"
  });
});

test("trial lesson edit refuses a stale or inaccessible booking", async () => {
  const query = {
    update() { return this; },
    eq() { return this; },
    select() { return this; },
    maybeSingle() { return Promise.resolve({ data: null, error: null }); }
  };
  const result = await updateTrialLessonDetails({ from: () => query }, {
    trialLessonId: "trial-1", schoolId: "school-1", updatedAt: "old"
  });
  assert.match(result.error.message, /changed since it was opened/);
});

test("trial lesson details fetch the selected stored booking and linked package", async () => {
  const requests = [];
  const booking = { id: "selected-trial", customer_request: "Please call first" };
  const packageLesson = { lesson_number: 2, trial_packages: { id: "package-1", total_lessons: 4 } };
  const supabase = {
    from(table) {
      const request = { table, filters: [] };
      requests.push(request);
      return {
        select(selection) { request.selection = selection; return this; },
        order() { return this; },
        limit() { return this; },
        eq(column, value) { request.filters.push([column, value]); return this; },
        maybeSingle() { return Promise.resolve({ data: packageLesson, error: null }); },
        then(resolve, reject) { return Promise.resolve({ data: [booking], error: null }).then(resolve, reject); }
      };
    }
  };

  const result = await fetchTrialLessonDetails(supabase, booking.id);
  assert.equal(result.data, booking);
  assert.equal(result.linkedPackage, packageLesson);
  assert.equal(result.error, null);
  assert.deepEqual(requests.map(({ table, filters }) => [table, filters]), [
    ["trial_lessons", [["id", booking.id]]],
    ["trial_package_lessons", [["trial_lesson_id", booking.id]]]
  ]);
});

test("linked package lesson lookup applies booking filters to exact IDs", async () => {
  const filters = [];
  const booking = { id: "linked-trial", prospects: { japanese_name: "Nishimura" } };
  const query = {
    select() { return this; },
    order() { return this; },
    limit() { return this; },
    eq(column, value) { filters.push(["eq", column, value]); return this; },
    in(column, values) { filters.push(["in", column, values]); return this; },
    then(resolve, reject) { return Promise.resolve({ data: [booking], error: null }).then(resolve, reject); }
  };
  const supabase = { from(table) { assert.equal(table, "trial_lessons"); return query; } };

  const result = await fetchTrialLessons(supabase, {
    schoolId: "school-a",
    status: "booked",
    trialLessonIds: [booking.id]
  });

  assert.deepEqual(result.data, [booking]);
  assert.deepEqual(filters, [
    ["eq", "status", "booked"],
    ["eq", "school_id", "school-a"],
    ["in", "id", [booking.id]]
  ]);
});
