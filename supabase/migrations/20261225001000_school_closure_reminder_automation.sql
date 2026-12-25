-- School Closure Reminder: settings, one delivery per school/email/week, and
-- durable links to every affected student. No cron job is activated here.

create table public.school_closure_reminder_settings (
  school_id uuid primary key,
  organization_id uuid not null,
  enabled boolean not null default false,
  send_weekday smallint not null default 7 check (send_weekday between 1 and 7),
  send_time time not null default '10:00' check (extract(second from send_time) = 0),
  template_key text not null default 'school_closure_reminder'
    references public.communication_templates (template_key) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint school_closure_reminder_settings_school_fkey
    foreign key (school_id, organization_id)
    references public.schools (id, organization_id) on delete cascade
);
create trigger school_closure_reminder_settings_set_updated_at before update
on public.school_closure_reminder_settings for each row
execute function public.set_updated_at();

create table public.school_closure_reminder_deliveries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  school_id uuid not null,
  week_start date not null check (extract(isodow from week_start) = 1),
  recipient_normalized text not null
    check (recipient_normalized = lower(btrim(recipient_normalized))
      and recipient_normalized ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  communication_id uuid unique,
  created_at timestamptz not null default now(),
  unique (id, organization_id, school_id),
  unique (school_id, week_start, recipient_normalized),
  constraint school_closure_reminder_deliveries_school_fkey
    foreign key (school_id, organization_id)
    references public.schools (id, organization_id) on delete restrict,
  constraint school_closure_reminder_deliveries_communication_fkey
    foreign key (communication_id, organization_id, school_id)
    references public.communications (id, organization_id, school_id) on delete restrict
);
create index school_closure_reminder_deliveries_history_idx
  on public.school_closure_reminder_deliveries (organization_id, school_id, week_start desc);

create table public.school_closure_reminder_delivery_students (
  delivery_id uuid not null,
  organization_id uuid not null,
  school_id uuid not null,
  student_id uuid not null,
  primary key (delivery_id, student_id),
  constraint school_closure_reminder_delivery_students_delivery_fkey
    foreign key (delivery_id, organization_id, school_id)
    references public.school_closure_reminder_deliveries (id, organization_id, school_id)
    on delete cascade,
  constraint school_closure_reminder_delivery_students_student_fkey
    foreign key (student_id, organization_id, school_id)
    references public.students (id, organization_id, school_id) on delete restrict
);
create index school_closure_reminder_delivery_students_student_idx
  on public.school_closure_reminder_delivery_students (student_id);

alter table public.school_closure_reminder_settings enable row level security;
alter table public.school_closure_reminder_deliveries enable row level security;
alter table public.school_closure_reminder_delivery_students enable row level security;
revoke all on public.school_closure_reminder_settings,
  public.school_closure_reminder_deliveries,
  public.school_closure_reminder_delivery_students from public, anon, authenticated;
grant select on public.school_closure_reminder_settings,
  public.school_closure_reminder_deliveries,
  public.school_closure_reminder_delivery_students to authenticated;
grant all on public.school_closure_reminder_settings,
  public.school_closure_reminder_deliveries,
  public.school_closure_reminder_delivery_students to service_role;

create policy school_closure_reminder_settings_admin_read
on public.school_closure_reminder_settings for select to authenticated
using (public.is_super_admin() or public.has_org_role(
  organization_id, array['franchise_owner']::public.membership_role[]));
create policy school_closure_reminder_deliveries_admin_read
on public.school_closure_reminder_deliveries for select to authenticated
using (public.is_super_admin() or public.has_org_role(
  organization_id, array['franchise_owner']::public.membership_role[]));
create policy school_closure_reminder_delivery_students_admin_read
on public.school_closure_reminder_delivery_students for select to authenticated
using (public.is_super_admin() or public.has_org_role(
  organization_id, array['franchise_owner']::public.membership_role[]));

-- The dedicated template is the only new system template. Existing manual rows
-- are untouched. Its body is intentionally the approved text, without the
-- generic signature appended to other email templates.
create or replace function public.communication_template_official_signature_mvp()
returns trigger language plpgsql as $$
begin
  if new.channel = 'email' and new.template_key <> 'school_closure_reminder' then
    new.body_template := public.normalize_bee_email_signature_mvp(new.body_template);
  end if;
  return new;
