"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ContactRowsEditor } from "@/components/ContactRowsEditor";
import { EmptyState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import { DataSurface, SurfaceHeader } from "@/components/Surface";
import { useAuth } from "@/components/AuthProvider";
import { lessonTypes } from "@/lib/class-details";
import { createInitialContactRows } from "@/lib/contacts";
import {
  createTrialPackage,
  createTrialLesson,
  fetchAcquisitionSources,
  fetchClassLevels,
  fetchInquiryMethods,
  fetchSchoolTeachers,
  fetchSchools
} from "@/lib/data";
import {
  NAME_ASSIST_FIELDS,
  NAME_ASSIST_LIMITS,
  applyTranscriptionResult,
  autoSourceFor,
  convertContactName,
  createAutoRequest,
  isAutoRequestCurrent,
  nameAssistErrorMessage,
  pickRecorderMimeType,
  transcribeContactName
} from "@/lib/contact-name-assist";
import { formatStudentAge } from "@/lib/format";
import { canManageTrialLessons } from "@/lib/roles";
import { createInitialParticipant, trialLessonStatuses } from "@/lib/trial-lessons";
import { getSupabaseBrowserClient } from "@/lib/supabase";

const initialForm = {
  trialOfferType: "single",
  contactJapaneseName: "",
  contactFurigana: "",
  contactAlphabetName: "",
  schoolId: "",
  trialDate: "",
  trialTime: "",
  assignedTeacherProfileId: "",
  assignedTeacherStaffId: "",
  packageType: "group_english",
  totalLessons: "4",
  lessonType: "group",
  levelId: "",
  status: "booked",
  inquiryMethodId: "",
  acquisitionSourceId: "",
  customerRequest: "",
  internalNotes: ""
};

export default function NewTrialLessonPage() {
  const router = useRouter();
  const { profile, session } = useAuth();
  const [form, setForm] = useState(initialForm);
  const [contacts, setContacts] = useState(() => createInitialContactRows());
  const [participants, setParticipants] = useState(() => [createInitialParticipant()]);
  const [schools, setSchools] = useState([]);
  const [classLevels, setClassLevels] = useState([]);
  const [inquiryMethods, setInquiryMethods] = useState([]);
  const [acquisitionSources, setAcquisitionSources] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [loadingFoundation, setLoadingFoundation] = useState(true);
  const [loadingTeachers, setLoadingTeachers] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const mayManage = canManageTrialLessons(profile);

  useEffect(() => {
    let active = true;

    async function loadFoundation() {
      const supabase = getSupabaseBrowserClient();
      if (!supabase || !session || !mayManage) {
        setLoadingFoundation(false);
        return;
      }

      const [schoolsResult, levelsResult, methodsResult, sourcesResult] = await Promise.all([
        fetchSchools(supabase),
        fetchClassLevels(supabase),
        fetchInquiryMethods(supabase),
        fetchAcquisitionSources(supabase)
      ]);
      if (!active) return;

      const loadError = [schoolsResult.error, levelsResult.error, methodsResult.error, sourcesResult.error]
        .filter(Boolean)
        .map((item) => item.message)
        .join(" ");

      if (loadError) {
        setError(loadError);
        setSchools([]);
        setClassLevels([]);
        setInquiryMethods([]);
        setAcquisitionSources([]);
      } else {
        const activeSchools = (schoolsResult.data || []).filter((school) => school.status === "active");
        setSchools(schoolsResult.data || []);
        setClassLevels(levelsResult.data || []);
        setInquiryMethods(methodsResult.data || []);
        setAcquisitionSources(sourcesResult.data || []);
        setForm((current) => ({
          ...current,
          schoolId: current.schoolId || (activeSchools.length === 1 ? activeSchools[0].id : ""),
          levelId: current.levelId || levelsResult.data?.[0]?.id || ""
        }));
        setParticipants((current) =>
          current.map((participant) => ({
            ...participant,
            ageGroupLevelId: participant.ageGroupLevelId || levelsResult.data?.[0]?.id || "",
            requestedLevelId: participant.requestedLevelId || levelsResult.data?.[0]?.id || ""
          }))
        );
      }

      setLoadingFoundation(false);
    }

    loadFoundation();

    return () => {
      active = false;
    };
  }, [mayManage, session]);

  useEffect(() => {
    let active = true;

    async function loadTeachers() {
      setTeachers([]);
      if (!form.schoolId || !session || !mayManage) {
        setLoadingTeachers(false);
        return;
      }

      const supabase = getSupabaseBrowserClient();
      if (!supabase) {
        setLoadingTeachers(false);
        return;
      }

      setLoadingTeachers(true);
      const { data, error: teachersError } = await fetchSchoolTeachers(supabase, form.schoolId, {
        requireProfile: form.trialOfferType === "single"
      });
      if (!active) return;

      if (teachersError) {
        setError(teachersError.message);
        setTeachers([]);
      } else {
        setTeachers(data || []);
      }
      setLoadingTeachers(false);
    }

    loadTeachers();

    return () => {
      active = false;
    };
  }, [form.schoolId, form.trialOfferType, mayManage, session]);

  const activeSchools = useMemo(() => schools.filter((school) => school.status === "active"), [schools]);

  function updateField(field, value) {
    setForm((current) => ({
      ...current,
      [field]: value,
      ...(field === "schoolId" || field === "trialOfferType"
        ? { assignedTeacherProfileId: "", assignedTeacherStaffId: "" }
        : {})
    }));
  }

  function updateParticipant(id, field, value) {
    setParticipants((current) =>
      current.map((participant) => (participant.id === id ? { ...participant, [field]: value } : participant))
    );
  }

  function addParticipant() {
    setParticipants((current) => [...current, createInitialParticipant(form.levelId)]);
  }

  function removeParticipant(id) {
    setParticipants((current) => (current.length === 1 ? current : current.filter((participant) => participant.id !== id)));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setSubmitting(true);

    const supabase = getSupabaseBrowserClient();
    if (!supabase || !session) {
      setError("You must be signed in before creating a trial lesson.");
      setSubmitting(false);
      return;
    }

    if (form.trialOfferType === "single") {
      for (const participant of participants) {
        if (!participant.japaneseName.trim()) {
          setError("Each participant must have a Japanese name.");
          setSubmitting(false);
          return;
        }

        if (!participant.dateOfBirth && participant.ageOverride !== "") {
          const age = Number(participant.ageOverride);
          if (!Number.isInteger(age) || age < 0 || age > 120) {
            setError("Participant age must be a whole number between 0 and 120.");
            setSubmitting(false);
            return;
          }
        }
      }
    }

    const createResult =
      form.trialOfferType === "package"
        ? await createTrialPackage(supabase, {
            ...form,
            contacts
          })
        : await createTrialLesson(supabase, {
            ...form,
            contacts,
            participants
          });

    const { data: createdId, error: createError } = createResult;

    if (createError) {
      setError(createError.message);
      setSubmitting(false);
      return;
    }

    router.push(`/trial-lessons/?${form.trialOfferType === "package" ? "packageCreated" : "created"}=${createdId}`);
  }

  if (!mayManage) {
    return (
      <>
        <PageHeader eyebrow="Trial lesson management" title="Add Trial Lesson" />
        <DataSurface>
          <EmptyState
            title="Trial lesson creation is not available"
            description="Your current role can view assigned trial lessons but cannot create or convert them."
          />
        </DataSurface>
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow="Trial lesson management"
        title="Add Trial Lesson"
        description="Create a prospect, contact methods, trial booking, and prospective student participants."
        actions={
          <Link className="secondary-button" href="/trial-lessons/">
            Back to trial lessons
          </Link>
        }
      />

      {error ? <p className="inline-alert">{error}</p> : null}

      <form className="student-form" onSubmit={handleSubmit}>
        <DataSurface>
          <SurfaceHeader>
            <h2>Contact Person</h2>
          </SurfaceHeader>
          <ContactNameFields form={form} onFieldChange={updateField} />
        </DataSurface>

        <DataSurface>
          <SurfaceHeader>
            <h2>Contact Information</h2>
          </SurfaceHeader>
          <ContactRowsEditor onChange={setContacts} rows={contacts} />
        </DataSurface>

        <DataSurface>
          <SurfaceHeader>
            <h2>Trial Lesson Details</h2>
          </SurfaceHeader>
          <div className="form-grid">
            <label>
              Trial offer
              <select onChange={(event) => updateField("trialOfferType", event.target.value)} value={form.trialOfferType}>
                <option value="single">Single trial lesson</option>
                <option value="package">4-lesson group trial package</option>
              </select>
            </label>
            <label>
              School
              <select
                disabled={loadingFoundation}
                onChange={(event) => updateField("schoolId", event.target.value)}
                required
                value={form.schoolId}
              >
                <option value="">{loadingFoundation ? "Loading schools..." : "Select a school"}</option>
                {activeSchools.map((school) => (
                  <option key={school.id} value={school.id}>
                    {school.name} - {school.organizations?.name || "Organization not shown"}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Assigned teacher
              <select
                disabled={!form.schoolId || loadingTeachers}
                onChange={(event) =>
                  form.trialOfferType === "package"
                    ? updateField("assignedTeacherStaffId", event.target.value)
                    : updateField("assignedTeacherProfileId", event.target.value)
                }
                value={form.trialOfferType === "package" ? form.assignedTeacherStaffId : form.assignedTeacherProfileId}
              >
                <option value="">{loadingTeachers ? "Loading teachers..." : "No teacher assigned"}</option>
                {teachers.map((teacher) => (
                  <option
                    key={form.trialOfferType === "package" ? teacher.staff_id : teacher.profile_id}
                    value={form.trialOfferType === "package" ? teacher.staff_id : teacher.profile_id}
                  >
                    {teacher.full_name || teacher.email}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Trial date
              <input
                onChange={(event) => updateField("trialDate", event.target.value)}
                required={form.trialOfferType === "single"}
                type="date"
                value={form.trialDate}
              />
            </label>
            <label>
              Trial time
              <input
                onChange={(event) => updateField("trialTime", event.target.value)}
                required={form.trialOfferType === "single"}
                type="time"
                value={form.trialTime}
              />
            </label>
            {form.trialOfferType === "package" ? (
              <>
                <label>
                  Package type
                  <select onChange={(event) => updateField("packageType", event.target.value)} value={form.packageType}>
                    <option value="group_english">Group English</option>
                  </select>
                </label>
                <label>
                  Total lessons
                  <input
                    max="24"
                    min="1"
                    onChange={(event) => updateField("totalLessons", event.target.value)}
                    readOnly
                    type="number"
                    value={form.totalLessons}
                  />
                </label>
              </>
            ) : null}
            <label>
              Lesson type
              <select onChange={(event) => updateField("lessonType", event.target.value)} required value={form.lessonType}>
                {lessonTypes.map((type) => (
                  <option key={type.value} value={type.value}>
                    {type.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Level / requested course
              <select
                disabled={loadingFoundation || !classLevels.length}
                onChange={(event) => updateField("levelId", event.target.value)}
                required
                value={form.levelId}
              >
                <option value="">{loadingFoundation ? "Loading levels..." : "Select a level"}</option>
                {classLevels.map((level) => (
                  <option key={level.id} value={level.id}>
                    {level.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Status
              <select
                disabled={form.trialOfferType === "package"}
                onChange={(event) => updateField("status", event.target.value)}
                required
                value={form.status}
              >
                {trialLessonStatuses.map((status) => (
                  <option key={status.value} value={status.value}>
                    {status.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </DataSurface>

        <DataSurface>
          <SurfaceHeader>
            <h2>Inquiry Source</h2>
          </SurfaceHeader>
          <div className="form-grid">
            <label>
              Inquiry method
              <select onChange={(event) => updateField("inquiryMethodId", event.target.value)} value={form.inquiryMethodId}>
                <option value="">Select an inquiry method</option>
                {inquiryMethods.map((method) => (
                  <option key={method.id} value={method.id}>
                    {method.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Acquisition source
              <select onChange={(event) => updateField("acquisitionSourceId", event.target.value)} value={form.acquisitionSourceId}>
                <option value="">Select an acquisition source</option>
                {acquisitionSources.map((source) => (
                  <option key={source.id} value={source.id}>
                    {source.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </DataSurface>

        {form.trialOfferType === "single" ? (
        <DataSurface>
          <SurfaceHeader
            actions={
              <button className="ghost-button" onClick={addParticipant} type="button">
                + Add participant
              </button>
            }
          >
            <h2>Trial Participants</h2>
          </SurfaceHeader>
          <div className="stack-list">
            {participants.map((participant, index) => (
              <ParticipantEditor
                classLevels={classLevels}
                index={index}
                key={participant.id}
                onRemove={removeParticipant}
                onUpdate={updateParticipant}
                participant={participant}
                removable={participants.length > 1}
              />
            ))}
          </div>
        </DataSurface>
        ) : null}

        <DataSurface>
          <SurfaceHeader>
            <h2>Requests / Notes</h2>
          </SurfaceHeader>
          <div className="form-grid single-column">
            <label>
              Customer request
              <textarea
                onChange={(event) => updateField("customerRequest", event.target.value)}
                rows="4"
                value={form.customerRequest}
              />
            </label>
            <label>
              Internal notes
              <textarea onChange={(event) => updateField("internalNotes", event.target.value)} rows="4" value={form.internalNotes} />
            </label>
          </div>
        </DataSurface>

        <div className="form-actions">
          <Link className="secondary-button" href="/trial-lessons/">
            Cancel
          </Link>
          <button
            className="primary-button"
            disabled={submitting || loadingFoundation || !activeSchools.length || !classLevels.length}
            type="submit"
          >
            {submitting ? "Creating..." : form.trialOfferType === "package" ? "Create trial package" : "Create trial lesson"}
          </button>
        </div>
      </form>
    </>
  );
}

function MicIcon() {
  return (
    <svg aria-hidden="true" className="action-icon" fill="none" focusable="false" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24">
      <rect height="12" rx="3" width="6" x="9" y="2" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v4M8 22h8" />
    </svg>
  );
}

function StopIcon() {
  return (
    <svg aria-hidden="true" className="action-icon" fill="none" focusable="false" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24">
      <rect fill="currentColor" height="12" rx="2" width="12" x="6" y="6" />
    </svg>
  );
}

function micErrorMessage(error) {
  if (error?.name === "NotAllowedError" || error?.name === "SecurityError") {
    return "Microphone access was blocked. Allow it in your browser settings, then try again.";
  }
  if (error?.name === "NotFoundError" || error?.name === "OverconstrainedError") {
    return "No microphone was found. Connect one, or type the name.";
  }
  return "The microphone could not be started. Try again, or type the name.";
}

// Voice input for Japanese name and Auto buttons for Furigana / Alphabet name.
// Nothing here submits the form or saves: results only fill one field, which stays editable.
function ContactNameFields({ form, onFieldChange }) {
  const formRef = useRef(form);
  const mountedRef = useRef(true);
  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);
  const discardRef = useRef(false);
  const [micState, setMicState] = useState("idle");
  const [busy, setBusy] = useState({ furigana: false, alphabet: false });
  const [messages, setMessages] = useState({ japanese: "", furigana: "", alphabet: "" });
  const [readingHints, setReadingHints] = useState({ furigana: false, alphabet: false });

  useEffect(() => {
    formRef.current = form;
  }, [form]);

  const releaseMicrophone = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    for (const track of streamRef.current?.getTracks?.() || []) track.stop();
    streamRef.current = null;
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      discardRef.current = true;
      const recorder = recorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        try {
          recorder.stop();
        } catch {
          // Already stopped.
        }
      }
      recorderRef.current = null;
      releaseMicrophone();
    };
  }, [releaseMicrophone]);

  function setMessage(key, value) {
    setMessages((current) => ({ ...current, [key]: value }));
  }

  function handleManualChange(field, key, value) {
    onFieldChange(field, value);
    setMessage(key, "");
    if (key !== "japanese") setReadingHints((current) => ({ ...current, [key]: false }));
  }

  async function handleRecordingStopped(japaneseNameAtStart) {
    const recorder = recorderRef.current;
    recorderRef.current = null;
    releaseMicrophone();
    if (discardRef.current || !mountedRef.current) return;

    const audio = new Blob(chunksRef.current, { type: recorder?.mimeType || chunksRef.current[0]?.type || "" });
    chunksRef.current = [];
    if (!audio.size) {
      setMicState("idle");
      setMessage("japanese", nameAssistErrorMessage("empty_audio"));
      return;
    }

    setMicState("processing");
    const supabase = getSupabaseBrowserClient();
    const result = supabase
      ? await transcribeContactName(supabase, audio)
      : { ok: false, message: nameAssistErrorMessage("not_authorized") };
    if (!mountedRef.current) return;
    setMicState("idle");
    if (!result.ok) {
      setMessage("japanese", result.message);
      return;
    }
    if (!applyTranscriptionResult(formRef.current, japaneseNameAtStart, result.text)) return;
    onFieldChange(NAME_ASSIST_FIELDS.japanese, result.text);
  }

  async function startRecording() {
    setMessage("japanese", "");
    if (typeof window === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof window.MediaRecorder === "undefined") {
      setMessage("japanese", "Voice input is not supported in this browser. Type the name instead.");
      return;
    }

    setMicState("requesting");
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      if (mountedRef.current) {
        setMicState("idle");
        setMessage("japanese", micErrorMessage(error));
      }
      return;
    }
    if (!mountedRef.current) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }

    streamRef.current = stream;
    chunksRef.current = [];
    discardRef.current = false;
    let recorder;
    try {
      const mimeType = pickRecorderMimeType((type) => window.MediaRecorder.isTypeSupported(type));
      recorder = new window.MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    } catch (error) {
      releaseMicrophone();
      setMicState("idle");
      setMessage("japanese", micErrorMessage(error));
      return;
    }

    recorder.addEventListener("dataavailable", (event) => {
      if (event.data?.size) chunksRef.current.push(event.data);
    });
    recorder.addEventListener("stop", () => handleRecordingStopped(formRef.current[NAME_ASSIST_FIELDS.japanese] ?? ""));
    recorderRef.current = recorder;
    recorder.start();
    setMicState("recording");
    timerRef.current = setTimeout(stopRecording, NAME_ASSIST_LIMITS.maxRecordingMs);
  }

  function stopRecording() {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      setMicState("processing");
      recorder.stop();
    }
  }

  function handleMicClick() {
    if (micState === "recording") stopRecording();
    else if (micState === "idle") startRecording();
  }

  async function handleAuto(target) {
    const request = createAutoRequest(target, formRef.current);
    if (!request.sourceValue) return;
    setBusy((current) => ({ ...current, [target]: true }));
    setMessage(target, "");
    setReadingHints((current) => ({ ...current, [target]: false }));

    const supabase = getSupabaseBrowserClient();
    const result = supabase
      ? await convertContactName(supabase, { target, source: request.sourceValue })
      : { ok: false, message: nameAssistErrorMessage("not_authorized") };
    if (!mountedRef.current) return;
    setBusy((current) => ({ ...current, [target]: false }));

    // Ignore the answer if the source or the target changed while it was pending.
    if (!isAutoRequestCurrent(formRef.current, request)) return;
    if (!result.ok) {
      setMessage(target, result.message);
      return;
    }
    onFieldChange(request.targetField, result.value);
    setReadingHints((current) => ({ ...current, [target]: request.fromKanji }));
  }

  const recording = micState === "recording";
  const micBusy = micState === "requesting" || micState === "processing";
  const micStatus = micState === "requesting"
    ? "Waiting for microphone access..."
    : recording
      ? "Recording... Select the stop button when done (15 seconds max)."
      : micState === "processing"
        ? "Transcribing..."
        : "";
  const furiganaSource = autoSourceFor("furigana", form).value;
  const alphabetSource = autoSourceFor("alphabet", form).value;

  return (
    <div className="form-grid">
      <div className="name-assist-field">
        <label htmlFor="contact-japanese-name">Japanese name</label>
        <div className="name-assist-row">
          <input
            aria-describedby={`contact-japanese-name-status${messages.japanese ? " contact-japanese-name-message" : ""}`}
            id="contact-japanese-name"
            onChange={(event) => handleManualChange(NAME_ASSIST_FIELDS.japanese, "japanese", event.target.value)}
            required
            value={form.contactJapaneseName}
          />
          <button
            aria-busy={micBusy}
            aria-label={recording ? "Stop recording and transcribe Japanese name" : "Start voice input for Japanese name"}
            className={`secondary-button name-assist-mic${recording ? " is-recording" : ""}`}
            disabled={micBusy}
            onClick={handleMicClick}
            title={recording ? "Stop recording" : "Voice input"}
            type="button"
          >
            {micBusy ? <span aria-hidden="true" className="name-assist-spinner" /> : recording ? <StopIcon /> : <MicIcon />}
          </button>
        </div>
        <p aria-live="polite" className="name-assist-status" id="contact-japanese-name-status">{micStatus}</p>
        {messages.japanese ? <p className="form-error" id="contact-japanese-name-message" role="alert">{messages.japanese}</p> : null}
      </div>

      <AutoNameField
        busy={busy.furigana}
        hint={readingHints.furigana}
        id="contact-furigana"
        label="Furigana"
        message={messages.furigana}
        onAuto={() => handleAuto("furigana")}
        onChange={(value) => handleManualChange(NAME_ASSIST_FIELDS.furigana, "furigana", value)}
        sourceDescription="Japanese name"
        sourceEmpty={!furiganaSource}
        value={form.contactFurigana}
      />

      <AutoNameField
        autoComplete="name"
        busy={busy.alphabet}
        hint={readingHints.alphabet}
        id="contact-alphabet-name"
        label="Alphabet name"
        message={messages.alphabet}
        onAuto={() => handleAuto("alphabet")}
        onChange={(value) => handleManualChange(NAME_ASSIST_FIELDS.alphabet, "alphabet", value)}
        sourceDescription="Furigana, or Japanese name"
        sourceEmpty={!alphabetSource}
        value={form.contactAlphabetName}
      />
    </div>
  );
}

function AutoNameField({ autoComplete, busy, hint, id, label, message, onAuto, onChange, sourceDescription, sourceEmpty, value }) {
  return (
    <div className="name-assist-field">
      <label htmlFor={id}>{label}</label>
      <div className="name-assist-row">
        <input
          aria-describedby={[hint ? `${id}-hint` : "", message ? `${id}-message` : ""].filter(Boolean).join(" ") || undefined}
          autoComplete={autoComplete}
          id={id}
          onChange={(event) => onChange(event.target.value)}
          value={value}
        />
        <button
          aria-busy={busy}
          aria-label={`Auto: fill ${label} from ${sourceDescription}`}
          className="secondary-button name-assist-auto"
          disabled={busy || sourceEmpty}
          onClick={onAuto}
          title={`Fill ${label} from ${sourceDescription}`}
          type="button"
        >
          {busy ? <span aria-hidden="true" className="name-assist-spinner" /> : null}
          Auto
        </button>
      </div>
      {hint ? <p className="name-assist-status" id={`${id}-hint`}>Please check the reading</p> : null}
      {message ? <p className="form-error" id={`${id}-message`} role="alert">{message}</p> : null}
    </div>
  );
}

function ParticipantEditor({ classLevels, index, onRemove, onUpdate, participant, removable }) {
  const hasDateOfBirth = Boolean(participant.dateOfBirth);
  const ageDisplay = formatStudentAge({
    date_of_birth: participant.dateOfBirth,
    age_override: participant.ageOverride === "" ? null : Number(participant.ageOverride)
  });

  return (
    <article className="list-card">
      <div className="list-card-header">
        <strong>Participant {index + 1}</strong>
        <button className="ghost-button" disabled={!removable} onClick={() => onRemove(participant.id)} type="button">
          Remove
        </button>
      </div>
      <div className="form-grid">
        <label>
          Japanese name
          <input
            onChange={(event) => onUpdate(participant.id, "japaneseName", event.target.value)}
            required
            value={participant.japaneseName}
          />
        </label>
        <label>
          Furigana
          <input onChange={(event) => onUpdate(participant.id, "furigana", event.target.value)} value={participant.furigana} />
        </label>
        <label>
          Alphabet name
          <input onChange={(event) => onUpdate(participant.id, "alphabetName", event.target.value)} value={participant.alphabetName} />
        </label>
        <label>
          Date of birth
          <input onChange={(event) => onUpdate(participant.id, "dateOfBirth", event.target.value)} type="date" value={participant.dateOfBirth} />
        </label>
        <label>
          Age
          {hasDateOfBirth ? (
            <input readOnly value={ageDisplay} />
          ) : (
            <input
              inputMode="numeric"
              max="120"
              min="0"
              onChange={(event) => onUpdate(participant.id, "ageOverride", event.target.value)}
              step="1"
              type="number"
              value={participant.ageOverride}
            />
          )}
        </label>
        <label>
          Age group
          <select onChange={(event) => onUpdate(participant.id, "ageGroupLevelId", event.target.value)} value={participant.ageGroupLevelId}>
            <option value="">Select an age group</option>
            {classLevels.map((level) => (
              <option key={level.id} value={level.id}>
                {level.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Requested/current level
          <select onChange={(event) => onUpdate(participant.id, "requestedLevelId", event.target.value)} value={participant.requestedLevelId}>
            <option value="">Select a level</option>
            {classLevels.map((level) => (
              <option key={level.id} value={level.id}>
                {level.label}
              </option>
            ))}
          </select>
        </label>
      </div>
    </article>
  );
}
