-- Official school closures are local calendar dates, not timestamps. Each school
-- has one effective closure rule per date; changing its scope edits that rule.
create table public.school_closures (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  school_id uuid not null,
  closure_date date not null,
  scope text not null check (scope in ('all', 'group', 'private')),
  reason text check (reason is null or char_length(reason) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint school_closures_school_organization_fkey
    foreign key (school_id, organization_id)
    references public.schools (id, organization_id) on delete cascade,
  constraint school_closures_school_date_key unique (school_id, closure_date)
);

create index school_closures_organization_school_date_idx
  on public.school_closures (organization_id, school_id, closure_date);

create trigger school_closures_set_updated_at
before update on public.school_closures
for each row execute function public.set_updated_at();

alter table public.school_closures enable row level security;
revoke all on public.school_closures from public, anon, authenticated;
grant select, insert, update, delete on public.school_closures to authenticated;
grant all on public.school_closures to service_role;

create policy school_closures_select_management
on public.school_closures for select to authenticated
using (public.can_manage_school(school_id));

create policy school_closures_insert_management
on public.school_closures for insert to authenticated
with check (public.can_manage_school(school_id));

create policy school_closures_update_management
on public.school_closures for update to authenticated
using (public.can_manage_school(school_id))
with check (public.can_manage_school(school_id));

create policy school_closures_delete_management
on public.school_closures for delete to authenticated
using (public.can_manage_school(school_id));

-- One transaction for a year's selected dates. Existing dates are preserved,
-- including their scope and reason. The unique constraint also protects
-- concurrent bulk saves and single-date saves.
create function public.add_school_closures_bulk(
  p_school_id uuid, p_dates date[], p_scope text, p_reason text default null
) returns jsonb language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_organization_id uuid;
  v_requested integer;
  v_inserted integer;
  v_reason text := nullif(btrim(p_reason), '');
begin
  if p_school_id is null or auth.uid() is null
    or not public.can_manage_school(p_school_id) then
    raise exception 'School not found or permission denied.';
  end if;
  select organization_id into v_organization_id
  from public.schools where id = p_school_id;
  if v_organization_id is null then
    raise exception 'School not found or permission denied.';
  end if;
  if p_dates is null or cardinality(p_dates) not between 1 and 366
    or array_position(p_dates, null) is not null then
    raise exception 'Choose between 1 and 366 valid closure dates.';
  end if;
  if p_scope is null or p_scope not in ('all', 'group', 'private') then
    raise exception 'Choose a valid closure scope.';
  end if;
  if v_reason is not null and char_length(v_reason) > 500 then
    raise exception 'Reason must be 500 characters or fewer.';
  end if;

  select count(*) into v_requested from (select distinct unnest(p_dates)) d;
  insert into public.school_closures (
    organization_id, school_id, closure_date, scope, reason
  )
  select v_organization_id, p_school_id, d.closure_date, p_scope, v_reason
  from (select distinct unnest(p_dates) as closure_date) d
  on conflict (school_id, closure_date) do nothing;
  get diagnostics v_inserted = row_count;
  return jsonb_build_object(
    'selected', v_requested, 'inserted', v_inserted,
    'already_present', v_requested - v_inserted
  );
end;
$$;

revoke all on function public.add_school_closures_bulk(uuid, date[], text, text)
  from public, anon;
grant execute on function public.add_school_closures_bulk(uuid, date[], text, text)
  to authenticated;

notify pgrst, 'reload schema';
