"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ActionIcon } from "@/components/ActionIcon";
import { ActionToolbar } from "@/components/ActionToolbar";
import { EmptyState } from "@/components/EmptyState";
import { StatusBadge } from "@/components/StatusBadge";
import { DataSurface, ResponsiveTable } from "@/components/Surface";
import {
  buildDuplicateTemplateDraft,
  buildTemplatePreview,
  filterTemplates,
  findTemplateVariables,
  fixedCopyTemplateKeys,
  getEmailTemplateAvailability,
  getTemplateVariableRules,
  templateVariableLabels,
  validateTemplateDraft
} from "@/lib/communication-templates";
import { fetchCommunicationTemplates, saveCommunicationTemplate, setCommunicationTemplateStatus } from "@/lib/data";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import { OFFICIAL_EMAIL_SIGNATURE } from "@/lib/email-signature";
import {
  communicationTemplateCategories,
  DEFAULT_COMMUNICATION_TEMPLATE_CATEGORY,
  getCommunicationTemplateCategory,
  groupCommunicationTemplates
} from "@/lib/communication-template-categories";

const newTemplate = { id: null, is_system: false, name: "", category: DEFAULT_COMMUNICATION_TEMPLATE_CATEGORY, subject_template: "", body_template: `\n\n${OFFICIAL_EMAIL_SIGNATURE}`, status: "active" };
const dialogTitles = { create: "Create template", duplicate: "Duplicate template", edit: "Edit template" };

