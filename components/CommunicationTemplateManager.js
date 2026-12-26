"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { buildAutomationAssociations, filterByTemplateUsage, templateUsage } from "@/lib/automation-template-management";
import { ActionIcon } from "@/components/ActionIcon";
import { ActionToolbar } from "@/components/ActionToolbar";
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
import {
  fetchCommunicationTemplateOrders,
  fetchCommunicationTemplates,
  fetchSchools,
  reorderCommunicationTemplates,
  saveCommunicationTemplate,
  setCommunicationTemplateStatus
} from "@/lib/data";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import { OFFICIAL_EMAIL_SIGNATURE } from "@/lib/email-signature";
import {
  communicationTemplateCategories,
  DEFAULT_COMMUNICATION_TEMPLATE_CATEGORY,
  getCommunicationTemplateCategory,
  getCommunicationTemplateSubcategories,
  groupCommunicationTemplates,
  groupManagerTemplates
} from "@/lib/communication-template-categories";

const newTemplate = { id: null, is_system: false, name: "", category: DEFAULT_COMMUNICATION_TEMPLATE_CATEGORY, subcategory: null, subject_template: "", body_template: `\n\n${OFFICIAL_EMAIL_SIGNATURE}`, status: "active" };
const dialogTitles = { create: "Create template", duplicate: "Duplicate template", edit: "Edit template" };
const defaultFilters = { search: "", status: "all", type: "all", category: "all", usage: "all" };
const categoryIcons = {
  school_closures_holidays: "calendar",
  payments_billing: "money",
  trial_lessons_follow_up: "calendar-clock",
  student_enrollment_departure: "users",
  online_learning_ai_eigo: "book",
  general_communication: "mail"
};

