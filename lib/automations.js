import { defaultAutomationDescriptions, displayAutomationDescription } from "./automation-descriptions.js";

export const automationCatalog = [
  {
    key: "school_closure_reminder",
    name: "School Closure Reminder",
    description: defaultAutomationDescriptions.school_closure_reminder,
    activationSource: "School settings"
  },
  {
    key: "monthly_calendar_reminder",
    name: "Monthly Calendar Reminder",
    description: defaultAutomationDescriptions.monthly_calendar_reminder,
    activationSource: "Organization settings"
  },
  {
    key: "communications_dispatch",
    name: "Communications dispatch",
    description: "Delivers queued email actions and processes due no-show follow-ups.",
    activationSource: "Always enabled in Bee Office"
  },
  {
    key: "gmail_trial_booking_poll",
    name: "Gmail Trial Booking",
    description: "Imports booking messages for staff review; it does not create trial lessons.",
    activationSource: "Always enabled in Bee Office"
  },
  {
    key: "gmail_financial_documents_poll",
    name: "Gmail Financial Documents",
    description: "Imports financial document messages for staff review.",
    activationSource: "Always enabled in Bee Office"
  }
];

const cronStates = new Set(["Active", "Paused", "Missing", "Unknown"]);
const triggerResults = {
  succeeded: "Triggered successfully",
  failed: "Trigger failed",
  running: "Trigger running"
};
const trialProcessingResults = {
  http_200_function_ok: "Worker reported OK",
  http_200_function_unhealthy: "Worker reported a problem",
  http_response_pending: "Worker response pending",
  http_response_missing: "Worker response missing",
  http_timeout: "Worker request timed out",
  http_error: "Worker request failed",
  no_runs: "No recorded run",
  cron_job_missing: "No cron job"
};

function cronValues(field, minimum, maximum, sundayIsSeven = false) {
  const values = new Set();
  for (const segment of field.split(",")) {
    const match = /^(\*|\d+|\d+-\d+)(?:\/(\d+))?$/.exec(segment);
    if (!match) return null;
    const range = match[1];
    const step = match[2] ? Number(match[2]) : 1;
    if (!Number.isSafeInteger(step) || step < 1) return null;
    let start = minimum;
    let end = maximum;
    if (range !== "*") {
      const bounds = range.split("-").map(Number);
      start = bounds[0];
      end = bounds.length === 2 ? bounds[1] : match[2] ? maximum : start;
    }
    if (start < minimum || end > maximum || start > end) return null;
    for (let value = start; value <= end; value += step) {
      values.add(sundayIsSeven && value === 7 ? 0 : value);
    }
  }
  return values;
}

// pg_cron uses GMT in the Bee Office projects. Return null for unsupported
// expressions instead of presenting an invented next execution.
export function nextCronRunUtc(schedule, now = new Date()) {
  if (typeof schedule !== "string" || Number.isNaN(new Date(now).getTime())) return null;
  const fields = schedule.trim().split(/\s+/);
  if (fields.length !== 5) return null;
  const [minuteField, hourField, dayField, monthField, weekdayField] = fields;
  const minutes = cronValues(minuteField, 0, 59);
  const hours = cronValues(hourField, 0, 23);
  const days = cronValues(dayField, 1, 31);
  const months = cronValues(monthField, 1, 12);
  const weekdays = cronValues(weekdayField, 0, 7, true);
  if ([minutes, hours, days, months, weekdays].some((values) => !values?.size)) return null;

  const after = new Date(now).getTime();
  const firstMinute = Math.floor(after / 60000) * 60000 + 60000;
  const firstDay = new Date(firstMinute);
  firstDay.setUTCHours(0, 0, 0, 0);
  const sortedHours = [...hours].sort((a, b) => a - b);
  const sortedMinutes = [...minutes].sort((a, b) => a - b);
  for (let offset = 0; offset < 1462; offset += 1) {
    const date = new Date(firstDay.getTime() + offset * 86400000);
    if (!months.has(date.getUTCMonth() + 1)) continue;
    const dayMatch = days.has(date.getUTCDate());
    const weekdayMatch = weekdays.has(date.getUTCDay());
    const validDay = dayField === "*" ? weekdayMatch
      : weekdayField === "*" ? dayMatch : dayMatch || weekdayMatch;
    if (!validDay) continue;
    for (const hour of sortedHours) {
      for (const minute of sortedMinutes) {
        const candidate = date.getTime() + (hour * 60 + minute) * 60000;
        if (candidate >= firstMinute) return new Date(candidate).toISOString();
      }
    }
  }
  return null;
}

