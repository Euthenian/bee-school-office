import assert from "node:assert/strict";
import test from "node:test";
import { groupVisibleNavigation, navigationSections } from "../lib/navigation-sections.js";
import { getVisibleNavigation, navigationItems } from "../lib/roles.js";

test("every existing navigation route appears once in the requested section and order", () => {
  assert.deepEqual(navigationSections.map((section) => section.label), [
    "Overview", "Students & Learning", "People", "Communication", "Finance", "Administration"
  ]);
  const groupedHrefs = navigationSections.flatMap((section) => section.hrefs);
  assert.equal(new Set(groupedHrefs).size, groupedHrefs.length);
  assert.deepEqual(new Set(groupedHrefs), new Set(navigationItems.map((item) => item.href)));
  assert.deepEqual(navigationSections.map((section) => section.hrefs), [
    ["/dashboard/", "/todo/"],
    ["/students/", "/trial-lessons/", "/classes/"],
    ["/staff/", "/teachers/", "/users/"],
    ["/communications/", "/automations/"],
    ["/finance/", "/payroll/", "/billing/", "/expenses/", "/expenses/financial-docs/"],
    ["/questions/", "/schools/", "/school-calendar/", "/settings/"]
  ]);
});

test("grouping preserves role visibility and omits empty sections", () => {
  for (const role of ["super_admin", "franchise_owner", "school_manager", "office_staff", "teacher", ""]) {
    const profile = role ? { school_memberships: [{ role }] } : {};
    const visible = getVisibleNavigation(profile);
    const groups = groupVisibleNavigation(visible);
    const grouped = groups.flatMap((group) => group.items);
    assert.deepEqual(new Set(grouped), new Set(visible), `${role || "no role"} links changed`);
    assert.ok(groups.every((group) => group.items.length), `${role || "no role"} has an empty section`);
    assert.deepEqual(grouped.map((item) => item.href), navigationSections.flatMap((section) =>
      section.hrefs.filter((href) => visible.some((item) => item.href === href))
    ));
  }
  assert.deepEqual(groupVisibleNavigation(getVisibleNavigation({ school_memberships: [{ role: "teacher" }] }))
    .map((group) => group.label), ["Overview", "Students & Learning"]);
});

test("new unclassified routes stay visible until assigned a section", () => {
  const extra = { href: "/future/", label: "Future" };
  const groups = groupVisibleNavigation([navigationItems[0], extra]);
  assert.deepEqual(groups.map((group) => group.label), ["Overview", "Other"]);
  assert.equal(groups[1].items[0], extra);
});
