-- Read-only scheduler overview. Never expose cron commands, request headers or
-- pg_net responses to the browser. Missing means cron.job was readable and no
-- job targeting the expected Edge Function was found.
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