export function formatCronScheduleJst(value) {
  if (typeof value !== "string" || !value.trim()) return "Not scheduled";
  const parts = value.trim().split(/\s+/);
  if (parts.length !== 5) return "Unknown Japan time";
  const [minute, hour, day, month, weekday] = parts;
  if (hour === "*" && day === "*" && month === "*" && weekday === "*") {
    if (minute === "*") return "Every minute (JST)";
    const step = /^\*\/(\d+)$/.exec(minute);
    if (step && Number(step[1]) > 0 && Number(step[1]) <= 60 && 60 % Number(step[1]) === 0) {
      return `Every ${step[1]} minutes (JST)`;
    }
  }
  const utcMinute = Number(minute);
  const utcHour = Number(hour);
  if (!Number.isInteger(utcMinute) || utcMinute < 0 || utcMinute > 59
    || !Number.isInteger(utcHour) || utcHour < 0 || utcHour > 23 || month !== "*") {
    return "Unknown Japan time";
  }
  const jstHour = (utcHour + 9) % 24;
  const nextDay = utcHour >= 15;
  const time = `${String(jstHour).padStart(2, "0")}:${String(utcMinute).padStart(2, "0")}`;
  if (day === "*" && weekday === "*") return `Daily at ${time} JST`;
  if (day === "*" && /^[0-6]$/.test(weekday)) {
    const names = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    return `${names[(Number(weekday) + Number(nextDay)) % 7]} at ${time} JST`;
  }
  if (weekday === "*" && /^\d{1,2}$/.test(day) && Number(day) >= 1 && Number(day) <= 27) {
    return `Day ${Number(day) + Number(nextDay)} at ${time} JST`;
  }
  return "Unknown Japan time";
}

function monthlyProcessing(status, unavailable) {
  if (unavailable || !status) return { label: "Unknown", at: null };
  if (!status.last_execution_at) return { label: "Never run", at: null };
  if (!status.run_completed_at) return { label: "Incomplete — review required", at: status.last_execution_at };
  const sent = Number(status.sent_count) || 0;
  const failed = Number(status.failed_count) || 0;
  const skipped = Number(status.skipped_count) || 0;
  return { label: `${sent} sent · ${failed} failed · ${skipped} skipped`, at: status.last_execution_at };
}

function trialProcessing(health, unavailable) {
  if (unavailable || !health) return { label: "Unknown", at: null };
  const result = health.last_result;
  const label = trialProcessingResults[result]
    || (/^http_\d{3}$/.test(result || "") ? `Worker HTTP ${result.slice(5)}` : "Unknown");
  return { label, at: health.last_run_at || null };
}

export function buildAutomationOverview({ cronRows, cronError = false, monthlyStatus, monthlyError = false, trialHealth, trialHealthError = false, now = new Date() }) {
  const cronByKey = new Map(!cronError && Array.isArray(cronRows) ? cronRows.map((row) => [row.automation_key, row]) : []);
  return automationCatalog.map((item) => {
    const cron = cronByKey.get(item.key);
    const cronState = cron && cronStates.has(cron.cron_state) ? cron.cron_state : "Unknown";
    const isMonthly = item.key === "monthly_calendar_reminder";
    const isClosure = item.key === "school_closure_reminder";
    const processing = isMonthly
      ? monthlyProcessing(monthlyStatus, monthlyError)
      : item.key === "gmail_trial_booking_poll"
        ? trialProcessing(trialHealth, trialHealthError)
        : { label: "Unknown — no per-run receipt", at: null };
    const monthlySchedule = monthlyStatus?.scheduled_day && monthlyStatus?.scheduled_time
      ? `Day ${monthlyStatus.scheduled_day} at ${String(monthlyStatus.scheduled_time).slice(0, 5)} JST`
      : null;
    return {
      ...item,
      description: isMonthly ? displayAutomationDescription(monthlyStatus?.description, item.key) : item.description,
      activation: isClosure ? "Per school" : isMonthly ? monthlyError || !monthlyStatus ? "Unknown" : monthlyStatus.enabled ? "Enabled" : "Disabled" : "Enabled",
      cronState,
      cronScheduleJst: cronState === "Active" || cronState === "Paused"
        ? formatCronScheduleJst(cron.schedule_utc) : "Not scheduled",
      nextCronRunAt: cronState === "Active" ? nextCronRunUtc(cron.schedule_utc, now) : null,
      configuredScheduleJst: isMonthly ? monthlySchedule : null,
      lastCronRunAt: cron?.last_run_at || null,
      triggerResult: cron && triggerResults[cron.last_trigger_result] || "Unknown",
      processingResult: processing.label,
      processingAt: processing.at,
      monthly: isMonthly && monthlyStatus && !monthlyError ? {
        runMonth: monthlyStatus.run_month || null,
        recipientCount: Number(monthlyStatus.recipient_count) || 0,
        sentCount: Number(monthlyStatus.sent_count) || 0,
        failedCount: Number(monthlyStatus.failed_count) || 0,
        skippedCount: Number(monthlyStatus.skipped_count) || 0,
        reviewCount: Number(monthlyStatus.review_count) || 0
      } : null
    };
  });
}
