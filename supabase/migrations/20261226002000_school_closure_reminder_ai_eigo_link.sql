-- Update the existing School Closure Reminder template in place. The template
-- identifier, subject, category, variable, and school assignments are retained.
-- The communications-dispatch Edge Function renders the dashboard URL as an
-- HTML link while sending the same bare URL in the plain-text part.
do $$
declare
  v_updated integer;
begin
  update public.communication_templates
  set body_template = replace($body$いつもお世話になっております。

来週は、下記の日程のレッスンがお休みとなります。

{{closure_dates_jp}}

お間違えのないよう、よろしくお願いいたします。

レッスンがお休みの日も、ぜひAI-EIGOで楽しく英語の学習を続けましょう！

https://ai-eigo.com/dashboard

Bee School$body$, E'\r', '')
  where template_key = 'school_closure_reminder'
    and subject_template = '来週のレッスン休講のお知らせ'
    and category = 'school_closures_holidays'
    and channel = 'email'
    and is_system
    and variable_keys = array['closure_dates_jp']::text[];
  get diagnostics v_updated = row_count;
  if v_updated <> 1 then
    raise exception 'Expected one existing School Closure Reminder template with unchanged metadata; found %.', v_updated;
  end if;
end;
$$;
