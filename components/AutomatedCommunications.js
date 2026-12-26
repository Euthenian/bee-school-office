"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AutomationActivation } from "@/components/AutomationActivation";
import { AutomationDescriptionField } from "@/components/AutomationDescriptionField";
import { ResponsiveTable } from "@/components/Surface";
import { displayAutomationDescription } from "@/lib/automation-descriptions";
import { isCompatibleAutomationTemplate, nextMonthlyReminderRun } from "@/lib/automation-template-management";
import {
  fetchMonthlyCalendarReminderStatus,
  previewStudentTemplateCommunication,
  saveMonthlyCalendarReminderSettings
} from "@/lib/data";
import { formatPersonName } from "@/lib/format";
import { canManageBilling } from "@/lib/roles";
import { getSupabaseBrowserClient } from "@/lib/supabase";

function formFromStatus(status) {
  return {
    enabled: Boolean(status?.enabled),
    day: status?.scheduled_day ? String(status.scheduled_day) : "",
    time: status?.scheduled_time?.slice(0, 5) || "",
    template_key: status?.template_key || "monthly_calendar_reminder",
    description: displayAutomationDescription(status?.description, "monthly_calendar_reminder")
  };
}

async function fetchHistory(supabase, organizationId) {
  return supabase.from("communications")
    .select("id,recipient,delivery_status,created_at,error_message,template_key")
    .eq("organization_id", organizationId).eq("communication_type", "monthly_calendar_reminder")
    .eq("source", "automated").order("created_at", { ascending: false }).limit(50);
}

