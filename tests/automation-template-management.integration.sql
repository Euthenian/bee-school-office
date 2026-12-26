-- Run against an isolated local database only. The transaction always rolls back.
begin;

-- Reuse a local organization administrator for this transaction; restore the
-- original membership at rollback. No user, template, or setting is persisted.
do $$ begin
  perform set_config('request.jwt.claim.sub', (
    select profile_id::text from public.organization_memberships
    where role in ('super_admin', 'franchise_owner') limit 1
  ), true);
end $$;
update public.organization_memberships set role = 'super_admin'
where profile_id = auth.uid() and role = 'franchise_owner';
set local role authenticated;

do $$
declare
  v_org uuid;
  v_school uuid;
  v_student uuid;
  v_calendar_id uuid;
  v_calendar_key text;
  v_closure_id uuid;
  v_closure_key text;
  v_bad_id uuid;
  v_bad_key text;
  v_preview jsonb;
begin
  select organization_id into v_org from public.organization_memberships
  where profile_id = auth.uid() limit 1;
  select school_id into v_school from public.school_closure_reminder_settings
  where organization_id = v_org limit 1;
  select s.id into v_student from public.students s
  where s.organization_id = v_org and s.status = 'active'
    and exists (select 1 from public.student_contacts c where c.student_id = s.id
      and c.contact_type = 'email' and c.value ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')
  limit 1;
  if v_org is null or v_school is null or v_student is null then
    raise exception 'Local test organization, school, or student is unavailable.';
  end if;

  v_calendar_id := public.save_student_email_template_mvp(
    null, 'Calendar assignment local test', 'Calendar',
    'Hello {{student_name}}. Calendar: https://example.test/calendar',
    'active', 'general_communication', 'calendar_updates');
  select template_key into v_calendar_key from public.communication_templates where id = v_calendar_id;
  perform public.save_monthly_calendar_reminder_settings(
    v_org, false, 12, '10:00'::time, v_calendar_key);
  if (public.monthly_calendar_reminder_status(v_org)->>'template_key') is distinct from v_calendar_key then
    raise exception 'Monthly assignment did not persist.';
  end if;
  perform public.save_monthly_calendar_reminder_settings(v_org, false, 12, '10:00'::time);
  if (public.monthly_calendar_reminder_status(v_org)->>'template_key') is distinct from v_calendar_key then
    raise exception 'Legacy settings call reset the selected template.';
  end if;
  v_preview := public.preview_student_email_template_mvp(v_calendar_key, v_student);
  if v_preview->>'template_key' is distinct from v_calendar_key
    or nullif(v_preview->>'recipient', '') is null then
    raise exception 'Monthly preview did not resolve the selected template.';
  end if;

  v_closure_id := public.save_student_email_template_mvp(
    null, 'Closure assignment local test', 'School closure',
    'Affected lessons: {{closure_dates_jp}}',
    'active', 'school_closures_holidays', 'group_lessons');
  select template_key into v_closure_key from public.communication_templates where id = v_closure_id;
  perform public.save_school_closure_reminder_settings(
    v_school, false, 7::smallint, '10:00'::time, v_closure_key);
  if (public.school_closure_reminder_settings_status(v_school)->>'template_key')
      is distinct from v_closure_key then
    raise exception 'School closure assignment did not persist.';
  end if;

  begin
    perform public.save_monthly_calendar_reminder_settings(
      v_org, false, 12, '10:00'::time, v_closure_key);
    raise exception 'Incompatible calendar assignment was accepted.';
  exception when others then
    if sqlerrm = 'Incompatible calendar assignment was accepted.' then raise; end if;
  end;
  begin
    update public.communication_templates set category = 'payments_billing'
    where template_key = v_calendar_key;
    raise exception 'Assigned template became incompatible.';
  exception when others then
    if sqlerrm = 'Assigned template became incompatible.' then raise; end if;
  end;
  begin
    update public.communication_templates
    set body_template = '{{prospect_name}} https://example.test/calendar'
    where template_key = v_calendar_key;
    raise exception 'Unresolved monthly variable was accepted.';
  exception when others then
    if sqlerrm = 'Unresolved monthly variable was accepted.' then raise; end if;
  end;
  begin
    update public.communication_templates
    set body_template = '{{closure_dates_jp}} {{student_name}}'
    where template_key = v_closure_key;
    raise exception 'Unresolved closure variable was accepted.';
  exception when others then
    if sqlerrm = 'Unresolved closure variable was accepted.' then raise; end if;
  end;
  v_bad_id := public.save_student_email_template_mvp(
    null, 'Calendar missing URL local test', 'Calendar',
    'Calendar: [Calendar URL]', 'active', 'general_communication', 'calendar_updates');
  select template_key into v_bad_key from public.communication_templates where id = v_bad_id;
  begin
    perform public.save_monthly_calendar_reminder_settings(
      v_org, true, 12, '10:00'::time, v_bad_key);
    raise exception 'Calendar without a URL was enabled.';
  exception when others then
    if sqlerrm = 'Calendar without a URL was enabled.' then raise; end if;
  end;
  raise notice 'Local assignment, preview, compatibility, and edit guard checks passed.';
end;
$$;

reset role;
update public.organization_memberships set role = 'franchise_owner'
where profile_id = auth.uid() and role = 'super_admin';
set local role authenticated;
do $$
declare
  v_org uuid;
  v_school uuid;
  v_calendar_key text;
  v_closure_key text;
begin
  select organization_id into v_org from public.organization_memberships
  where profile_id = auth.uid() limit 1;
  select school_id into v_school from public.school_closure_reminder_settings
  where organization_id = v_org limit 1;
  select template_key into v_calendar_key from public.communication_templates
  where name = 'Calendar assignment local test' limit 1;
  select template_key into v_closure_key from public.communication_templates
  where name = 'Closure assignment local test' limit 1;
  perform public.save_monthly_calendar_reminder_settings(
    v_org, false, 12, '10:00'::time, v_calendar_key);
  perform public.save_school_closure_reminder_settings(
    v_school, false, 7::smallint, '10:00'::time, v_closure_key);
  begin
    perform public.save_monthly_calendar_reminder_settings(
      gen_random_uuid(), false, 12, '10:00'::time, v_calendar_key);
    raise exception 'Cross-organization write was accepted.';
  exception when others then
    if sqlerrm = 'Cross-organization write was accepted.' then raise; end if;
  end;
  begin
    perform public.save_school_closure_reminder_settings(
      gen_random_uuid(), false, 7::smallint, '10:00'::time, v_closure_key);
    raise exception 'Cross-school write was accepted.';
  exception when others then
    if sqlerrm = 'Cross-school write was accepted.' then raise; end if;
  end;
  raise notice 'Franchise permission and scope checks passed.';
end;
$$;

set local role anon;
do $$
begin
  if has_function_privilege('anon',
    'public.save_monthly_calendar_reminder_settings(uuid,boolean,integer,time without time zone,text)',
    'EXECUTE') then
    raise exception 'Anonymous users can edit automation settings.';
  end if;
end;
$$;

rollback;
