import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildTrialLessonTemplateDraft,
  selectStudentEmailTemplates,
  selectTrialLessonEmailTemplates
} from "../lib/communication-templates.js";

const migration = readFileSync(new URL("../supabase/migrations/20261128001000_taiken_follow_up_general_template.sql", import.meta.url), "utf8");
const singleComposer = readFileSync(new URL("../components/CommunicationComposer.js", import.meta.url), "utf8");
const trialPage = readFileSync(new URL("../app/(app)/trial-lessons/page.js", import.meta.url), "utf8");
const subject = "本日はありがとうございました（Bee Language School）";
const body = migration.match(/'(\{\{recipient_name\}\}様[\s\S]*?)',\s*array\['recipient_name'\]/)?.[1].replace(/\r/g, "");
const template = {
  id: "template-1", template_key: "taiken_follow_up_general", name: "Taiken Follow up General",
  subject_template: subject, body_template: body, variable_keys: ["recipient_name"],
  communication_type: "custom", channel: "email", is_system: false, status: "active"
};

function lesson(recipientName, participantName) {
  return {
    prospects: {
      japanese_name: recipientName,
      alphabet_name: "Parent Name",
      prospect_contacts: [{ contact_type: "email", value: "parent@example.test", is_primary: true }]
    },
    trial_lesson_participants: [{ japanese_name: participantName, converted_student_id: null }]
  };
}

test("the migration seeds one active editable custom template with the supplied Japanese copy", () => {
  assert.match(migration, /'taiken_follow_up_general'/);
  assert.match(migration, /'Taiken Follow up General'/);
  assert.match(migration, /'custom',\s*'email'::public\.communication_channel/);
  assert.match(migration, /array\['recipient_name'\]::text\[],\s*false,\s*'active'/);
  assert.match(migration, /on conflict \(template_key\) do nothing/);
  assert.ok(body);
  assert.equal(body.split("\n\n").length, 5);
  assert.match(body, /本日はBee Language Schoolにお越しいただき、誠にありがとうございました。\nレッスンはお楽しみいただけましたでしょうか。/);
  assert.match(body, /引き続きどうぞよろしくお願い申し上げます。$/);
});

test("one database row appears in every compatible selector without a hardcoded trial list", () => {
  const rows = [template, { ...template, id: "inactive", template_key: "inactive", status: "inactive" },
    { ...template, id: "system", template_key: "system", is_system: true }];
  assert.deepEqual(selectStudentEmailTemplates(rows).map((row) => row.template_key), ["taiken_follow_up_general", "system"]);
  assert.deepEqual(selectTrialLessonEmailTemplates(rows).map((row) => row.template_key), ["taiken_follow_up_general", "system"]);
  assert.match(singleComposer, /selectTrialLessonEmailTemplates\(templates\)/);
  assert.match(trialPage, /selectTrialLessonEmailTemplates\(templates\)/);
  assert.doesNotMatch(singleComposer, /communicationMessageTypes\.map/);
  assert.doesNotMatch(trialPage, /communicationMessageTypes\.map/);
  assert.match(singleComposer, /subject: initial\.subject_template/);
  assert.match(trialPage, /subject: initial\.subject_template/);
});

test("trial prospect recipient names resolve without a registered student and keep paragraph breaks", () => {
  const first = buildTrialLessonTemplateDraft(template, lesson("佐藤保護者", "佐藤花子"));
  const second = buildTrialLessonTemplateDraft(template, lesson("鈴木保護者", "鈴木太郎"));
  assert.equal(first.error, "");
  assert.equal(first.subject, subject);
  assert.equal(first.templateKey, "taiken_follow_up_general");
  assert.match(first.body, /^佐藤保護者様\n\n本日はBee Language School/);
  assert.match(second.body, /^鈴木保護者様\n\n本日はBee Language School/);
  assert.doesNotMatch(first.body, /佐藤花子|Parent Name|\{\{|\}\}/);
  assert.equal(first.body.split("\n\n").length, 5);
});

test("custom trial drafts reject missing names and unresolved or unsupported variables", () => {
  const withoutRecipientName = lesson("", "佐藤花子");
  withoutRecipientName.prospects.alphabet_name = "";
  assert.match(buildTrialLessonTemplateDraft(template, withoutRecipientName).error, /Missing recipient value/);
  assert.match(buildTrialLessonTemplateDraft(template, lesson("佐藤保護者", "佐藤花子"), { body: "{{unknown}}様" }).error, /Unsupported/);
  assert.match(buildTrialLessonTemplateDraft(template, lesson("佐藤保護者", "佐藤花子"), { body: "{{recipient_name}様" }).error, /Unresolved/);
  const participantName = buildTrialLessonTemplateDraft(template, lesson("佐藤保護者", "佐藤花子"), { body: "{{student_name}}様" });
  assert.equal(participantName.body, "佐藤花子様");
});