export function AutomatedCommunications({ profile, session, preferredOrganizationId = "", onStatusChanged, cronState }) {
  const organizations = useMemo(() => (profile?.organization_memberships || [])
    .filter((membership) => ["super_admin", "franchise_owner"].includes(membership.role))
    .map((membership) => ({ id: membership.organization_id, name: membership.organizations?.name || "Organization" })), [profile]);
  const [selectedOrganizationId, setSelectedOrganizationId] = useState("");
  const organizationId = preferredOrganizationId || selectedOrganizationId || organizations[0]?.id || "";
  const [status, setStatus] = useState(null);
  const [form, setForm] = useState(formFromStatus(null));
  const [templates, setTemplates] = useState([]);
  const [history, setHistory] = useState([]);
  const [studentSearch, setStudentSearch] = useState("");
  const [students, setStudents] = useState([]);
  const [studentId, setStudentId] = useState("");
  const [preview, setPreview] = useState(null);
  const [state, setState] = useState({ busy: false, error: "", notice: "" });
  const dirty = status !== null && JSON.stringify(form) !== JSON.stringify(formFromStatus(status));
  const assignedTemplate = templates.find((template) => template.template_key === status?.template_key);
  const selectableTemplates = templates.filter((template) => isCompatibleAutomationTemplate(template, "monthly_calendar_reminder")
    || template.template_key === status?.template_key);
  const next = nextMonthlyReminderRun(new Date(), status?.scheduled_day, status?.scheduled_time?.slice(0, 5));

  useEffect(() => {
    if (!organizationId || !session) return;
    let active = true;
    const db = getSupabaseBrowserClient();
    Promise.all([
      fetchMonthlyCalendarReminderStatus(db, organizationId),
      db.from("communication_templates")
        .select("template_key,name,channel,status,category,subcategory,variable_keys,body_template")
        .eq("channel", "email"),
      fetchHistory(db, organizationId)
    ]).then(([settingResult, templateResult, historyResult]) => {
      if (!active) return;
      setStatus(settingResult.data || null);
      setForm(formFromStatus(settingResult.data));
      setTemplates(templateResult.data || []);
      setHistory(historyResult.data || []);
      setPreview(null);
      setState((current) => ({ ...current,
        error: settingResult.error?.message || templateResult.error?.message || historyResult.error?.message || "" }));
    });
    return () => { active = false; };
  }, [organizationId, session]);

  useEffect(() => {
    if (!organizationId || !session) return;
    let active = true;
    const timer = setTimeout(async () => {
      const db = getSupabaseBrowserClient();
      let query = db.from("students")
        .select("id,first_name,last_name,preferred_name,legacy_japanese_name")
        .eq("organization_id", organizationId).eq("status", "active")
        .order("last_name", { ascending: true }).limit(20);
      if (studentSearch.trim()) {
        const term = `%${studentSearch.trim()}%`;
        query = query.or(`first_name.ilike.${term},last_name.ilike.${term},preferred_name.ilike.${term},legacy_japanese_name.ilike.${term}`);
      }
      const { data, error } = await query;
      if (!active) return;
      setStudents(data || []);
      if (error) setState((current) => ({ ...current, error: error.message }));
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [organizationId, session, studentSearch]);

  async function save(event) {
    event.preventDefault();
    setState({ busy: true, error: "", notice: "" });
    const db = getSupabaseBrowserClient();
    const { error } = await saveMonthlyCalendarReminderSettings(db, organizationId, form);
    if (error) {
      setState({ busy: false, error: error.message, notice: "" });
      return;
    }
    const result = await fetchMonthlyCalendarReminderStatus(db, organizationId);
    if (!result.error) {
      setStatus(result.data);
      setForm(formFromStatus(result.data));
      setPreview(null);
      onStatusChanged?.();
    }
    setState({ busy: false, error: result.error?.message || "", notice: result.error ? "" : "Automation settings saved." });
  }

  async function showPreview() {
    setPreview(null);
    setState((current) => ({ ...current, busy: true, error: "" }));
    const { data, error } = await previewStudentTemplateCommunication(
      getSupabaseBrowserClient(), status.template_key, studentId
    );
    setPreview(error ? null : data);
    setState((current) => ({ ...current, busy: false, error: error?.message || "" }));
  }

  async function refreshResults() {
    setState((current) => ({ ...current, busy: true, error: "" }));
    const db = getSupabaseBrowserClient();
    const [settingResult, historyResult] = await Promise.all([
      fetchMonthlyCalendarReminderStatus(db, organizationId), fetchHistory(db, organizationId)
    ]);
    if (!settingResult.error) setStatus(settingResult.data || null);
    if (!historyResult.error) setHistory(historyResult.data || []);
    setState((current) => ({ ...current, busy: false,
      error: settingResult.error?.message || historyResult.error?.message || "" }));
    if (!settingResult.error) onStatusChanged?.();
  }

  return <section aria-label="Monthly Calendar Reminder" className="data-surface communication-center-section" id="monthly-calendar-reminder">
    <div className="communication-center-heading"><div><h2>Monthly Calendar Reminder</h2>
      <p>{displayAutomationDescription(status?.description, "monthly_calendar_reminder")}</p></div></div>
    {!organizations.length ? <p>Automation settings are available to organization administrators.</p> : null}
    {organizations.length ? <>
      {organizations.length > 1 && !preferredOrganizationId ? <label className="student-form"><span>Organization</span>
        <select value={organizationId} onChange={(event) => {
          setSelectedOrganizationId(event.target.value); setStatus(null); setStudentId(""); setPreview(null);
        }}>
          {organizations.map((organization) => <option key={organization.id} value={organization.id}>{organization.name}</option>)}
        </select>
      </label> : null}
      {state.error ? <p className="inline-alert" role="alert">{state.error}</p> : null}
      {state.notice ? <p className="inline-success">{state.notice}</p> : null}
      <AutomationActivation enabled={form.enabled} savedEnabled={Boolean(status?.enabled)} cronState={cronState}
        onToggle={(enabled) => setForm((current) => ({ ...current, enabled }))} disabled={state.busy || !status} />
      <p>Assigned template: <strong>{assignedTemplate?.name || status?.template_key || "Monthly Calendar Reminder"}</strong>{" "}
        <Link href={`/communications/?template=${encodeURIComponent(status?.template_key || "monthly_calendar_reminder")}`}>
          {canManageBilling(profile) ? "Edit template" : "View template"}</Link></p>
      <p>Sending schedule: {status?.scheduled_day && status?.scheduled_time
        ? `Day ${status.scheduled_day} at ${status.scheduled_time.slice(0, 5)} JST` : "Pending"}</p>
      <p>Next scheduled execution: {next ? `${new Date(next).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" })} JST` : "Set a day and time"}</p>
      <p>Last execution: {status?.last_execution_at ? `${new Date(status.last_execution_at).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" })} JST` : "Never"}</p>
      <p>Current run: {status?.run_month || "None"} · Recipients: {status?.recipient_count || 0} · Sent: {status?.sent_count || 0} · Failed: {status?.failed_count || 0} · Skipped: {status?.skipped_count || 0} · Needs review: {status?.review_count || 0}</p>
      <button className="secondary-button" disabled={state.busy} onClick={refreshResults} type="button">Refresh results</button>
      <p>Failed deliveries require administrator review. They are never retried automatically.</p>
      <form className="student-form" onSubmit={save}>
        <div className="form-grid">
          <label><span>Day of month (1–28)</span><input min="1" max="28" type="number" value={form.day} onChange={(event) => setForm({ ...form, day: event.target.value })} /></label>
          <label><span>Time (Japan)</span><input type="time" value={form.time} onChange={(event) => setForm({ ...form, time: event.target.value })} /></label>
          <label><span>Email template</span><select value={form.template_key} onChange={(event) => setForm({ ...form, template_key: event.target.value })}>
            {!selectableTemplates.some((template) => template.template_key === form.template_key) ?
              <option value={form.template_key}>{form.template_key} (unavailable)</option> : null}
            {selectableTemplates.map((template) => <option disabled={!isCompatibleAutomationTemplate(template, "monthly_calendar_reminder")}
              key={template.template_key} value={template.template_key}>
              {template.name}{isCompatibleAutomationTemplate(template, "monthly_calendar_reminder") ? "" : " (needs active calendar URL)"}
            </option>)}
          </select></label>
        </div>
        <AutomationDescriptionField value={form.description} onChange={(description) => setForm({ ...form, description })} disabled={state.busy} />
        <p>Use an active calendar template with the official calendar URL before enabling. Cron is configured separately.</p>
        <p aria-live="polite" className={dirty ? "automation-unsaved" : "automation-saved"}>{dirty ? "Unsaved changes" : "All changes saved"}</p>
        <button className="primary-button" disabled={state.busy || !organizationId || !status} type="submit">Save settings</button>
      </form>
      <div className="student-form"><h3>Recipient preview</h3>
        <label><span>Find student</span><input type="search" value={studentSearch} onChange={(event) => setStudentSearch(event.target.value)} /></label>
        <label><span>Active student</span><select value={studentId} onChange={(event) => { setStudentId(event.target.value); setPreview(null); }}>
          <option value="">Choose a student</option>
          {students.map((student) => <option key={student.id} value={student.id}>{formatPersonName(student)}</option>)}
        </select></label>
        <button className="secondary-button" disabled={!studentId || state.busy || dirty || !status} onClick={showPreview} type="button">Preview Recipients</button>
        {dirty ? <p>Save settings to preview the assigned template.</p> : null}
        {preview ? <div className="communication-preview" aria-label="Calendar email preview">
          <p><strong>To:</strong> {preview.recipient}</p><p><strong>Subject:</strong> {preview.subject}</p>
          <pre className="communication-preview-body">{preview.body}</pre>
        </div> : null}
      </div>
      <div className="student-form"><h3>Delivery history</h3>
        <ResponsiveTable><table><thead><tr><th>Created</th><th>Recipient</th><th>Status</th><th>Template</th><th>Error</th></tr></thead>
          <tbody>{history.map((row) => <tr key={row.id}>
            <td data-label="Created">{new Date(row.created_at).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" })} JST</td>
            <td data-label="Recipient">{row.recipient || "—"}</td><td data-label="Status">{row.delivery_status}</td>
            <td data-label="Template">{row.template_key}</td><td data-label="Error">{row.error_message || "—"}</td>
          </tr>)}</tbody>
        </table></ResponsiveTable>
      </div>
    </> : null}
  </section>;
}
