"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { EmailTemplateSelector } from "@/components/EmailTemplateSelector";
import {
  buildTrialLessonTemplateDraft,
  selectTrialLessonEmailTemplates
} from "@/lib/communication-templates";
import { fetchCommunicationTemplates, queueCommunication } from "@/lib/data";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import { StudentTemplateComposer } from "@/components/StudentTemplateComposer";

export function CommunicationComposer({ context, onCancel, onSent }) {
  if (context?.studentTemplateMode || (context?.studentId && !context?.trialLessonId)) {
    return <StudentTemplateComposer studentId={context.studentId} onCancel={onCancel} onSent={onSent} />;
  }
  return <LegacyCommunicationComposer context={context} onCancel={onCancel} onSent={onSent} />;
}

function LegacyCommunicationComposer({ context, onCancel, onSent }) {
  const { session } = useAuth();
  const [templates, setTemplates] = useState([]);
  const [templateLoadError, setTemplateLoadError] = useState("");
  const [form, setForm] = useState(() => ({
    body: "",
    messageType: "",
    recipient: context?.defaultRecipient || "",
    subject: ""
  }));
  const [state, setState] = useState({ error: "", sending: false });
  const trialTemplates = selectTrialLessonEmailTemplates(templates);
  const selectedTemplate = trialTemplates.find((template) => template.template_key === form.messageType);
  const preview = selectedTemplate
    ? buildTrialLessonTemplateDraft(selectedTemplate, context.trialLesson, form)
    : { subject: form.subject, body: form.body, error: /\{\{|\}\}/.test(`${form.subject}\n${form.body}`) ? "Unresolved template variable in email." : "" };

  useEffect(() => {
    if (!context?.trialLesson || !session) return;
    let active = true;
    fetchCommunicationTemplates(getSupabaseBrowserClient()).then(({ data, error }) => {
      if (!active) return;
      setTemplates(data || []);
      setTemplateLoadError(error?.message || "");
      const available = selectTrialLessonEmailTemplates(data || []);
      const initial = available.find((item) => item.template_key === context.defaultMessageType)
        || available.find((item) => item.template_key === "general_message") || available[0];
      if (initial) setForm((current) => ({ ...current,
        messageType: initial.template_key,
        subject: initial.subject_template,
        body: initial.body_template
      }));
    });
    return () => { active = false; };
  }, [context?.defaultMessageType, context?.trialLesson, session]);

  function updateField(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function updateMessageType(value) {
    const template = trialTemplates.find((item) => item.template_key === value);
    if (template) {
      setForm((current) => ({
        ...current,
        body: template.body_template,
        messageType: template.template_key,
        subject: template.subject_template
      }));
      return;
    }
    setForm((current) => ({
      ...current,
      body: "",
      messageType: "",
      subject: ""
    }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (preview.error) {
      setState({ error: preview.error, sending: false });
      return;
    }
    setState({ error: "", sending: true });

    const supabase = getSupabaseBrowserClient();
    if (!supabase || !session) {
      setState({ error: "You must be signed in before sending email.", sending: false });
      return;
    }
    if (selectedTemplate) {
      const { data: current, error: loadError } = await fetchCommunicationTemplates(supabase);
      const fresh = selectTrialLessonEmailTemplates(current || [])
        .find((item) => item.template_key === selectedTemplate.template_key);
      if (loadError || !fresh || fresh.subject_template !== selectedTemplate.subject_template
        || fresh.body_template !== selectedTemplate.body_template) {
        setState({ error: loadError?.message || "Template changed or was deactivated. Reopen the composer.", sending: false });
        return;
      }
    }

    const { data, error } = await queueCommunication(supabase, {
      channel: "email",
      communicationType: selectedTemplate?.communication_type || "custom",
      organizationId: context.organizationId,
      prospectId: context.prospectId,
      recipient: form.recipient,
      schoolId: context.schoolId,
      studentId: context.studentId,
      subject: preview.subject,
      body: preview.body,
      templateKey: selectedTemplate?.template_key || null,
      trialLessonId: context.trialLessonId
    });

    if (error) {
      setState({ error: error.message, sending: false });
      return;
    }

    onSent?.(data);
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <section aria-labelledby="communication-composer-title" aria-modal="true" className="communication-modal" role="dialog">
        <header className="communication-modal-header">
          <div>
            <p className="eyebrow">Communication</p>
            <h2 id="communication-composer-title">Send email</h2>
          </div>
          <button className="ghost-button" onClick={onCancel} type="button">
            Cancel
          </button>
        </header>

        <form className="student-form" onSubmit={handleSubmit}>
          {state.error ? <p className="inline-alert">{state.error}</p> : null}
          {templateLoadError ? <p className="inline-alert">{templateLoadError}</p> : null}

          <div className="form-grid single-column communication-form-grid">
            <label>
              <span>Recipient</span>
              <input
                onChange={(event) => updateField("recipient", event.target.value)}
                required
                type="email"
                value={form.recipient}
              />
            </label>

            <EmailTemplateSelector freeWriteLabel="Custom (write your own)" label="Message type"
              onChange={updateMessageType} templates={trialTemplates} value={form.messageType} />

            <label>
              <span>Subject</span>
              <input onChange={(event) => updateField("subject", event.target.value)} required type="text" value={form.subject} />
            </label>

            <label>
              <span>Message body</span>
              <textarea onChange={(event) => updateField("body", event.target.value)} required value={form.body} />
            </label>
            {selectedTemplate ? (
              <div className="communication-preview" aria-label="Email preview">
                <p><strong>To:</strong> {form.recipient}</p>
                <p><strong>Subject:</strong> {preview.subject}</p>
                <pre className="communication-preview-body">{preview.body}</pre>
                {preview.error ? <p className="inline-alert">{preview.error}</p> : null}
              </div>
            ) : null}
          </div>

          <div className="form-actions communication-form-actions">
            <button className="secondary-button" onClick={onCancel} type="button">
              Cancel
            </button>
            <button className="primary-button" disabled={state.sending || Boolean(preview.error)} type="submit">
              {state.sending ? "Sending..." : "Send"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
