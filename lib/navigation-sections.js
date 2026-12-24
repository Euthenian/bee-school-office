export const navigationSections = [
  { label: "Overview", hrefs: ["/dashboard/", "/todo/"] },
  { label: "Students & Learning", hrefs: ["/students/", "/trial-lessons/", "/classes/"] },
  { label: "People", hrefs: ["/staff/", "/teachers/", "/users/"] },
  { label: "Communication", hrefs: ["/communications/", "/automations/"] },
  { label: "Finance", hrefs: ["/finance/", "/payroll/", "/billing/", "/expenses/", "/expenses/financial-docs/"] },
  { label: "Administration", hrefs: ["/questions/", "/schools/", "/school-calendar/", "/settings/"] }
];

export function groupVisibleNavigation(items = []) {
  const visibleByHref = new Map(items.map((item) => [item.href, item]));
  const grouped = navigationSections.map((section) => ({
    label: section.label,
    items: section.hrefs.map((href) => visibleByHref.get(href)).filter(Boolean)
  })).filter((section) => section.items.length);

  // A future route should stay reachable even before it receives a named section.
  const knownHrefs = new Set(navigationSections.flatMap((section) => section.hrefs));
  const otherItems = items.filter((item) => !knownHrefs.has(item.href));
  return otherItems.length ? [...grouped, { label: "Other", items: otherItems }] : grouped;
}