end;
$$;

create or replace function public.system_communication_template_rules_mvp(p_template_key text)
returns table (allowed_keys text[], required_keys text[])
language sql immutable set search_path = public, pg_temp as $$
  select r.allowed_keys, r.required_keys from (values
    ('trial_lesson_confirmation',
      array['recipient_name', 'prospect_name', 'student_name', 'student_japanese_name',
        'confirmed_date', 'confirmed_date_jp', 'confirmed_weekday_jp', 'confirmed_time',
        'course_name', 'school_name', 'lesson_type', 'teacher']::text[],
      array['confirmed_date_jp', 'confirmed_time']::text[]),
    ('no_show_follow_up', array['recipient_name', 'student_name']::text[], array[]::text[]),
    ('monthly_calendar_reminder',
      array['student_name', 'student_email', 'recipient_name', 'school_name']::text[], array[]::text[]),
    ('student_departure_confirmation',
      array['student_greeting_name', 'departure_month', 'last_billing_month',
        'student_name', 'recipient_name', 'student_email', 'school_name']::text[],
      array['departure_month', 'last_billing_month']::text[]),
    ('ai_eigo_student_invitation',
      array['student_name', 'school_name', 'invitation_link', 'expires_at']::text[],
      array['invitation_link']::text[]),
    ('school_closure_reminder', array['closure_dates_jp']::text[], array['closure_dates_jp']::text[])
  ) as r (template_key, allowed_keys, required_keys)
  where r.template_key = p_template_key
$$;

insert into public.communication_templates (
  template_key, name, description, communication_type, channel,
  subject_template, body_template, variable_keys, is_system, status, category
) values (
  'school_closure_reminder', 'School Closure Reminder',
  'Japanese reminder for exceptional school calendar closures affecting a student’s normal lessons.',
  'school_closure_reminder', 'email', '来週のレッスン休講のお知らせ',
  replace($body$いつもお世話になっております。

来週は、下記の日程のレッスンがお休みとなります。

{{closure_dates_jp}}

お間違えのないよう、よろしくお願いいたします。

Bee School$body$, E'\r', ''),
  array['closure_dates_jp']::text[], true, 'active', 'school_closures_holidays'
);