export function CommunicationTemplateManager({ canEdit, session }) {
  const [templates, setTemplates] = useState([]);
  const [filters, setFilters] = useState({ search: "", status: "all", type: "all", category: "all" });
  const [form, setForm] = useState(null);
  const [previewed, setPreviewed] = useState(null);
  const [statusActionId, setStatusActionId] = useState("");
  const [state, setState] = useState({ error: "", loading: true, notice: "" });
  const shownTemplates = useMemo(() => filterTemplates(templates, filters), [filters, templates]);
  const groupedTemplates = useMemo(() => groupCommunicationTemplates(shownTemplates), [shownTemplates]);
  const categoryCounts = useMemo(() => groupCommunicationTemplates(templates), [templates]);

  useEffect(() => {
    if (!session) return;
    let active = true;
    async function fetchInitialTemplates() {
      const { data, error } = await fetchCommunicationTemplates(getSupabaseBrowserClient());
      if (!active) return;
      setTemplates(data || []);
      setState((current) => ({ ...current, error: error?.message || "", loading: false }));
    }
    fetchInitialTemplates();
    return () => { active = false; };
  }, [session]);

  async function reloadTemplates(notice) {
    const { data, error } = await fetchCommunicationTemplates(getSupabaseBrowserClient());
    setTemplates(data || []);
    setState({ error: error?.message || "", loading: false, notice: error ? "" : notice });
  }

  function updateFilter(field, value) {
    setFilters((current) => ({ ...current, [field]: value }));
  }

  function openForm(mode, template = null) {
    setState((current) => ({ ...current, error: "", notice: "" }));
    setForm({ mode, template });
  }

  async function changeStatus(template, status) {
    setStatusActionId(template.id);
    setState((current) => ({ ...current, error: "", notice: "" }));
    const { error } = await setCommunicationTemplateStatus(getSupabaseBrowserClient(), template.id, status);
    if (error) {
      setStatusActionId("");
      setState((current) => ({ ...current, error: error.message }));
      return;
    }
    await reloadTemplates(status === "active" ? "Template activated." : "Template deactivated.");
    setStatusActionId("");
  }

  return (
    <DataSurface aria-label="Templates" className="communication-center-section redesigned-list-surface">
      <div className="communication-center-heading">
        <div>
          <h2>Templates</h2>
          <p>Reusable emails and templates for dedicated workflows.</p>
        </div>
        {canEdit ? (
          <button className="primary-button button-with-icon" onClick={() => openForm("create")} type="button">
            <ActionIcon name="plus" /> Create template
          </button>
        ) : null}
      </div>
      {state.error ? <p className="inline-alert" role="alert">{state.error}</p> : null}
      {state.notice ? <p className="inline-success">{state.notice}</p> : null}
      <div className="toolbar communication-template-toolbar">
        <label className="search-field">
          <span>Search templates</span>
          <input onChange={(event) => updateFilter("search", event.target.value)} placeholder="Name or subject" type="search" value={filters.search} />
        </label>
        <label className="search-field">
          <span>Type</span>
          <select onChange={(event) => updateFilter("type", event.target.value)} value={filters.type}>
            <option value="all">All types</option>
            <option value="custom">Custom</option>
            <option value="system">System</option>
          </select>
        </label>
        <label className="search-field">
          <span>Category</span>
          <select aria-label="Category" onChange={(event) => updateFilter("category", event.target.value)} value={filters.category}>
            <option value="all">All categories ({templates.length})</option>
            {communicationTemplateCategories.map((category) => <option key={category.key} value={category.key}>
              {category.label} ({categoryCounts.find((group) => group.key === category.key)?.templates.length || 0})
            </option>)}
          </select>
        </label>
        <label className="search-field">
          <span>Status</span>
          <select onChange={(event) => updateFilter("status", event.target.value)} value={filters.status}>
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </label>
      </div>
      {state.loading ? (
        <div className="table-placeholder">Loading templates...</div>
      ) : shownTemplates.length ? (
        <ResponsiveTable>
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Subject</th>
                <th>Type</th>
                <th>Status</th>
                <th>Available in</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {groupedTemplates.flatMap((group) => [
                <tr className="communication-template-category-row" key={`category-${group.key}`}>
                  <th colSpan={6} scope="row">{group.label} <span>({group.templates.length})</span></th>
                </tr>,
                ...group.templates.map((template) => (
                <tr key={template.id}>
                  <td><strong>{template.name}</strong></td>
                  <td><div className="table-cell-stack"><span>{template.subject_template || "No subject"}</span></div></td>
                  <td><StatusBadge value={template.is_system ? "system" : "custom"} /></td>
                  <td><StatusBadge value={template.status} /></td>
                  <td><TemplateAvailability template={template} /></td>
                  <td>
                    <TemplateRowActions
                      busy={Boolean(statusActionId)}
                      canEdit={canEdit}
                      onChangeStatus={changeStatus}
                      onOpenForm={openForm}
                      onPreview={setPreviewed}
                      saving={statusActionId === template.id}
                      template={template}
                    />
                  </td>
                </tr>
                ))
              ])}
            </tbody>
          </table>
        </ResponsiveTable>
      ) : templates.length ? (
        <EmptyState title="No templates match" description="Change the search or filters to see more templates." />
      ) : (
        <EmptyState title="No templates" description="Email templates created here appear in Communication Center, Student Profile, and Class Profile." />
      )}
      {form && canEdit ? (
        <TemplateFormDialog
          mode={form.mode}
          onCancel={() => setForm(null)}
          onSaved={async (notice) => {
            setForm(null);
            await reloadTemplates(notice);
          }}
          template={form.template}
        />
      ) : null}
      {previewed ? <TemplatePreviewDialog onClose={() => setPreviewed(null)} template={previewed} /> : null}
    </DataSurface>
  );
}

function TemplateAvailability({ template }) {
  const { destinations, reason } = getEmailTemplateAvailability(template);
  return <div className="template-availability">
    <span>{destinations.length ? destinations.join(" · ") : "Inactive"}</span>
    {reason && reason !== "Inactive" ? <small>{reason}</small> : null}
  </div>;
}

