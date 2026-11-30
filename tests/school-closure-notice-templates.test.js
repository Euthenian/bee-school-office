import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { selectClassEmailTemplates } from "../lib/class-mail.js";
import { renderTemplate } from "../lib/communication-templates.js";
import { createResendSenderClient } from "../lib/communications-worker.js";

const migration = readFileSync(
  new URL("../supabase/migrations/20261126001000_school_closure_notice_templates.sql", import.meta.url),
  "utf8"
);
const studentComposer = readFileSync(new URL("../components/StudentTemplateComposer.js", import.meta.url), "utf8");
const profileComposer = readFileSync(new URL("../components/StudentProfileEmailComposer.js", import.meta.url), "utf8");

const greeting = "いつもお世話になっております。\nBEE SCHOOLでございます。";
const closing = "どうぞよろしくお願いいたします。\nBEE SCHOOL";

// The approved copy, paragraph by paragraph.
const expected = {
  no_lessons_this_week: {
    name: "No Lessons This Week",
    subject: "今週の休校について",
    paragraphs: [
      greeting,
      "念のためのご案内ですが、今週は休校日のため、レッスンはございません。",
      "お間違いのないよう、ご確認をお願いいたします。",
      "次回のレッスンでお待ちしております。",
      closing
    ]
  },
  private_lesson_today: {
    name: "Your Private Lesson Today",
    subject: "本日のプライベートレッスンについて",
    paragraphs: [
      greeting,
      "念のためのご案内です。",
      "本日は学校カレンダー上では休校日となっておりますが、休講となるのはグループレッスンのみです。",
      "プライベートレッスンは通常通り行っておりますので、本日もいつも通りお越しください。",
      "お待ちしております。",
      closing
    ]
  },
  private_lesson_this_week: {
    name: "Your Private Lesson This Week",
    subject: "今週のプライベートレッスンについて",
    paragraphs: [
      greeting,
      "念のためのご案内です。",
      "今週のレッスン予定日は学校カレンダー上では休校日となっておりますが、休講となるのはグループレッスンのみです。",
      "プライベートレッスンは通常通り行っておりますので、今週もいつも通りお越しください。",
      "お待ちしております。",
      closing
    ]
  },
  no_lessons_today: {
    name: "No Lessons Today",
    subject: "本日の休校について",
    paragraphs: [
      greeting,
      "念のためのご案内ですが、本日は休校日のため、レッスンはございません。",
      "お間違いのないよう、ご確認をお願いいたします。",
      "次回のレッスンでお待ちしております。",
      closing
    ]
  }
};

// Reads the VALUES rows as the database would store them, including the
// migration's CR removal.
function readSeededTemplates(sql) {
  const values = sql.slice(sql.indexOf("from (values"), sql.indexOf(") as t ("));
  const literals = [...values.matchAll(/'((?:[^']|'')*)'/g)].map((match) => match[1].replaceAll("''", "'"));
  assert.equal(literals.length % 5, 0, "each VALUES row has five literals");
  const rows = [];
  for (let index = 0; index < literals.length; index += 5) {
    const [template_key, name, description, subject_template, body_template] = literals.slice(index, index + 5);
    rows.push({
      template_key, name, description, subject_template,
      body_template: body_template.replaceAll("\r", ""),
      communication_type: template_key, channel: "email", variable_keys: [], is_system: false, status: "active"
    });
  }
  return rows;
}

const seeded = readSeededTemplates(migration);

test("the migration seeds exactly the four approved templates in order", () => {
  assert.deepEqual(seeded.map((row) => row.template_key), Object.keys(expected));
  for (const row of seeded) {
    const copy = expected[row.template_key];
    assert.equal(row.name, copy.name);
    assert.equal(row.subject_template, copy.subject);
    assert.equal(row.body_template, copy.paragraphs.join("\n\n"), `${row.template_key} body matches the approved copy`);
    assert.ok(row.description.length > 0);
  }
});

test("the migration only inserts, keeps existing rows, and stores LF line breaks", () => {
  assert.match(migration, /on conflict \(template_key\) do nothing;/);
  assert.doesNotMatch(migration, /do update/i);
  assert.doesNotMatch(migration, /\bupdate public\.communication_templates\b/i);
  assert.doesNotMatch(migration, /\bdelete from\b/i);
  assert.doesNotMatch(migration, /\bcreate table\b/i);
  assert.match(migration, /replace\(t\.body_template, E'\\r', ''\)/);
  assert.match(migration, /'email'::public\.communication_channel/);
  assert.match(migration, /'\{\}'::text\[\], false, 'active'/);
});

test("subjects and bodies carry no Markdown markers or template variables", () => {
  for (const row of seeded) {
    for (const text of [row.subject_template, row.body_template]) {
      assert.doesNotMatch(text, /\*\*|__|^#|^\s*[-*] /m, `${row.template_key} has no Markdown`);
      assert.doesNotMatch(text, /\{\{|\}\}/, `${row.template_key} has no variables`);
      assert.doesNotMatch(text, /\r/);
    }
    assert.equal(renderTemplate(row.body_template, { student_name: "Hana" }), row.body_template);
    assert.equal(renderTemplate(row.subject_template, { student_name: "Hana" }), row.subject_template);
  }
});

test("the templates pass the selection rules used by Communication Center, Student Profile, and Class Profile", () => {
  const existing = [
    { template_key: "general_message", status: "active", channel: "email", variable_keys: ["recipient_name"] },
    { template_key: "student_departure_confirmation", status: "active", channel: "email", variable_keys: ["departure_month"] }
  ];
  const selectable = selectClassEmailTemplates([...existing, ...seeded]).map((template) => template.template_key);
  assert.deepEqual(selectable, ["general_message", ...Object.keys(expected)]);

  // Both student composers use the same shared rule as the class filter.
  for (const source of [studentComposer, profileComposer]) {
    assert.match(source, /selectStudentEmailTemplates\(data \|\| \[\]\)/);
  }
});

test("delivery keeps paragraph breaks in text and HTML without sending real email", async () => {
  const requests = [];
  const sender = createResendSenderClient(
    { apiKey: "test-key", from: "Bee School <office@example.test>" },
    async (url, init) => {
      requests.push({ url, payload: JSON.parse(init.body) });
      return new Response(JSON.stringify({ id: `fake-${requests.length}` }), { status: 200 });
    }
  );

  for (const row of seeded) {
    await sender.sendEmail({ recipient: "parent@example.test", subject: row.subject_template, body: row.body_template });
  }

  assert.equal(requests.length, seeded.length);
  requests.forEach(({ payload }, index) => {
    const row = seeded[index];
    assert.equal(payload.subject, row.subject_template);
    assert.equal(payload.text, row.body_template);
    assert.match(payload.html, /white-space: pre-wrap/);
    assert.ok(payload.html.includes(row.body_template), "HTML keeps the Japanese text and line breaks unchanged");
    assert.doesNotMatch(payload.html, /\*\*|<br|<p>/);
  });
});
