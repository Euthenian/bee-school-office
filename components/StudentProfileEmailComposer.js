"use client";

import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { EmailTemplateSelector } from "@/components/EmailTemplateSelector";
import { selectStudentEmailTemplates } from "@/lib/communication-templates";
import {
  fetchCommunicationTemplates,
  previewStudentProfileEmail,
  previewStudentTemplateCommunication,
  sendStudentProfileEmail
} from "@/lib/data";
import { getSupabaseBrowserClient } from "@/lib/supabase";

export function StudentProfileEmailComposer({ studentId, onCancel, onSent }) {
  const { session } = useAuth();
  const [templates, setTemplates] = useState([]);
  const [templateKey, setTemplateKey] = useState("");
  const [draft, setDraft] = useState({ subject: "", body: "" });
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [templateLoading, setTemplateLoading] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [sending, setSending] = useState(false);
  const previewRequestRef = useRef(0);
  const templateRequestRef = useRef(0);
  const sendLockRef = useRef(false);

  useEffect(() => {
    let active = true;
    async function loadTemplates() {
      const supabase = getSupabaseBrowserClient();
      if (!supabase || !session) {
        setError("You must be signed in before sending email.");
        setLoading(false);
        return;
      }
      const { data, error: loadError } = await fetchCommunicationTemplates(supabase);
      if (!active) return;
      const selectable = selectStudentEmailTemplates(data || []);
      setTemplates(selectable);
      setTemplateKey(selectable[0]?.template_key || "");
      setTemplateLoading(Boolean(selectable.length));
      setError(loadError?.message || "");
      setLoading(false);
    }
    loadTemplates();
    return () => { active = false; };
  }, [session]);

  useEffect(() => {
    if (!templateKey || !studentId || !session) return;
    let active = true;
    const requestId = ++templateRequestRef.current;
    previewRequestRef.current += 1;
    async function loadPersonalizedTemplate() {
      try {
        const { data, error: previewError } = await previewStudentTemplateCommunication(
          getSupabaseBrowserClient(), templateKey, studentId
        );
        if (!active || requestId !== templateRequestRef.current) return;
        setTemplateLoading(false);
        if (previewError) {
          setError(previewError.message);
        } else {
          setDraft({ subject: data.subject || "", body: data.body || "" });
        }
      } catch (previewError) {
        if (!active || requestId !== templateRequestRef.current) return;
        setTemplateLoading(false);
        setError(previewError?.message || "Could not load this template.");
      }
    }
    loadPersonalizedTemplate();
    return () => { active = false; };
  }, [session, studentId, templateKey]);

  function changeDraft(field, value) {
    previewRequestRef.current += 1;
    setDraft((current) => ({ ...current, [field]: value }));
    setPreview(null);
    setPreviewing(false);
    setError("");
  }

  function changeTemplate(value) {
    templateRequestRef.current += 1;
    previewRequestRef.current += 1;
    setPreview(null);
    setDraft({ subject: "", body: "" });
    setTemplateLoading(true);
    setPreviewing(false);
    setTemplateKey(value);
    setError("");
  }

  async function handlePreview() {
    if (!templateKey || !studentId || !draft.subject.trim() || !draft.body.trim() || templateLoading || previewing || sending) return;
    const requestId = ++previewRequestRef.current;
    setPreview(null);
    setPreviewing(true);
    setError("");
    try {
      const { data, error: previewError } = await previewStudentProfileEmail(getSupabaseBrowserClient(), {
        templateKey, studentId, subject: draft.subject, body: draft.body
      });
      if (requestId !== previewRequestRef.current) return;
      setPreviewing(false);
      if (previewError || !data?.preview_id) {
        setError(previewError?.message || "Could not preview this email.");
      } else {
        setDraft({ subject: data.subject, body: data.body });
        setPreview(data);
      }
    } catch (previewError) {
      if (requestId !== previewRequestRef.current) return;
      setPreviewing(false);
      setError(previewError?.message || "Could not preview this email.");
    }
  }

  async function handleSend() {
    if (!preview?.preview_id || sendLockRef.current || sending) return;
    sendLockRef.current = true;
    setSending(true);
    setError("");
    try {
      const { data, error: sendError } = await sendStudentProfileEmail(
        getSupabaseBrowserClient(), preview.preview_id
      );
      if (sendError) {
        setError(sendError.message);
        if (/recipient changed|preview expired/i.test(sendError.message)) setPreview(null);
        sendLockRef.current = false;
        return;
      }
      onSent?.(data);
    } catch (sendError) {
      setError(sendError?.message || "Could not queue this email. You can retry the same preview.");
      sendLockRef.current = false;
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <section aria-labelledby="student-profile-email-title" aria-modal="true" className="communication-modal" role="dialog">
        <header className="communication-modal-header">
          <div>
            <p className="eyebrow">Communication</p>
            <h2 id="student-profile-email-title">Send email</h2>
          </div>
          <button className="ghost-button" disabled={sending} onClick={onCancel} type="button">Cancel</button>
        </header>
        <div className="student-form">
          <div className="confirmation-modal-body">
            {error ? <p className="inline-alert" role="alert">{error}</p> : null}
            <EmailTemplateSelector disabled={loading || sending} onChange={changeTemplate}
              templates={templates} value={templateKey} />
            {!loading && !templates.length ? <p>No active student email templates are available.</p> : null}
            <label>
              <span>Subject</span>
              <input disabled={loading || templateLoading || sending} onChange={(event) => changeDraft("subject", event.target.value)} required type="text" value={draft.subject} />
            </label>
            <label>
              <span>Message body</span>
              <textarea disabled={loading || templateLoading || sending} onChange={(event) => changeDraft("body", event.target.value)} required rows={8} value={draft.body} />
            </label>
            {preview ? (
              <div aria-label="Email preview" className="communication-preview">
                <p><strong>To:</strong> {preview.recipient}</p>
                <p><strong>Subject:</strong> {preview.subject}</p>
                <p><strong>Message:</strong></p>
                <pre className="communication-preview-body">{preview.body}</pre>
              </div>
            ) : null}
          </div>
          <div className="form-actions communication-form-actions">
            <button className="secondary-button" disabled={sending} onClick={onCancel} type="button">Cancel</button>
            <button className="secondary-button" disabled={!templateKey || !studentId || !draft.subject.trim() || !draft.body.trim() || loading || templateLoading || previewing || sending} onClick={handlePreview} type="button">
              {previewing || templateLoading ? "Loading..." : "Preview"}
            </button>
            <button className="primary-button" disabled={!preview || loading || templateLoading || previewing || sending} onClick={handleSend} type="button">
              {sending ? "Queuing..." : "Send"}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
