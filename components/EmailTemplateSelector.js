"use client";

import { useMemo, useState } from "react";
import {
  getCommunicationTemplateCategory,
  groupCommunicationTemplates
} from "@/lib/communication-template-categories";

// Callers pass their existing eligibility-filtered templates. This component
// only organizes the choices and never changes who can use a template.
export function EmailTemplateSelector({
  disabled = false, freeWriteLabel = "", label = "Template", onChange,
  templates = [], value = ""
}) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const groups = useMemo(() => groupCommunicationTemplates(templates), [templates]);
  const visibleGroups = useMemo(() => {
    const query = search.trim().toLowerCase();
    return groups.filter((group) => category === "all" || category === group.key)
      .map((group) => ({ ...group, templates: group.templates.filter((template) =>
        !query || `${template.name || ""}\n${template.subject_template || ""}`.toLowerCase().includes(query)
      ) })).filter((group) => group.templates.length);
  }, [category, groups, search]);
  const selected = templates.find((template) => template.template_key === value);
  const selectedVisible = visibleGroups.some((group) => group.templates.some((template) => template.template_key === value));

  return <div className="email-template-selector">
    <div className="email-template-selector-filters">
      <label>
        <span>Search templates</span>
        <input aria-label="Search templates" disabled={disabled} onChange={(event) => setSearch(event.target.value)}
          placeholder="Name or subject" type="search" value={search} />
      </label>
      <label>
        <span>Template category</span>
        <select aria-label="Template category" disabled={disabled} onChange={(event) => setCategory(event.target.value)} value={category}>
          <option value="all">All categories</option>
          {groups.map((group) => <option key={group.key} value={group.key}>
            {group.label} ({group.templates.length})
          </option>)}
        </select>
      </label>
    </div>
    <label>
      <span>{label}</span>
      <select aria-label={label} disabled={disabled} onChange={(event) => onChange(event.target.value)} value={value}>
        {freeWriteLabel ? <option value="">{freeWriteLabel}</option> : null}
        {selected && !selectedVisible ? <option value={value}>Selected: {selected.name}</option> : null}
        {visibleGroups.map((group) => <optgroup key={group.key} label={group.label}>
          {group.templates.map((template) => <option key={template.id} value={template.template_key}>
            {template.name}
          </option>)}
        </optgroup>)}
      </select>
    </label>
    {selected ? <small className="email-template-selector-selected">
      Selected: {selected.name} · {getCommunicationTemplateCategory(selected).label}
    </small> : null}
    {!visibleGroups.length ? <small className="email-template-selector-empty">No templates match this search.</small> : null}
  </div>;
}
