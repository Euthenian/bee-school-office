-- Allow custom templates to use variables resolved from Trial Lessons records.
-- Student and class selectors still accept only their four recipient variables.
-- No template rows or historical emails are changed.

create or replace function public.check_communication_template_content_mvp(
  p_template_key text, p_is_system boolean, p_subject text, p_body text
) returns text[]
language plpgsql stable set search_path = public, pg_temp as $$
declare
  v_allowed text[];
  v_required text[];
  v_used text[] := array[]::text[];
  v_key text;
  v_cta_line bigint;
  v_cta_count bigint;
  v_link_line bigint;
  v_link_count bigint;
begin
  if nullif(btrim(coalesce(p_subject, '')), '') is null
    or nullif(btrim(coalesce(p_body, '')), '') is null then
    raise exception 'Email subject and message body are required.';
  end if;
  if p_subject ~ '[\r\n]' then
    raise exception 'Email subject must be a single line.';
  end if;
  if length(p_subject) > 500 or length(p_body) > 100000 then
    raise exception 'Email subject or message body is too long.';
  end if;

  if p_is_system then
    select r.allowed_keys, r.required_keys into v_allowed, v_required
    from public.system_communication_template_rules_mvp(p_template_key) r;
    if v_allowed is null then
      raise exception 'System template % has no variable rules.', p_template_key;
    end if;
  else
    v_allowed := array['student_name', 'student_email', 'recipient_name', 'school_name',
      'prospect_name', 'student_japanese_name', 'confirmed_date', 'confirmed_date_jp',
      'confirmed_weekday_jp', 'confirmed_time', 'course_name', 'lesson_type', 'teacher'];
    v_required := array[]::text[];
  end if;

  -- Automations replace only the exact {{name}} form.
  if regexp_replace(p_subject || E'\n' || p_body, '\{\{[a-z_]+\}\}', '', 'g') ~ '\{\{|\}\}' then
    raise exception 'Malformed variable. Write variables exactly as {{name}}, for example {{student_name}}.';
  end if;
  for v_key in
    select m[1] from regexp_matches(p_subject || E'\n' || p_body, '\{\{([a-z_]+)\}\}', 'g') m
  loop
    if not v_key = any(v_allowed) then
      raise exception 'Unsupported variable {{%}}. This template can use: %.', v_key,
        (select string_agg('{{' || a || '}}', ', ') from unnest(v_allowed) a);
    end if;
    if not v_key = any(v_used) then
      v_used := v_used || v_key;
    end if;
  end loop;
  foreach v_key in array v_required loop
    if not v_key = any(v_used) then
      raise exception 'This system template must keep {{%}}. Its automation fills it in.', v_key;
    end if;
  end loop;

  -- The invitation email builds its button from one CTA line followed by the
  -- link on its own line (renderAiEigoInvitationHtml in lib/communications-worker.js).
  if p_template_key = 'ai_eigo_student_invitation' then
    select
      min(t.n) filter (where t.line in ('[CTA: 利用を開始する]', '[利用を開始する]')),
      count(*) filter (where t.line in ('[CTA: 利用を開始する]', '[利用を開始する]')),
      min(t.n) filter (where t.line = '{{invitation_link}}'),
      count(*) filter (where t.line = '{{invitation_link}}')
    into v_cta_line, v_cta_count, v_link_line, v_link_count
    from (
      select btrim(s.raw, E' \t' || chr(12288)) as line, s.n
      from regexp_split_to_table(p_body, E'\n') with ordinality as s (raw, n)
    ) t;
    if v_cta_count <> 1 or v_link_count <> 1 or v_link_line <= v_cta_line
      or array_length(string_to_array(p_body, '{{invitation_link}}'), 1) <> 2 then
      raise exception 'The invitation must keep one [CTA: 利用を開始する] line, followed later by {{invitation_link}} on its own line.';
    end if;
  end if;

  -- Same check the monthly automation makes before every run.
  if p_template_key = 'monthly_calendar_reminder'
    and exists (select 1 from public.monthly_calendar_reminder_settings s where s.enabled)
    and (p_body like '%[Calendar URL]%' or p_body !~* 'https?://[^[:space:]]+') then
    raise exception 'The monthly calendar automation is enabled, so the message must keep the official calendar link.';
  end if;

  return v_used;
end;
$$;
revoke all on function public.check_communication_template_content_mvp(text, boolean, text, text)
  from public, anon, authenticated;

-- Manual sends must still see an active template at the moment the message is
-- queued, including when another admin deactivates it after a composer opens.
create or replace function public.require_active_manual_email_template_mvp()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if new.channel = 'email' and new.source = 'manual'
    and nullif(btrim(new.template_key), '') is not null
    and not exists (
      select 1 from public.communication_templates t
      where t.template_key = new.template_key and t.channel = 'email' and t.status = 'active'
    ) then
    raise exception 'Active email template not found.';
  end if;
  return new;
end;
$$;
revoke all on function public.require_active_manual_email_template_mvp()
  from public, anon, authenticated;

drop trigger if exists communications_require_active_manual_template on public.communications;
create trigger communications_require_active_manual_template
before insert on public.communications
for each row execute function public.require_active_manual_email_template_mvp();
