-- Persist and validate template assignments without changing existing settings,
-- template content, automation activation, or Cron jobs.

-- Existing monthly history index filters by the former fixed template key.
-- Selected custom keys must remain efficient for both counts and the UI list.
create index if not exists monthly_calendar_history_type_idx
on public.communications (organization_id, idempotency_key)
where communication_type = 'monthly_calendar_reminder' and source = 'automated';
create index if not exists monthly_calendar_history_recent_idx
on public.communications (organization_id, created_at desc)
where communication_type = 'monthly_calendar_reminder' and source = 'automated';

create or replace function public.save_monthly_calendar_reminder_settings(
  p_organization_id uuid, p_enabled boolean, p_scheduled_day integer,
  p_scheduled_time time without time zone, p_template_key text
) returns public.monthly_calendar_reminder_settings
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_row public.monthly_calendar_reminder_settings%rowtype;
  v_template public.communication_templates%rowtype;
begin
  if auth.uid() is null or not (
    public.is_super_admin() or public.has_org_role(
      p_organization_id, array['franchise_owner']::public.membership_role[]
    )
  ) then raise exception 'Administrator permission required.'; end if;
  if p_enabled is null then raise exception 'Enabled state is required.'; end if;
  if (p_scheduled_day is null) <> (p_scheduled_time is null)
    or (p_scheduled_day is not null and p_scheduled_day not between 1 and 28) then
    raise exception 'Choose a day from 1 to 28 and a Japan time, or leave both unset.';
  end if;
  if p_enabled and p_scheduled_day is null then
    raise exception 'Set a schedule before enabling the automation.';
  end if;
  select * into v_template from public.communication_templates
  where template_key = p_template_key for share;
  if not found or v_template.channel <> 'email'
    or v_template.category <> 'general_communication'
    or v_template.subcategory <> 'calendar_updates'
    or not v_template.variable_keys <@ array[
      'student_name', 'student_email', 'recipient_name', 'school_name']::text[] then
    raise exception 'Choose a compatible calendar email template.';
  end if;
  perform public.validate_student_email_template_mvp(
    v_template.subject_template, v_template.body_template, v_template.variable_keys);
  if p_enabled and (v_template.status <> 'active'
    or v_template.body_template like '%[Calendar URL]%'
    or v_template.body_template !~* 'https?://[^[:space:]]+') then
    raise exception 'Activate the calendar template with a verified URL before enabling.';
  end if;
  select * into v_row from public.monthly_calendar_reminder_settings
  where organization_id = p_organization_id for update;
  if found and v_row.template_key is distinct from p_template_key
    and v_row.run_month = to_char(clock_timestamp() at time zone 'Asia/Tokyo', 'YYYY-MM')
    and v_row.last_execution_at is not null and v_row.run_completed_at is null then
    raise exception 'Wait for the current calendar run to complete before changing its template.';
  end if;
  insert into public.monthly_calendar_reminder_settings as s (
    organization_id, enabled, scheduled_day, scheduled_time, template_key
  ) values (p_organization_id, p_enabled, p_scheduled_day, p_scheduled_time, p_template_key)
  on conflict (organization_id) do update set
    enabled = excluded.enabled, scheduled_day = excluded.scheduled_day,
    scheduled_time = excluded.scheduled_time, template_key = excluded.template_key,
    updated_at = now()
  returning * into v_row;
  return v_row;
end;
$$;
revoke all on function public.save_monthly_calendar_reminder_settings(uuid, boolean, integer, time without time zone, text)
  from public, anon;
grant execute on function public.save_monthly_calendar_reminder_settings(uuid, boolean, integer, time without time zone, text)
  to authenticated;

-- Keep callers using the original four-argument RPC working, without resetting
-- their previously selected template.
create or replace function public.save_monthly_calendar_reminder_settings(
  p_organization_id uuid, p_enabled boolean, p_scheduled_day integer,
  p_scheduled_time time without time zone
) returns public.monthly_calendar_reminder_settings
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  return public.save_monthly_calendar_reminder_settings(
    p_organization_id, p_enabled, p_scheduled_day, p_scheduled_time,
    coalesce((select template_key from public.monthly_calendar_reminder_settings
      where organization_id = p_organization_id), 'monthly_calendar_reminder')
  );
end;
$$;
revoke all on function public.save_monthly_calendar_reminder_settings(uuid, boolean, integer, time without time zone)
  from public, anon;
grant execute on function public.save_monthly_calendar_reminder_settings(uuid, boolean, integer, time without time zone)
  to authenticated;

