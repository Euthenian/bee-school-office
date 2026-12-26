# Automation and template management

`/automations/` is the configuration page for email automations and the status
page for technical system services. School Closure Reminder remains scoped to a
school. Monthly Calendar Reminder remains scoped to an organization. The
Communication Center owns template content, manual sending, and history.

## Assignment and usage

- School Closure Reminder keeps using `school_closure_reminder_settings.template_key`.
  Eligible templates are active school closure emails with exactly
  `{{closure_dates_jp}}` as their variable. The closure worker uses the saved key
  for both preview and queue creation.
- Monthly Calendar Reminder now saves its selected key in the existing
  `monthly_calendar_reminder_settings.template_key` column. Eligible templates
  are calendar update emails whose variables can be resolved for an active
  student. Enabling requires an active template with an actual calendar URL.
  Both its preview and existing batch queue use the saved key.
- A missing settings row has a disabled effective default assignment. The
  Templates page displays that link, plus every persisted assignment, including
  disabled ones. The Usage filter also includes supported manual and automatic
  sending paths. System and Custom remain separate classifications.
- Unsaved settings are marked, and recipient preview waits for Save settings so
  it always reflects the effective server configuration. The enable switch is
  separate from the actual Cron state.

## Migration

Apply `supabase/migrations/20261226001000_automation_template_management.sql`
after `20261225001000_school_closure_reminder_automation.sql`. It adds no Cron
job, does not enable any automation, and changes no template or settings rows.
It adds the five-argument monthly save RPC while retaining the four-argument
RPC for existing clients. The new RPC validates and locks the chosen template
before storing it. Template edit guards protect current assignments. The
monthly status and dispatcher guard identify messages by communication type,
so changing the template key does not hide delivery history or let disabled
messages dispatch. Partial indexes cover monthly history across template keys.
The Cron overview includes the existing school closure job.

## Staff-facing automation descriptions

Apply `supabase/migrations/20261226003000_email_automation_descriptions.sql`
after the template management migration. It adds a `description` column with a
meaningful default and a 500-character constraint to each existing scoped
settings table. The new six-argument save RPCs persist description edits while
the prior signatures continue to preserve saved descriptions. Status RPCs
return the saved value for each authorized organization or school. Descriptions
are displayed in the Email Automations overview and below each automation
title; they are not read by queue creation, templates, or the email dispatcher.

For future email automations, include a `description` in the automation's
scoped settings table and status/save RPCs, add a default to
`lib/automation-descriptions.js`, and reuse `AutomationDescriptionField` in its
settings form. Keep the description out of customer message payloads.

## Production rollout after separate approval

1. Verify the Supabase dashboard project ref is `fvtutcyootnvekegptcb` and
   compare its current schema with the prerequisites in the School Closure
   Reminder and Monthly Calendar Reminder rollout documents. Record existing
   template metadata, automation enablement, Cron jobs, and the current
   `communications-dispatch` deployment. Stop if any prerequisite or expected
   template row is missing. Do not change existing school enablement or Cron.
2. In that project's SQL Editor, apply
   `20261226001000_automation_template_management.sql` as one complete
   transaction. Commit only on success and stop on any error.
3. Deploy only the updated `communications-dispatch` Edge Function from this
   branch before the template body update, so
   any new reminder email gets a clickable HTML dashboard link. Verify the
   project ref before running
   `supabase functions deploy communications-dispatch --project-ref fvtutcyootnvekegptcb`.
   Preserve the function's current JWT gateway setting, Resend secrets, and
   existing dispatch Cron. The `monthly-calendar-reminder` and
   `school-closure-reminder` Edge Function source is unchanged.
4. In SQL Editor, apply `20261226002000_school_closure_reminder_ai_eigo_link.sql`
   and then `20261226003000_email_automation_descriptions.sql`, each as a
   complete separate transaction. Stop on any error. The first updates exactly
   one existing template row and preserves its ID and associations.
5. Verify the three SQL changes before releasing the frontend: the five- and
   six-argument monthly save RPCs and five- and six-argument school save RPCs
   exist, both scoped settings tables have nonempty default descriptions, the
   existing template has the exact approved Japanese body, and existing
   automation enablement and Cron job counts match the recorded baseline.
   Check `{{closure_dates_jp}}` remains in the body and assignments still point
   to their prior template keys.
6. Build the reviewed commit with the correct production environment and
   upload its static `out` directory through the existing manual frontend
   deployment process. In production, verify Automations, Communication
   Center, template filters and links, scoped description editing, read-only
   recipient previews, the clickable AI-EIGO link, and existing manual email
   sending access. Leave School Closure Reminder disabled for real schools
   unless activation is separately approved.

Production migration history is out of sync. Use the SQL Editor procedure for
these files; do not run `supabase db push --include-all`. SQL Editor execution
may not create `supabase_migrations.schema_migrations` rows, so record each file
and timestamp in the deployment log without repairing history blindly.

## Local checks

Run `npm test`, `npm run lint`, `npm run build`, and `git diff --check`.
Against an isolated local database with a review administrator, active student,
and both existing reminder tables, run:

```sh
psql -v ON_ERROR_STOP=1 -f tests/automation-template-management.integration.sql
psql -v ON_ERROR_STOP=1 -f tests/automation-descriptions.integration.sql
```

The integration script creates temporary templates and settings inside a
transaction, checks preview, assignment, compatibility, and permissions, then
rolls back. It never queues or sends an email.
