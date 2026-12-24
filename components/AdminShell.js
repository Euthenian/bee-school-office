"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LoadingScreen } from "@/components/LoadingScreen";
import { ActionIcon } from "@/components/ActionIcon";
import { SetupNotice } from "@/components/SetupNotice";
import { SidebarDecoration } from "@/components/SidebarDecoration";
import { useAuth } from "@/components/AuthProvider";
import {
  fetchFinancialDocumentBadgeCount,
  fetchOfficeTodoBadgeCount,
  fetchPendingTrialBookingImportCount,
  fetchStudentQuestionBadgeCount,
  fetchUnverifiedRicoCancellations
} from "@/lib/data";
import { financialDocumentsUpdatedEvent } from "@/lib/financial-documents";
import { formatCountBadgeValue, ricoCancellationFilterRequestedEvent, ricoCancellationUpdatedEvent } from "@/lib/navigation-badges";
import { groupVisibleNavigation } from "@/lib/navigation-sections";
import {
  canManageFinancialDocuments,
  canManageFinance,
  canManageOfficeTodos,
  canManageStudentQuestions,
  canManageTrialLessons,
  getHighestRole,
  getVisibleNavigation,
  roleLabels
} from "@/lib/roles";
import { officeTodosUpdatedEvent } from "@/lib/office-todos";
import { studentQuestionsUpdatedEvent } from "@/lib/student-questions";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import { studentSearchChangedEvent, studentSearchRequestedEvent } from "@/lib/students";

const navigationIcons = {
  "/dashboard/": "grid",
  "/students/": "users",
  "/questions/": "help",
  "/trial-lessons/": "calendar",
  "/schools/": "school",
  "/school-calendar/": "calendar",
  "/staff/": "users",
  "/teachers/": "users",
  "/classes/": "book",
  "/communications/": "mail",
  "/automations/": "calendar-clock",
  "/finance/": "money",
  "/payroll/": "money",
  "/billing/": "document",
  "/expenses/": "money",
  "/expenses/financial-docs/": "document",
  "/todo/": "check-list",
  "/users/": "users",
  "/settings/": "settings"
};