-- A template can be edited while selected only when it remains compatible.
-- Active automations also require a deliverable template after each edit.
create or replace function public.guard_email_automation_template_mvp()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if exists (select 1 from public.monthly_calendar_reminder_settings s
      where s.template_key = old.template_key) then
    perform public.validate_student_email_template_mvp(
      new.subject_template, new.body_template, new.variable_keys);
    if new.channel <> 'email' or new.category <> 'general_communication'
      or new.subcategory <> 'calendar_updates'
      or not new.variable_keys <@ array[
        'student_name', 'student_email', 'recipient_name', 'school_name']::text[] then
      raise exception 'This template is assigned to Monthly Calendar Reminder and must remain compatible.';
    end if;
    if exists (select 1 from public.monthly_calendar_reminder_settings s
        where s.template_key = old.template_key and s.enabled)
      and (new.status <> 'active' or new.body_template like '%[Calendar URL]%'
        or new.body_template !~* 'https?://[^[:space:]]+') then
      raise exception 'The enabled monthly reminder requires an active template with a calendar URL.';
    end if;
  end if;
  if exists (select 1 from public.school_closure_reminder_settings s
      where s.template_key = old.template_key) then
    if new.channel <> 'email' or new.category <> 'school_closures_holidays'
      or new.variable_keys <> array['closure_dates_jp']::text[] then
      raise exception 'This template is assigned to School Closure Reminder and must keep {{closure_dates_jp}}.';
    end if;
    if (new.subject_template || E'\n' || new.body_template) not like '%{{closure_dates_jp}}%'
      or regexp_replace(new.subject_template || E'\n' || new.body_template,
        '\{\{closure_dates_jp\}\}', '', 'g') ~ '\{\{|\}\}' then
      raise exception 'School closure template has unresolved variables.';
    end if;
    if new.status <> 'active' and exists (
      select 1 from public.school_closure_reminder_settings s
      where s.template_key = old.template_key and s.enabled) then
      raise exception 'An enabled school closure reminder requires an active template.';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_email_automation_template_mvp() from public, anon, authenticated;
drop trigger if exists guard_email_automation_template_mvp on public.communication_templates;
create trigger guard_email_automation_template_mvp before update on public.communication_templates
for each row execute function public.guard_email_automation_template_mvp();

-- The existing school settings RPC remains unchanged. This trigger enforces
-- exact closure variables for every new or changed assignment, including
-- disabled schools, and holds a template lock until the settings save commits.
create or replace function public.validate_school_closure_assignment_mvp()
returns trigger language plpgsql set search_path = public, pg_temp as $$
declare
  v_template public.communication_templates%rowtype;
begin
  select * into v_template from public.communication_templates
  where template_key = new.template_key for share;
  if not found or v_template.status <> 'active' or v_template.channel <> 'email'
    or v_template.category <> 'school_closures_holidays'
    or v_template.variable_keys <> array['closure_dates_jp']::text[]
    or (v_template.subject_template || E'\n' || v_template.body_template) not like '%{{closure_dates_jp}}%'
    or regexp_replace(v_template.subject_template || E'\n' || v_template.body_template,
      '\{\{closure_dates_jp\}\}', '', 'g') ~ '\{\{|\}\}' then
    raise exception 'Choose an active school closure template with only {{closure_dates_jp}}.';
  end if;
  return new;
end;
$$;
revoke all on function public.validate_school_closure_assignment_mvp() from public, anon, authenticated;
drop trigger if exists validate_school_closure_assignment_mvp on public.school_closure_reminder_settings;
create trigger validate_school_closure_assignment_mvp
before insert or update of template_key on public.school_closure_reminder_settings
for each row execute function public.validate_school_closure_assignment_mvp();