create function public.school_closure_reminder_settings_status(p_school_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_school public.schools%rowtype; v_setting public.school_closure_reminder_settings%rowtype;
begin
  select * into v_school from public.schools where id = p_school_id;
  if not found or auth.uid() is null or not (public.is_super_admin() or
    public.has_org_role(v_school.organization_id, array['franchise_owner']::public.membership_role[])) then
    raise exception 'School not found or administrator permission denied.';
  end if;
  select * into v_setting from public.school_closure_reminder_settings where school_id = p_school_id;
  return jsonb_build_object('school_id', p_school_id, 'organization_id', v_school.organization_id,
    'enabled', coalesce(v_setting.enabled, false),
    'send_weekday', coalesce(v_setting.send_weekday, 7),
    'send_time', coalesce(v_setting.send_time, '10:00'::time),
    'template_key', coalesce(v_setting.template_key, 'school_closure_reminder'));
end;
$$;
revoke all on function public.school_closure_reminder_settings_status(uuid) from public, anon;
grant execute on function public.school_closure_reminder_settings_status(uuid) to authenticated;

create function public.save_school_closure_reminder_settings(
  p_school_id uuid, p_enabled boolean, p_send_weekday smallint,
  p_send_time time, p_template_key text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_school public.schools%rowtype;
begin
  select * into v_school from public.schools where id = p_school_id;
  if not found or auth.uid() is null or not (public.is_super_admin() or
    public.has_org_role(v_school.organization_id, array['franchise_owner']::public.membership_role[])) then
    raise exception 'School not found or administrator permission denied.';
  end if;
  if p_enabled is null or p_send_weekday is null or p_send_weekday not between 1 and 7
    or p_send_time is null or extract(second from p_send_time) <> 0 then
    raise exception 'Choose an enabled state, weekday and Japan local time.';
  end if;
  if not exists (select 1 from public.communication_templates t
    where t.template_key = p_template_key and t.status = 'active'
      and t.channel = 'email' and t.category = 'school_closures_holidays'
      and t.variable_keys = array['closure_dates_jp']::text[]) then
    raise exception 'Choose an active school closure reminder template.';
  end if;
  insert into public.school_closure_reminder_settings
    (school_id, organization_id, enabled, send_weekday, send_time, template_key)
  values (p_school_id, v_school.organization_id, p_enabled, p_send_weekday, p_send_time, p_template_key)
  on conflict (school_id) do update set enabled = excluded.enabled,
    send_weekday = excluded.send_weekday, send_time = excluded.send_time,
    template_key = excluded.template_key;
  if not p_enabled then
    -- Claimed actions may already have reached Resend and require review.
    update public.communications c set delivery_status = 'skipped',
      error_message = 'School Closure Reminder disabled before dispatch.'
    from public.communication_integration_actions a
    where a.communication_id = c.id and c.school_id = p_school_id
      and c.communication_type = 'school_closure_reminder'
      and a.status = 'pending' and a.claim_token is null;
    update public.communication_integration_actions a set status = 'skipped',
      error_message = 'School Closure Reminder disabled before dispatch.'
    from public.communications c
    where c.id = a.communication_id and c.school_id = p_school_id
      and c.communication_type = 'school_closure_reminder'
      and a.status = 'pending' and a.claim_token is null;
  end if;
  return public.school_closure_reminder_settings_status(p_school_id);
end;
$$;
revoke all on function public.save_school_closure_reminder_settings(uuid, boolean, smallint, time, text)
  from public, anon;
grant execute on function public.save_school_closure_reminder_settings(uuid, boolean, smallint, time, text)
  to authenticated;

-- The scheduler calls this every minute. Date and clock comparisons use JST;
-- the resulting week is computed by the same JS helper used by the preview.
create function public.due_school_closure_reminder_settings(p_now timestamptz)
returns table (school_id uuid, organization_id uuid, template_key text)
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Service role required.'; end if;
  return query select s.school_id, s.organization_id, s.template_key
  from public.school_closure_reminder_settings s
  join public.schools sc on sc.id = s.school_id and sc.organization_id = s.organization_id
  join public.communication_templates t on t.template_key = s.template_key
  where s.enabled and sc.status = 'active' and t.status = 'active'
    and extract(isodow from p_now at time zone 'Asia/Tokyo')::integer = s.send_weekday
    and date_trunc('minute', p_now at time zone 'Asia/Tokyo')::time = s.send_time;
end;
$$;
revoke all on function public.due_school_closure_reminder_settings(timestamptz) from public, anon, authenticated;
grant execute on function public.due_school_closure_reminder_settings(timestamptz) to service_role;

-- The unique delivery key is inserted first under a row lock on settings.
-- A failure rolls back delivery, communication and action together.
create function public.queue_school_closure_reminders(
  p_school_id uuid, p_week_start date, p_recipients jsonb
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_setting public.school_closure_reminder_settings%rowtype;
  v_recipient jsonb; v_student_id uuid; v_student_ids uuid[];
  v_email text; v_key text; v_delivery_id uuid; v_communication_id uuid;
  v_queued integer := 0; v_duplicate integer := 0;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Service role required.'; end if;
  if p_week_start is null or extract(isodow from p_week_start) <> 1
    or jsonb_typeof(p_recipients) is distinct from 'array' then
    raise exception 'Monday week start and recipient array required.';
  end if;
  select * into v_setting from public.school_closure_reminder_settings
  where school_id = p_school_id for update;
  if not found or not v_setting.enabled then raise exception 'Reminder is disabled.'; end if;
  for v_recipient in select value from jsonb_array_elements(p_recipients) loop
    v_email := lower(btrim(v_recipient->>'email'));
    if v_email is null or v_email !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
      or nullif(v_recipient->>'subject', '') is null
      or nullif(v_recipient->>'body', '') is null then
      raise exception 'Invalid reminder recipient.';
    end if;
    select array_agg(distinct value::uuid order by value::uuid) into v_student_ids
    from jsonb_array_elements_text(v_recipient->'student_ids');
    if coalesce(cardinality(v_student_ids), 0) = 0 or exists (
      select 1 from unnest(v_student_ids) sid left join public.students st
        on st.id = sid and st.organization_id = v_setting.organization_id
          and st.school_id = p_school_id where st.id is null
    ) then raise exception 'Recipient students must belong to this school.'; end if;
    -- The settings row lock serializes concurrent runs for this school. Also
    -- protect a student if the family's address changes later in the week.
    if exists (
      select 1 from public.school_closure_reminder_delivery_students ds
      join public.school_closure_reminder_deliveries d on d.id = ds.delivery_id
      where d.school_id = p_school_id and d.week_start = p_week_start
        and ds.student_id = any(v_student_ids)
    ) then
      v_duplicate := v_duplicate + 1;
      continue;
    end if;
    v_student_id := v_student_ids[1];
    insert into public.school_closure_reminder_deliveries
      (organization_id, school_id, week_start, recipient_normalized)
    values (v_setting.organization_id, p_school_id, p_week_start, v_email)
    on conflict (school_id, week_start, recipient_normalized) do nothing
    returning id into v_delivery_id;
    if v_delivery_id is null then
      v_duplicate := v_duplicate + 1;
      continue;
    end if;
    v_key := 'school_closure:' || p_school_id || ':' || p_week_start || ':' || md5(v_email);
    insert into public.communications (
      organization_id, school_id, student_id, communication_type, channel,
      recipient, subject, body, template_key, source, delivery_status,
      external_provider, idempotency_key, metadata
    ) values (
      v_setting.organization_id, p_school_id, v_student_id, 'school_closure_reminder', 'email',
      v_email, v_recipient->>'subject', v_recipient->>'body', v_setting.template_key,
      'automated', 'queued', 'resend', v_key,
      jsonb_build_object('week_start', p_week_start, 'student_ids', v_student_ids,
        'lessons', v_recipient->'lessons')
    ) returning id into v_communication_id;
    update public.school_closure_reminder_deliveries
    set communication_id = v_communication_id where id = v_delivery_id;
    insert into public.school_closure_reminder_delivery_students
      (delivery_id, organization_id, school_id, student_id)
    select v_delivery_id, v_setting.organization_id, p_school_id, sid
    from unnest(v_student_ids) sid;
    insert into public.communication_integration_actions (
      organization_id, school_id, communication_id, provider, action_type,
      idempotency_key, request_payload
    ) values (
      v_setting.organization_id, p_school_id, v_communication_id, 'resend', 'send_email',
      v_key || ':resend_send', jsonb_build_object(
        'recipient', v_email, 'subject', v_recipient->>'subject',
        'body', v_recipient->>'body', 'template_key', v_setting.template_key,
        'communication_type', 'school_closure_reminder')
    );
    v_queued := v_queued + 1;
    v_delivery_id := null;
  end loop;
  return jsonb_build_object('queued', v_queued, 'duplicates', v_duplicate);
end;
$$;
revoke all on function public.queue_school_closure_reminders(uuid, date, jsonb) from public, anon, authenticated;
grant execute on function public.queue_school_closure_reminders(uuid, date, jsonb) to service_role;

create function public.school_closure_reminder_history(p_school_id uuid, p_limit integer default 50)
returns table (week_start date, recipient text, status text, subject text,
  created_at timestamptz, sent_at timestamptz, error_message text, student_ids uuid[])
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_school public.schools%rowtype;
begin
  select * into v_school from public.schools where id = p_school_id;
  if not found or auth.uid() is null or not (public.is_super_admin() or
    public.has_org_role(v_school.organization_id, array['franchise_owner']::public.membership_role[])) then
    raise exception 'School not found or administrator permission denied.';
  end if;
  if p_limit not between 1 and 200 then raise exception 'Invalid history limit.'; end if;
  return query select d.week_start, d.recipient_normalized, c.delivery_status::text,
    c.subject, d.created_at, c.sent_at, c.error_message,
    array(select ds.student_id from public.school_closure_reminder_delivery_students ds
      where ds.delivery_id = d.id order by ds.student_id)
  from public.school_closure_reminder_deliveries d
  join public.communications c on c.id = d.communication_id
  where d.school_id = p_school_id and d.organization_id = v_school.organization_id
  order by d.created_at desc limit p_limit;
end;
$$;
revoke all on function public.school_closure_reminder_history(uuid, integer) from public, anon;
grant execute on function public.school_closure_reminder_history(uuid, integer) to authenticated;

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
          and ((c.template_key = 'monthly_calendar_reminder' and not coalesce(m.enabled, false))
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
