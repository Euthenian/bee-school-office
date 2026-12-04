import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  communicationTemplateCategories,
  communicationTemplateSubcategories,
  groupManagerTemplates
} from "../lib/communication-template-categories.js";

const migration = readFileSync(new URL("../supabase/migrations/20261201001000_communication_template_subcategories_order.sql", import.meta.url), "utf8");
const row = (id, category, subcategory, status, created_at) => ({
  id, name: id, category, subcategory, status, created_at
});

test("every category has configurable subgroups and unknown assignments stay accessible", () => {
  for (const category of communicationTemplateCategories) {
    assert.ok(communicationTemplateSubcategories[category.key]?.length);
  }
  const grouped = groupManagerTemplates([
    row("group", "school_closures_holidays", "group_lessons", "active", "2026-11-01"),
    row("other", "school_closures_holidays", null, "active", "2026-11-02"),
    row("inactive", "school_closures_holidays", "group_lessons", "inactive", "2026-11-03")
  ]);
  assert.deepEqual(grouped[0].subgroups.map(({ label, templates }) => [label, templates.map(({ id }) => id)]), [
    ["Group Lessons", ["group"]], ["Other Templates", ["other"]]
  ]);
  assert.deepEqual(grouped[0].inactiveTemplates.map(({ id }) => id), ["inactive"]);
});

test("school order affects only its subgroup; newly created rows follow ranked rows", () => {
  const rows = [
    row("older", "school_closures_holidays", "group_lessons", "active", "2026-11-01"),
    row("newer", "school_closures_holidays", "group_lessons", "active", "2026-11-02"),
    row("newest", "school_closures_holidays", "group_lessons", "active", "2026-11-03"),
    row("private", "school_closures_holidays", "private_lessons", "active", "2026-11-04")
  ];
  const orders = [
    { template_id: "newer", category: "school_closures_holidays", subcategory: "group_lessons", display_order: 1 },
    { template_id: "older", category: "school_closures_holidays", subcategory: "group_lessons", display_order: 2 },
    { template_id: "private", category: "school_closures_holidays", subcategory: "group_lessons", display_order: 1 }
  ];
  const groups = groupManagerTemplates(rows, orders)[0].subgroups;
  assert.deepEqual(groups[0].templates.map(({ id }) => id), ["newer", "older", "newest"]);
  assert.deepEqual(groups[1].templates.map(({ id }) => id), ["private"]);
  assert.deepEqual(groupManagerTemplates(rows, [])[0].subgroups[0].templates.map(({ id }) => id),
    ["older", "newer", "newest"]);
});

test("migration preserves existing content and checks complete same-group reorder", () => {
  assert.match(migration, /add column if not exists subcategory text/);
  assert.match(migration, /where subcategory is null/);
  assert.match(migration, /primary key \(school_id, template_id\)/);
  assert.match(migration, /public\.can_manage_school\(school_id\)/);
  assert.match(migration, /auth\.uid\(\) is null or not public\.is_super_admin\(\)/);
  assert.match(migration, /Order must include every active template in one subgroup/);
  assert.doesNotMatch(migration, /\bdelete from public\.communication_templates\b/i);
});
