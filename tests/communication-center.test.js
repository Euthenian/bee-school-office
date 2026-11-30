import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  fetchCommunicationTemplates,
  previewStudentProfileEmail,
  previewStudentTemplateCommunication,
  saveCommunicationTemplate,
  sendStudentProfileEmail,
  sendStudentTemplateCommunication
} from "../lib/data.js";

const migration = readFileSync(new URL("../supabase/migrations/20261009001000_communication_center_templates.sql", import.meta.url), "utf8");
const composer = readFileSync(new URL("../components/StudentTemplateComposer.js", import.meta.url), "utf8");
const wrapper = readFileSync(new URL("../components/CommunicationComposer.js", import.meta.url), "utf8");
const center = readFileSync(new URL("../app/(app)/communications/page.js", import.meta.url), "utf8");
const profile = readFileSync(new URL("../app/(app)/students/profile/page.js", import.meta.url), "utf8");
const profileComposer = readFileSync(new URL("../components/StudentProfileEmailComposer.js", import.meta.url), "utf8");
const profileMigration = readFileSync(new URL("../supabase/migrations/20261112001000_student_profile_email_drafts.sql", import.meta.url), "utf8");

test("active email templates are selectable and inactive templates are rejected by the server", async () => {
  const query = { select: () => query, eq: () => query, order: () => query };
  const supabase = { from(table) { assert.equal(table, "communication_templates"); return query; } };
  assert.equal(await fetchCommunicationTemplates(supabase), query);
  assert.match(composer, /selectStudentEmailTemplates\(data \|\| \[\]\)/);
  assert.match(migration, /where template_key = p_template_key and status = 'active' and channel = 'email'/);
  assert.match(migration, /raise exception 'Active email template not found\.'/);
});

