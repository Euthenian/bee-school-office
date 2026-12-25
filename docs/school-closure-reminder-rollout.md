# School Closure Reminder rollout

This automation uses `school_closures` as the official exceptional calendar. It
reads `school_weekly_closures` to exclude regular days, including exceptional
records that overlap a regular closed day. It does not create closure records.
The migration creates no scheduler job and no enabled school setting.

## Production prerequisites and manual SQL Editor migration

Confirm the SQL Editor is connected to the intended production Supabase project.
Run this read-only check first. Stop if any dependency is absent or a new object
already exists; inspect the production baseline before changing anything.

```sql
select name, present from (values
  ('school_closures', to_regclass('public.school_closures') is not null),
  ('school_weekly_closures', to_regclass('public.school_weekly_closures') is not null),
  ('communications', to_regclass('public.communications') is not null),
  ('communication_integration_actions', to_regclass('public.communication_integration_actions') is not null),
  ('communication_templates', to_regclass('public.communication_templates') is not null),
  ('classes', to_regclass('public.classes') is not null),
  ('student_enrollments', to_regclass('public.student_enrollments') is not null),
  ('student_billing_profiles', to_regclass('public.student_billing_profiles') is not null),
  ('claim_communication_integration_actions',
    to_regprocedure('public.claim_communication_integration_actions(integer)') is not null),
  ('system_communication_template_rules_mvp',
    to_regprocedure('public.system_communication_template_rules_mvp(text)') is not null),
  ('school_closure_reminder_settings',
    to_regclass('public.school_closure_reminder_settings') is null),
  ('school_closure_reminder_deliveries',
    to_regclass('public.school_closure_reminder_deliveries') is null),
  ('school_closure_reminder_template',
    not exists (select 1 from public.communication_templates
      where template_key = 'school_closure_reminder'))
) as checks(name, present);
```

All rows must say `true`. The final checks mean the migration is still
unapplied and its template key is available. In **Supabase SQL Editor**, run the complete contents of
`supabase/migrations/20261225001000_school_closure_reminder_automation.sql`
inside one `BEGIN;` / `COMMIT;` transaction. If the editor reports an error,
run `ROLLBACK;`, investigate it, and do not run only the remaining statements.
Do not use `supabase db push --include-all`; production migration history is
already out of sync. A SQL Editor application may not add a row to
`supabase_migrations.schema_migrations`. Record the applied file and timestamp
in the deployment log; reconcile history separately after comparing the full
production schema and migration list.

Verify the new objects and default disabled state:

```sql
select to_regclass('public.school_closure_reminder_settings') as settings,
  to_regclass('public.school_closure_reminder_deliveries') as deliveries,
  to_regclass('public.school_closure_reminder_delivery_students') as student_links,
  to_regprocedure('public.queue_school_closure_reminders(uuid,date,jsonb)') as queue_rpc,
  to_regprocedure('public.school_closure_reminder_history(uuid,integer)') as history_rpc;
select relname, relrowsecurity from pg_class
where oid in ('public.school_closure_reminder_settings'::regclass,
  'public.school_closure_reminder_deliveries'::regclass,
  'public.school_closure_reminder_delivery_students'::regclass);
select tablename, policyname, roles, cmd from pg_policies
where schemaname = 'public' and tablename like 'school_closure_reminder%'
order by tablename, policyname;
select template_key, category, status, subject_template, variable_keys, body_template
from public.communication_templates where template_key = 'school_closure_reminder';
select count(*) as enabled_schools from public.school_closure_reminder_settings where enabled;
select version from supabase_migrations.schema_migrations
where version = '20261225001000';
```

The template must be Japanese, active, in `school_closures_holidays`, and have
only `closure_dates_jp`. `enabled_schools` must be zero. Check that the existing
manual school closure templates retain their prior subjects and bodies.

## Application and Edge Function rollout

Deploy the new `school-closure-reminder` Edge Function with JWT gateway
verification disabled **only because the function has two explicit checks**:
preview calls the administrator-only settings RPC with the user JWT; run mode
requires the separate `SCHOOL_CLOSURE_REMINDER_CRON_SECRET` header. The function
also needs the project-provided `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and
`SUPABASE_SERVICE_ROLE_KEY`. Set a long random cron secret in the production
Edge Function environment. Do not configure a Resend key for this function;
only the existing `communications-dispatch` function sends email.
After verifying the project ref, the deployment command is
`supabase functions deploy school-closure-reminder --project-ref <verified-project-ref> --no-verify-jwt`.

Use the existing production static-export deployment process with a fresh
production environment build. Confirm `/automations/` contains the School
Closure Reminder panel and `/school-calendar/` remains present. Leave every
school disabled. For each intended school, use **Preview Recipients** and
review exceptional dates, family grouping, exclusions, exact Japanese text,
and the absence of regular weekly days before enabling it.

## Scheduler activation after approval

Only after preview and activation approval, add a Supabase Cron job that invokes
the Edge Function every minute. The function compares its current time to each
school's configured Japan weekday and minute; Sunday 10:00 JST is the default.
Create the following three Vault secrets in the **target production project**:

- `bee_school_closure_function_url`: the base URL `https://<project-ref>.supabase.co`
- `bee_school_closure_anon_key`: that project's publishable or anon API key
- `bee_school_closure_cron_secret`: the same random secret configured for the Edge Function

Then run this SQL in that project's SQL Editor. Do not put the cron secret
directly in the cron command or commit it to source control.

```sql
select cron.schedule(
  'school-closure-reminder-minute',
  '* * * * *',
  $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets
      where name = 'bee_school_closure_function_url')
      || '/functions/v1/school-closure-reminder',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', (select decrypted_secret from vault.decrypted_secrets
        where name = 'bee_school_closure_anon_key'),
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets
        where name = 'bee_school_closure_anon_key'),
      'x-school-closure-cron-secret', (select decrypted_secret from vault.decrypted_secrets
        where name = 'bee_school_closure_cron_secret')
    ),
    body := '{"mode":"run"}'::jsonb
  );
  $job$
);
```

Confirm exactly one active job with that name in `cron.job`. The queue uses
`(school_id, week_start, recipient_normalized)` as a unique key, so repeated
or concurrent ticks cannot create duplicate family emails. The existing
`communications-dispatch` job claims and sends queued actions. Disabling a
school skips its pending unclaimed actions; already claimed actions require
provider review because they may have reached Resend. Do not automatically
retry uncertain provider deliveries. Monitor the new history RPC and the
existing communication history after each run.