// One labeled action, then icon buttons, as the redesigned list pages write row actions.
// While a status change saves, management actions on every row wait (as on Questions).
function TemplateRowActions({ busy, canEdit, onChangeStatus, onOpenForm, onPreview, saving, template }) {
  const nextStatus = template.status === "active" ? "inactive" : "active";
  const statusLabel = nextStatus === "active" ? "Activate" : "Deactivate";

  return (
    <ActionToolbar>
      <button aria-label={`Preview ${template.name}`} className="secondary-button button-with-icon" onClick={() => onPreview(template)} type="button">
        <ActionIcon name="eye" /> Preview
      </button>
      {canEdit ? <>
        <button aria-label={`Edit ${template.name}`} className="secondary-button action-icon-button" disabled={busy} onClick={() => onOpenForm("edit", template)} title="Edit" type="button">
          <ActionIcon name="pencil" />
        </button>
        <button aria-label={`Duplicate ${template.name}`} className="secondary-button action-icon-button" disabled={busy} onClick={() => onOpenForm("duplicate", template)} title="Duplicate" type="button">
          <ActionIcon name="copy" />
        </button>
        {/* System templates can be activated (the monthly reminder ships inactive) but never deactivated. */}
        {template.status === "inactive" || !template.is_system ? (
          <button
            aria-label={`${statusLabel} ${template.name}`}
            className="secondary-button action-icon-button"
            disabled={busy}
            onClick={() => onChangeStatus(template, nextStatus)}
            title={saving ? "Saving..." : statusLabel}
            type="button"
          >
            <ActionIcon name={nextStatus === "active" ? "check" : "pause"} />
          </button>
        ) : null}
      </> : null}
    </ActionToolbar>
  );
}