export function AdminShell({ children }) {
  const pathname = usePathname();
  const router = useRouter();
  const { configured, loading, profile, profileError, session, signOut } = useAuth();
  const navigation = getVisibleNavigation(profile);
  const navigationGroups = groupVisibleNavigation(navigation);
  const highestRole = getHighestRole(profile);
  const mayManageFinancialDocuments = canManageFinancialDocuments(profile);
  const mayManageFinance = canManageFinance(profile);
  const mayManageOfficeTodos = canManageOfficeTodos(profile);
  const mayManageStudentQuestions = canManageStudentQuestions(profile);
  const mayManageTrialLessons = canManageTrialLessons(profile);
  const isTrialLessonsListPage = pathname === "/trial-lessons" || pathname === "/trial-lessons/";
  const isStudentsListPage = pathname === "/students" || pathname === "/students/";
  const [pendingTrialBookingCount, setPendingTrialBookingCount] = useState(0);
  const [financialDocumentCount, setFinancialDocumentCount] = useState(0);
  const [officeTodoCount, setOfficeTodoCount] = useState(0);
  const [studentQuestionCount, setStudentQuestionCount] = useState(0);
  const [ricoCancellationCount, setRicoCancellationCount] = useState(0);
  const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false);
  const [headerSearch, setHeaderSearch] = useState("");

  useEffect(() => {
    if (!loading && configured && !session) {
      router.replace("/login/");
    }
  }, [configured, loading, router, session]);

  useEffect(() => {
    let active = true;

    async function loadNavigationBadgeCounts() {
      if (!session) {
        setPendingTrialBookingCount(0);
        setFinancialDocumentCount(0);
        setOfficeTodoCount(0);
        setStudentQuestionCount(0);
        setRicoCancellationCount(0);
        return;
      }

      const supabase = getSupabaseBrowserClient();
      if (!supabase) {
        setPendingTrialBookingCount(0);
        setFinancialDocumentCount(0);
        setOfficeTodoCount(0);
        setStudentQuestionCount(0);
        setRicoCancellationCount(0);
        return;
      }

      const [pendingTrialBookings, dueQuestions, pendingFinancialDocuments, openTodos, ricoCancellations] = await Promise.all([
        mayManageTrialLessons
          ? fetchPendingTrialBookingImportCount(supabase, { reviewStatus: "needs_action" })
          : { count: 0, error: null },
        mayManageStudentQuestions ? fetchStudentQuestionBadgeCount(supabase) : { count: 0, error: null },
        mayManageFinancialDocuments ? fetchFinancialDocumentBadgeCount(supabase) : { count: 0, error: null },
        mayManageOfficeTodos ? fetchOfficeTodoBadgeCount(supabase) : { count: 0, error: null },
        mayManageFinance ? fetchUnverifiedRicoCancellations(supabase) : { count: 0, error: null }
      ]);

      if (!active) return;

      if (!pendingTrialBookings.error) {
        setPendingTrialBookingCount(pendingTrialBookings.count || 0);
      }

      if (!dueQuestions.error) {
        setStudentQuestionCount(dueQuestions.count || 0);
      }

      if (!pendingFinancialDocuments.error) {
        setFinancialDocumentCount(pendingFinancialDocuments.count || 0);
      }

      if (!openTodos.error) {
        setOfficeTodoCount(openTodos.count || 0);
      }
      if (!ricoCancellations.error) {
        setRicoCancellationCount(ricoCancellations.count || 0);
      }
    }

    loadNavigationBadgeCounts();
    window.addEventListener(studentQuestionsUpdatedEvent, loadNavigationBadgeCounts);
    window.addEventListener(financialDocumentsUpdatedEvent, loadNavigationBadgeCounts);
    window.addEventListener(officeTodosUpdatedEvent, loadNavigationBadgeCounts);
    window.addEventListener(ricoCancellationUpdatedEvent, loadNavigationBadgeCounts);

    return () => {
      active = false;
      window.removeEventListener(studentQuestionsUpdatedEvent, loadNavigationBadgeCounts);
      window.removeEventListener(financialDocumentsUpdatedEvent, loadNavigationBadgeCounts);
      window.removeEventListener(officeTodosUpdatedEvent, loadNavigationBadgeCounts);
      window.removeEventListener(ricoCancellationUpdatedEvent, loadNavigationBadgeCounts);
    };
  }, [mayManageFinance, mayManageFinancialDocuments, mayManageOfficeTodos, mayManageStudentQuestions, mayManageTrialLessons, pathname, session]);

  useEffect(() => {
    const closeNavigation = window.setTimeout(() => setMobileNavigationOpen(false), 0);
    return () => window.clearTimeout(closeNavigation);
  }, [pathname]);

  useEffect(() => {
    if (!mobileNavigationOpen) return;

    const previousOverflow = document.body.style.overflow;

    function handleKeyDown(event) {
      if (event.key === "Escape") {
        setMobileNavigationOpen(false);
      }
    }

    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [mobileNavigationOpen]);

  useEffect(() => {
    function handleStudentSearchChanged(event) {
      setHeaderSearch(event.detail || "");
    }
    window.addEventListener(studentSearchChangedEvent, handleStudentSearchChanged);
    return () => window.removeEventListener(studentSearchChangedEvent, handleStudentSearchChanged);
  }, []);

  function handleHeaderSearch(value) {
    setHeaderSearch(value);
    window.dispatchEvent(new CustomEvent(studentSearchRequestedEvent, { detail: value }));
  }

  async function handleSignOut() {
    await signOut();
    router.replace("/login/");
  }

  function renderNavigationLink(item, onNavigate) {
    let badgeValue = "";
    if (item.href === "/trial-lessons/") {
      badgeValue = formatCountBadgeValue(pendingTrialBookingCount);
    }
    if (item.href === "/questions/") {
      badgeValue = formatCountBadgeValue(studentQuestionCount);
    }
    if (item.href === "/expenses/financial-docs/") {
      badgeValue = formatCountBadgeValue(financialDocumentCount);
    }
    if (item.href === "/todo/") {
      badgeValue = formatCountBadgeValue(officeTodoCount);
    }
    if (item.href === "/finance/") {
      badgeValue = formatCountBadgeValue(ricoCancellationCount);
    }

    const isActive = isNavigationItemActive(pathname, item.href);

    return (
      <Link
        aria-current={isActive ? "page" : undefined}
        className={`nav-link ${isActive ? "active" : ""}`}
        href={item.href === "/finance/" && badgeValue ? "/finance/?filter=rico-cancellation#monthly-billing" : item.href}
        key={item.href}
        onClick={() => {
          if (item.href === "/finance/" && badgeValue) {
            window.dispatchEvent(new Event(ricoCancellationFilterRequestedEvent));
          }
          onNavigate?.();
        }}
      >
        <span className="nav-link-label">
          <ActionIcon className="nav-link-icon" name={navigationIcons[item.href]} />
          <span className="nav-link-text">{item.label}</span>
        </span>
        {badgeValue ? <span className={`nav-count-badge ${item.href === "/questions/" ? "danger" : "warning"}`}>{badgeValue}</span> : null}
      </Link>
    );
  }

  if (loading) {
    return <LoadingScreen label="Checking access" />;
  }

  if (!configured) {
    return (
      <main className="auth-page">
        <section className="auth-panel">
          <SetupNotice />
        </section>
      </main>
    );
  }

  if (!session) {
    return <LoadingScreen label="Opening sign in" />;
  }

  return (
    <div className={`app-shell ${mobileNavigationOpen ? "mobile-nav-open" : ""}`}>
      <header className="mobile-shell-header">
        <Link className="brand-stack" href="/dashboard/">
          <Image className="brand-logo" src="/images/bee-classic-logo.png" alt="" width={52} height={41} />
          <div>
            <p className="eyebrow">Bee School</p>
            <h1>Office</h1>
          </div>
        </Link>
        <button
          aria-controls="mobile-navigation-drawer"
          aria-expanded={mobileNavigationOpen}
          aria-label={mobileNavigationOpen ? "Close navigation" : "Open navigation"}
          className="mobile-menu-button"
          onClick={() => setMobileNavigationOpen((current) => !current)}
          type="button"
        >
          <span aria-hidden="true" />
          <span aria-hidden="true" />
          <span aria-hidden="true" />
        </button>
      </header>

      {mobileNavigationOpen ? (
        <button
          aria-label="Close navigation"
          className="mobile-nav-overlay"
          onClick={() => setMobileNavigationOpen(false)}
          type="button"
        />
      ) : null}

      <aside className="sidebar" id="mobile-navigation-drawer">
        <Link className="brand-stack" href="/dashboard/">
          <Image className="brand-logo" src="/images/bee-classic-logo.png" alt="" width={52} height={41} />
          <div>
            <p className="eyebrow">Bee School</p>
            <h1>Office</h1>
          </div>
        </Link>

        <nav className="nav-list" aria-label="Main navigation">
          {navigationGroups.map((group) => (
            <section aria-label={group.label} className="nav-section" key={group.label}>
              <h2 className="nav-section-heading">{group.label}</h2>
              <div className="nav-section-links">
                {group.items.map((item) => renderNavigationLink(item, () => setMobileNavigationOpen(false)))}
              </div>
            </section>
          ))}
        </nav>

        <div className="mobile-drawer-footer">
          <strong>{profile?.full_name || "Signed in"}</strong>
          <span>{session.user.email}</span>
          <span>{highestRole ? roleLabels[highestRole] : "No role assigned"}</span>
          <button className="ghost-button" onClick={handleSignOut} type="button">
            Log out
          </button>
        </div>
        <SidebarDecoration />
      </aside>

      <main className="app-main">
        <header className="topbar">
          {isStudentsListPage ? (
            <label className="topbar-search">
              <ActionIcon name="search" />
              <span className="sr-only">Search students</span>
              <input onChange={(event) => handleHeaderSearch(event.target.value)} placeholder="Search students..." type="search" value={headerSearch} />
            </label>
          ) : <span className="topbar-spacer" />}
          {profileError ? <span className="inline-alert">{profileError}</span> : null}
          <div className="user-avatar" aria-hidden="true">{(profile?.full_name || session.user.email || "U").trim()[0].toUpperCase()}</div>
          <div className="user-chip">
            <strong>{profile?.full_name || session.user.email}</strong>
            <span>{highestRole ? roleLabels[highestRole] : "Awaiting role"}</span>
          </div>
          <button className="ghost-button topbar-logout" onClick={handleSignOut} type="button">Log out</button>
        </header>
        <div className={isTrialLessonsListPage || isStudentsListPage ? "content content-wide" : "content"}>{children}</div>
      </main>
    </div>
  );
}

function isNavigationItemActive(pathname, href) {
  const normalizedPath = pathname.endsWith("/") ? pathname : `${pathname}/`;
  if (href === "/expenses/") {
    return (
      normalizedPath === "/expenses/" ||
      normalizedPath.startsWith("/expenses/new/") ||
      normalizedPath.startsWith("/expenses/detail/") ||
      normalizedPath.startsWith("/expenses/recurring/")
    );
  }

  return normalizedPath === href || normalizedPath.startsWith(href);
}
