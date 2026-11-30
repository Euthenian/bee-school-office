-- Japanese closure notices for manual sends from Communication Center,
-- Student Profile, and Class Profile.
-- Apply after 20261116002000_ai_eigo_invitation_copy_refinement.sql.
-- Insert only: a row that already uses one of these keys is left unchanged.
-- The templates use no variables, so the existing validation, preview, and
-- send RPCs accept them without change. No automation refers to them, so they
-- are not system templates.

insert into public.communication_templates (
  template_key, name, description, communication_type, channel,
  subject_template, body_template, variable_keys, is_system, status
)
select
  t.template_key, t.name, t.description, t.template_key,
  'email'::public.communication_channel, t.subject_template,
  -- Keep LF paragraph breaks even if this file is checked out with CRLF.
  replace(t.body_template, E'\r', ''),
  '{}'::text[], false, 'active'
from (values
  (
    'no_lessons_this_week', 'No Lessons This Week',
    'Reminder that the school is closed this week, so there are no lessons.',
    '今週の休校について',
    'いつもお世話になっております。
BEE SCHOOLでございます。

念のためのご案内ですが、今週は休校日のため、レッスンはございません。

お間違いのないよう、ご確認をお願いいたします。

次回のレッスンでお待ちしております。

どうぞよろしくお願いいたします。
BEE SCHOOL'
  ),
  (
    'private_lesson_today', 'Your Private Lesson Today',
    'Reminder that today''s private lesson goes ahead although group lessons are closed.',
    '本日のプライベートレッスンについて',
    'いつもお世話になっております。
BEE SCHOOLでございます。

念のためのご案内です。

本日は学校カレンダー上では休校日となっておりますが、休講となるのはグループレッスンのみです。

プライベートレッスンは通常通り行っておりますので、本日もいつも通りお越しください。

お待ちしております。

どうぞよろしくお願いいたします。
BEE SCHOOL'
  ),
  (
    'private_lesson_this_week', 'Your Private Lesson This Week',
    'Reminder that this week''s private lesson goes ahead although group lessons are closed.',
    '今週のプライベートレッスンについて',
    'いつもお世話になっております。
BEE SCHOOLでございます。

念のためのご案内です。

今週のレッスン予定日は学校カレンダー上では休校日となっておりますが、休講となるのはグループレッスンのみです。

プライベートレッスンは通常通り行っておりますので、今週もいつも通りお越しください。

お待ちしております。

どうぞよろしくお願いいたします。
BEE SCHOOL'
  ),
  (
    'no_lessons_today', 'No Lessons Today',
    'Reminder that the school is closed today, so there are no lessons.',
    '本日の休校について',
    'いつもお世話になっております。
BEE SCHOOLでございます。

念のためのご案内ですが、本日は休校日のため、レッスンはございません。

お間違いのないよう、ご確認をお願いいたします。

次回のレッスンでお待ちしております。

どうぞよろしくお願いいたします。
BEE SCHOOL'
  )
) as t (template_key, name, description, subject_template, body_template)
on conflict (template_key) do nothing;
