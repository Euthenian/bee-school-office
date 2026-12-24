-- A missing row means that no regular weekly closure days have been configured.
-- ISO weekdays are 1 = Monday through 7 = Sunday. These rules do not create
-- school_closures records and are not exceptional closure notifications.
create table public.school_weekly_closures (
  school_id uuid primary key,
  organization_id uuid not null,
  closed_weekdays integer[] not null default '{}'::integer[],
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint school_weekly_closures_school_organization_fkey
    foreign key (school_id, organization_id)
    references public.schools (id, organization_id) on delete cascade,
  constraint school_weekly_closures_valid_weekdays_check
    check (
      cardinality(closed_weekdays) <= 7
      and array_position(closed_weekdays, null) is null
      and closed_weekdays <@ array[1, 2, 3, 4, 5, 6, 7]
    )
);

create index school_weekly_closures_organization_school_idx
  on public.school_weekly_closures (organization_id, school_id);

create trigger school_weekly_closures_set_updated_at
before update on public.school_weekly_closures
for each row execute function public.set_updated_at();

alter table public.school_weekly_closures enable row level security;
revoke all on public.school_weekly_closures from public, anon, authenticated;
grant select, insert, update, delete on public.school_weekly_closures to authenticated;
grant all on public.school_weekly_closures to service_role;

create policy school_weekly_closures_select_management
on public.school_weekly_closures for select to authenticated
using (public.can_manage_school(school_id));

create policy school_weekly_closures_insert_management
on public.school_weekly_closures for insert to authenticated
with check (public.can_manage_school(school_id));

create policy school_weekly_closures_update_management
on public.school_weekly_closures for update to authenticated
using (public.can_manage_school(school_id))
with check (public.can_manage_school(school_id));

create policy school_weekly_closures_delete_management
on public.school_weekly_closures for delete to authenticated
using (public.can_manage_school(school_id));

notify pgrst, 'reload schema';
