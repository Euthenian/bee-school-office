"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AutomationActivation } from "@/components/AutomationActivation";
import { AutomationDescriptionField } from "@/components/AutomationDescriptionField";
import { defaultAutomationDescriptions, displayAutomationDescription } from "@/lib/automation-descriptions";
import { isCompatibleAutomationTemplate } from "@/lib/automation-template-management";
import { fetchSchools } from "@/lib/data";
import { nextReminderRun } from "@/lib/school-closure-reminder";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import { ResponsiveTable } from "@/components/Surface";

const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const defaults = { enabled: false, send_weekday: 7, send_time: "10:00", template_key: "school_closure_reminder",
  description: defaultAutomationDescriptions.school_closure_reminder };
const dashboardUrl = "https://ai-eigo.com/dashboard";
const exclusionLabels = {
  student_not_active_on_date: "Student was not active on this date",
  enrollment_not_active_on_date: "Enrollment was not active on this date",
  class_inactive: "Class is inactive",
  lesson_type_unresolved: "Lesson type could not be confirmed",
  scope_not_affected: "Lesson type is outside this closure's scope",
  missing_email: "No valid email address",
  ambiguous_email: "Multiple possible email addresses",
  missing_class_schedule: "No class schedule is assigned",
  already_queued_for_week: "A reminder was already queued for this week"
};

