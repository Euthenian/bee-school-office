"use client";

export function AutomationActivation({ enabled, savedEnabled, cronState, onToggle, disabled = false }) {
  return <div className="automation-control-bar">
    <div className="automation-control-group">
      <span>Automation</span>
      <button aria-checked={enabled} aria-label="Enable automation" className="automation-switch"
        data-enabled={enabled} disabled={disabled} onClick={() => onToggle(!enabled)} role="switch" type="button">
        <span className="automation-switch-knob" />
      </button>
      <strong className={savedEnabled ? "automation-enabled" : "automation-disabled"}>
        {savedEnabled ? "Enabled" : "Disabled"}
      </strong>
    </div>
    <div className="automation-control-group">
      <span>Actual Cron status</span>
      <strong>{cronState || "Unknown"}</strong>
    </div>
  </div>;
}
