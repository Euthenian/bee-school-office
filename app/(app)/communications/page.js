"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ActionIcon } from "@/components/ActionIcon";
import { CommunicationComposer } from "@/components/CommunicationComposer";
import { CommunicationTemplateManager } from "@/components/CommunicationTemplateManager";
import { AutomatedCommunications } from "@/components/AutomatedCommunications";
import { EmptyState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import { StatusBadge } from "@/components/StatusBadge";
import { DataSurface, ResponsiveTable } from "@/components/Surface";
import { useAuth } from "@/components/AuthProvider";
import { fetchCommunications } from "@/lib/data";
import { getEmailHistoryPreview } from "@/lib/communication-history";
import { formatDateTime, humanize } from "@/lib/format";
import { canManageBilling, canManageCommunications, canViewAutomations } from "@/lib/roles";
import { getSupabaseBrowserClient } from "@/lib/supabase";

export default function CommunicationsPage() {
  return (
    <Suspense fallback={<CommunicationsLoading />}>
      <CommunicationsContent />
    </Suspense>
  );
}

function CommunicationsContent() {
  const { loading: authLoading, profile, session } = useAuth();
  const searchParams = useSearchParams();
  const studentId = searchParams.get("studentId") || "";
  const prospectId = searchParams.get("prospectId") || "";
  const trialLessonId = searchParams.get("trialLessonId") || "";
  const mayCommunicate = canManageCommunications(profile);
  const mayEditTemplates = canManageBilling(profile);
  const mayViewAutomations = canViewAutomations(profile);
  const [state, setState] = useState({ communications: [], error: "", loading: true });
  const [composerOpen, setComposerOpen] = useState(false);
  const [activeTab, setActiveTab] = useState("templates");
  const [sendNotice, setSendNotice] = useState("");
  const [historyVersion, setHistoryVersion] = useState(0);
  const [viewedEmail, setViewedEmail] = useState(null);

  useEffect(() => {
    let active = true;

    async function loadCommunications() {
      const supabase = getSupabaseBrowserClient();
      if (!supabase || !session || authLoading) {
        setState((current) => ({ ...current, loading: Boolean(authLoading) }));
        return;
      }

      if (!mayCommunicate) {
        setState({ communications: [], error: "", loading: false });
        return;
      }

      setState((current) => ({ ...current, loading: true }));
      const { data, error } = await fetchCommunications(supabase, {
        prospectId,
        studentId,
        trialLessonId
      });
      if (!active) return;

      setState({
        communications: data || [],
        error: error ? error.message : "",
        loading: false
      });
    }

    loadCommunications();

    return () => {
      active = false;
    };
  }, [authLoading, historyVersion, mayCommunicate, prospectId, session, studentId, trialLessonId]);

  if (state.loading) {
    return <CommunicationsLoading />;
  }

  if (!mayCommunicate) {
    return (
      <>
        <PageHeader eyebrow="Communications" title="Communication history" />
        <EmptyState title="Not available for this role" description="Communication history is restricted to administrative roles." />
      </>
    );
  }

  return (
    <>
      <PageHeader
        className="communication-page-header"
        eyebrow="Communications"
        title="Communication Center"
        description="Send emails to students and manage reusable email templates for your school."
        actions={
          <div className="communication-page-actions">
            {mayViewAutomations ? <Link className="secondary-button button-with-icon" href="/automations/">
              <ActionIcon name="calendar-clock" /> Automations
            </Link> : null}
            {studentId ? (
              <Link className="secondary-button" href={`/students/profile/?id=${studentId}`}>
                Back to student
              </Link>
            ) : null}
            <button className="primary-button button-with-icon communication-page-send" onClick={() => { setSendNotice(""); setComposerOpen(true); }} type="button">
              <ActionIcon name="send" /> Send email
            </button>
          </div>
        }
      />

      {state.error ? <p className="inline-alert">{state.error}</p> : null}

      <section aria-label="Communication workspace" className="communication-workspace">
        <div aria-label="Communication sections" className="communication-workspace-tabs" role="tablist">
          <button aria-controls="communication-send-panel" aria-selected={activeTab === "send"} className={activeTab === "send" ? "communication-workspace-tab is-active" : "communication-workspace-tab"} id="communication-send-tab" onClick={() => setActiveTab("send")} role="tab" type="button">
            <ActionIcon name="mail" /> Send
          </button>
          <button aria-controls="communication-templates-panel" aria-selected={activeTab === "templates"} className={activeTab === "templates" ? "communication-workspace-tab is-active" : "communication-workspace-tab"} id="communication-templates-tab" onClick={() => setActiveTab("templates")} role="tab" type="button">
            <ActionIcon name="layers" /> Templates
          </button>
        </div>
        <div aria-labelledby="communication-send-tab" className="communication-workspace-content" hidden={activeTab !== "send"} id="communication-send-panel" role="tabpanel">
          <div className="communication-send-tab-content">
            <span className="communication-send-tab-icon"><ActionIcon name="mail" /></span>
            <h2>Send an email</h2>
            <p>Choose a student and template, then preview the resolved email before sending.</p>
            <button className="primary-button button-with-icon" onClick={() => { setSendNotice(""); setComposerOpen(true); }} type="button">
              <ActionIcon name="send" /> Send email
            </button>
            {sendNotice ? <p className="inline-success" role="status">{sendNotice}</p> : null}
          </div>
        </div>
        <div aria-labelledby="communication-templates-tab" className="communication-workspace-content" hidden={activeTab !== "templates"} id="communication-templates-panel" role="tabpanel">
          <CommunicationTemplateManager canEdit={mayEditTemplates} session={session} />
        </div>
      </section>

      <AutomatedCommunications profile={profile} session={session} />

      {composerOpen ? <CommunicationComposer context={{ studentId, studentTemplateMode: true }} onCancel={() => setComposerOpen(false)} onSent={() => {
        setComposerOpen(false);
        setActiveTab("send");
        setSendNotice("Email queued. Its delivery status appears in history below.");
        setHistoryVersion((current) => current + 1);
      }} /> : null}

      <DataSurface aria-label="Communication history" className="communication-center-section redesigned-list-surface">
        <div className="communication-center-heading"><div><h2>Communication history</h2></div></div>
        {state.communications.length ? (
          <ResponsiveTable>
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Type</th>
                  <th>Recipient</th>
                  <th>Subject</th>
                  <th>Source</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {state.communications.map((communication) => (
                  <tr key={communication.id}>
                    <td>{formatDateTime(communication.sent_at || communication.created_at)}</td>
                    <td>{humanize(communication.communication_type)}</td>
                    <td>{communication.recipient || "No recipient"}</td>
                    <td>{communication.subject || "No subject"}</td>
                    <td>{humanize(communication.source)}</td>
                    <td>
                      <StatusBadge value={communication.delivery_status} />
                    </td>
                    <td>
                      {communication.channel === "email" ? (
                        <button className="secondary-button button-with-icon" onClick={() => setViewedEmail(communication)} type="button">
                          <ActionIcon name="eye" /> View email
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ResponsiveTable>
        ) : (
          <EmptyState title="No communication history" description="Messages queued or sent from Bee School Office will appear here." />
        )}
      </DataSurface>
      {viewedEmail ? <EmailHistoryDialog communication={viewedEmail} onClose={() => setViewedEmail(null)} /> : null}
    </>
  );
}

function EmailHistoryDialog({ communication, onClose }) {
  const preview = getEmailHistoryPreview(communication);

  return (
    <div className="modal-backdrop" role="presentation">
      <section aria-labelledby="email-history-title" aria-modal="true" className="communication-modal" onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }} role="dialog">
        <header className="communication-modal-header">
          <h2 id="email-history-title">Email details</h2>
          <button autoFocus className="secondary-button" onClick={onClose} type="button">Close</button>
        </header>
        <div className="communication-preview">
          <p><strong>To:</strong> {preview.to}</p>
          <p><strong>Subject:</strong> {preview.subject}</p>
          <p><strong>Date:</strong> {formatDateTime(preview.date)}</p>
          <p><strong>Status:</strong> {preview.status}</p>
          <h3>Message</h3>
          <div className="communication-preview-body" style={{ overflowWrap: "anywhere" }}>{preview.body}</div>
        </div>
      </section>
    </div>
  );
}

function CommunicationsLoading() {
  return (
    <>
      <PageHeader eyebrow="Communications" title="Communication history" />
      <div className="table-placeholder">Loading communication history...</div>
    </>
  );
}