export function SchoolClosureReminderAutomation({ organizationId, session, preferredSchoolId = "", cronState, onStatusChanged, onOverviewChange, canEditTemplates = false }) {
  const [schools, setSchools] = useState([]);
  const [schoolId, setSchoolId] = useState("");
  const [settings, setSettings] = useState(defaults);
  const [savedSettings, setSavedSettings] = useState(defaults);
  const [templates, setTemplates] = useState([]);
  const [history, setHistory] = useState([]);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const next = useMemo(() => nextReminderRun(new Date(), Number(savedSettings.send_weekday), savedSettings.send_time), [savedSettings]);
  const selectedSchoolValid = schools.some((school) => school.id === schoolId && school.organization_id === organizationId);
  const dirty = JSON.stringify(settings) !== JSON.stringify(savedSettings);

  useEffect(() => {
    if (!session || !organizationId) return;
    let alive = true;
    async function load() {
      const db = getSupabaseBrowserClient();
      const [schoolResult, templateResult] = await Promise.all([
        fetchSchools(db),
        db.from("communication_templates").select("template_key,name,channel,status,category,variable_keys")
          .eq("category", "school_closures_holidays").eq("channel", "email").eq("status", "active")
      ]);
      if (!alive) return;
      if (schoolResult.error || templateResult.error) setError(schoolResult.error?.message || templateResult.error?.message);
      const visible = (schoolResult.data || []).filter((row) => row.organization_id === organizationId && row.status === "active");
      setSchools(visible);
      setSchoolId(visible.some((school) => school.id === preferredSchoolId) ? preferredSchoolId : visible[0]?.id || "");
      setTemplates((templateResult.data || []).filter((row) => isCompatibleAutomationTemplate(row, "school_closure_reminder")));
    }
    load();
    return () => { alive = false; };
  }, [organizationId, preferredSchoolId, session]);

  useEffect(() => {
    if (!schoolId || !session) return;
    let alive = true;
    async function load() {
      const db = getSupabaseBrowserClient();
      const [settingResult, historyResult] = await Promise.all([
        db.rpc("school_closure_reminder_settings_status", { p_school_id: schoolId }),
        db.rpc("school_closure_reminder_history", { p_school_id: schoolId, p_limit: 50 })
      ]);
      if (!alive) return;
      setError(settingResult.error?.message || historyResult.error?.message || "");
      const loaded = settingResult.data ? { ...settingResult.data,
        send_time: String(settingResult.data.send_time).slice(0, 5),
        description: displayAutomationDescription(settingResult.data.description, "school_closure_reminder") } : defaults;
      setSettings(loaded);
      setSavedSettings(loaded);
      onOverviewChange?.({ organizationId, schoolId, description: loaded.description });
      setHistory(historyResult.data || []);
      setPreview(null);
    }
    load();
    return () => { alive = false; };
  }, [organizationId, schoolId, session, onOverviewChange]);

  async function save(event) {
    event.preventDefault();
    if (!selectedSchoolValid) return;
    setBusy(true); setError(""); setNotice("");
    const { data, error: saveError } = await getSupabaseBrowserClient().rpc("save_school_closure_reminder_settings", {
      p_school_id: schoolId, p_enabled: settings.enabled, p_send_weekday: Number(settings.send_weekday),
      p_send_time: settings.send_time, p_template_key: settings.template_key,
      p_description: settings.description.trim()
    });
    if (saveError) setError(saveError.message);
    else {
      const saved = { ...data, send_time: String(data.send_time).slice(0, 5) };
      setSettings(saved); setSavedSettings(saved); setNotice("Settings saved.");
      onOverviewChange?.({ organizationId, schoolId, description: saved.description });
      onStatusChanged?.();
    }
    setBusy(false);
  }

  async function showPreview() {
    setBusy(true); setError(""); setPreview(null);
    const { data, error: previewError } = await getSupabaseBrowserClient().functions.invoke("school-closure-reminder", {
      body: { mode: "preview", school_id: schoolId }
    });
    if (previewError || data?.error) setError(data?.error || previewError.message);
    else setPreview(data);
    setBusy(false);
  }

  async function refreshHistory() {
    const { data, error: historyError } = await getSupabaseBrowserClient().rpc("school_closure_reminder_history", {
      p_school_id: schoolId, p_limit: 50
    });
    if (historyError) setError(historyError.message);
    else setHistory(data || []);
  }

  return <section className="data-surface communication-center-section" aria-label="School Closure Reminder" id="school-closure-reminder">
    <div className="communication-center-heading"><div><h2>School Closure Reminder</h2>
      <p>{savedSettings.description}</p></div></div>
    {error ? <p className="inline-alert" role="alert">{error}</p> : null}
    {notice ? <p className="inline-success">{notice}</p> : null}
    <AutomationActivation enabled={settings.enabled} savedEnabled={savedSettings.enabled} cronState={cronState}
      onToggle={(enabled) => setSettings((current) => ({ ...current, enabled }))} disabled={busy || !selectedSchoolValid} />
    <p>Assigned template: <strong>{templates.find((template) => template.template_key === savedSettings.template_key)?.name || savedSettings.template_key}</strong>{" "}
      <Link href={`/communications/?template=${encodeURIComponent(savedSettings.template_key)}`}>
        {canEditTemplates ? "Edit template" : "View template"}</Link></p>
    <form className="student-form" onSubmit={save}>
      <div className="form-grid">
        <label><span>School</span><select value={schoolId} onChange={(event) => {
          setSchoolId(event.target.value);
          onOverviewChange?.({ organizationId, schoolId: event.target.value, description: defaults.description });
        }}>
          {schools.map((school) => <option key={school.id} value={school.id}>{school.name}</option>)}
        </select></label>
        <label><span>Sending day</span><select value={settings.send_weekday} onChange={(event) => setSettings({ ...settings, send_weekday: Number(event.target.value) })}>
          {days.map((day, index) => <option key={day} value={index + 1}>{day}</option>)}
        </select></label>
        <label><span>Sending time (Japan)</span><input type="time" value={settings.send_time} onChange={(event) => setSettings({ ...settings, send_time: event.target.value })} /></label>
        <label><span>Email template</span><select value={settings.template_key} onChange={(event) => setSettings({ ...settings, template_key: event.target.value })}>
          {templates.map((template) => <option key={template.template_key} value={template.template_key}>{template.name}</option>)}
        </select></label>
      </div>
      <AutomationDescriptionField value={settings.description} onChange={(description) => setSettings({ ...settings, description })} disabled={busy} />
      <p>Next scheduled run (when Cron is active): {next ? new Date(next.runAt).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" }) : "Unavailable"} JST</p>
      <p>Covered dates: {next?.week.start || "—"} through {next?.week.end || "—"}</p>
      <p aria-live="polite" className={dirty ? "automation-unsaved" : "automation-saved"}>{dirty ? "Unsaved changes" : "All changes saved"}</p>
      <button className="primary-button" type="submit" disabled={busy || !selectedSchoolValid || !templates.length}>Save settings</button>
      <button className="secondary-button" type="button" disabled={busy || !selectedSchoolValid || dirty} onClick={showPreview}>Preview Recipients</button>
      {dirty ? <p>Save settings to preview the assigned template.</p> : null}
    </form>
    {preview ? <div className="student-form" aria-label="Read-only recipient preview">
      <h3>Recipient preview · {preview.total_emails} {preview.total_emails === 1 ? "email" : "emails"}</h3>
      <p>Exceptional closures: {preview.closures.filter((row) => !row.regularOverlap).map((row) => `${row.closure_date} (${row.scope})`).join(", ") || "None"}</p>
      <p>Regular closure overlap: {preview.closures.filter((row) => row.regularOverlap).map((row) => row.closure_date).join(", ") || "None"}</p>
      <p>Affected classes: {preview.affected_classes.map((row) =>
        `${row.date} ${row.lesson_time} · ${row.students.map((student) => student.name).join(" / ")}`).join(", ") || "None"}</p>
      {preview.recipients.map((recipient) => <div className="communication-preview" key={recipient.email}>
        <p><strong>To:</strong> {recipient.email} · {recipient.student_ids.length} student(s)</p>
        <p><strong>Subject:</strong> {recipient.subject}</p>
        <pre className="communication-preview-body">{recipient.body.split(dashboardUrl).map((part, index) =>
          <span key={index}>{index ? <a href={dashboardUrl} rel="noopener noreferrer" target="_blank">{dashboardUrl}</a> : null}{part}</span>
        )}</pre>
      </div>)}
      <h4>Excluded students</h4>
      {preview.excluded.length ? <ul>{preview.excluded.map((row, index) => <li key={`${row.student_id}-${row.date}-${index}`}>
        {row.student_name} · {row.date || "schedule unknown"} · {exclusionLabels[row.reason] || row.reason}</li>)}</ul> : <p>None</p>}
    </div> : null}
    <div className="student-form"><h3>Delivery history</h3>
      <button className="secondary-button" type="button" onClick={refreshHistory}>Refresh history</button>
      <ResponsiveTable><table><thead><tr><th>Week</th><th>Recipient</th><th>Students</th><th>Status</th><th>Sent</th><th>Error</th></tr></thead>
        <tbody>{history.map((row, index) => <tr key={`${row.recipient}-${row.week_start}-${index}`}>
          <td data-label="Week">{row.week_start}</td><td data-label="Recipient">{row.recipient}</td>
          <td data-label="Students">{row.student_ids?.length || 0}</td><td data-label="Status">{row.status}</td>
          <td data-label="Sent">{row.sent_at ? new Date(row.sent_at).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" }) : "—"}</td>
          <td data-label="Error">{row.error_message || "—"}</td></tr>)}</tbody>
      </table></ResponsiveTable>
    </div>
  </section>;
}
