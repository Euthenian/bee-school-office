// Contact name assistance for the Add Trial Lesson form: shared limits, validation,
// source selection, stale-response protection and the browser calls to the Edge Functions.
// Nothing here talks to OpenAI directly; the key only lives in the Edge Functions.

export const NAME_ASSIST_LIMITS = {
  maxNameLength: 60,
  maxResultLength: 100,
  maxAudioBytes: 2 * 1024 * 1024,
  maxRecordingMs: 15000
};

export const NAME_ASSIST_FIELDS = {
  japanese: "contactJapaneseName",
  furigana: "contactFurigana",
  alphabet: "contactAlphabetName"
};

// Browser MIME base type -> file extension accepted by the OpenAI transcription endpoint.
export const TRANSCRIPTION_AUDIO_TYPES = {
  "audio/webm": "webm",
  "video/webm": "webm",
  "audio/mp4": "mp4",
  "video/mp4": "mp4",
  "audio/m4a": "m4a",
  "audio/x-m4a": "m4a",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/wave": "wav"
};

export const RECORDER_MIME_PREFERENCES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/mpeg"];

const KANJI = /\p{Script=Han}/u;
const JAPANESE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const CONTROL = /[\p{Cc}\p{Cf}]/u;

export function audioBaseType(type) {
  return String(type || "").split(";")[0].trim().toLowerCase();
}

export function audioExtension(type) {
  return TRANSCRIPTION_AUDIO_TYPES[audioBaseType(type)] || null;
}

export function containsKanji(value) {
  return KANJI.test(String(value || ""));
}

export function normalizeNameInput(value) {
  return String(value ?? "").replace(/[\s　]+/gu, " ").trim();
}

// Returns the cleaned name, or null when it cannot be sent for conversion.
export function validNameSource(value) {
  if (typeof value !== "string") return null;
  const name = normalizeNameInput(value);
  if (!name || name.length > NAME_ASSIST_LIMITS.maxNameLength || CONTROL.test(name) || !JAPANESE.test(name)) {
    return null;
  }
  return name;
}

// Auto — Furigana reads Japanese name; Auto — Alphabet prefers Furigana, then Japanese name.
export function autoSourceFor(target, form) {
  if (target === "furigana") {
    return { field: NAME_ASSIST_FIELDS.japanese, value: normalizeNameInput(form?.[NAME_ASSIST_FIELDS.japanese]) };
  }
  if (target === "alphabet") {
    const furigana = normalizeNameInput(form?.[NAME_ASSIST_FIELDS.furigana]);
    if (furigana) return { field: NAME_ASSIST_FIELDS.furigana, value: furigana };
    return { field: NAME_ASSIST_FIELDS.japanese, value: normalizeNameInput(form?.[NAME_ASSIST_FIELDS.japanese]) };
  }
  return { field: null, value: "" };
}

export function targetFieldFor(target) {
  return target === "furigana" ? NAME_ASSIST_FIELDS.furigana
    : target === "alphabet" ? NAME_ASSIST_FIELDS.alphabet : null;
}

// Snapshot taken when an Auto request starts; the result only applies if nothing moved.
export function createAutoRequest(target, form) {
  const source = autoSourceFor(target, form);
  const targetField = targetFieldFor(target);
  return {
    target,
    targetField,
    sourceField: source.field,
    sourceValue: source.value,
    targetValue: form?.[targetField] ?? "",
    fromKanji: containsKanji(source.value)
  };
}

export function isAutoRequestCurrent(form, request) {
  const source = autoSourceFor(request.target, form);
  return source.field === request.sourceField && source.value === request.sourceValue &&
    (form?.[request.targetField] ?? "") === request.targetValue;
}

// Returns the next form with only the target field changed, or null when the response is stale.
export function applyAutoResult(form, request, value) {
  if (!isAutoRequestCurrent(form, request)) return null;
  return { ...form, [request.targetField]: value };
}

// Voice input only replaces Japanese name, and only if it was not edited during processing.
export function applyTranscriptionResult(form, japaneseNameAtStart, text) {
  if ((form?.[NAME_ASSIST_FIELDS.japanese] ?? "") !== japaneseNameAtStart) return null;
  return { ...form, [NAME_ASSIST_FIELDS.japanese]: text };
}

