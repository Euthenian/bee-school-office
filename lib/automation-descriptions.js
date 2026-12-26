export const defaultAutomationDescriptions = Object.freeze({
  school_closure_reminder: "Notify families when exceptional school closures affect their scheduled lessons.",
  monthly_calendar_reminder: "Send the official monthly calendar to active students in this organization."
});

export const maxAutomationDescriptionLength = 500;

export function displayAutomationDescription(value, automationKey) {
  return typeof value === "string" && value.trim()
    ? value.trim()
    : defaultAutomationDescriptions[automationKey] || "";
}
