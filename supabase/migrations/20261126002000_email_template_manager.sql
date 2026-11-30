-- Email Template Manager: super admins create, edit, duplicate, activate and
-- deactivate templates in public.communication_templates through the existing
-- save RPC. Apply after 20261126001000_school_closure_notice_templates.sql.
-- No table, Edge Function, or delivery change. Sent emails keep their own
-- subject and body in public.communications, so editing a template never
-- changes history. Read access (RLS) is unchanged.

-- System templates are the ones an automation renders by key. For each, the
-- variables its automation fills in, and the ones it cannot do without.
-- lib/communication-templates.js mirrors this list for the editor.
create or replace function public.system_communication_template_rules_mvp(p_template_key text)
returns table (allowed_keys text[], required_keys text[])
language sql immutable set search_path = public, pg_temp as $$
  select r.allowed_keys, r.required_keys
  from (values
    ('trial_lesson_confirmation',
      array['recipient_name', 'prospect_name', 'student_name', 'student_japanese_name',
        'confirmed_date', 'confirmed_date_jp', 'confirmed_weekday_jp', 'confirmed_time',
        'course_name', 'school_name', 'lesson_type', 'teacher']::text[],
      array['confirmed_date_jp', 'confirmed_time']::text[]),
    ('no_show_follow_up',
      array['recipient_name', 'student_name']::text[],
      array[]::text[]),
    ('monthly_calendar_reminder',
      array['student_name', 'student_email', 'recipient_name', 'school_name']::text[],
      array[]::text[]),
    ('student_departure_confirmation',
      array['student_greeting_name', 'departure_month', 'last_billing_month',
        'student_name', 'recipient_name', 'student_email', 'school_name']::text[],
      array['departure_month', 'last_billing_month']::text[]),
    ('ai_eigo_student_invitation',
      array['student_name', 'school_name', 'invitation_link', 'expires_at']::text[],
      array['invitation_link']::text[])
  ) as r (template_key, allowed_keys, required_keys)
  where r.template_key = p_template_key
$$;
revoke all on function public.system_communication_template_rules_mvp(text)
  from public, anon, authenticated;

-- Mark exactly those five as system templates; every other row is custom.
update public.communication_templates t
set is_system = exists (select 1 from public.system_communication_template_rules_mvp(t.template_key))
where t.is_system is distinct from exists (
  select 1 from public.system_communication_template_rules_mvp(t.template_key)
);

-- Content rules for a template being created or edited. Returns the variables
-- used, in order of first use, to store as variable_keys.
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
    v_allowed := array['student_name', 'student_email', 'recipient_name', 'school_name'];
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

-- One RPC for create, edit, duplicate, activate and deactivate.
-- Create: p_template_id is null; the key is generated here; status defaults to active.
-- Update: a null argument keeps the stored value, so a status change sends only
-- p_status and an edit sends no status. Content is checked only when it changes.
drop function if exists public.save_student_email_template_mvp(uuid, text, text, text, text, text[], text);

create function public.save_student_email_template_mvp(
  p_template_id uuid,
  p_name text,
  p_subject text,
  p_body text,
  p_status text default null
) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_template public.communication_templates%rowtype;
  v_name text := btrim(p_name);
  -- Store LF line breaks and the exact {{name}} form automations replace.
  v_subject text := btrim(regexp_replace(replace(p_subject, E'\r', ''),
    '\{\{[[:space:]]*([a-z_]+)[[:space:]]*\}\}', '{{\1}}', 'g'), E' \t\n');
  v_body text := btrim(regexp_replace(replace(p_body, E'\r', ''),
    '\{\{[[:space:]]*([a-z_]+)[[:space:]]*\}\}', '{{\1}}', 'g'), E' \t\n');
  v_variables text[];
  v_id uuid;
begin
  if auth.uid() is null or not public.is_super_admin() then
    raise exception 'Only super admins can manage templates.';
  end if;
  if p_status is not null and p_status not in ('active', 'inactive') then
    raise exception 'Status must be active or inactive.';
  end if;
  if p_name is not null and (v_name = '' or length(v_name) > 200) then
    raise exception 'Template name is required and must be at most 200 characters.';
  end if;

  if p_template_id is null then
    if p_name is null or p_subject is null or p_body is null then
      raise exception 'Template name, email subject and message body are required.';
    end if;
    v_variables := public.check_communication_template_content_mvp(null, false, v_subject, v_body);
    insert into public.communication_templates (
      template_key, name, communication_type, channel, subject_template,
      body_template, variable_keys, is_system, status
    ) values (
      'custom_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12),
      v_name, 'custom', 'email', v_subject, v_body, v_variables, false,
      coalesce(p_status, 'active')
    ) returning id into v_id;
    return v_id;
  end if;

  select * into v_template from public.communication_templates
  where id = p_template_id and channel = 'email'
  for update;
  if not found then
    raise exception 'Email template not found.';
  end if;

  v_subject := coalesce(v_subject, v_template.subject_template);
  v_body := coalesce(v_body, v_template.body_template);
  v_variables := v_template.variable_keys;
  if v_subject is distinct from v_template.subject_template
    or v_body is distinct from v_template.body_template then
    v_variables := public.check_communication_template_content_mvp(
      v_template.template_key, v_template.is_system, v_subject, v_body
    );
  end if;

  if v_template.is_system and v_template.status = 'active' and p_status = 'inactive' then
    raise exception 'System templates cannot be deactivated. Their automations depend on them.';
  end if;

  update public.communication_templates
  set name = coalesce(v_name, v_template.name),
      subject_template = v_subject,
      body_template = v_body,
      variable_keys = v_variables,
      status = coalesce(p_status, v_template.status)
  where id = v_template.id;
  return v_template.id;
end;
$$;
revoke all on function public.save_student_email_template_mvp(uuid, text, text, text, text)
  from public, anon;
grant execute on function public.save_student_email_template_mvp(uuid, text, text, text, text)
  to authenticated;

-- Keys are referenced by history and automation, and rows are never deleted,
-- whoever writes: archive a template by deactivating it.
create or replace function public.protect_communication_template_rows()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' then
    if new.template_key is distinct from old.template_key then
      raise exception 'Communication template keys cannot be changed.';
    end if;
    return new;
  end if;
  raise exception 'Communication templates cannot be deleted. Deactivate the template instead.';
end;
$$;
revoke all on function public.protect_communication_template_rows() from public, anon, authenticated;

drop trigger if exists communication_templates_keep_key on public.communication_templates;
create trigger communication_templates_keep_key
before update of template_key on public.communication_templates
for each row execute function public.protect_communication_template_rows();

drop trigger if exists communication_templates_no_delete on public.communication_templates;
create trigger communication_templates_no_delete
before delete on public.communication_templates
for each row execute function public.protect_communication_template_rows();

drop trigger if exists communication_templates_no_truncate on public.communication_templates;
create trigger communication_templates_no_truncate
before truncate on public.communication_templates
for each statement execute function public.protect_communication_template_rows();

notify pgrst, 'reload schema';
