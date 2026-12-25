# Controlled School Closure Reminder delivery test

Run this only after a separate approval to create records and send one real
email. Use an **isolated staging Supabase project**, a staging Bee Office build,
and the real Resend delivery path. Do not copy customer records into staging.
The test address must be supplied privately by the requester at execution
time; do not put it in SQL files, screenshots, logs, commits, or PR comments.

An active student without a billing profile can still enter Bee Office's
monthly billing snapshot query as a zero-yen row. A production test student
therefore cannot be guaranteed billing-neutral. The isolated staging project
keeps this test out of production billing and customer communications.

## Prepare

1. Confirm the staging project ref, its URL, migration state, Edge Function
   version, `communications-dispatch` version, verified Resend sender, and
   staging Cron jobs. Apply the reminder migration only in staging. Configure
   the reminder and dispatcher Cron jobs in staging; keep all school reminder
   settings disabled while preparing records.
2. Create a dedicated test organization and school with no real customers or
   other enabled communications automations. Create exactly one active test
   class on an open weekday, and one active student enrolled in that class.
   Put only the requester's real address in that student's primary email
   contact. Do not create a billing plan, billing profile, charge, payment,
   or billing snapshot. Keep billing jobs disabled in staging.
3. In the test school's School Calendar, set regular weekly closures explicitly
   and add one **All Lessons** exceptional closure on the class weekday in the
   target week. The All Lessons scope avoids relying on the deprecated nullable
   `classes.lesson_type` or a billing plan. Add no other exceptional dates.
4. Set the test school's reminder weekday and Japan time at least 15 minutes
   ahead, then save with **Enable** off. The covered range must be the Monday
   through Sunday after the scheduled day. Use **Preview Recipients**. Require
   exactly one recipient, one affected student and lesson, the test address,
   the correct closure date, and the approved Japanese subject and body. The
   preview must leave delivery and communication counts unchanged.
5. Query staging data immediately before activation: there must be no other
   active students or email contacts in the test organization, no pending
   reminder action, and no billing rows for the test student. Record these
   counts without recording the email address in shared logs.

## Run and verify

6. Enable the reminder **for the test school only** before the selected minute.
   Let the staging Supabase Cron job invoke the Edge Function on schedule; do
   not substitute a manual function call. Let the existing staging dispatcher
   claim the queued action and call Resend. Do not enable any production Cron
   job or production school.
7. Check staging `cron.job_run_details` and the Edge Function response for a
   successful scheduled invocation. Confirm one delivery key for school,
   normalized address, and target week; one communication; one Resend action;
   and one linked student. Confirm the action's provider ID and **Sent** in
   communication history. Confirm exactly one message arrives in the
   requester's inbox with the expected subject, date, lesson, and body. A
   provider acceptance alone does not prove inbox delivery.
8. Confirm no other recipient or school was queued, the regular weekly dates
   produced no reminder, and no billing profile, snapshot, charge, payment, or
   collection record was created for the test student. If delivery is uncertain,
   inspect Resend and communication history before considering any retry;
   never automatically resend an uncertain action.
9. Disable the test school's reminder, remove its staging Cron job if it was
   dedicated to this test, and deactivate the test student and school. Retain
   delivery history for audit. Report the scheduled time, target week, queue
   and provider IDs, inbox result, recipient count, and billing checks without
   publishing the real address.

This procedure verifies real scheduled email delivery end to end without
creating production test records or involving real customers.
