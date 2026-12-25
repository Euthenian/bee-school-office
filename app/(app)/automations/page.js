"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AutomatedCommunications } from "@/components/AutomatedCommunications";
import { SchoolClosureReminderAutomation } from "@/components/SchoolClosureReminderAutomation";
import { EmptyState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import { DataSurface, ResponsiveTable } from "@/components/Surface";
import { useAuth } from "@/components/AuthProvider";
import { buildAutomationOverview } from "@/lib/automations";
import { canViewAutomations } from "@/lib/roles";
import { getSupabaseBrowserClient } from "@/lib/supabase";

function japanDate(value) {
  if (!value) return "Never";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return `${date.toLocaleString("en-GB", { timeZone: "Asia/Tokyo", dateStyle: "medium", timeStyle: "short" })} JST`;
}

function StatePill({ value }) {
  const tone = value === "Active" || value === "Enabled" ? "good"
    : value === "Missing" || value === "Disabled" ? "muted"
      : value === "Paused" ? "warning" : "unknown";
  return <span className={`automation-state automation-state-${tone}`}>{value}</span>;
}

export default function AutomationsPage() {
  const { loading: authLoading, profile, session } = useAuth();
  const mayView = canViewAutomations(profile);
  const organizations = useMemo(() => (profile?.organization_memberships || [])
    .filter((membership) => ["super_admin", "franchise_owner"].includes(membership.role))
    .map((membership) => ({ id: membership.organization_id, name: membership.organizations?.name || "Organization" })), [profile]);
  const [organizationId, setOrganizationId] = useState("");
  const selectedOrganizationId = organizationId || organizations[0]?.id || "";
  const [state, setState] = useState({ loading: true, refreshing: false, error: "", data: null });

  const refresh = useCallback(async (showSpinner = false) => {
    if (!session || !mayView || !selectedOrganizationId) return;
    setState((current) => ({ ...current, loading: !current.data, refreshing: showSpinner, error: "" }));
    try {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) throw new Error("Supabase is not configured.");
      const read = (name, args) => Promise.resolve(supabase.rpc(name, args))
        .catch(() => ({ data: null, error: true }));
      const [cronResult, monthlyResult, trialResult] = await Promise.all([
        read("get_bee_automation_cron_overview_mvp"),
        read("monthly_calendar_reminder_status", { p_organization_id: selectedOrganizationId }),
        read("get_gmail_trial_booking_cron_health")
      ]);
      const automations = buildAutomationOverview({
        cronRows: cronResult.data,
        cronError: Boolean(cronResult.error),
        monthlyStatus: monthlyResult.data,
        monthlyError: Boolean(monthlyResult.error),
        trialHealth: Array.isArray(trialResult.data) ? trialResult.data[0] : trialResult.data,
        trialHealthError: Boolean(trialResult.error)
      });
      setState({
        loading: false, refreshing: false,
        error: cronResult.error ? "Scheduler data is unavailable; cron states are shown as Unknown." : "",
        data: { organizations, automations }
      });
    } catch (error) {
      setState((current) => ({ ...current, loading: false, refreshing: false, error: error.message, data: current.data }));
    }
  }, [mayView, organizations, selectedOrganizationId, session]);

  useEffect(() => { refresh(); }, [refresh]);

  useEffect(() => {
    const timer = window.setInterval(() => refresh(), 60000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  if (authLoading || (mayView && state.loading)) return <p className="table-placeholder">Loading automations...</p>;
  if (!mayView) return <EmptyState title="Not available for this role" description="Automations are restricted to organization administrators." />;

  return <>
    <PageHeader eyebrow="Operations" title="Automations"
      description="Bee Office settings, live scheduler state, and the latest recorded results."
      actions={<button className="secondary-button" disabled={state.refreshing} onClick={() => refresh(true)} type="button">
        {state.refreshing ? "Refreshing..." : "Refresh status"}
      </button>} />
    {state.error ? <p className="inline-alert" role="alert">{state.error}</p> : null}
    {state.data?.organizations.length > 1 ? <label className="automation-organization">
      <span>Organization</span>
      <select onChange={(event) => setOrganizationId(event.target.value)} value={selectedOrganizationId}>
        {state.data.organizations.map((organization) => <option key={organization.id} value={organization.id}>{organization.name}</option>)}
      </select>
    </label> : null}
    <DataSurface className="automations-surface" aria-label="Automation scheduler status">
      <div className="surface-header"><div><h2>Scheduled services</h2>
        <p>A successful cron trigger only starts a worker. Delivery and processing results are shown separately.</p>
      </div></div>
      {state.data ? <ResponsiveTable><table className="automations-table"><thead><tr>
        <th>Automation</th><th>Bee Office</th><th>Cron</th><th>Schedule in Japan</th>
        <th>Next cron run (JST)</th><th>Last cron run</th><th>Trigger result</th><th>Processing result</th>
      </tr></thead><tbody>
        {state.data.automations.map((item) => <tr key={item.key}>
          <td data-label="Automation"><strong>{item.name}</strong><span className="automation-detail">{item.description}</span></td>
          <td data-label="Bee Office"><StatePill value={item.activation} /><span className="automation-detail">{item.activationSource}</span></td>
          <td data-label="Cron"><StatePill value={item.cronState} /></td>
          <td data-label="Schedule in Japan">{item.cronScheduleJst}
            {item.configuredScheduleJst ? <span className="automation-detail">Reminder setting: {item.configuredScheduleJst}</span> : null}
          </td>
          <td data-label="Next cron run (JST)">{item.cronState === "Active"
            ? item.nextCronRunAt ? japanDate(item.nextCronRunAt) : "Unknown"
            : item.cronState === "Paused" ? "Paused — no upcoming run"
              : item.cronState === "Missing" ? "No cron configured" : "Unknown"}</td>
          <td data-label="Last cron run">{japanDate(item.lastCronRunAt)}</td>
          <td data-label="Trigger result">{item.triggerResult}</td>
          <td data-label="Processing result">{item.processingResult}
            {item.processingAt ? <span className="automation-detail">{japanDate(item.processingAt)}</span> : null}
            {item.monthly ? <span className="automation-detail">Run {item.monthly.runMonth || "—"} · Recipients {item.monthly.recipientCount} · Sent {item.monthly.sentCount} · Failed {item.monthly.failedCount} · Skipped {item.monthly.skippedCount} · Needs review {item.monthly.reviewCount}</span> : null}
          </td>
        </tr>)}
      </tbody></table></ResponsiveTable> : <p className="table-placeholder">Status unavailable.</p>}
    </DataSurface>
    <div id="monthly-calendar-settings"><AutomatedCommunications profile={profile} session={session}
      preferredOrganizationId={selectedOrganizationId} onStatusChanged={() => refresh()} /></div>
    <SchoolClosureReminderAutomation organizationId={selectedOrganizationId} session={session} />
  </>;
}
