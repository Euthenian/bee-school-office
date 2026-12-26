"use client";

import { maxAutomationDescriptionLength } from "@/lib/automation-descriptions";

// Reuse this field when adding settings for another email automation.
export function AutomationDescriptionField({ value, onChange, disabled = false }) {
  return <label className="automation-description-field">
    <span>Description</span>
    <textarea disabled={disabled} maxLength={maxAutomationDescriptionLength} onChange={(event) => onChange(event.target.value)}
      required rows={2} value={value} />
    <small>Shown to staff in Automations. It is not included in customer emails.</small>
  </label>;
}
