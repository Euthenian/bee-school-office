"use client";

import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { EmptyState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import { DataSurface } from "@/components/Surface";
import { fetchSchools } from "@/lib/data";
import { canManageClasses, canManageSchoolCalendarSchool } from "@/lib/roles";
import {
  addSchoolClosures, calendarDate, closureScopes, deleteSchoolClosure,
  defaultSchoolCalendarYear, fetchSchoolClosures, fetchSchoolWeeklyClosures,
  isCalendarDate, monthCells, monthLabels, normalizeClosureDates, normalizeRegularWeekdays,
  readSchoolCalendarPreferences, regularWeekdays, saveSchoolWeeklyClosures, schoolCalendarDay,
  toggleClosureDate,
  schoolCalendarMaxYear, schoolCalendarMinYear, schoolCalendarYearOptions,
  updateSchoolClosure, weekDayLabels, writeSchoolCalendarPreferences
} from "@/lib/school-calendar";
import { getSupabaseBrowserClient } from "@/lib/supabase";

const initialForm = { scope: "all", reason: "" };

function displayDate(date) {
  return date?.replaceAll("-", ".") || "";
}

function scopeLabel(scope) {
  return closureScopes.find((item) => item.value === scope)?.label || scope;
}

function errorMessage(error) {
  return error?.code === "23505" ? "That date already has a closure. Edit the existing entry instead."
    : error?.message || "The calendar could not be saved.";
}

export default function SchoolCalendarPage() {
  const { profile, session } = useAuth();
  const mayManage = canManageClasses(profile);
  const [schoolsState, setSchoolsState] = useState({ loading: true, error: "", rows: [] });
  const [selectedSchoolId, setSelectedSchoolId] = useState("");
  const [preferredSchoolId, setPreferredSchoolId] = useState("");
  const [year, setYear] = useState(defaultSchoolCalendarYear);
  const [preferencesLoaded, setPreferencesLoaded] = useState(false);
  const [closuresState, setClosuresState] = useState({ loading: false, error: "", rows: [] });
  const [weeklyState, setWeeklyState] = useState({ schoolId: "", loading: true, error: "", days: [] });
  const [weeklyDraft, setWeeklyDraft] = useState([]);
  const [weeklyBusy, setWeeklyBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [selectedDates, setSelectedDates] = useState([]);
  const [bulkForm, setBulkForm] = useState(initialForm);
  const [singleDate, setSingleDate] = useState("");
  const [singleForm, setSingleForm] = useState(initialForm);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      const preferences = readSchoolCalendarPreferences(window.localStorage, defaultSchoolCalendarYear());
      setYear(preferences.year);
      setPreferredSchoolId(preferences.schoolId);
      setPreferencesLoaded(true);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!session || !mayManage || !preferencesLoaded) return;
    let active = true;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      queueMicrotask(() => {
        if (active) setSchoolsState({ loading: false, error: "Supabase is not configured.", rows: [] });
      });
      return;
    }
    fetchSchools(supabase).then(({ data, error }) => {
      if (!active) return;
      const rows = (data || []).filter((item) => canManageSchoolCalendarSchool(profile, item));
      setSchoolsState({ loading: false, error: error?.message || "", rows });
      setSelectedSchoolId((current) => rows.some((school) => school.id === current) ? current
        : rows.some((school) => school.id === preferredSchoolId) ? preferredSchoolId
          : rows[0]?.id || "");
    });
    return () => { active = false; };
  }, [session, mayManage, preferencesLoaded, preferredSchoolId, profile]);

  useEffect(() => {
    if (!preferencesLoaded || schoolsState.loading) return;
    writeSchoolCalendarPreferences(window.localStorage, { year, schoolId: selectedSchoolId });
  }, [preferencesLoaded, schoolsState.loading, selectedSchoolId, year]);

  const school = schoolsState.rows.find((item) => item.id === selectedSchoolId);

  useEffect(() => {
    if (!session || !school) return;
    let active = true;
    const supabase = getSupabaseBrowserClient();
    queueMicrotask(() => {
      if (active) setWeeklyState({ schoolId: school.id, loading: true, error: "", days: [] });
    });
    fetchSchoolWeeklyClosures(supabase, {
      organizationId: school.organization_id, schoolId: school.id
    }).then(({ data, error }) => {
      if (!active) return;
      const days = normalizeRegularWeekdays(data?.closed_weekdays);
      setWeeklyState({ schoolId: school.id, loading: false, error: error?.message || "", days });
      setWeeklyDraft(days);
    });
    return () => { active = false; };
  }, [session, school]);

  useEffect(() => {
    if (!session || !school) return;
    let active = true;
    const supabase = getSupabaseBrowserClient();
    queueMicrotask(() => {
      if (active) setClosuresState({ loading: true, error: "", rows: [] });
    });
    fetchSchoolClosures(supabase, {
      organizationId: school.organization_id, schoolId: school.id, year
    }).then(({ data, error }) => {
      if (active) setClosuresState({ loading: false, error: error?.message || "", rows: data || [] });
    });
    return () => { active = false; };
  }, [session, school, year, reload]);

  const closuresByDate = useMemo(() => new Map(closuresState.rows.map((row) => [row.closure_date, row])), [closuresState.rows]);
  const weeklyReady = Boolean(school && weeklyState.schoolId === school.id && !weeklyState.loading && !weeklyState.error);
  const weeklyDirty = weeklyReady && weeklyDraft.join(",") !== weeklyState.days.join(",");

  function toggleWeekday(day) {
    setWeeklyDraft((current) => normalizeRegularWeekdays(
      current.includes(day) ? current.filter((item) => item !== day) : [...current, day]
    ));
  }

  async function saveWeeklyDays(event) {
    event.preventDefault();
    if (!school || !weeklyReady || !weeklyDirty || weeklyBusy) return;
    setWeeklyBusy(true);
    setActionError("");
    setNotice("");
    const { data, error } = await saveSchoolWeeklyClosures(getSupabaseBrowserClient(), {
      organizationId: school.organization_id, schoolId: school.id, closedWeekdays: weeklyDraft
    });
    setWeeklyBusy(false);
    if (error) { setActionError(errorMessage(error)); return; }
    const days = normalizeRegularWeekdays(data.closed_weekdays);
    setWeeklyState({ schoolId: school.id, loading: false, error: "", days });
    setWeeklyDraft(days);
    setNotice("Regular weekly closures saved.");
  }

  function changeSchool(id) {
    setSelectedSchoolId(id);
    setClosuresState({ loading: true, error: "", rows: [] });
    setWeeklyState({ schoolId: id, loading: true, error: "", days: [] });
    setWeeklyDraft([]);
    setSelectedDates([]);
    setEditing(null);
    setNotice("");
    setActionError("");
  }

  function changeYear(value) {
    const next = Number(value);
    if (!Number.isInteger(next) || next < schoolCalendarMinYear || next > schoolCalendarMaxYear) return;
    setYear(next);
    setClosuresState({ loading: true, error: "", rows: [] });
    setSelectedDates([]);
    setSingleDate("");
    setEditing(null);
    setNotice("");
    setActionError("");
  }

  function chooseDate(date) {
    const existing = closuresByDate.get(date);
    if (existing) {
      setActionError("");
      setEditing({ id: existing.id, date, scope: existing.scope, reason: existing.reason || "" });
      return;
    }
    setSelectedDates((current) => toggleClosureDate(current, date));
    setNotice("");
    setActionError("");
  }

  async function saveDates(event, dates, form, afterSave) {
    event.preventDefault();
    if (!school || busy) return;
    const cleanDates = normalizeClosureDates(dates, year);
    if (cleanDates.length !== dates.length || !cleanDates.length) {
      setActionError("Choose one or more valid dates in the displayed year.");
      return;
    }
    setBusy(true);
    setActionError("");
    setNotice("");
    const { data, error } = await addSchoolClosures(getSupabaseBrowserClient(), {
      schoolId: school.id, dates: cleanDates, scope: form.scope, reason: form.reason
    });
    setBusy(false);
    if (error) {
      setActionError(errorMessage(error));
      return;
    }
    afterSave();
    setNotice(`${data.inserted} closure ${data.inserted === 1 ? "date" : "dates"} saved.` +
      (data.already_present ? ` ${data.already_present} already existed and was left unchanged.` : ""));
    setReload((current) => current + 1);
  }

  async function saveEdit(event) {
    event.preventDefault();
    if (!school || !editing || busy) return;
    if (!isCalendarDate(editing.date) || Number(editing.date.slice(0, 4)) !== year) {
      setActionError("Choose a valid date in the displayed year.");
      return;
    }
    setBusy(true);
    setActionError("");
    const { error } = await updateSchoolClosure(getSupabaseBrowserClient(), {
      id: editing.id, organizationId: school.organization_id, schoolId: school.id,
      date: editing.date, scope: editing.scope, reason: editing.reason
    });
    setBusy(false);
    if (error) { setActionError(errorMessage(error)); return; }
    setEditing(null);
    setNotice("Closure updated.");
    setReload((current) => current + 1);
  }

  async function removeClosure(row) {
    if (!school || busy || !window.confirm(`Delete the closure on ${displayDate(row.closure_date)}?`)) return;
    setBusy(true);
    setActionError("");
    const { error } = await deleteSchoolClosure(getSupabaseBrowserClient(), {
      id: row.id, organizationId: school.organization_id, schoolId: school.id
    });
    setBusy(false);
    if (error) { setActionError(errorMessage(error)); return; }
    setNotice("Closure deleted.");
    setReload((current) => current + 1);
  }

  if (!mayManage) return <EmptyState title="School Calendar is unavailable" description="School management access is required." />;

  return <div className="school-calendar-page">
    <PageHeader eyebrow="School management" title="School Calendar"
      description="Manage regular weekly closures and exceptional closure dates for each school. Dates use the Japan calendar." />

    <DataSurface className="school-calendar-toolbar" aria-label="Calendar controls">
      <label><span>School</span><select aria-label="School" value={selectedSchoolId}
        onChange={(event) => changeSchool(event.target.value)} disabled={schoolsState.loading || !schoolsState.rows.length || weeklyBusy}>
        {schoolsState.rows.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <div className="school-calendar-year-control">
        <span>Calendar year</span>
        <div>
          <button className="secondary-button" type="button" aria-label="Previous year" onClick={() => changeYear(year - 1)} disabled={year <= schoolCalendarMinYear}>‹</button>
          <select aria-label="Calendar year" value={year} onChange={(event) => changeYear(event.target.value)}>
            {schoolCalendarYearOptions.map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
          <button className="secondary-button" type="button" aria-label="Next year" onClick={() => changeYear(year + 1)} disabled={year >= schoolCalendarMaxYear}>›</button>
        </div>
      </div>
      <p className="school-calendar-school-note">{school?.organizations?.name || ""}{school ? " · Japan local dates" : ""}</p>
    </DataSurface>

    {schoolsState.error || closuresState.error || weeklyState.error || actionError ?
      <p className="inline-alert" role="alert">{schoolsState.error || closuresState.error ||
        (weeklyState.error ? `Weekly closure settings could not load: ${weeklyState.error}` : "") || actionError}</p> : null}
    {notice ? <p className="inline-success" role="status">{notice}</p> : null}
    {!schoolsState.loading && !schoolsState.rows.length ?
      <EmptyState title="No schools available" description="Ask an administrator for access to a school before adding closure dates." /> : null}

    {school ? <>
      <DataSurface className="school-calendar-weekly" aria-label="Regular Weekly Closures">
        <div className="school-calendar-section-heading">
          <div><h2>Regular Weekly Closures</h2><p>Choose the days when {school.name} is normally closed. The rule applies every year and does not create dated exceptions.</p></div>
        </div>
        {!weeklyReady ? <p className="school-calendar-empty">{weeklyState.error ? "Weekly settings are unavailable." : "Loading weekly closure settings..."}</p> :
          <form onSubmit={saveWeeklyDays}>
            <div className="school-calendar-weekday-options" role="group" aria-label="Closed weekdays">
              {regularWeekdays.map((day) => <label key={day.value} className={weeklyDraft.includes(day.value) ? "is-checked" : ""}>
                <input type="checkbox" checked={weeklyDraft.includes(day.value)} disabled={weeklyBusy}
                  onChange={() => toggleWeekday(day.value)} />{day.label}
              </label>)}
            </div>
            <div className="school-calendar-actions"><button type="submit" className="primary-button" disabled={!weeklyDirty || weeklyBusy}>Save weekly closures</button>
              {weeklyDirty ? <span className="school-calendar-unsaved">Unsaved changes</span> : null}</div>
          </form>}
      </DataSurface>
      <div className="school-calendar-legend" aria-label="Closure scope colors">
        <span><i className="school-calendar-key is-regular" />Regular weekly closure</span>
        {closureScopes.map((scope) => <span key={scope.value}><i className={`school-calendar-key scope-${scope.value}`} />{scope.label}</span>)}
        <span><i className="school-calendar-key is-selected" />Selected for bulk entry</span>
        <span className="school-calendar-legend-note">A dot marks an exceptional closure on a regular closure day.</span>
      </div>
      <DataSurface className="school-calendar-year" aria-label={`${year} annual school calendar`}>
        <div className="school-calendar-section-heading">
          <div><h2>{year} at a glance</h2><p>Select dates to add several exceptional closures at once. Select an exceptional closure to edit it.</p></div>
          <strong>{closuresState.rows.length} {closuresState.rows.length === 1 ? "closure" : "closures"}</strong>
        </div>
        {closuresState.loading || !weeklyReady ? <div className="table-placeholder">Loading school calendar...</div> :
          <div className="school-calendar-months">
            {monthLabels.map((label, index) => <section className="school-calendar-month" key={label} aria-label={`${label} ${year}`}>
              <h3>{label} <span>{String(index + 1).padStart(2, "0")}</span></h3>
              <div className="school-calendar-days">
                {weekDayLabels.map((day) => <span className="school-calendar-weekday" key={day}>{day}</span>)}
                {monthCells(year, index + 1).map((date, cell) => date ? (() => {
                  const closure = closuresByDate.get(date);
                  const day = schoolCalendarDay(date, weeklyState.days, closure);
                  const selected = selectedDates.includes(date);
                  return <button key={date} type="button"
                    className={`school-calendar-day${closure ? ` scope-${closure.scope}` : ""}${day.kind === "regular" ? " is-regular" : ""}${day.kind === "regular" && closure ? " has-exceptional" : ""}${selected ? " is-selected" : ""}`}
                    aria-label={`${date}${day.kind === "regular" ? ", regular weekly closure" : ""}${closure ? `, ${scopeLabel(closure.scope)} exceptional closure, edit` : selected ? ", selected" : ", select"}`}
                    aria-pressed={selected} onClick={() => chooseDate(date)} disabled={busy}>
                    {Number(date.slice(-2))}</button>;
                })() : <span className="school-calendar-blank" key={`${label}-${cell}`} />)}
              </div>
            </section>)}
          </div>}
      </DataSurface>

      <div className="school-calendar-entry-grid">
        <DataSurface className="school-calendar-entry" aria-label="Bulk closure entry">
          <h2>Bulk entry</h2>
          <p>{selectedDates.length ? `${selectedDates.length} dates selected: ${selectedDates.map(displayDate).join(", ")}`
            : "Select dates in the calendar above, then apply one scope and reason to all of them."}</p>
          <form onSubmit={(event) => saveDates(event, selectedDates, bulkForm, () => setSelectedDates([]))}>
            <label><span>Closure scope</span><select value={bulkForm.scope} onChange={(event) => setBulkForm({ ...bulkForm, scope: event.target.value })}>
              {closureScopes.map((scope) => <option key={scope.value} value={scope.value}>{scope.label}</option>)}
            </select></label>
            <label><span>Reason (optional)</span><textarea maxLength="500" rows="2" value={bulkForm.reason}
              onChange={(event) => setBulkForm({ ...bulkForm, reason: event.target.value })} placeholder="e.g. Winter break" /></label>
            <div className="school-calendar-actions">
              <button className="primary-button" type="submit" disabled={busy || !selectedDates.length}>Save selected dates</button>
              <button className="secondary-button" type="button" disabled={busy || !selectedDates.length} onClick={() => setSelectedDates([])}>Clear selection</button>
            </div>
          </form>
        </DataSurface>

        <DataSurface className="school-calendar-entry" aria-label="Add one closure">
          <h2>Add one date</h2><p>Enter a date directly if you prefer.</p>
          <form onSubmit={(event) => saveDates(event, [singleDate], singleForm, () => setSingleDate(""))}>
            <label><span>Closure date</span><input type="date" required min={calendarDate(year, 1, 1)} max={calendarDate(year, 12, 31)}
              value={singleDate} onChange={(event) => setSingleDate(event.target.value)} /></label>
            <label><span>Closure scope</span><select value={singleForm.scope} onChange={(event) => setSingleForm({ ...singleForm, scope: event.target.value })}>
              {closureScopes.map((scope) => <option key={scope.value} value={scope.value}>{scope.label}</option>)}
            </select></label>
            <label><span>Reason (optional)</span><textarea maxLength="500" rows="2" value={singleForm.reason}
              onChange={(event) => setSingleForm({ ...singleForm, reason: event.target.value })} /></label>
            <button className="primary-button" type="submit" disabled={busy || !singleDate}>Add closure</button>
          </form>
        </DataSurface>
      </div>

      <DataSurface className="school-calendar-list" aria-label="Closure list">
        <div className="school-calendar-section-heading"><div><h2>Closure list</h2><p>{school.name} · {year}</p></div></div>
        {closuresState.rows.length ? <div className="school-calendar-list-rows">
          {closuresState.rows.map((row) => <div className="school-calendar-list-row" key={row.id}>
            <strong>{displayDate(row.closure_date)}</strong>
            <span className={`school-calendar-scope-pill scope-${row.scope}`}>{scopeLabel(row.scope)}</span>
            <span className="school-calendar-reason">{row.reason || "No reason added"}</span>
            <div className="school-calendar-row-actions">
              <button type="button" className="secondary-button" disabled={busy} onClick={() => { setActionError(""); setEditing({ id: row.id, date: row.closure_date, scope: row.scope, reason: row.reason || "" }); }}>Edit</button>
              <button type="button" className="secondary-button school-calendar-delete" disabled={busy} onClick={() => removeClosure(row)}>Delete</button>
            </div>
          </div>)}
        </div> : <p className="school-calendar-empty">No closures recorded for {year}.</p>}
      </DataSurface>
    </> : null}

    {editing ? <div className="modal-backdrop" role="presentation">
      <section className="communication-modal school-calendar-edit-dialog" role="dialog" aria-modal="true" aria-labelledby="school-calendar-edit-title"
        onKeyDown={(event) => { if (event.key === "Escape" && !busy) setEditing(null); }}>
        <header className="communication-modal-header"><h2 id="school-calendar-edit-title">Edit closure</h2>
          <button className="secondary-button" type="button" disabled={busy} onClick={() => setEditing(null)}>Close</button></header>
        <form onSubmit={saveEdit} className="school-calendar-edit-form">
          <label><span>Closure date</span><input type="date" required min={calendarDate(year, 1, 1)} max={calendarDate(year, 12, 31)}
            value={editing.date} onChange={(event) => setEditing({ ...editing, date: event.target.value })} /></label>
          <label><span>Closure scope</span><select value={editing.scope} onChange={(event) => setEditing({ ...editing, scope: event.target.value })}>
            {closureScopes.map((scope) => <option key={scope.value} value={scope.value}>{scope.label}</option>)}
          </select></label>
          <label><span>Reason (optional)</span><textarea maxLength="500" rows="3" value={editing.reason}
            onChange={(event) => setEditing({ ...editing, reason: event.target.value })} /></label>
          {actionError ? <p className="inline-alert" role="alert">{actionError}</p> : null}
          <div className="school-calendar-actions"><button className="primary-button" type="submit" disabled={busy}>Save changes</button>
            <button className="secondary-button" type="button" disabled={busy} onClick={() => setEditing(null)}>Cancel</button></div>
        </form>
      </section>
    </div> : null}
  </div>;
}