function TemplateFormDialog({ mode, onCancel, onSaved, template }) {
  const [draft, setDraft] = useState(() => {
    if (mode === "duplicate") return buildDuplicateTemplateDraft(template);
    if (mode === "edit") return { ...template };
    return { ...newTemplate };
  });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [variableChoice, setVariableChoice] = useState("");
  const subjectRef = useRef(null);
  const bodyRef = useRef(null);
  const lastFieldRef = useRef("body_template");
  // A copy is always a custom template; an edit keeps the original's rules.
  const ruleSource = mode === "edit" ? template : { is_system: false };
  const { allowed, required } = getTemplateVariableRules(ruleSource);
  const usedVariables = findTemplateVariables(draft.subject_template, draft.body_template);
  const unsupported = usedVariables.filter((key) => !allowed.includes(key));
  const titleId = "communication-template-form-title";

  function changeField(field, value) {
    setDraft((current) => ({ ...current, [field]: value }));
    setError("");
  }

  function insertVariable(key) {
    if (!key) return;
    const field = lastFieldRef.current;
    const element = (field === "subject_template" ? subjectRef : bodyRef).current;
    const value = draft[field] || "";
    const start = element?.selectionStart ?? value.length;
    const end = element?.selectionEnd ?? value.length;
    const token = `{{${key}}}`;
    changeField(field, `${value.slice(0, start)}${token}${value.slice(end)}`);
    requestAnimationFrame(() => {
      element?.focus();
      element?.setSelectionRange(start + token.length, start + token.length);
    });
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (saving) return;
    const contentChanged = mode !== "edit"
      || draft.subject_template !== template.subject_template
      || draft.body_template !== template.body_template;
    const validationError = contentChanged
      ? validateTemplateDraft(draft, ruleSource)
      : draft.name.trim() ? "" : "Template name is required.";
    if (validationError) {
      setError(validationError);
      return;
    }
    setSaving(true);
    setError("");
    const { error: saveError } = await saveCommunicationTemplate(getSupabaseBrowserClient(), mode === "edit" ? {
      id: template.id,
      name: draft.name,
      category: draft.category,
      // Unchanged content is not sent, so the server does not check it again.
      subject_template: contentChanged ? draft.subject_template : null,
      body_template: contentChanged ? draft.body_template : null
    } : {
      id: null,
      name: draft.name,
      category: draft.category,
      subject_template: draft.subject_template,
      body_template: draft.body_template,
      status: draft.status
    });
    if (saveError) {
      setError(saveError.message);
      setSaving(false);
      return;
    }
    await onSaved(mode === "edit" ? "Template saved." : mode === "duplicate" ? "Template copied as inactive." : "Template created.");
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <section aria-labelledby={titleId} aria-modal="true" className="communication-modal" role="dialog">
        <header className="communication-modal-header">
          <div>
            <p className="eyebrow">Communication</p>
            <h2 id={titleId}>{dialogTitles[mode]}</h2>
          </div>
          <button className="ghost-button" disabled={saving} onClick={onCancel} type="button">Cancel</button>
        </header>
        <form className="student-form" onSubmit={handleSubmit}>
          <div className="confirmation-modal-body">
            {error ? <p className="inline-alert" role="alert">{error}</p> : null}
            {mode === "edit" && template.is_system ? (
              <p>System template used by an automation. You can change its name, subject and message, but it cannot be deactivated.</p>
            ) : null}
            {mode === "edit" && fixedCopyTemplateKeys.includes(template.template_key) ? <FixedCopyNote /> : null}
            {mode === "duplicate" ? <p>The copy is saved as an inactive custom template. Activate it when it is ready.</p> : null}
            <label>
              <span>Template name</span>
              <input autoFocus disabled={saving} maxLength={200} onChange={(event) => changeField("name", event.target.value)} required type="text" value={draft.name} />
            </label>
            <label>
              <span>Category</span>
              <select disabled={saving} onChange={(event) => changeField("category", event.target.value)} value={getCommunicationTemplateCategory(draft).key}>
                {communicationTemplateCategories.map((category) => <option key={category.key} value={category.key}>{category.label}</option>)}
              </select>
            </label>
            <label>
              <span>Email subject</span>
              <input
                disabled={saving}
                onChange={(event) => changeField("subject_template", event.target.value)}
                onFocus={() => { lastFieldRef.current = "subject_template"; }}
                ref={subjectRef}
                required
                type="text"
                value={draft.subject_template}
              />
            </label>
            {/* Choose, then Insert: a select that inserted on change would fire on arrow keys. */}
            <div className="form-grid nested-form-grid">
              <label>
                <span>Insert variable</span>
                <select disabled={saving} onChange={(event) => setVariableChoice(event.target.value)} value={variableChoice}>
                  <option value="">Choose a variable</option>
                  {allowed.map((key) => (
                    <option key={key} value={key}>{`${templateVariableLabels[key] || key} — {{${key}}}`}</option>
                  ))}
                </select>
              </label>
              <div className="toolbar-filter-actions">
                <button className="secondary-button" disabled={saving || !variableChoice} onClick={() => insertVariable(variableChoice)} type="button">
                  Insert at cursor
                </button>
              </div>
            </div>
            <label>
              <span>Message body</span>
              <textarea
                disabled={saving}
                onChange={(event) => changeField("body_template", event.target.value)}
                onFocus={() => { lastFieldRef.current = "body_template"; }}
                ref={bodyRef}
                required
                rows={8}
                value={draft.body_template}
              />
            </label>
            <p>
              {usedVariables.length
                ? `Variables used: ${usedVariables.map((key) => `{{${key}}}`).join(", ")}.`
                : "No variables used."}
              {unsupported.length ? ` Not supported here: ${unsupported.map((key) => `{{${key}}}`).join(", ")}.` : ""}
              {required.length ? ` Must keep: ${required.map((key) => `{{${key}}}`).join(", ")}.` : ""}
            </p>
          </div>
          <div className="form-actions communication-form-actions">
            <button className="secondary-button" disabled={saving} onClick={onCancel} type="button">Cancel</button>
            <button className="primary-button" disabled={saving} type="submit">{saving ? "Saving..." : "Save template"}</button>
          </div>
        </form>
      </section>
    </div>
  );
}

function TemplatePreviewDialog({ onClose, template }) {
  const preview = buildTemplatePreview(template);

  return (
    <div className="modal-backdrop" role="presentation">
      <section aria-labelledby="communication-template-preview-title" aria-modal="true" className="communication-modal" onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }} role="dialog">
        <header className="communication-modal-header">
          <h2 id="communication-template-preview-title">Template preview</h2>
          <button autoFocus className="secondary-button" onClick={onClose} type="button">Close</button>
        </header>
        <div aria-label="Email preview" className="communication-preview">
          <p><strong>Template:</strong> {template.name}</p>
          <p><strong>Subject:</strong> {preview.subject}</p>
          <p><strong>Message:</strong></p>
          <pre className="communication-preview-body">{preview.body}</pre>
          <p>Variables show sample values. Each email uses the recipient&apos;s own details when it is sent.</p>
          {fixedCopyTemplateKeys.includes(template.template_key) ? <FixedCopyNote /> : null}
        </div>
      </section>
    </div>
  );
}

function FixedCopyNote() {
  return <p className="inline-alert">AI-EIGO invitations are currently sent with fixed text from the invitation automation, so changes to this template do not change the email.</p>;
}