test("name and recipient are derived from student rows with a deterministic valid primary-email rule", () => {
  assert.match(migration, /concat_ws\(' ', nullif\(btrim\(v_student\.first_name\)/);
  assert.match(migration, /v_student\.legacy_japanese_name/);
  assert.match(migration, /v_student\.preferred_name/);
  assert.match(migration, /c\.contact_type = 'email'/);
  assert.match(migration, /order by c\.is_primary desc, c\.created_at asc, c\.id asc/);
  assert.match(migration, /raise exception 'No valid email recipient'/);
});

test("unknown, undeclared, malformed and missing variables fail before preview or send", () => {
  assert.match(migration, /v_key not in \('student_name', 'student_email', 'recipient_name', 'school_name'\)/);
  assert.match(migration, /or not v_key = any\(p_variable_keys\)/);
  assert.match(migration, /raise exception 'Malformed template variable\.'/);
  assert.match(migration, /raise exception 'Missing template variable: %'/);
  assert.match(migration, /perform public\.validate_student_email_template_mvp\(/);
});

test("browser preview/send pass only template key and student ID; send resolves again", async () => {
  const calls = [];
  const supabase = { rpc(name, args) { calls.push({ name, args }); return { data: "ok", error: null }; } };
  await previewStudentTemplateCommunication(supabase, "welcome_enrollment", "student-1");
  await sendStudentTemplateCommunication(supabase, "welcome_enrollment", "student-1");
  assert.deepEqual(calls, [
    { name: "preview_student_email_template_mvp", args: { p_template_key: "welcome_enrollment", p_student_id: "student-1" } },
    { name: "send_student_email_template_mvp", args: { p_template_key: "welcome_enrollment", p_student_id: "student-1" } }
  ]);
  assert.match(migration, /v_message := public\.resolve_student_email_template_mvp\(p_template_key, p_student_id\)/);
  assert.doesNotMatch(composer, /queueCommunication\(/);
});

test("queue stores the server-resolved snapshot in existing communications history", () => {
  assert.match(migration, /return public\.queue_communication_mvp\(/);
  assert.match(migration, /v_message->>'recipient', v_message->>'subject', v_message->>'body'/);
  assert.match(center, /setHistoryVersion\(\(current\) => current \+ 1\)/);
  assert.match(center, /fetchCommunications/);
});

test("only super admins may create or edit templates; keys remain stable", async () => {
  const managerMigration = readFileSync(new URL("../supabase/migrations/20261126002000_email_template_manager.sql", import.meta.url), "utf8");
  const calls = [];
  const supabase = { rpc(name, args) { calls.push({ name, args }); return { data: "id", error: null }; } };
  await saveCommunicationTemplate(supabase, {
    id: null, name: "Welcome", subject_template: "Hello", body_template: "Welcome", status: "inactive"
  });
  assert.equal(calls[0].name, "save_student_email_template_mvp");
  assert.equal(calls[0].args.p_status, "inactive");
  assert.equal("p_template_key" in calls[0].args, false);
  assert.match(managerMigration, /not public\.is_super_admin\(\)/);
  assert.match(managerMigration, /raise exception 'Communication template keys cannot be changed\.'/);
  assert.doesNotMatch(managerMigration, /delete from public\.communication_templates/i);
});

test("profile uses an isolated editable composer while shared communication workflows stay intact", () => {
  assert.match(profile, /<StudentProfileEmailComposer/);
  assert.match(profile, /studentId=\{student\.id\}/);
  assert.match(center, /<CommunicationComposer context=\{\{ studentId, studentTemplateMode: true \}\}/);
  assert.match(wrapper, /context\?\.studentTemplateMode \|\| \(context\?\.studentId && !context\?\.trialLessonId\)/);
  assert.match(wrapper, /LegacyCommunicationComposer/);
  assert.doesNotMatch(composer, /previewStudentProfileEmail|sendStudentProfileEmail/);
});

test("editable profile draft previews exact Japanese text and queues it once to the parent email", async () => {
  const calls = [];
  const queued = [];
  const previews = new Map();
  let recipient = "parent@example.test";
  const supabase = {
    rpc(name, args) {
      calls.push({ name, args });
      if (name === "preview_student_email_template_mvp") {
        return { data: { recipient, subject: "Hello Hana", body: "Dear Hana" }, error: null };
      }
      if (name === "preview_student_profile_email_mvp") {
        const id = `preview-${previews.size + 1}`;
        previews.set(id, { recipient, subject: args.p_subject, body: args.p_body });
        return { data: { preview_id: id, ...previews.get(id) }, error: null };
      }
      const saved = previews.get(args.p_preview_id);
      if (saved.recipient !== recipient) return { data: null, error: new Error("Recipient changed since preview. Preview the message again.") };
      if (!saved.communicationId) {
        saved.communicationId = "queued-1";
        queued.push({ recipient: saved.recipient, subject: saved.subject, body: saved.body });
      }
      return { data: saved.communicationId, error: null };
    }
  };

  const template = await previewStudentTemplateCommunication(supabase, "welcome_enrollment", "student-1");
  assert.deepEqual({ subject: template.data.subject, body: template.data.body }, { subject: "Hello Hana", body: "Dear Hana" });
  const subject = "\u82b1\u3055\u3093\u3078";
  const body = "\u4fdd\u8b77\u8005\u3055\u307e\n\u4f53\u9a13\u30ec\u30c3\u30b9\u30f3\u3092\u3042\u308a\u304c\u3068\u3046\u3054\u3056\u3044\u307e\u3057\u305f\u3002";
  const preview = await previewStudentProfileEmail(supabase, {
    templateKey: "welcome_enrollment", studentId: "student-1", subject, body
  });
  assert.deepEqual({ recipient: preview.data.recipient, subject: preview.data.subject, body: preview.data.body }, {
    recipient: "parent@example.test", subject, body
  });
  const firstSend = await sendStudentProfileEmail(supabase, preview.data.preview_id);
  const retry = await sendStudentProfileEmail(supabase, preview.data.preview_id);
  assert.equal(firstSend.data, retry.data);
  assert.deepEqual(queued, [{ recipient: "parent@example.test", subject, body }]);
  assert.deepEqual(calls.at(-1).args, { p_preview_id: preview.data.preview_id });

  const secondPreview = await previewStudentProfileEmail(supabase, {
    templateKey: "welcome_enrollment", studentId: "student-1", subject, body
  });
  recipient = "guardian@example.test";
  const changed = await sendStudentProfileEmail(supabase, secondPreview.data.preview_id);
  assert.match(changed.error.message, /Recipient changed since preview/);
  assert.equal(queued.length, 1);
});

test("profile preview is invalidated by edits, and server SQL locks and consumes one preview", () => {
  assert.match(profileComposer, /function changeDraft\([\s\S]*?setPreview\(null\)/);
  assert.match(profileComposer, /function changeTemplate\([\s\S]*?setPreview\(null\)/);
  assert.match(profileComposer, /previewRequestRef\.current/);
  assert.match(profileComposer, /sendLockRef\.current = true/);
  assert.match(profileMigration, /where id = p_preview_id for update/);
  assert.match(profileMigration, /if v_preview\.queued_communication_id is not null then\s+return v_preview\.queued_communication_id/);
  assert.match(profileMigration, /v_preview\.subject, v_preview\.body, v_preview\.template_key/);
  assert.match(profileMigration, /Recipient changed since preview/);
  assert.match(profileMigration, /public\.can_manage_school\(v_preview\.school_id\)/);
  assert.doesNotMatch(profileMigration, /update public\.communication_templates/i);
});