export function pickRecorderMimeType(isTypeSupported) {
  if (typeof isTypeSupported !== "function") return "";
  return RECORDER_MIME_PREFERENCES.find((type) => {
    try {
      return isTypeSupported(type);
    } catch {
      return false;
    }
  }) || "";
}

const ERROR_MESSAGES = {
  empty_audio: "No speech was captured. Try again and speak a little closer to the microphone.",
  empty_transcript: "No name was recognised. Try again, or type the name.",
  audio_too_large: "The recording was too long. Keep it under 15 seconds.",
  unsupported_audio: "This browser recorded an audio format that cannot be transcribed. Type the name instead.",
  invalid_name: "Enter a Japanese name (kanji or kana) of 60 characters or fewer first.",
  invalid_result: "The suggestion could not be used. Try again, or fill the field manually.",
  refused: "No suggestion is available for this name. Fill the field manually.",
  rate_limited: "Too many requests. Wait a minute, then try again.",
  timeout: "The service took too long to respond. Try again.",
  not_configured: "Name assistance is not configured yet. Fill the field manually.",
  not_authorized: "Your account cannot use name assistance. Fill the field manually.",
  upstream_error: "The name service is unavailable right now. Try again, or fill the field manually."
};

export function nameAssistErrorMessage(code) {
  return ERROR_MESSAGES[code] || ERROR_MESSAGES.upstream_error;
}

async function errorCodeFrom(error) {
  const response = error?.context;
  const status = response?.status;
  try {
    if (response && typeof response.json === "function") {
      const body = await response.clone().json();
      if (typeof body?.code === "string" && ERROR_MESSAGES[body.code]) return body.code;
    }
  } catch {
    // Fall back to the status code.
  }
  if (status === 401 || status === 403) return "not_authorized";
  if (status === 429) return "rate_limited";
  if (status === 503) return "not_configured";
  if (status === 504) return "timeout";
  return "upstream_error";
}

export async function convertContactName(supabase, { target, source }) {
  const name = validNameSource(source);
  if (!name) return { ok: false, code: "invalid_name", message: nameAssistErrorMessage("invalid_name") };
  if (target !== "furigana" && target !== "alphabet") {
    return { ok: false, code: "invalid_name", message: nameAssistErrorMessage("invalid_name") };
  }
  try {
    const { data, error } = await supabase.functions.invoke("contact-name-convert", { body: { target, source: name } });
    if (error) {
      const code = await errorCodeFrom(error);
      return { ok: false, code, message: nameAssistErrorMessage(code) };
    }
    const value = typeof data?.value === "string" ? data.value.trim() : "";
    if (!value || value.length > NAME_ASSIST_LIMITS.maxResultLength) {
      return { ok: false, code: "invalid_result", message: nameAssistErrorMessage("invalid_result") };
    }
    return { ok: true, value };
  } catch {
    return { ok: false, code: "upstream_error", message: nameAssistErrorMessage("upstream_error") };
  }
}

export async function transcribeContactName(supabase, audio) {
  if (!audio || !audio.size) return { ok: false, code: "empty_audio", message: nameAssistErrorMessage("empty_audio") };
  if (audio.size > NAME_ASSIST_LIMITS.maxAudioBytes) {
    return { ok: false, code: "audio_too_large", message: nameAssistErrorMessage("audio_too_large") };
  }
  const extension = audioExtension(audio.type);
  if (!extension) return { ok: false, code: "unsupported_audio", message: nameAssistErrorMessage("unsupported_audio") };
  try {
    const body = new FormData();
    body.append("audio", audio, `recording.${extension}`);
    const { data, error } = await supabase.functions.invoke("contact-name-transcribe", { body });
    if (error) {
      const code = await errorCodeFrom(error);
      return { ok: false, code, message: nameAssistErrorMessage(code) };
    }
    const text = typeof data?.text === "string" ? data.text.trim() : "";
    if (!text) return { ok: false, code: "empty_transcript", message: nameAssistErrorMessage("empty_transcript") };
    return { ok: true, text: text.slice(0, NAME_ASSIST_LIMITS.maxNameLength) };
  } catch {
    return { ok: false, code: "upstream_error", message: nameAssistErrorMessage("upstream_error") };
  }
}
