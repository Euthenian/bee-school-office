-- Staff-facing descriptions remain in scoped automation settings. Email
-- templates and queued communication payloads do not read these columns.
alter table public.school_closure_reminder_settings
  add column description text not null default
    'Notify families when exceptional school closures affect their scheduled lessons.';
alter table public.school_closure_reminder_settings
  add constraint school_closure_reminder_description_valid
  check (char_length(btrim(description)) between 1 and 500);

alter table public.monthly_calendar_reminder_settings
  add column description text not null default
    'Send the official monthly calendar to active students in this organization.';
alter table public.monthly_calendar_reminder_settings
  add constraint monthly_calendar_reminder_description_valid
  check (char_length(btrim(description)) between 1 and 500);

-- Keep the existing five-argument school save RPC intact for older clients.
-- It performs the existing administrator, school, schedule and template checks.
create function public.save_school_closure_reminder_settings(
  p_school_id uuid, p_enabled boolean, p_send_weekday smallint,
  p_send_time time, p_template_key text, p_description text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if nullif(btrim(p_description), '') is null or char_length(btrim(p_description)) > 500 then
    raise exception 'Enter a description of 1 to 500 characters.';
  end if;
  perform public.save_school_closure_reminder_settings(
    p_school_id, p_enabled, p_send_weekday, p_send_time, p_template_key);
  update public.school_closure_reminder_settings
  set description = btrim(p_description)
  where school_id = p_school_id;
  return public.school_closure_reminder_settings_status(p_school_id);
end;
$$;
revoke all on function public.save_school_closure_reminder_settings(uuid, boolean, smallint, time, text, text)
  from public, anon;
grant execute on function public.save_school_closure_reminder_settings(uuid, boolean, smallint, time, text, text)
  to authenticated;

-- The five-argument monthly RPC continues to preserve the saved description.
create function public.save_monthly_calendar_reminder_settings(
  p_organization_id uuid, p_enabled boolean, p_scheduled_day integer,
  p_scheduled_time time without time zone, p_template_key text, p_description text
) returns public.monthly_calendar_reminder_settings
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_row public.monthly_calendar_reminder_settings%rowtype;
begin
  if nullif(btrim(p_description), '') is null or char_length(btrim(p_description)) > 500 then
    raise exception 'Enter a description of 1 to 500 characters.';
  end if;
  perform public.save_monthly_calendar_reminder_settings(
    p_organization_id, p_enabled, p_scheduled_day, p_scheduled_time, p_template_key);
  update public.monthly_calendar_reminder_settings
  set description = btrim(p_description)
  where organization_id = p_organization_id
  returning * into v_row;
  return v_row;
end;
$$;
revoke all on function public.save_monthly_calendar_reminder_settings(uuid, boolean, integer, time without time zone, text, text)
  from public, anon;
grant execute on function public.save_monthly_calendar_reminder_settings(uuid, boolean, integer, time without time zone, text, text)
  to authenticated;

create or replace function public.school_closure_reminder_settings_status(p_school_id uuid)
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
    'template_key', coalesce(v_setting.template_key, 'school_closure_reminder'),
    'description', coalesce(v_setting.description,
      'Notify families when exceptional school closures affect their scheduled lessons.'));
end;
$$;
revoke all on function public.school_closure_reminder_settings_status(uuid) from public, anon;
grant execute on function public.school_closure_reminder_settings_status(uuid) to authenticated;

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
    'description', coalesce(v_settings.description,
      'Send the official monthly calendar to active students in this organization.'),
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

notify pgrst, 'reload schema';
