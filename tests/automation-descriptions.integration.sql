-- Isolated local database only. All settings edits are rolled back.
begin;

do $$ begin
  perform set_config('request.jwt.claim.sub', (
    select profile_id::text from public.organization_memberships
    where role = 'franchise_owner' limit 1
  ), true);
  perform set_config('test.other_school', (
    select s.id::text from public.schools s
    where s.organization_id <> (
      select organization_id from public.organization_memberships
      where role = 'franchise_owner' limit 1
    ) limit 1
  ), true);
  perform set_config('test.other_org', (
    select s.organization_id::text from public.schools s
    where s.id::text = current_setting('test.other_school')
  ), true);
end $$;
set local role authenticated;

do $$
declare
  v_org uuid;
  v_school uuid;
  v_other_org uuid;
  v_other_school uuid;
  v_school_status jsonb;
  v_monthly_status jsonb;
begin
  select organization_id into v_org from public.organization_memberships
  where profile_id = auth.uid() and role = 'franchise_owner' limit 1;
  select id into v_school from public.schools where organization_id = v_org limit 1;
  v_other_school := current_setting('test.other_school')::uuid;
  v_other_org := current_setting('test.other_org')::uuid;
  if v_org is null or v_school is null or v_other_org is null then
    raise exception 'Local scoped test organizations and schools are required.';
  end if;

  v_school_status := public.school_closure_reminder_settings_status(v_school);
  if v_school_status->>'description' <> 'Notify families when exceptional school closures affect their scheduled lessons.' then
    raise exception 'School description default is unavailable.';
  end if;
  perform public.save_school_closure_reminder_settings(
    v_school, false, 7::smallint, '10:00'::time, 'school_closure_reminder',
    '  Local school description test  ');
  v_school_status := public.school_closure_reminder_settings_status(v_school);
  if v_school_status->>'description' <> 'Local school description test'
    or (select description from public.school_closure_reminder_settings where school_id = v_school)
      <> 'Local school description test' then
    raise exception 'School description did not persist or trim.';
  end if;
  perform public.save_school_closure_reminder_settings(
    v_school, false, 7::smallint, '10:00'::time, 'school_closure_reminder');
  if (public.school_closure_reminder_settings_status(v_school)->>'description')
    <> 'Local school description test' then
    raise exception 'Legacy school save cleared the description.';
  end if;

  v_monthly_status := public.monthly_calendar_reminder_status(v_org);
  if v_monthly_status->>'description' <> 'Send the official monthly calendar to active students in this organization.' then
    raise exception 'Monthly description default is unavailable.';
  end if;
  perform public.save_monthly_calendar_reminder_settings(
    v_org, false, null, null, 'monthly_calendar_reminder',
    '  Local monthly description test  ');
  v_monthly_status := public.monthly_calendar_reminder_status(v_org);
  if v_monthly_status->>'description' <> 'Local monthly description test'
    or (select description from public.monthly_calendar_reminder_settings where organization_id = v_org)
      <> 'Local monthly description test' then
    raise exception 'Monthly description did not persist or trim.';
  end if;
  perform public.save_monthly_calendar_reminder_settings(
    v_org, false, null, null, 'monthly_calendar_reminder');
  if (public.monthly_calendar_reminder_status(v_org)->>'description')
    <> 'Local monthly description test' then
    raise exception 'Legacy monthly save cleared the description.';
  end if;

  begin
    perform public.save_school_closure_reminder_settings(
      v_other_school, false, 7::smallint, '10:00'::time, 'school_closure_reminder', 'Denied');
    raise exception 'Cross-organization school edit was permitted.';
  exception when others then
    if sqlerrm = 'Cross-organization school edit was permitted.' then raise; end if;
  end;
  begin
    perform public.save_monthly_calendar_reminder_settings(
      v_other_org, false, null, null, 'monthly_calendar_reminder', 'Denied');
    raise exception 'Cross-organization monthly edit was permitted.';
  exception when others then
    if sqlerrm = 'Cross-organization monthly edit was permitted.' then raise; end if;
  end;
  begin
    perform public.save_school_closure_reminder_settings(
      v_school, false, 7::smallint, '10:00'::time, 'school_closure_reminder', '  ');
    raise exception 'Empty description was permitted.';
  exception when others then
    if sqlerrm = 'Empty description was permitted.' then raise; end if;
  end;
  begin
    perform public.save_monthly_calendar_reminder_settings(
      v_org, false, null, null, 'monthly_calendar_reminder', repeat('x', 501));
    raise exception 'Oversized description was permitted.';
  exception when others then
    if sqlerrm = 'Oversized description was permitted.' then raise; end if;
  end;
  if has_table_privilege('authenticated', 'public.school_closure_reminder_settings', 'UPDATE')
    or has_table_privilege('authenticated', 'public.monthly_calendar_reminder_settings', 'UPDATE') then
    raise exception 'Direct settings update privileges were unexpectedly granted.';
  end if;
  raise notice 'Description save, legacy compatibility, defaults, and scope checks passed.';
end;
$$;

rollback;