-- Counts and dispatch guards follow the automation type, not one template key.
create or replace function public.monthly_calendar_reminder_status(p_organization_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_settings public.monthly_calendar_reminder_settings%rowtype;
  v_sent integer; v_failed integer; v_skipped integer; v_review integer;
begin
  if auth.uid() is null or not (
    public.is_super_admin() or public.has_org_role(
      p_organization_id, array['franchise_owner']::public.membership_role[]
    )
  ) then raise exception 'Administrator permission required.'; end if;
  select * into v_settings from public.monthly_calendar_reminder_settings
  where organization_id = p_organization_id;
  select count(*) filter (where delivery_status = 'sent'),
    count(*) filter (where delivery_status = 'failed'),
    count(*) filter (where delivery_status = 'skipped')
    into v_sent, v_failed, v_skipped
  from public.communications c
  where c.organization_id = p_organization_id
    and c.communication_type = 'monthly_calendar_reminder'
    and c.source = 'automated'
    and left(c.idempotency_key, length('monthly_calendar:' || coalesce(v_settings.run_month, '') || ':'))
      = 'monthly_calendar:' || coalesce(v_settings.run_month, '') || ':';
  select count(*) into v_review
  from public.communication_integration_actions a
  join public.communications c on c.id = a.communication_id
  where c.organization_id = p_organization_id
    and c.communication_type = 'monthly_calendar_reminder'
    and c.source = 'automated'
    and left(c.idempotency_key, length('monthly_calendar:' || coalesce(v_settings.run_month, '') || ':'))
      = 'monthly_calendar:' || coalesce(v_settings.run_month, '') || ':'
    and a.status = 'pending' and a.claim_token is not null
    and a.claim_expires_at < now();
  return jsonb_build_object(
    'enabled', coalesce(v_settings.enabled, false),
    'template_key', coalesce(v_settings.template_key, 'monthly_calendar_reminder'),
    'scheduled_day', v_settings.scheduled_day, 'scheduled_time', v_settings.scheduled_time,
    'last_execution_at', v_settings.last_execution_at, 'run_month', v_settings.run_month,
    'run_completed_at', v_settings.run_completed_at,
    'recipient_count', coalesce(v_settings.recipient_count, 0),
    'sent_count', v_sent, 'failed_count', v_failed, 'skipped_count', v_skipped,
    'review_count', v_review
  );
end;
$$;
revoke all on function public.monthly_calendar_reminder_status(uuid) from public, anon;
grant execute on function public.monthly_calendar_reminder_status(uuid) to authenticated;

create or replace function public.claim_communication_integration_actions(p_limit integer default 25)
returns setof public.communication_integration_actions
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Service role required.'; end if;
  if p_limit is null or p_limit not between 1 and 100 then
    raise exception 'Claim limit must be between 1 and 100.';
  end if;
  return query with next_actions as (
    select a.id from public.communication_integration_actions a
    where a.status = 'pending' and a.claim_token is null
      and (a.communication_id is null or not exists (
        select 1 from public.communications c
        left join public.monthly_calendar_reminder_settings m
          on m.organization_id = c.organization_id
        left join public.school_closure_reminder_settings s
          on s.school_id = c.school_id and s.organization_id = c.organization_id
        where c.id = a.communication_id and c.source = 'automated'
          and ((c.communication_type = 'monthly_calendar_reminder' and not coalesce(m.enabled, false))
            or (c.communication_type = 'school_closure_reminder' and not coalesce(s.enabled, false)))
      ))
    order by a.created_at, a.id limit p_limit for update skip locked
  )
  update public.communication_integration_actions a
  set claim_token = gen_random_uuid(), claim_expires_at = clock_timestamp() + interval '15 minutes',
    last_attempt_at = clock_timestamp()
  from next_actions n where a.id = n.id returning a.*;
end;
$$;
revoke all on function public.claim_communication_integration_actions(integer) from public, anon, authenticated;
grant execute on function public.claim_communication_integration_actions(integer) to service_role;

notify pgrst, 'reload schema';
-- Permit custom closure templates to use the variable resolved only by the closure worker.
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
      'confirmed_weekday_jp', 'confirmed_time', 'course_name', 'lesson_type', 'teacher', 'closure_dates_jp'];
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


-- Include the already deployed closure scheduler in the read-only status overview.
create or replace function public.get_bee_automation_cron_overview_mvp()
returns table (
  automation_key text,
  cron_state text,
  schedule_utc text,
  last_run_at timestamptz,
  last_trigger_result text
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_job record;
  v_job_id bigint;
  v_active boolean;
begin
  if auth.uid() is null or not (
    public.is_super_admin()
    or exists (
      select 1 from public.organization_memberships om
      where om.profile_id = auth.uid() and om.role = 'franchise_owner'
    )
  ) then
    raise exception 'Organization administrator permission required.';
  end if;

  for v_job in
    select * from (values
      ('school_closure_reminder', 'school-closure-reminder'),
      ('monthly_calendar_reminder', 'monthly-calendar-reminder'),
      ('communications_dispatch', 'communications-dispatch'),
      ('gmail_trial_booking_poll', 'gmail-trial-booking-poll'),
      ('gmail_financial_documents_poll', 'gmail-financial-documents-poll')
    ) as jobs(key, function_slug)
  loop
    automation_key := v_job.key;
    cron_state := 'Unknown';
    schedule_utc := null;
    last_run_at := null;
    last_trigger_result := null;
    v_job_id := null;
    v_active := null;

    begin
      select j.jobid, j.schedule, j.active
        into v_job_id, schedule_utc, v_active
      from cron.job j
      where position(v_job.function_slug in j.command) > 0
      order by j.active desc, j.jobid desc
      limit 1;

      if v_job_id is null then
        cron_state := 'Missing';
      else
        cron_state := case when v_active then 'Active' else 'Paused' end;
        begin
          select r.start_time, r.status
            into last_run_at, last_trigger_result
          from cron.job_run_details r
          where r.jobid = v_job_id
          order by r.start_time desc, r.runid desc
          limit 1;
        exception when undefined_table or invalid_schema_name or insufficient_privilege then
          last_run_at := null;
          last_trigger_result := null;
        end;
      end if;
    exception when undefined_table or invalid_schema_name or insufficient_privilege then
      cron_state := 'Unknown';
      schedule_utc := null;
      last_run_at := null;
      last_trigger_result := null;
    end;

    return next;
  end loop;
end;
$$;

revoke all on function public.get_bee_automation_cron_overview_mvp()
  from public, anon, authenticated;
grant execute on function public.get_bee_automation_cron_overview_mvp()
  to authenticated;

notify pgrst, 'reload schema';
