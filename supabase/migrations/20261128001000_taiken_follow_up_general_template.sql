-- Manual follow-up for trial lesson prospects. Keep the key stable so reruns
-- never create a second template, and leave existing manager edits intact.
insert into public.communication_templates (
  template_key, name, description, communication_type, channel,
  subject_template, body_template, variable_keys, is_system, status
)
values (
  'taiken_follow_up_general',
  'Taiken Follow up General',
  'General follow-up after a trial lesson.',
  'custom',
  'email'::public.communication_channel,
  '本日はありがとうございました（Bee Language School）',
  '{{recipient_name}}様

本日はBee Language Schoolにお越しいただき、誠にありがとうございました。
レッスンはお楽しみいただけましたでしょうか。

当スクールは、駅からすぐの便利な場所にあり、多くの方々から高い評価と温かい口コミをいただいております。
また、業界内でも非常にリーズナブルな料金で、日本語を話す経験豊富な講師が丁寧にサポートいたします。

次回の体験レッスンのご希望日時がございましたら、ぜひいくつか候補をお知らせください。
またお会いできるのを楽しみにしております。

引き続きどうぞよろしくお願い申し上げます。',
  array['recipient_name']::text[],
  false,
  'active'
)
on conflict (template_key) do nothing;