export function CommunicationTemplateManager({ canEdit, profile, session, templateKey = "" }) {
  const [templates, setTemplates] = useState([]);
  const [filters, setFilters] = useState(defaultFilters);
  const [form, setForm] = useState(null);
  const [previewed, setPreviewed] = useState(null);
  const [statusActionId, setStatusActionId] = useState("");
  const [collapsedCategories, setCollapsedCategories] = useState([]);
  const [expandedInactive, setExpandedInactive] = useState([]);
  const [schools, setSchools] = useState([]);
  const [associationsByKey, setAssociationsByKey] = useState({});
  const [selectedSchoolId, setSelectedSchoolId] = useState("");
  const [schoolOrders, setSchoolOrders] = useState([]);
  const [reorderBusy, setReorderBusy] = useState(false);
  const [draggedTemplate, setDraggedTemplate] = useState(null);
  const [state, setState] = useState({ error: "", loading: true, notice: "" });
  const memberOrganizationIds = useMemo(() => (profile?.organization_memberships || [])
    .filter((membership) => ["super_admin", "franchise_owner"].includes(membership.role))
    .map((membership) => membership.organization_id), [profile]);
  const shownTemplates = useMemo(() => filterByTemplateUsage(
    filterTemplates(templates, filters), filters.usage, associationsByKey
  ), [associationsByKey, filters, templates]);
  const groupedTemplates = useMemo(() => groupManagerTemplates(shownTemplates, schoolOrders), [shownTemplates, schoolOrders]);
  const categoryCounts = useMemo(() => groupCommunicationTemplates(templates), [templates]);
  const canReorder = canEdit && Boolean(selectedSchoolId) && !reorderBusy
    && !filters.search.trim() && filters.type === "all" && filters.status === "all" && filters.usage === "all";

  useEffect(() => {
    if (!session) return;
    let active = true;
    async function fetchInitialTemplates() {
      const supabase = getSupabaseBrowserClient();
      const [{ data, error }, schoolResult] = await Promise.all([
        fetchCommunicationTemplates(supabase), fetchSchools(supabase)
      ]);
      if (!active) return;
      setTemplates(data || []);
      if (templateKey) {
        const linked = (data || []).find((template) => template.template_key === templateKey);
        if (linked && canEdit) setForm({ mode: "edit", template: linked });
        else if (linked) setPreviewed(linked);
      }
      setSchools(schoolResult.data || []);
      setSelectedSchoolId((current) => current || schoolResult.data?.[0]?.id || "");
      const visibleSchools = schoolResult.data || [];
      const organizationIds = [...new Set([...memberOrganizationIds, ...visibleSchools.map((school) => school.organization_id)])];
      const [monthlyResult, closureResult] = await Promise.all([
        organizationIds.length ? supabase.from("monthly_calendar_reminder_settings")
          .select("organization_id,template_key,enabled").in("organization_id", organizationIds)
          : { data: [], error: null },
        visibleSchools.length ? supabase.from("school_closure_reminder_settings")
          .select("school_id,organization_id,template_key,enabled").in("school_id", visibleSchools.map((school) => school.id))
          : { data: [], error: null }
      ]);
      if (!active) return;
      setAssociationsByKey(buildAutomationAssociations(monthlyResult.data || [], closureResult.data || [], visibleSchools, organizationIds));
      setState((current) => ({ ...current,
        error: error?.message || schoolResult.error?.message || monthlyResult.error?.message || closureResult.error?.message || "", loading: false
      }));
    }
    fetchInitialTemplates();
    return () => { active = false; };
  }, [canEdit, memberOrganizationIds, session, templateKey]);

  useEffect(() => {
    if (!session || !selectedSchoolId) return;
    let active = true;
    fetchCommunicationTemplateOrders(getSupabaseBrowserClient(), selectedSchoolId).then(({ data, error }) => {
      if (!active) return;
      setSchoolOrders(data || []);
      if (error) setState((current) => ({ ...current, error: error.message }));
    });
    return () => { active = false; };
  }, [selectedSchoolId, session]);

  async function reloadTemplates(notice) {
    const { data, error } = await fetchCommunicationTemplates(getSupabaseBrowserClient());
    setTemplates(data || []);
    setState({ error: error?.message || "", loading: false, notice: error ? "" : notice });
  }

  function updateFilter(field, value) {
    setFilters((current) => ({ ...current, [field]: value }));
  }

  function toggleCategory(categoryKey) {
    setCollapsedCategories((current) => current.includes(categoryKey)
      ? current.filter((key) => key !== categoryKey)
      : [...current, categoryKey]);
  }

  function toggleInactive(categoryKey) {
    setExpandedInactive((current) => current.includes(categoryKey)
      ? current.filter((key) => key !== categoryKey)
      : [...current, categoryKey]);
  }

  async function moveTemplate(orderedIds, fromId, toId) {
    const fromIndex = orderedIds.indexOf(fromId);
    const toIndex = orderedIds.indexOf(toId);
    if (!canReorder || fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return;
    const nextIds = [...orderedIds];
    nextIds.splice(fromIndex, 1);
    nextIds.splice(toIndex, 0, fromId);
    setReorderBusy(true);
    setState((current) => ({ ...current, error: "", notice: "" }));
    const supabase = getSupabaseBrowserClient();
    const { error } = await reorderCommunicationTemplates(supabase, selectedSchoolId, nextIds);
    if (error) {
      setState((current) => ({ ...current, error: error.message }));
    } else {
      const orderResult = await fetchCommunicationTemplateOrders(supabase, selectedSchoolId);
      if (orderResult.error) {
        setState((current) => ({ ...current, error: orderResult.error.message }));
      } else {
        setSchoolOrders(orderResult.data || []);
        setState((current) => ({ ...current, notice: "Template order saved." }));
      }
    }
    setReorderBusy(false);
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

  function renderTemplateRows(rows, categoryKey, subgroupKey, sortable) {
    const orderedIds = rows.map((template) => template.id);
    const reorderable = sortable && canReorder && rows.length > 1;
    return rows.map((template, index) => (
          <tr className={draggedTemplate?.id === template.id ? "is-dragging" : ""} data-template-id={template.id}
            key={template.id}
            onDragOver={(event) => {
              if (draggedTemplate && draggedTemplate.category === categoryKey
                && draggedTemplate.subcategory === subgroupKey && draggedTemplate.id !== template.id) {
                event.preventDefault();
              }
            }}
            onDrop={(event) => {
              event.preventDefault();
              if (draggedTemplate?.category === categoryKey
                && draggedTemplate.subcategory === subgroupKey) {
                moveTemplate(orderedIds, draggedTemplate.id, template.id);
              }
              setDraggedTemplate(null);
            }}
          >
            <td><div className="template-name-cell">
              {reorderable ? <button aria-keyshortcuts="ArrowUp ArrowDown" aria-label={`Reorder ${template.name}; use arrow keys or drag`}
                className="template-drag-handle" draggable
                onDragEnd={() => setDraggedTemplate(null)}
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", template.id);
                  setDraggedTemplate({ id: template.id, category: categoryKey, subcategory: subgroupKey });
                }}
                onKeyDown={(event) => {
                  if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                  event.preventDefault();
                  const neighbor = rows[index + (event.key === "ArrowUp" ? -1 : 1)];
                  if (neighbor) moveTemplate(orderedIds, template.id, neighbor.id);
                }}
                title="Drag or use arrow keys to reorder" type="button">
                <ActionIcon name="grip" />
              </button> : <span aria-hidden="true" className="template-drag-spacer" />}
              <span className="template-name-details"><strong>{template.name}</strong>
                <StatusBadge value={template.is_system ? "system" : "custom"} />
              </span>
            </div></td>
            <td className="template-subject-cell">{template.subject_template || "No subject"}</td>
            <td><StatusBadge value={template.status} /></td>
            <td>{templateUsage(template, associationsByKey[template.template_key] || []).label}</td>
            <td>{(associationsByKey[template.template_key] || []).length ?
              (associationsByKey[template.template_key] || []).map((association) =>
                <Link className="template-automation-link" href={association.href}
                  key={association.href}>
                  {association.label} · {association.scope}{association.enabled ? "" : " (Disabled)"}
                </Link>) : "—"}</td>
            <td><TemplateAvailability template={template} /></td>
            <td><TemplateRowActions busy={Boolean(statusActionId) || reorderBusy}
              canEdit={canEdit} onChangeStatus={changeStatus} onOpenForm={openForm}
              onPreview={setPreviewed} saving={statusActionId === template.id} template={template} /></td>
          </tr>
    ));
  }

  return (
    <DataSurface aria-label="Templates" className="communication-center-section redesigned-list-surface email-template-manager">
      <header className="email-template-manager-header">
        <div className="email-template-manager-title">
          <span className="email-template-manager-icon"><ActionIcon name="mail" /></span>
          <div>
            <h2>Email Templates</h2>
            <p>Manage your reusable email templates.</p>
          </div>
        </div>
        {canEdit ? (
          <button className="primary-button button-with-icon email-template-create" onClick={() => openForm("create")} type="button">
            <ActionIcon name="plus" /> Create template
          </button>
        ) : null}
      </header>
      {state.error ? <p className="inline-alert" role="alert">{state.error}</p> : null}
      {state.notice ? <p className="inline-success">{state.notice}</p> : null}
      <div className="email-template-filter-panel">
        <label className="email-template-search">
          <ActionIcon name="search" />
          <input aria-label="Search templates" onChange={(event) => updateFilter("search", event.target.value)} placeholder="Search by template name or subject..." type="search" value={filters.search} />
        </label>
        <div className="email-template-filter-row">
          <span className="email-template-filter-label"><ActionIcon name="sliders" /> Filters</span>
          <div className="email-template-filter-controls">
            <label className="email-template-filter-select email-template-filter-category">
              <ActionIcon name="grid" />
              <select aria-label="Category" onChange={(event) => updateFilter("category", event.target.value)} value={filters.category}>
                <option value="all">All categories</option>
                {communicationTemplateCategories.map((category) => <option key={category.key} value={category.key}>
                  {category.label} ({categoryCounts.find((group) => group.key === category.key)?.templates.length || 0})
                </option>)}
              </select>
            </label>
            <label className="email-template-filter-select">
              <ActionIcon name="tag" />
              <select aria-label="Type" onChange={(event) => updateFilter("type", event.target.value)} value={filters.type}>
                <option value="all">All types</option>
                <option value="custom">Custom</option>
                <option value="system">System</option>
              </select>
            </label>
            <label className="email-template-filter-select">
              <ActionIcon name="check-circle" />
              <select aria-label="Status" onChange={(event) => updateFilter("status", event.target.value)} value={filters.status}>
                <option value="all">All statuses</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </label>
            <label className="email-template-filter-select">
              <ActionIcon name="mail" />
              <select aria-label="Usage" onChange={(event) => updateFilter("usage", event.target.value)} value={filters.usage}>
                <option value="all">All</option>
                <option value="manual">Manual</option>
                <option value="automated">Automated</option>
              </select>
            </label>
          </div>
          <button className="email-template-reset" onClick={() => setFilters(defaultFilters)} type="button">
            <ActionIcon name="rotate" /> Reset filters
          </button>
        </div>
      </div>
      <div className="email-template-results">
        <div className="email-template-results-heading">
          <div>
            <h3><ActionIcon name="layers" /> Templates</h3>
            <p>Reusable emails and templates for dedicated workflows.</p>
          </div>
          <div className="email-template-results-meta">
            {schools.length > 1 ? <label className="template-order-school">
              <span>Order for school</span>
              <select aria-label="Order for school" onChange={(event) => {
                setSchoolOrders([]);
                setSelectedSchoolId(event.target.value);
              }} value={selectedSchoolId}>
                {schools.map((school) => <option key={school.id} value={school.id}>{school.name}</option>)}
              </select>
            </label> : null}
            <span aria-live="polite">{state.loading ? "Loading..." : `${shownTemplates.length} ${shownTemplates.length === 1 ? "result" : "results"}`}</span>
          </div>
        </div>
        {state.loading ? (
          <div className="table-placeholder">Loading templates...</div>
        ) : shownTemplates.length ? (
          <div className="email-template-category-list">
            {groupedTemplates.map((group) => {
              const revealInactive = Boolean(filters.search.trim()) || filters.status === "inactive";
              const expanded = revealInactive || !collapsedCategories.includes(group.key);
              const inactiveOpen = revealInactive || expandedInactive.includes(group.key);
              const tableId = `email-template-category-${group.key}`;
              return (
                <section aria-label={group.label} className="email-template-category" key={group.key}>
                  <button aria-controls={tableId} aria-expanded={expanded} className="email-template-category-heading" disabled={revealInactive} onClick={() => toggleCategory(group.key)} type="button">
                    <span className="email-template-category-title">
                      <span className="email-template-category-icon"><ActionIcon name={categoryIcons[group.key]} /></span>
                      <strong>{group.label} <span>({group.templates.length})</span></strong>
                    </span>
                    <ActionIcon className="email-template-category-chevron" name="chevron-down" />
                  </button>
                  <div hidden={!expanded} id={tableId}>
                    {group.subgroups.length ? <ResponsiveTable>
                      <table className="email-template-list-table">
                        <thead><tr>
                          <th>Template name</th><th>Subject</th><th>Status</th><th>Usage</th><th>Linked Automation</th><th>Available in</th><th>Actions</th>
                        </tr></thead>
                        <tbody>{group.subgroups.flatMap((subgroup) => [
                          <tr className="template-subgroup-heading" key={`subgroup-${subgroup.key}`}>
                            <th colSpan={7} scope="rowgroup">{subgroup.label} <span>({subgroup.templates.length})</span></th>
                          </tr>,
                          ...renderTemplateRows(subgroup.templates, group.key, subgroup.key, true)
                        ])}</tbody>
                      </table>
                    </ResponsiveTable> : null}
                    {group.inactiveTemplates.length ? <div className="template-inactive-section">
                      <button aria-controls={`${tableId}-inactive`} aria-expanded={inactiveOpen} disabled={revealInactive}
                        className="template-inactive-heading" onClick={() => toggleInactive(group.key)} type="button">
                        <span>Inactive templates ({group.inactiveTemplates.length})</span>
                        <ActionIcon name="chevron-down" />
                      </button>
                      <div hidden={!inactiveOpen} id={`${tableId}-inactive`}>
                        <ResponsiveTable><table className="email-template-list-table">
                          <thead><tr>
                            <th>Template name</th><th>Subject</th><th>Status</th><th>Usage</th><th>Linked Automation</th><th>Available in</th><th>Actions</th>
                          </tr></thead>
                          <tbody>{renderTemplateRows(group.inactiveTemplates, group.key, "inactive", false)}</tbody>
                        </table></ResponsiveTable>
                      </div>
                    </div> : null}
                  </div>
                </section>
              );
            })}
          </div>
        ) : (
          <div className="email-template-empty" role="status">
            <span className="email-template-empty-art" aria-hidden="true"><ActionIcon name="mail" /></span>
            <h4>No templates found</h4>
            <p>Try changing your search or filters.</p>
          </div>
        )}
      </div>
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
  const [open, setOpen] = useState(false);
  const triggerRef = useRef(null);
  return <div className={`template-availability-popover ${open ? "is-open" : ""}`}
    onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
    onKeyDown={(event) => {
      if (event.key === "Escape") { setOpen(false); triggerRef.current?.focus(); }
    }}>
    <button aria-controls={`template-availability-${template.id}`} aria-expanded={open}
      aria-label={`Availability for ${template.name}`} className="template-availability-trigger"
      onClick={() => setOpen((current) => !current)} ref={triggerRef} type="button">
      {destinations.length ? `${destinations.length} ${destinations.length === 1 ? "location" : "locations"}` : "Not available"}
      <ActionIcon name="chevron-down" />
    </button>
    <div className="template-availability-panel" id={`template-availability-${template.id}`} role="tooltip">
      {destinations.length ? <ul>{destinations.map((location) => <li key={location}>{location}</li>)}</ul> : <p>Not available in manual email composers.</p>}
      {reason ? <p>{reason}</p> : null}
    </div>
  </div>;
}

// While a status change saves, management actions on every row wait (as on Questions).
function TemplateRowActions({ busy, canEdit, onChangeStatus, onOpenForm, onPreview, saving, template }) {
  const nextStatus = template.status === "active" ? "inactive" : "active";
  const statusLabel = nextStatus === "active" ? "Activate" : "Deactivate";
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);
  const triggerRef = useRef(null);

  useEffect(() => {
    if (!menuOpen) return;
    function closeOutside(event) {
      if (!menuRef.current?.contains(event.target)) setMenuOpen(false);
    }
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [menuOpen]);

  function handleMenuKeyDown(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      setMenuOpen(false);
      triggerRef.current?.focus();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const items = [...menuRef.current.querySelectorAll('[role="menuitem"]')];
      const index = items.indexOf(document.activeElement);
      const nextIndex = index < 0 ? (event.key === "ArrowDown" ? 0 : items.length - 1)
        : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items[nextIndex]?.focus();
    }
  }

  return (
    <ActionToolbar className="template-row-actions">
      <button aria-label={`Preview ${template.name}`} className="secondary-button button-with-icon template-row-action" onClick={() => onPreview(template)} type="button">
        <ActionIcon name="eye" /> Preview
      </button>
      {canEdit ? <>
        <button aria-label={`Edit ${template.name}`} className="secondary-button button-with-icon template-row-action" disabled={busy} onClick={() => onOpenForm("edit", template)} type="button">
          <ActionIcon name="pencil" /> Edit
        </button>
        <div className="template-actions-overflow" onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setMenuOpen(false);
        }} onKeyDown={handleMenuKeyDown} ref={menuRef}>
          <button aria-controls={`template-actions-${template.id}`} aria-expanded={menuOpen}
            aria-haspopup="menu" aria-label={`More actions for ${template.name}`}
            className="secondary-button template-more-button" disabled={busy}
            onClick={() => setMenuOpen((current) => !current)} ref={triggerRef} type="button">
            <ActionIcon name="more" />
          </button>
          {menuOpen ? <div className="template-actions-popup" id={`template-actions-${template.id}`} role="menu">
            <button onClick={() => { setMenuOpen(false); onOpenForm("duplicate", template); }} role="menuitem" type="button">
              <ActionIcon name="copy" /> Duplicate
            </button>
            {/* System templates can be activated, but never deactivated. */}
            {template.status === "inactive" || !template.is_system ? <button
              className={nextStatus === "active" ? "is-activate" : ""}
              onClick={() => { setMenuOpen(false); onChangeStatus(template, nextStatus); }}
              role="menuitem" title={saving ? "Saving..." : statusLabel} type="button">
              <ActionIcon name={nextStatus === "active" ? "play" : "pause"} /> {statusLabel}
            </button> : null}
          </div> : null}
        </div>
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
  const ruleSource = mode === "edit" ? { ...template, category: draft.category } : { is_system: false, category: draft.category };
  const { allowed, required } = getTemplateVariableRules(ruleSource);
  const usedVariables = findTemplateVariables(draft.subject_template, draft.body_template);
  const unsupported = usedVariables.filter((key) => !allowed.includes(key));
  const titleId = "communication-template-form-title";

  function changeField(field, value) {
    setDraft((current) => field === "category"
      ? { ...current, category: value, subcategory: null }
      : { ...current, [field]: value });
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
      subcategory: draft.subcategory,
      // Unchanged content is not sent, so the server does not check it again.
      subject_template: contentChanged ? draft.subject_template : null,
      body_template: contentChanged ? draft.body_template : null
    } : {
      id: null,
      name: draft.name,
      category: draft.category,
      subcategory: draft.subcategory,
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
              <span>Subcategory</span>
              <select disabled={saving} onChange={(event) => changeField("subcategory", event.target.value || null)} value={draft.subcategory || ""}>
                <option value="">No subcategory</option>
                {getCommunicationTemplateSubcategories(getCommunicationTemplateCategory(draft).key).map((subcategory) =>
                  <option key={subcategory.key} value={subcategory.key}>{subcategory.label}</option>
                )}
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
