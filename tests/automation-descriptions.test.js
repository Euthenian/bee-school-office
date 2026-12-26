import assert from "node:assert/strict";
import test from "node:test";
import { defaultAutomationDescriptions, displayAutomationDescription,
  maxAutomationDescriptionLength } from "../lib/automation-descriptions.js";
import { buildAutomationOverview } from "../lib/automations.js";

test("email automations have useful staff-facing defaults", () => {
  assert.match(defaultAutomationDescriptions.school_closure_reminder, /exceptional school closures/);
  assert.match(defaultAutomationDescriptions.monthly_calendar_reminder, /official monthly calendar/);
  assert.equal(displayAutomationDescription("  Updated school instructions  ", "school_closure_reminder"),
    "Updated school instructions");
  assert.equal(displayAutomationDescription("", "school_closure_reminder"),
    defaultAutomationDescriptions.school_closure_reminder);
  assert.equal(maxAutomationDescriptionLength, 500);
});

test("monthly overview uses the saved description", () => {
  const overview = buildAutomationOverview({ cronRows: [], monthlyStatus: {
    enabled: false, description: "Custom monthly calendar instructions"
  } });
  assert.equal(overview.find((item) => item.key === "monthly_calendar_reminder").description,
    "Custom monthly calendar instructions");
  assert.equal(overview.find((item) => item.key === "school_closure_reminder").description,
    defaultAutomationDescriptions.school_closure_reminder);
});
