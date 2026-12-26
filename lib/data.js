import { normalizeAiEigoInvitationResponse } from "./ai-eigo-invitations.js";
import { getDefaultStudentEmail } from "./communication-templates.js";
import { serializeContactRows } from "./contacts.js";
import { normalizeGmailTrialBookingCronHealth } from "./cron-health.js";
import { normalizeBillingAmount } from "./billing.js";
import { buildBillingPlanMutation, normalizeBillingPlan } from "./billing-plans.js";
import { buildFinancialDocumentRuleInsert } from "./financial-documents.js";
import { buildMonthlyBillingSnapshotUpdate, getBillingMonthEnd, normalizeMonthlyBillingRow } from "./monthly-billing.js";
import { buildOfficeTodoInsert } from "./office-todos.js";
import { normalizeExpenseAmount } from "./expenses.js";
import { normalizePayrollAmount } from "./payroll.js";
import { canCreateStudents } from "./roles.js";
import { serializeStaffAssignments } from "./staff.js";
import { normalizeStudentFinance, normalizeStudentFinancePayload, normalizeStudentBankDetails } from "./student-finance.js";
import { serializeGuardianRows, serializeNoteRows } from "./student-form.js";
import { getStudentSummaryMetrics, isValidStudentStatus } from "./students.js";
import {
  buildStudentQuestionDatePatch,
  buildStudentQuestionDonePatch,
  buildStudentQuestionInsert,
  getTodayDateString,
  normalizeQuestionDate
} from "./student-questions.js";
import { buildPendingTrialBookingImport } from "./trial-booking-imports.js";
import { serializeParticipants } from "./trial-lessons.js";

export const studentAiEigoInvitationSelect = `
  id,
  communication_id,
  recipient_email,
  status,
  token_expires_at,
  created_at,
  sent_at,
  last_send_attempt_at,
  last_send_error,
  claimed_at,
  revoked_at
`;

export const studentAiEigoLinkSelect = `
  id,
  ai_eigo_user_id,
  ai_eigo_email,
  entitlement_code,
  entitlement_activated_at,
  linked_at
`;

export const studentListSelect = `
  id,
  organization_id,
  school_id,
  first_name,
  last_name,
  preferred_name,
  legacy_customer_id,
  legacy_japanese_name,
  status,
  start_date,
  last_lesson_date,
  age_override,
  student_contacts (
    id,
    contact_type,
    label,
    value,
    is_primary,
    created_at
  ),
  ai_eigo_student_invitations:ai_eigo_student_invitations!ai_eigo_student_invitations_student_id_fkey (
    ${studentAiEigoInvitationSelect}
  ),
  ai_eigo_student_links:ai_eigo_student_links!ai_eigo_student_links_student_id_organization_id_school_id_fkey (
    ${studentAiEigoLinkSelect}
  ),
  schools:schools!students_school_id_organization_id_fkey (
    id,
    name
  ),
  student_enrollments:student_enrollments!student_enrollments_student_id_organization_id_school_id_fkey (
    id,
    status,
    level,
    class_name,
    assigned_teacher_staff_id,
    assigned_teacher_profile_id,
    assigned_teacher:profiles!student_enrollments_assigned_teacher_profile_id_fkey (
      id,
      full_name,
      email
    ),
    classes:classes!student_enrollments_class_id_organization_id_school_id_fkey (
      id,
      lesson_type,
      level_id,
      lesson_day,
      lesson_time,
      class_levels (
        id,
        label
      )
    ),
    courses (
      id,
      name
    )
  )
`;

export const studentProfileSelect = `
  id,
  organization_id,
  school_id,
  first_name,
  last_name,
  preferred_name,
  legacy_customer_id,
  legacy_japanese_name,
  status,
  start_date,
  last_lesson_date,
  date_of_birth,
  age_override,
  created_at,
  organizations:organizations!students_organization_id_fkey (
    id,
    name,
    type
  ),
  schools:schools!students_school_id_organization_id_fkey (
    id,
    name,
    status
  ),
  student_contacts (
    id,
    contact_type,
    label,
    value,
    is_primary,
    created_at
  ),
  ai_eigo_student_invitations:ai_eigo_student_invitations!ai_eigo_student_invitations_student_id_fkey (
    ${studentAiEigoInvitationSelect}
  ),
  ai_eigo_student_links:ai_eigo_student_links!ai_eigo_student_links_student_id_organization_id_school_id_fkey (
    ${studentAiEigoLinkSelect}
  ),
  student_guardians (
    id,
    full_name,
    relationship,
    email,
    phone,
    notes
  ),
  student_enrollments:student_enrollments!student_enrollments_student_id_organization_id_school_id_fkey (
    id,
    status,
    level,
    class_name,
    start_date,
    end_date,
    assigned_teacher_staff_id,
    assigned_teacher_profile_id,
    assigned_teacher:profiles!student_enrollments_assigned_teacher_profile_id_fkey (
      id,
      full_name,
      email
    ),
    classes:classes!student_enrollments_class_id_organization_id_school_id_fkey (
      id,
      lesson_type,
      level_id,
      lesson_day,
      lesson_time,
      class_levels (
        id,
        label
      )
    ),
    courses (
      id,
      name
    )
  ),
  student_notes:student_notes!student_notes_student_id_organization_id_school_id_fkey (
    id,
    note,
    visibility,
    created_at,
    updated_at
  )
`;

export const classSelect = `
  id,
  organization_id,
  school_id,
  assigned_teacher_profile_id,
  assigned_teacher_staff_id,
  lesson_type,
  level_id,
  lesson_day,
  lesson_time,
  status,
  created_at,
  updated_at,
  schools:schools!classes_school_id_organization_id_fkey (
    id,
    name,
    status,
    organizations (
      id,
      name
    )
  ),
  class_levels (
    id,
    label
  ),
  assigned_teacher_staff:staff!classes_assigned_teacher_staff_id_organization_id_fkey (
    id,
    profile_id,
    legal_name,
    display_name,
    email
  ),
  student_enrollments:student_enrollments!student_enrollments_class_id_organization_id_school_id_fkey (
    id,
    student_id,
    status,
    level,
    start_date,
    end_date
  )
`;

export const classProfileSelect = `
  id,
  organization_id,
  school_id,
  assigned_teacher_profile_id,
  assigned_teacher_staff_id,
  lesson_type,
  level_id,
  lesson_day,
  lesson_time,
  status,
  created_at,
  updated_at,
  schools:schools!classes_school_id_organization_id_fkey (
    id,
    name,
    status,
    organizations (
      id,
      name
    )
  ),
  class_levels (
    id,
    label
  ),
  assigned_teacher_staff:staff!classes_assigned_teacher_staff_id_organization_id_fkey (
    id,
    profile_id,
    legal_name,
    display_name,
    email
  ),
  student_enrollments:student_enrollments!student_enrollments_class_id_organization_id_school_id_fkey (
    id,
    student_id,
    status,
    level,
    assigned_teacher_staff_id,
    assigned_teacher_profile_id,
    assigned_teacher:profiles!student_enrollments_assigned_teacher_profile_id_fkey (
      id,
      full_name,
      email
    ),
    assigned_teacher_staff:staff!student_enrollments_assigned_teacher_staff_id_organization_id_f (
      id,
      profile_id,
      legal_name,
      display_name,
      email
    ),
    start_date,
    end_date,
    students:students!student_enrollments_student_id_organization_id_school_id_fkey (
      id,
      organization_id,
      school_id,
      first_name,
      last_name,
      preferred_name,
      status,
      student_contacts (
        id,
        contact_type,
        label,
        value,
        is_primary,
        created_at
      )
    )
  )
`;

export const recentStudentsSelect = `
  id,
  first_name,
  last_name,
  preferred_name,
  legacy_customer_id,
  legacy_japanese_name,
  status,
  start_date,
  last_lesson_date,
  age_override,
  created_at,
  schools:schools!students_school_id_organization_id_fkey (
    id,
    name
  )
`;

export const trialLessonSelect = `
  id,
  organization_id,
  school_id,
  prospect_id,
  trial_date,
  trial_time,
  lesson_type,
  level_id,
  customer_request,
  internal_notes,
  trial_feedback,
  follow_up_notes,
  manual_follow_up_date,
  status,
  converted_student_id,
  no_show_at,
  follow_up_due_at,
  automated_follow_up_sent_at,
  phone_follow_up_completed_at,
  follow_up_state,
  created_at,
  updated_at,
  schools:schools!trial_lessons_school_id_organization_id_fkey (
    id,
    name
  ),
  prospects:prospects!trial_lessons_prospect_id_organization_id_school_id_fkey (
    id,
    japanese_name,
    furigana,
    alphabet_name,
    inquiry_methods (
      id,
      label
    ),
    acquisition_sources (
      id,
      label
    ),
    prospect_contacts:prospect_contacts!prospect_contacts_prospect_id_organization_id_school_id_fkey (
      id,
      contact_type,
      label,
      value,
      is_primary
    )
  ),
  class_levels (
    id,
    label
  ),
  booking_import:pending_trial_booking_imports!pending_trial_booking_imports_converted_trial_lesson_id_fkey (
    course
  ),
  assigned_teacher:profiles!trial_lessons_assigned_teacher_profile_id_fkey (
    id,
    full_name,
    email
  ),
  trial_lesson_participants:trial_lesson_participants!trial_lesson_participants_trial_lesson_id_organization_id_schoo (
    id,
    japanese_name,
    furigana,
    alphabet_name,
    date_of_birth,
    age_override,
    converted_student_id,
    age_group:class_levels!trial_lesson_participants_age_group_level_id_fkey (
      id,
      label
    ),
    requested_level:class_levels!trial_lesson_participants_requested_level_id_fkey (
      id,
      label
    )
  )
`;

export const trialPackageSelect = `
  id,
  organization_id,
  school_id,
  prospect_id,
  converted_student_id,
  package_type,
  lesson_type,
  level_id,
  total_lessons,
  status,
  customer_request,
  internal_notes,
  created_at,
  updated_at,
  schools:schools!trial_packages_school_id_organization_id_fkey (
    id,
    name
  ),
  prospects:prospects!trial_packages_prospect_id_organization_id_school_id_fkey (
    id,
    japanese_name,
    furigana,
    alphabet_name,
    inquiry_methods (
      id,
      label
    ),
    acquisition_sources (
      id,
      label
    ),
    prospect_contacts:prospect_contacts!prospect_contacts_prospect_id_organization_id_school_id_fkey (
      id,
      contact_type,
      label,
      value,
      is_primary
    )
  ),
  class_levels (
    id,
    label
  ),
  trial_package_lessons:trial_package_lessons!trial_package_lessons_package_id_organization_id_school_id_fkey (
    id,
    lesson_number,
    trial_lesson_id,
    lesson_date,
    lesson_time,
    assigned_teacher_staff_id,
    status,
    completed_at,
    cancelled_at,
    no_show_at,
    notes,
    assigned_teacher_staff:staff!trial_package_lessons_teacher_staff_id_organization_id_fkey (
      id,
      profile_id,
      legal_name,
      display_name,
      email
    ),
    linked_trial_lesson:trial_lessons!trial_package_lessons_trial_lesson_id_organization_id_school_id (
      id,
      trial_date,
      trial_time,
      status,
      assigned_teacher:profiles!trial_lessons_assigned_teacher_profile_id_fkey (
        id,
        full_name,
        email
      )
    )
  )
`;

export const communicationSelect = `
  id,
  organization_id,
  school_id,
  student_id,
  prospect_id,
  trial_lesson_id,
  communication_type,
  channel,
  recipient,
  subject,
  body,
  template_key,
  sent_at,
  sent_by,
  source,
  delivery_status,
  external_provider,
  external_message_id,
  error_message,
  created_at
`;

export const pendingTrialBookingImportSelect = `
  id,
  organization_id,
  school_id,
  source_type,
  source_mailbox,
  gmail_message_id,
  gmail_thread_id,
  received_at,
  sender,
  recipient,
  subject,
  booking_source,
  trial_type,
  student_name,
  email,
  phone,
  student_age,
  course,
  lesson_type,
  first_preferred_date,
  first_preferred_time,
  second_preferred_date,
  second_preferred_time,
  set_date,
  set_time,
  customer_message,
  raw_body,
  parse_status,
  parse_error,
  review_status,
  converted_trial_lesson_id,
  converted_at,
  converted_by,
  created_at,
  updated_at
`;

export const studentQuestionSelect = `
  id,
  organization_id,
  school_id,
  student_id,
  question,
  reminder_date,
  status,
  source_type,
  created_by,
  created_at,
  completed_at,
  updated_at,
  students:students!student_questions_student_id_organization_id_school_id_fkey (
    id,
    organization_id,
    school_id,
    first_name,
    last_name,
    preferred_name,
    status
  ),
  schools:schools!student_questions_school_id_organization_id_fkey (
    id,
    name,
    status
  )
`;

export const staffSelect = `
  id,
  organization_id,
  profile_id,
  legal_name,
  display_name,
  address,
  phone,
  email,
  employment_type,
  employment_start_date,
  employment_end_date,
  status,
  notes,
  created_at,
  updated_at,
  organizations:organizations!staff_organization_id_fkey (
    id,
    name,
    type,
    status
  ),
  profiles:profiles!staff_profile_id_fkey (
    id,
    email,
    full_name,
    status
  ),
  staff_school_assignments:staff_school_assignments!staff_school_assignments_staff_id_organization_id_fkey (
    id,
    organization_id,
    school_id,
    can_teach,
    status,
    start_date,
    end_date,
    schools:schools!staff_school_assignments_school_id_organization_id_fkey (
      id,
      name,
      status,
      timezone
    )
  )
`;

export const payrollPaymentSelect = `
  id,
  organization_id,
  payroll_entry_id,
  payment_date,
  amount,
  currency,
  payment_method,
  reference,
  notes,
  created_at,
  updated_at
`;

export const compensationTermSelect = `
  id,
  organization_id,
  school_id,
  staff_id,
  compensation_type,
  amount,
  unit,
  currency,
  effective_from,
  effective_to,
  notes,
  created_at,
  updated_at,
  schools:schools!staff_compensation_terms_school_id_organization_id_fkey (
    id,
    name,
    status
  ),
  staff:staff!staff_compensation_terms_staff_id_organization_id_fkey (
    id,
    legal_name,
    display_name,
    email
  )
`;

export const payrollEntrySelect = `
  id,
  organization_id,
  school_id,
  payroll_period_id,
  staff_id,
  compensation_term_id,
  compensation_type,
  compensation_amount,
  compensation_unit,
  currency,
  base_amount,
  adjustments_amount,
  gross_amount,
  deductions_amount,
  net_payable,
  status,
  notes,
  created_at,
  updated_at,
  staff:staff!payroll_entries_staff_id_organization_id_fkey (
    id,
    legal_name,
    display_name,
    email,
    profile_id
  ),
  staff_compensation_terms:staff_compensation_terms!payroll_entries_compensation_term_id_organization_id_fkey (
    id,
    compensation_type,
    amount,
    unit,
    currency,
    effective_from,
    effective_to
  ),
  payroll_payments:payroll_payments!payroll_payments_payroll_entry_id_organization_id_fkey (
    ${payrollPaymentSelect}
  )
`;

export const payrollPeriodSelect = `
  id,
  organization_id,
  school_id,
  scope,
  period_start,
  period_end,
  status,
  notes,
  created_at,
  updated_at,
  organizations:organizations!payroll_periods_organization_id_fkey (
    id,
    name,
    type,
    status
  ),
  schools:schools!payroll_periods_school_id_organization_id_fkey (
    id,
    name,
    status
  ),
  payroll_entries:payroll_entries!payroll_entries_payroll_period_id_organization_id_fkey (
    ${payrollEntrySelect}
  )
`;

export const billingStudentSummarySelect = `
  id,
  organization_id,
  school_id,
  first_name,
  last_name,
  preferred_name,
  status,
  schools:schools!students_school_id_organization_id_fkey (
    id,
    name,
    status
  )
`;

export const studentPaymentAllocationForChargeSelect = `
  id,
  organization_id,
  school_id,
  student_id,
  student_payment_id,
  student_charge_id,
  amount,
  currency,
  notes,
  created_at,
  updated_at,
  student_payments:student_payments!student_allocations_payment_scope_fkey (
    id,
    payment_date,
    amount,
    currency,
    payment_method,
    reference,
    status
  )
`;

export const studentPaymentAllocationForPaymentSelect = `
  id,
  organization_id,
  school_id,
  student_id,
  student_payment_id,
  student_charge_id,
  amount,
  currency,
  notes,
  created_at,
  updated_at,
  student_charges:student_charges!student_allocations_charge_scope_fkey (
    id,
    charge_type,
    description,
    amount,
    currency,
    due_date,
    status
  )
`;

export const studentRefundSelect = `
  id,
  organization_id,
  school_id,
  student_id,
  student_payment_id,
  refund_date,
  amount,
  currency,
  refund_method,
  reference,
  status,
  notes,
  created_at,
  updated_at,
  student_payments:student_payments!student_refunds_payment_scope_fkey (
    id,
    payment_date,
    amount,
    currency,
    payment_method,
    reference,
    status
  )
`;

export const studentChargeSelect = `
  id,
  organization_id,
  school_id,
  student_id,
  billing_period_start,
  billing_period_end,
  charge_type,
  collection_treatment,
  description,
  amount,
  currency,
  due_date,
  status,
  source_type,
  source_id,
  notes,
  created_at,
  updated_at,
  students:students!student_charges_student_fkey (
    ${billingStudentSummarySelect}
  ),
  student_payment_allocations:student_payment_allocations!student_allocations_charge_scope_fkey (
    ${studentPaymentAllocationForChargeSelect}
  )
`;

export const studentPaymentSelect = `
  id,
  organization_id,
  school_id,
  student_id,
  payment_date,
  amount,
  currency,
  payment_method,
  reference,
  status,
  notes,
  created_at,
  updated_at,
  students:students!student_payments_student_fkey (
    ${billingStudentSummarySelect}
  ),
  student_payment_allocations:student_payment_allocations!student_allocations_payment_scope_fkey (
    ${studentPaymentAllocationForPaymentSelect}
  ),
  student_refunds:student_refunds!student_refunds_payment_scope_fkey (
    id,
    refund_date,
    amount,
    currency,
    refund_method,
    reference,
    status,
    notes,
    created_at
  )
`;

export const expenseCategorySelect = `
  id,
  organization_id,
  school_id,
  name,
  code,
  status,
  sort_order,
  created_at,
  updated_at,
  schools:schools!expense_categories_school_id_organization_id_fkey (
    id,
    name,
    status
  )
`;

export const expenseSelect = `
  id,
  organization_id,
  school_id,
  expense_date,
  category_id,
  vendor,
  description,
  amount,
  currency,
  tax_amount,
  payment_method,
  reference,
  receipt_reference,
  receipt_file_path,
  receipt_original_name,
  notes,
  status,
  recurring_template_id,
  recurring_period_start,
  source_type,
  source_reference,
  financial_document_id,
  created_by,
  voided_by,
  voided_at,
  void_reason,
  created_at,
  updated_at,
  schools:schools!expenses_school_id_organization_id_fkey (
    id,
    name,
    status
  ),
  expense_categories:expense_categories!expenses_category_id_organization_id_fkey (
    id,
    name,
    code,
    status
  ),
  created_by_profile:profiles!expenses_created_by_fkey (
    id,
    full_name,
    email
  ),
  voided_by_profile:profiles!expenses_voided_by_fkey (
    id,
    full_name,
    email
  )
`;

export const recurringExpenseTemplateSelect = `
  id,
  organization_id,
  school_id,
  category_id,
  name,
  vendor,
  amount,
  currency,
  tax_amount,
  payment_method,
  recurrence,
  start_date,
  end_date,
  notes,
  status,
  created_by,
  created_at,
  updated_at,
  schools:schools!recurring_expense_templates_school_id_organization_id_fkey (
    id,
    name,
    status
  ),
  expense_categories:expense_categories!recurring_expense_templates_category_id_organization_id_fkey (
    id,
    name,
    code,
    status
  )
`;

export const financialDocumentSelect = `
  id,
  organization_id,
  school_id,
  source,
  source_mailbox,
  gmail_message_id,
  gmail_thread_id,
  received_at,
  sender,
  recipient,
  subject,
  title,
  vendor,
  document_filename,
  document_mime_type,
  document_file_path,
  detected_amount,
  detected_currency,
  category_id,
  status,
  is_read,
  linked_expense_id,
  processed_at,
  processed_by,
  raw_body,
  metadata,
  created_at,
  updated_at,
  schools:schools!financial_documents_school_id_organization_id_fkey (
    id,
    name,
    status
  ),
  expense_categories:expense_categories!financial_documents_category_id_organization_id_fkey (
    id,
    name,
    code,
    status
  ),
  linked_expense:expenses!financial_documents_linked_expense_id_org_school_fkey (
    id,
    description,
    amount,
    currency,
    expense_date,
    status
  )
`;

export const financialDocumentRuleSelect = `
  id,
  organization_id,
  school_id,
  sender_domain,
  subject_contains,
  vendor,
  category_id,
  expected_amount,
  currency,
  processing_mode,
  status,
  notes,
  created_by,
  created_at,
  updated_at,
  schools:schools!financial_document_rules_school_id_organization_id_fkey (
    id,
    name,
    status
  ),
  expense_categories:expense_categories!financial_document_rules_category_id_organization_id_fkey (
    id,
    name,
    code,
    status
  )
`;

export const officeTodoSelect = `
  id,
  organization_id,
  school_id,
  title,
  description,
  status,
  due_date,
  source_type,
  source_reference,
  assigned_profile_id,
  created_by,
  completed_at,
  completed_by,
  metadata,
  created_at,
  updated_at,
  schools:schools!office_todo_items_school_id_organization_id_fkey (
    id,
    name,
    status
  ),
  assigned_profile:profiles!office_todo_items_assigned_profile_id_fkey (
    id,
    full_name,
    email
  )
`;

export const prospectCandidateSelect = `
  id,
  organization_id,
  school_id,
  japanese_name,
  furigana,
  alphabet_name,
  prospect_contacts:prospect_contacts!prospect_contacts_prospect_id_organization_id_school_id_fkey (
    id,
    contact_type,
    label,
    value,
    is_primary
  )
`;

export const pendingTrialBookingReviewEditableColumns = [
  "student_name",
  "email",
  "phone",
  "student_age",
  "course",
  "lesson_type",
  "first_preferred_date",
  "first_preferred_time",
  "second_preferred_date",
  "second_preferred_time",
  "set_date",
  "set_time",
  "customer_message",
  "review_status"
];

export async function fetchDashboardData(supabase, options = {}) {
  try {
    const [studentsResult, schools, staff, recentStudents, cronHealthResult] = await Promise.all([
      fetchStudents(supabase),
      countRows(supabase, "schools", { column: "status", value: "active" }),
      countRows(supabase, "staff", { column: "status", value: "active" }),
      fetchRecentStudents(supabase),
      options.includeCronHealth
        ? fetchGmailTrialBookingCronHealth(supabase)
        : Promise.resolve({ data: null, error: null })
    ]);

    if (studentsResult.error) throw studentsResult.error;
    if (cronHealthResult.error) throw cronHealthResult.error;

    return {
      data: {
        metrics: {
          schools,
          staff
        },
        studentMetrics: getStudentSummaryMetrics(studentsResult.data || []),
        recentStudents,
        cronHealth: cronHealthResult.data
      },
      error: null
    };
  } catch (error) {
    return { data: null, error };
  }
}

export async function fetchGmailTrialBookingCronHealth(supabase) {
  const { data, error } = await supabase.rpc("get_gmail_trial_booking_cron_health");
  const row = Array.isArray(data) ? data[0] : data;

  return {
    data: normalizeGmailTrialBookingCronHealth(row),
    error
  };
}

export async function fetchFinanceDashboardSummary(supabase, filters = {}) {
  const { data, error } = await supabase.rpc("get_finance_dashboard_mvp", {
    p_organization_id: emptyToNull(filters.organizationId),
    p_date_from: emptyToNull(filters.dateFrom),
    p_date_to: emptyToNull(filters.dateTo),
    p_school_id: emptyToNull(filters.schoolId),
    p_as_of_date: emptyToNull(filters.asOfDate)
  });

  return { data: data || [], error };
}

export async function fetchStudentMonthlyBillingSnapshots(supabase, filters = {}) {
  const { data, error } = await supabase.rpc("get_student_monthly_billing_snapshots_mvp", {
    p_billing_month: emptyToNull(filters.billingMonth),
    p_organization_id: emptyToNull(filters.organizationId),
    p_school_id: emptyToNull(filters.schoolId)
  });

  return {
    data: (data || []).map(normalizeMonthlyBillingRow),
    error
  };
}

export async function fetchStudentMonthlyCollectionCharges(supabase, filters = {}) {
  const { data, error } = await supabase.rpc("get_student_monthly_collection_charges_mvp", {
    p_billing_month: emptyToNull(filters.billingMonth),
    p_organization_id: emptyToNull(filters.organizationId),
    p_school_id: emptyToNull(filters.schoolId)
  });
  return { data: data || [], error };
}

export async function fetchStudentMonthlyBillingStopAlerts(supabase, filters = {}) {
  const { data, error } = await supabase.rpc("get_student_monthly_billing_stop_alerts_mvp", {
    p_organization_id: emptyToNull(filters.organizationId),
    p_reference_month: emptyToNull(filters.billingMonth),
    p_school_id: emptyToNull(filters.schoolId)
  });

  return { data: data || [], error };
}

export async function createStudentMonthlyBillingSnapshots(supabase, input = {}) {
  const { data, error } = await supabase.rpc("create_student_monthly_billing_snapshots_mvp", {
    p_billing_month: emptyToNull(input.billingMonth),
    p_organization_id: emptyToNull(input.organizationId),
    p_school_id: emptyToNull(input.schoolId)
  });

  const row = Array.isArray(data) ? data[0] : data;
  return { data: row || null, error };
}

export async function updateStudentMonthlyBillingSnapshot(supabase, snapshotId, input = {}) {
  const payload = buildMonthlyBillingSnapshotUpdate(input);
  const { data, error } = await supabase.rpc("update_student_monthly_billing_snapshot_mvp", {
    p_comment: payload.comment,
    p_final_amount: payload.finalAmount,
    p_override_reason: payload.overrideReason,
    p_refund_amount: payload.refundAmount,
    p_snapshot_id: snapshotId
  });

  return { data, error, payload };
}

export async function fetchStudents(supabase, input = "") {
  const filters = typeof input === "string" ? { search: input } : input || {};
  let query = supabase
    .from("students")
    .select(studentListSelect)
    .order("last_name", { ascending: true })
    .order("first_name", { ascending: true })
    .limit(1000);

  if (filters.status && filters.status !== "all") {
    query = query.eq("status", filters.status);
  }

  const trimmed = (filters.search || "").trim();
  if (trimmed) {
    const term = `%${trimmed}%`;
    query = query.or(`first_name.ilike.${term},last_name.ilike.${term},preferred_name.ilike.${term},legacy_customer_id.ilike.${term},legacy_japanese_name.ilike.${term}`);
  }

  const { data, error } = await query;
  return { data, error };
}

export async function fetchStudentProfile(supabase, studentId) {
  const { data, error } = await supabase
    .from("students")
    .select(studentProfileSelect)
    .eq("id", studentId)
    .maybeSingle();

  return { data, error };
}

export async function fetchStudentCommunications(supabase, studentId) {
  const { data, error } = await supabase
    .from("communications")
    .select(communicationSelect)
    .eq("student_id", studentId)
    .order("created_at", { ascending: false })
    .limit(12);

  return { data: data || [], error };
}

export async function sendAiEigoStudentInvitation(supabase, studentId) {
  const { data, error } = await supabase.rpc("send_ai_eigo_student_invitation_mvp", {
    p_student_id: studentId
  });

  return { data: normalizeAiEigoInvitationResponse(data), error };
}

export async function fetchStudentQuestions(supabase, filters = {}) {
  const pageSize = 500;
  const rows = [];

  while (true) {
    const requested = filters.limit ? Math.min(pageSize, filters.limit - rows.length) : pageSize;
    if (requested <= 0) break;

    let query = supabase
      .from("student_questions")
      .select(studentQuestionSelect)
      .order("reminder_date", { ascending: true })
      .order("created_at", { ascending: true })
      .order("id", { ascending: true });

    if (filters.studentId) query = query.eq("student_id", filters.studentId);
    if (filters.status && filters.status !== "all") query = query.eq("status", filters.status);

    const { data, error } = await query.range(rows.length, rows.length + requested - 1);
    if (error) return { data: rows, error };
    rows.push(...(data || []));
    if (!data || data.length < requested) break;
  }

  return { data: rows, error: null };
}

export async function fetchStudentQuestionBadgeCount(supabase, today = getTodayDateString()) {
  const { count, error } = await supabase
    .from("student_questions")
    .select("id", { count: "exact", head: true })
    .eq("status", "open")
    .lte("reminder_date", normalizeQuestionDate(today));

  return { count: count ?? 0, error };
}

export async function createStudentQuestion(supabase, input) {
  const row = buildStudentQuestionInsert(input);
  const { data, error } = await supabase
    .from("student_questions")
    .insert(row)
    .select(studentQuestionSelect)
    .maybeSingle();

  return { data, error, row };
}

export async function markStudentQuestionDone(supabase, questionId) {
  const patch = buildStudentQuestionDonePatch();
  const { data, error } = await supabase
    .from("student_questions")
    .update(patch)
    .eq("id", questionId)
    .select(studentQuestionSelect)
    .maybeSingle();

  return { data, error, patch };
}

export async function changeStudentQuestionDate(supabase, questionId, reminderDate) {
  const patch = buildStudentQuestionDatePatch(reminderDate);
  const { data, error } = await supabase
    .from("student_questions")
    .update(patch)
    .eq("id", questionId)
    .select(studentQuestionSelect)
    .maybeSingle();

  return { data, error, patch };
}

export async function deleteStudentQuestion(supabase, questionId) {
  const { data, error } = await supabase
    .from("student_questions")
    .delete()
    .eq("id", questionId)
    .select("id, student_id")
    .maybeSingle();

  return { data, error };
}

export async function fetchCommunications(supabase, filters = {}) {
  let query = supabase
    .from("communications")
    .select(communicationSelect)
    .order("created_at", { ascending: false })
    .limit(filters.limit || 200);

  if (filters.studentId) {
    query = query.eq("student_id", filters.studentId);
  }

  if (filters.prospectId) {
    query = query.eq("prospect_id", filters.prospectId);
  }

  if (filters.trialLessonId) {
    query = query.eq("trial_lesson_id", filters.trialLessonId);
  }

  const { data, error } = await query;
  return { data: data || [], error };
}

export async function fetchSchools(supabase) {
  const { data, error } = await supabase
    .from("schools")
    .select(
      `
        id,
        organization_id,
        name,
        status,
        created_at,
        organizations (
          id,
          name,
          type,
          status
        )
      `
    )
    .order("name", { ascending: true });

  return { data, error };
}

export async function fetchOrganizations(supabase) {
  const { data, error } = await supabase
    .from("organizations")
    .select("id, name, type, status")
    .order("name", { ascending: true });

  return { data, error };
}

export async function fetchProfilesForStaff(supabase) {
  const { data, error } = await supabase
    .from("profiles")
    .select("id, email, full_name, status")
    .order("full_name", { ascending: true, nullsFirst: false })
    .order("email", { ascending: true, nullsFirst: false });

  return { data, error };
}

export async function fetchClassLevels(supabase) {
  const { data, error } = await supabase
    .from("class_levels")
    .select("id, label")
    .eq("status", "active")
    .order("sort_order", { ascending: true });

  return { data, error };
}

export async function fetchInquiryMethods(supabase) {
  const { data, error } = await supabase
    .from("inquiry_methods")
    .select("id, label")
    .eq("status", "active")
    .order("sort_order", { ascending: true });

  return { data, error };
}

export async function fetchAcquisitionSources(supabase) {
  const { data, error } = await supabase
    .from("acquisition_sources")
    .select("id, label")
    .eq("status", "active")
    .order("sort_order", { ascending: true });

  return { data, error };
}

export async function fetchSchoolTeachers(supabase, schoolId, options = {}) {
  const { data, error } = await supabase.rpc("school_teacher_options", {
    p_school_id: schoolId
  });

  const teachers = options.requireProfile ? (data || []).filter((teacher) => teacher.profile_id) : data || [];
  return { data: teachers, error };
}

export async function fetchUnverifiedRicoCancellations(supabase, filters = {}) {
  const { data, error } = await supabase.rpc("get_unverified_rico_cancellations_mvp", {
    p_organization_id: emptyToNull(filters.organizationId),
    p_school_id: emptyToNull(filters.schoolId),
    p_billing_month: emptyToNull(filters.billingMonth)
  });

  return { data: data || [], count: data?.length || 0, error };
}

export async function verifyRicoCancellation(supabase, profileId, billingMonth) {
  return supabase.rpc("verify_rico_cancellation_mvp", {
    p_profile_id: profileId,
    p_billing_month: billingMonth
  });
}

export async function fetchClasses(supabase, filters = {}) {
  let query = supabase
    .from("classes")
    .select(classSelect)
    .order("lesson_day", { ascending: true })
    .order("lesson_time", { ascending: true });

  if (filters.schoolId && filters.schoolId !== "all") {
    query = query.eq("school_id", filters.schoolId);
  }

  if (filters.status && filters.status !== "all") {
    query = query.eq("status", filters.status);
  }

  const { data, error } = await query;
  return { data: data || [], error };
}

export async function fetchClassOptions(supabase, schoolId, options = {}) {
  if (!schoolId) return { data: [], error: null };

  const { data, error } = await fetchClasses(supabase, {
    schoolId,
    status: options.includeInactive ? "all" : "active"
  });
  if (error) return { data: [], error };

  const currentClassId = options.currentClassId || "";
  const classes = (data || []).filter((classRow) => classRow.status === "active" || classRow.id === currentClassId);
  return { data: classes, error: null };
}

export async function fetchClassProfile(supabase, classId) {
  const { data, error } = await supabase
    .from("classes")
    .select(classProfileSelect)
    .eq("id", classId)
    .maybeSingle();

  return { data, error };
}

export async function searchClassStudentCandidates(supabase, classRow, search) {
  const term = String(search || "").trim().replace(/[^\p{L}\p{N}\s-]/gu, " ").trim();
  if (!term || !classRow?.id || !classRow?.school_id || !classRow?.organization_id) {
    return { data: [], error: null };
  }
  return supabase.from("students")
    .select(`id,organization_id,school_id,first_name,last_name,preferred_name,legacy_japanese_name,status,
      student_enrollments:student_enrollments!student_enrollments_student_id_organization_id_school_id_fkey (
        id,class_id,status,start_date,
        classes:classes!student_enrollments_class_id_organization_id_school_id_fkey (id,lesson_day,lesson_time,
          assigned_teacher_staff:staff!classes_assigned_teacher_staff_id_organization_id_fkey (id,legal_name,display_name,email))
      )`)
    .eq("organization_id", classRow.organization_id)
    .eq("school_id", classRow.school_id)
    .eq("status", "active")
    .or(`first_name.ilike.%${term}%,last_name.ilike.%${term}%,preferred_name.ilike.%${term}%,legacy_japanese_name.ilike.%${term}%`)
    .order("last_name", { ascending: true })
    .order("first_name", { ascending: true })
    .limit(50);
}

export async function addExistingStudentToClass(supabase, classId, studentId) {
  return supabase.rpc("add_existing_student_to_class_mvp", {
    p_class_id: classId,
    p_student_id: studentId
  });
}

export async function removeStudentFromClass(supabase, classId, enrollmentId) {
  return supabase.rpc("remove_student_from_class_mvp", {
    p_class_id: classId,
    p_enrollment_id: enrollmentId
  });
}

export async function previewClassTemplateEmail(supabase, classId, templateKey) {
  return supabase.rpc("preview_class_template_email_mvp", {
    p_class_id: classId,
    p_template_key: templateKey
  });
}

export async function sendClassTemplateEmail(supabase, classId, templateKey) {
  return supabase.rpc("send_class_template_email_mvp", {
    p_class_id: classId,
    p_template_key: templateKey
  });
}

// The production class RPCs and selects use the teacher-specific class column.
export async function createClass(supabase, input) {
  const { data, error } = await supabase.rpc("create_class_mvp", {
    p_assigned_teacher_staff_id: emptyToNull(input.assignedTeacherStaffId),
    p_assigned_teacher_profile_id: null,
    p_class_level_id: null,
    p_lesson_day: emptyToNull(input.lessonDay),
    p_lesson_time: emptyToNull(input.lessonTime),
    p_lesson_type: null,
    p_school_id: input.schoolId,
    p_status: input.status || "active"
  });

  return { data, error };
}

export async function updateClass(supabase, input) {
  const { data, error } = await supabase.rpc("update_class_mvp", {
    p_assigned_teacher_staff_id: emptyToNull(input.assignedTeacherStaffId),
    p_assigned_teacher_profile_id: null,
    p_class_id: input.classId,
    p_class_level_id: null,
    p_lesson_day: emptyToNull(input.lessonDay),
    p_lesson_time: emptyToNull(input.lessonTime),
    p_lesson_type: null,
    p_school_id: input.schoolId,
    p_status: input.status || "active"
  });

  return { data, error };
}

export async function deleteClass(supabase, classId) {
  const { data, error } = await supabase.rpc("delete_class_mvp", {
    p_class_id: classId
  });

  return { data, error };
}

export async function fetchEligibleTeachersBySchools(supabase, schoolIds = []) {
  const uniqueSchoolIds = [...new Set((schoolIds || []).filter(Boolean))];
  if (!uniqueSchoolIds.length) return { data: {}, error: null };

  const results = await Promise.all(
    uniqueSchoolIds.map(async (schoolId) => {
      const result = await fetchSchoolTeachers(supabase, schoolId);
      return { schoolId, ...result };
    })
  );

  return {
    data: results.reduce((accumulator, result) => {
      accumulator[result.schoolId] = result.data || [];
      return accumulator;
    }, {}),
    error: results.find((result) => result.error)?.error || null
  };
}

export async function fetchStaffMembers(supabase, search = "") {
  const { data, error } = await supabase
    .from("staff")
    .select(staffSelect)
    .order("display_name", { ascending: true, nullsFirst: false })
    .order("legal_name", { ascending: true })
    .limit(200);

  const trimmed = search.trim().toLowerCase();
  const filtered = trimmed
    ? (data || []).filter((staffMember) =>
        [
          staffMember.display_name,
          staffMember.legal_name,
          staffMember.email,
          staffMember.phone,
          staffMember.employment_type,
          staffMember.status,
          staffMember.profiles?.email,
          staffMember.profiles?.full_name,
          ...(staffMember.staff_school_assignments || []).map((assignment) => assignment.schools?.name)
        ]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(trimmed))
      )
    : data;

  return { data: filtered || [], error };
}

export async function fetchStaffMember(supabase, staffId) {
  const { data, error } = await supabase
    .from("staff")
    .select(staffSelect)
    .eq("id", staffId)
    .maybeSingle();

  return { data, error };
}

export async function createStaffMember(supabase, input) {
  const { data, error } = await supabase.rpc("create_staff_member_mvp", {
    p_organization_id: input.organizationId,
    p_profile_id: emptyToNull(input.profileId),
    p_legal_name: input.legalName,
    p_display_name: emptyToNull(input.displayName),
    p_address: emptyToNull(input.address),
    p_phone: emptyToNull(input.phone),
    p_email: emptyToNull(input.email),
    p_employment_type: input.employmentType,
    p_employment_start_date: emptyToNull(input.employmentStartDate),
    p_employment_end_date: emptyToNull(input.employmentEndDate),
    p_status: input.status,
    p_notes: emptyToNull(input.notes),
    p_assignments: serializeStaffAssignments(input.assignments)
  });

  return { data, error };
}

export async function updateStaffMember(supabase, input) {
  const { data, error } = await supabase.rpc("update_staff_member_mvp", {
    p_staff_id: input.staffId,
    p_profile_id: emptyToNull(input.profileId),
    p_legal_name: input.legalName,
    p_display_name: emptyToNull(input.displayName),
    p_address: emptyToNull(input.address),
    p_phone: emptyToNull(input.phone),
    p_email: emptyToNull(input.email),
    p_employment_type: input.employmentType,
    p_employment_start_date: emptyToNull(input.employmentStartDate),
    p_employment_end_date: emptyToNull(input.employmentEndDate),
    p_status: input.status,
    p_notes: emptyToNull(input.notes),
    p_assignments: serializeStaffAssignments(input.assignments)
  });

  return { data, error };
}

export async function fetchStaffCapacity(supabase, staffId) {
  const [settings, programs, eligibility, windows, blocks] = await Promise.all([
    supabase.from("staff_coaching_settings").select("staff_id, organization_id, enabled").eq("staff_id", staffId).maybeSingle(),
    supabase.from("coaching_programs").select("id, label, sort_order, active").eq("active", true).order("sort_order"),
    supabase.from("staff_coaching_programs").select("program_id").eq("staff_id", staffId),
    supabase.from("staff_availability_windows").select("id, school_id, weekday, start_time, end_time, active").eq("staff_id", staffId).eq("active", true).order("weekday").order("start_time"),
    supabase.from("staff_availability_blocks").select("id, school_id, local_date, start_time, end_time, reason, active").eq("staff_id", staffId).eq("active", true).order("local_date", { ascending: false })
  ]);
  return {
    data: {
      enabled: settings.data?.enabled || false,
      hasSettings: Boolean(settings.data),
      programs: programs.data || [],
      eligibleProgramIds: (eligibility.data || []).map((row) => row.program_id),
      windows: windows.data || [],
      blocks: blocks.data || []
    },
    error: [settings, programs, eligibility, windows, blocks].find((result) => result.error)?.error || null
  };
}

export async function setStaffCoachingEnabled(supabase, staff, enabled) {
  return supabase.from("staff_coaching_settings").upsert({
    staff_id: staff.id,
    organization_id: staff.organization_id,
    enabled: Boolean(enabled)
  }, { onConflict: "staff_id" });
}

export async function setStaffCoachingProgram(supabase, staff, programId, eligible) {
  if (eligible) {
    return supabase.from("staff_coaching_programs").insert({
      staff_id: staff.id,
      organization_id: staff.organization_id,
      program_id: programId
    });
  }
  return supabase.from("staff_coaching_programs").delete().eq("staff_id", staff.id).eq("program_id", programId);
}

export async function saveStaffAvailabilityWindow(supabase, staff, input) {
  const row = {
    organization_id: staff.organization_id,
    staff_id: staff.id,
    school_id: input.schoolId,
    weekday: Number(input.weekday),
    start_time: input.startTime,
    end_time: input.endTime,
    active: true
  };
  return input.id
    ? supabase.from("staff_availability_windows").update(row).eq("id", input.id).eq("staff_id", staff.id)
    : supabase.from("staff_availability_windows").insert(row);
}

export async function disableStaffAvailabilityWindow(supabase, staffId, id) {
  return supabase.from("staff_availability_windows").update({ active: false }).eq("id", id).eq("staff_id", staffId);
}

export async function saveStaffAvailabilityBlock(supabase, staff, input) {
  return supabase.from("staff_availability_blocks").insert({
    organization_id: staff.organization_id,
    staff_id: staff.id,
    school_id: input.schoolId,
    local_date: input.localDate,
    start_time: input.startTime,
    end_time: input.endTime,
    reason: input.reason.trim() || null
  });
}

export async function disableStaffAvailabilityBlock(supabase, staffId, id) {
  return supabase.from("staff_availability_blocks").update({ active: false }).eq("id", id).eq("staff_id", staffId);
}

export async function fetchTeacherClassCounts(supabase, staffIds = []) {
  const uniqueStaffIds = [...new Set((staffIds || []).filter(Boolean))];
  if (!uniqueStaffIds.length) return { data: {}, error: null };

  const { data, error } = await supabase
    .from("student_enrollments")
    .select("id, assigned_teacher_staff_id")
    .eq("status", "active")
    .in("assigned_teacher_staff_id", uniqueStaffIds);

  if (error) return { data: {}, error };

  return {
    data: (data || []).reduce((accumulator, row) => {
      const staffId = row.assigned_teacher_staff_id;
      accumulator[staffId] = (accumulator[staffId] || 0) + 1;
      return accumulator;
    }, {}),
    error: null
  };
}

export async function fetchTeacherAssignedClasses(supabase, staffId) {
  if (!staffId) return { data: [], error: null };

  const { data, error } = await supabase
    .from("student_enrollments")
    .select(
      `
        id,
        status,
        assigned_teacher_staff_id,
        students:students!student_enrollments_student_id_organization_id_school_id_fkey (
          id,
          first_name,
          last_name,
          preferred_name,
          status
        ),
        classes:classes!student_enrollments_class_id_organization_id_school_id_fkey (
          id,
          organization_id,
          school_id,
          lesson_day,
          lesson_time,
          status,
          schools:schools!classes_school_id_organization_id_fkey (
            id,
            name,
            status
          )
        )
      `
    )
    .eq("assigned_teacher_staff_id", staffId)
    .in("status", ["active", "pending", "paused"])
    .order("created_at", { ascending: false });

  if (error) return { data: [], error };

  return {
    data: (data || []).map((row) => ({
      ...(row.classes || {}),
      enrollment_id: row.id,
      enrollment_status: row.status,
      students: row.students
    })),
    error: null
  };
}

export async function fetchTeacherUpcomingTrialLessons(supabase, profileId) {
  if (!profileId) return { data: [], error: null };

  const { data, error } = await supabase
    .from("trial_lessons")
    .select(
      `
        id,
        organization_id,
        school_id,
        trial_date,
        trial_time,
        lesson_type,
        level_id,
        status,
        schools:schools!trial_lessons_school_id_organization_id_fkey (
          id,
          name,
          status
        ),
        prospects:prospects!trial_lessons_prospect_id_organization_id_school_id_fkey (
          id,
          japanese_name,
          alphabet_name
        ),
        class_levels (
          id,
          label
        )
      `
    )
    .eq("assigned_teacher_profile_id", profileId)
    .gte("trial_date", getTodayDateString())
    .order("trial_date", { ascending: true })
    .order("trial_time", { ascending: true })
    .limit(20);

  return { data: data || [], error };
}

export async function fetchStaffCompensationTerms(supabase, staffId) {
  const { data, error } = await supabase
    .from("staff_compensation_terms")
    .select(compensationTermSelect)
    .eq("staff_id", staffId)
    .order("effective_from", { ascending: false })
    .order("created_at", { ascending: false });

  return { data: data || [], error };
}

export async function createStaffCompensationTerm(supabase, input) {
  const { data, error } = await supabase.rpc("create_staff_compensation_term_mvp", {
    p_staff_id: input.staffId,
    p_school_id: emptyToNull(input.schoolId),
    p_compensation_type: input.compensationType,
    p_amount: normalizePayrollAmount(input.amount),
    p_unit: input.unit,
    p_currency: emptyToNull(input.currency) || "JPY",
    p_effective_from: emptyToNull(input.effectiveFrom),
    p_effective_to: emptyToNull(input.effectiveTo),
    p_notes: emptyToNull(input.notes)
  });

  return { data, error };
}

export async function fetchPayrollPeriods(supabase) {
  const { data, error } = await supabase
    .from("payroll_periods")
    .select(payrollPeriodSelect)
    .order("period_start", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(100);

  return { data: data || [], error };
}

export async function fetchPayrollPeriod(supabase, payrollPeriodId) {
  const { data, error } = await supabase
    .from("payroll_periods")
    .select(payrollPeriodSelect)
    .eq("id", payrollPeriodId)
    .maybeSingle();

  return { data, error };
}

export async function createPayrollPeriod(supabase, input) {
  const { data, error } = await supabase.rpc("create_payroll_period_mvp", {
    p_organization_id: input.organizationId,
    p_scope: input.scope,
    p_school_id: emptyToNull(input.schoolId),
    p_period_start: emptyToNull(input.periodStart),
    p_period_end: emptyToNull(input.periodEnd),
    p_status: input.status,
    p_notes: emptyToNull(input.notes)
  });

  return { data, error };
}

export async function updatePayrollPeriod(supabase, input) {
  const { data, error } = await supabase.rpc("update_payroll_period_mvp", {
    p_payroll_period_id: input.payrollPeriodId,
    p_status: input.status,
    p_notes: emptyToNull(input.notes)
  });

  return { data, error };
}

export async function fetchPayrollEntry(supabase, payrollEntryId) {
  const { data, error } = await supabase
    .from("payroll_entries")
    .select(payrollEntrySelect)
    .eq("id", payrollEntryId)
    .maybeSingle();

  return { data, error };
}

export async function createPayrollEntry(supabase, input) {
  const { data, error } = await supabase.rpc("create_payroll_entry_mvp", {
    p_payroll_period_id: input.payrollPeriodId,
    p_staff_id: input.staffId,
    p_compensation_term_id: emptyToNull(input.compensationTermId),
    p_currency: emptyToNull(input.currency) || "JPY",
    p_base_amount: normalizePayrollAmount(input.baseAmount),
    p_adjustments_amount: normalizePayrollAmount(input.adjustmentsAmount),
    p_gross_amount: normalizePayrollAmount(input.grossAmount),
    p_deductions_amount: normalizePayrollAmount(input.deductionsAmount),
    p_net_payable: normalizePayrollAmount(input.netPayable),
    p_status: input.status,
    p_notes: emptyToNull(input.notes)
  });

  return { data, error };
}

export async function updatePayrollEntry(supabase, input) {
  const { data, error } = await supabase.rpc("update_payroll_entry_mvp", {
    p_payroll_entry_id: input.payrollEntryId,
    p_compensation_term_id: emptyToNull(input.compensationTermId),
    p_currency: emptyToNull(input.currency) || "JPY",
    p_base_amount: normalizePayrollAmount(input.baseAmount),
    p_adjustments_amount: normalizePayrollAmount(input.adjustmentsAmount),
    p_gross_amount: normalizePayrollAmount(input.grossAmount),
    p_deductions_amount: normalizePayrollAmount(input.deductionsAmount),
    p_net_payable: normalizePayrollAmount(input.netPayable),
    p_status: input.status,
    p_notes: emptyToNull(input.notes)
  });

  return { data, error };
}

export async function recordPayrollPayment(supabase, input) {
  const { data, error } = await supabase.rpc("record_payroll_payment_mvp", {
    p_payroll_entry_id: input.payrollEntryId,
    p_payment_date: emptyToNull(input.paymentDate),
    p_amount: normalizePayrollAmount(input.amount),
    p_payment_method: input.paymentMethod,
    p_reference: emptyToNull(input.reference),
    p_notes: emptyToNull(input.notes)
  });

  return { data, error };
}

export async function fetchStudentBillingSummary(supabase, studentId) {
  const { data, error } = await supabase.rpc("get_student_billing_summary_mvp", {
    p_student_id: studentId
  });

  return { data: data || [], error };
}

export async function fetchStudentBilling(supabase, studentId) {
  const [summaryResult, chargesResult, paymentsResult, refundsResult] = await Promise.all([
    fetchStudentBillingSummary(supabase, studentId),
    supabase
      .from("student_charges")
      .select(studentChargeSelect)
      .eq("student_id", studentId)
      .order("due_date", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: false }),
    supabase
      .from("student_payments")
      .select(studentPaymentSelect)
      .eq("student_id", studentId)
      .order("payment_date", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase
      .from("student_refunds")
      .select(studentRefundSelect)
      .eq("student_id", studentId)
      .order("refund_date", { ascending: false })
      .order("created_at", { ascending: false })
  ]);

  const error = [summaryResult.error, chargesResult.error, paymentsResult.error, refundsResult.error].filter(Boolean)[0] || null;

  return {
    data: {
      summary: summaryResult.data || [],
      charges: chargesResult.data || [],
      payments: paymentsResult.data || [],
      refunds: refundsResult.data || []
    },
    error
  };
}

export async function fetchStudentCharge(supabase, studentId, chargeId) {
  const { data, error } = await supabase
    .from("student_charges")
    .select(studentChargeSelect)
    .eq("id", chargeId)
    .eq("student_id", studentId)
    .maybeSingle();

  return { data, error };
}


export async function fetchStudentBillingPlanOptions(supabase, studentId) {
  const { data, error } = await supabase.rpc("get_student_billing_plan_options_mvp", {
    p_student_id: studentId
  });

  return {
    data: (data || []).map(normalizeBillingPlan),
    error
  };
}

export async function fetchBillingPlans(supabase, filters = {}) {
  let query = supabase
    .from("billing_plans")
    .select(
      "id, organization_id, school_id, name, lesson_type, lesson_duration_minutes, lessons_per_month, class_level_id, monthly_fee_yen, active, sort_order, created_at, updated_at, class_levels:class_levels!billing_plans_class_level_id_fkey ( id, label )"
    )
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });

  if (filters.organizationId) {
    query = query.eq("organization_id", filters.organizationId);
  }

  if (filters.schoolId) {
    query = query.or(`school_id.is.null,school_id.eq.${filters.schoolId}`);
  }

  const { data, error } = await query;
  return { data: (data || []).map(normalizeBillingPlan), error };
}

export async function createBillingPlan(supabase, form) {
  const row = buildBillingPlanMutation(form);
  const { data, error } = await supabase
    .from("billing_plans")
    .insert(row)
    .select(
      "id, organization_id, school_id, name, lesson_type, lesson_duration_minutes, lessons_per_month, class_level_id, monthly_fee_yen, active, sort_order, created_at, updated_at, class_levels:class_levels!billing_plans_class_level_id_fkey ( id, label )"
    )
    .single();

  return { data: data ? normalizeBillingPlan(data) : null, error, row };
}

export async function updateBillingPlan(supabase, planId, form) {
  const row = buildBillingPlanMutation(form);
  const { data, error } = await supabase
    .from("billing_plans")
    .update(row)
    .eq("id", planId)
    .select(
      "id, organization_id, school_id, name, lesson_type, lesson_duration_minutes, lessons_per_month, class_level_id, monthly_fee_yen, active, sort_order, created_at, updated_at, class_levels:class_levels!billing_plans_class_level_id_fkey ( id, label )"
    )
    .single();

  return { data: data ? normalizeBillingPlan(data) : null, error, row };
}

export async function setBillingPlanActive(supabase, planId, active) {
  const { data, error } = await supabase
    .from("billing_plans")
    .update({ active: Boolean(active) })
    .eq("id", planId)
    .select(
      "id, organization_id, school_id, name, lesson_type, lesson_duration_minutes, lessons_per_month, class_level_id, monthly_fee_yen, active, sort_order, created_at, updated_at, class_levels:class_levels!billing_plans_class_level_id_fkey ( id, label )"
    )
    .single();

  return { data: data ? normalizeBillingPlan(data) : null, error };
}

export async function fetchStudentFinance(supabase, studentId) {
  const { data, error } = await supabase.rpc("get_student_finance_mvp", {
    p_student_id: studentId
  });
  const row = Array.isArray(data) ? data[0] : data;

  return {
    data: row ? normalizeStudentFinance(row) : null,
    error
  };
}

export async function fetchStudentBankDetails(supabase, studentId) {
  const { data, error } = await supabase.rpc("get_student_bank_details_mvp", {
    p_student_id: studentId
  });
  const row = Array.isArray(data) ? data[0] : data;

  return {
    data: row ? normalizeStudentBankDetails(row) : null,
    error
  };
}

export async function updateStudentFinance(supabase, input) {
  const payload = normalizeStudentFinancePayload(input.form || input, {
    canEditBankDetails: input.canEditBankDetails
  });
  const { data, error } = await supabase.rpc("update_student_finance_mvp", {
    p_student_id: input.studentId,
    p_billing_plan_id: payload.billingPlanId,
    p_monthly_fee_yen: payload.monthlyFeeYen,
    p_postal_address: payload.postalAddress,
    p_replace_bank: payload.replaceBank,
    p_bank_name: payload.bankName ?? null,
    p_bank_code: payload.bankCode ?? null,
    p_branch_name: payload.branchName ?? null,
    p_branch_name_yomigana: payload.branchNameYomigana ?? null,
    p_branch_code: payload.branchCode ?? null,
    p_account_type: payload.accountType ?? null,
    p_account_number: payload.accountNumber ?? null,
    p_account_holder_katakana: payload.accountHolderKatakana ?? null,
    p_billing_start_date: payload.billingStartDate ?? null,
    p_billing_end_date: payload.billingEndDate ?? null,
    p_entrance_package_paid: payload.entrancePackagePaid,
    p_entrance_package_paid_at: payload.entrancePackagePaidAt ?? null,
    p_legacy_customer_id: payload.legacyCustomerId ?? ""
  });

  return { data, error, payload };
}

export async function fetchBillingManagement(supabase, filters = {}) {
  let chargesQuery = supabase
    .from("student_charges")
    .select(studentChargeSelect)
    .order("due_date", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(200);

  let paymentsQuery = supabase
    .from("student_payments")
    .select(studentPaymentSelect)
    .order("payment_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(100);

  if (filters.schoolId) {
    chargesQuery = chargesQuery.eq("school_id", filters.schoolId);
    paymentsQuery = paymentsQuery.eq("school_id", filters.schoolId);
  }

  if (filters.status && filters.status !== "all") {
    chargesQuery = chargesQuery.eq("status", filters.status);
  }

  if (filters.paymentStatus && filters.paymentStatus !== "all") {
    paymentsQuery = paymentsQuery.eq("status", filters.paymentStatus);
  }

  if (filters.dateFrom) {
    chargesQuery = chargesQuery.gte("due_date", filters.dateFrom);
    paymentsQuery = paymentsQuery.gte("payment_date", filters.dateFrom);
  }

  if (filters.dateTo) {
    chargesQuery = chargesQuery.lte("due_date", filters.dateTo);
    paymentsQuery = paymentsQuery.lte("payment_date", filters.dateTo);
  }

  const [chargesResult, paymentsResult] = await Promise.all([chargesQuery, paymentsQuery]);
  const search = filters.search?.trim().toLowerCase();
  const charges = search ? filterBillingRows(chargesResult.data || [], search) : chargesResult.data || [];
  const payments = search ? filterBillingRows(paymentsResult.data || [], search) : paymentsResult.data || [];

  return {
    data: {
      charges,
      payments
    },
    error: [chargesResult.error, paymentsResult.error].filter(Boolean)[0] || null
  };
}

export async function fetchMonthlyStudentPayments(supabase, filters = {}) {
  const billingMonth = filters.billingMonth || "";
  const monthEnd = getBillingMonthEnd(billingMonth);

  if (!billingMonth || !monthEnd) {
    return { data: [], error: null };
  }

  let query = supabase
    .from("student_payments")
    .select(studentPaymentSelect)
    .gte("payment_date", billingMonth)
    .lte("payment_date", monthEnd)
    .neq("status", "void")
    .order("payment_date", { ascending: true })
    .order("created_at", { ascending: true });

  if (filters.schoolId) {
    query = query.eq("school_id", filters.schoolId);
  }

  const { data, error } = await query;
  return { data: data || [], error };
}

export async function createStudentCharge(supabase, input) {
  const { data, error } = await supabase.rpc("create_student_charge_for_collection_mvp", {
    p_collection_treatment: input.collectionTreatment,
    p_student_id: input.studentId,
    p_billing_period_start: emptyToNull(input.billingPeriodStart),
    p_billing_period_end: emptyToNull(input.billingPeriodEnd),
    p_charge_type: input.chargeType,
    p_description: input.description,
    p_amount: normalizeBillingAmount(input.amount),
    p_currency: emptyToNull(input.currency) || "JPY",
    p_due_date: emptyToNull(input.dueDate),
    p_status: input.status,
    p_source_type: emptyToNull(input.sourceType),
    p_source_id: emptyToNull(input.sourceId),
    p_notes: emptyToNull(input.notes)
  });

  return { data, error };
}

export async function updateStudentCharge(supabase, chargeId, input) {
  const { data, error } = await supabase.rpc("update_open_student_charge_mvp", {
    p_charge_id: chargeId,
    p_amount: normalizeBillingAmount(input.amount),
    p_description: input.description,
    p_due_date: emptyToNull(input.dueDate),
    p_charge_type: input.chargeType,
    p_collection_treatment: input.collectionTreatment,
    p_billing_period_start: emptyToNull(input.billingPeriodStart),
    p_billing_period_end: emptyToNull(input.billingPeriodEnd),
    p_notes: emptyToNull(input.notes)
  });

  return { data, error };
}

export async function recordStudentPayment(supabase, input) {
  const { data, error } = await supabase.rpc("record_student_payment_mvp", {
    p_student_id: input.studentId,
    p_payment_date: emptyToNull(input.paymentDate),
    p_amount: normalizeBillingAmount(input.amount),
    p_currency: emptyToNull(input.currency) || "JPY",
    p_payment_method: input.paymentMethod,
    p_reference: emptyToNull(input.reference),
    p_status: input.status,
    p_notes: emptyToNull(input.notes)
  });

  return { data, error };
}

export async function allocateStudentPayment(supabase, input) {
  const { data, error } = await supabase.rpc("allocate_student_payment_mvp", {
    p_student_payment_id: input.studentPaymentId,
    p_student_charge_id: input.studentChargeId,
    p_amount: normalizeBillingAmount(input.amount),
    p_notes: emptyToNull(input.notes)
  });

  return { data, error };
}

export async function recordStudentRefund(supabase, input) {
  const { data, error } = await supabase.rpc("record_student_refund_mvp", {
    p_student_id: input.studentId,
    p_student_payment_id: emptyToNull(input.studentPaymentId),
    p_refund_date: emptyToNull(input.refundDate),
    p_amount: normalizeBillingAmount(input.amount),
    p_currency: emptyToNull(input.currency) || "JPY",
    p_refund_method: input.refundMethod,
    p_reference: emptyToNull(input.reference),
    p_status: input.status,
    p_notes: emptyToNull(input.notes)
  });

  return { data, error };
}

export async function fetchExpenseCategories(supabase, filters = {}) {
  let query = supabase
    .from("expense_categories")
    .select(expenseCategorySelect)
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });

  if (filters.status && filters.status !== "all") {
    query = query.eq("status", filters.status);
  }

  if (filters.schoolId) {
    query = query.or(`school_id.is.null,school_id.eq.${filters.schoolId}`);
  }

  const { data, error } = await query;
  return { data: data || [], error };
}

export async function fetchExpenseSummary(supabase, filters = {}) {
  const { data, error } = await supabase.rpc("get_expense_summary_mvp", {
    p_date_from: emptyToNull(filters.dateFrom),
    p_date_to: emptyToNull(filters.dateTo),
    p_school_id: emptyToNull(filters.schoolId),
    p_category_id: emptyToNull(filters.categoryId),
    p_vendor: emptyToNull(filters.vendor),
    p_payment_method: filters.paymentMethod && filters.paymentMethod !== "all" ? filters.paymentMethod : null,
    p_status: filters.status || "active"
  });

  return { data: data || [], error };
}

export async function fetchExpenses(supabase, filters = {}) {
  let query = supabase
    .from("expenses")
    .select(expenseSelect)
    .order("expense_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(filters.limit || 200);

  if (filters.schoolId) {
    query = query.eq("school_id", filters.schoolId);
  }

  if (filters.categoryId) {
    query = query.eq("category_id", filters.categoryId);
  }

  if (filters.status && filters.status !== "all") {
    query = query.eq("status", filters.status);
  }

  if (filters.paymentMethod && filters.paymentMethod !== "all") {
    query = query.eq("payment_method", filters.paymentMethod);
  }

  if (filters.vendor) {
    query = query.ilike("vendor", `%${filters.vendor}%`);
  }

  if (filters.dateFrom) {
    query = query.gte("expense_date", filters.dateFrom);
  }

  if (filters.dateTo) {
    query = query.lte("expense_date", filters.dateTo);
  }

  const { data, error } = await query;
  const search = filters.search?.trim().toLowerCase();
  const expenses = search ? filterExpenseRows(data || [], search) : data || [];

  return { data: expenses, error };
}

export async function fetchExpense(supabase, expenseId) {
  const { data, error } = await supabase
    .from("expenses")
    .select(expenseSelect)
    .eq("id", expenseId)
    .maybeSingle();

  return { data, error };
}

export async function createExpense(supabase, input) {
  const { data, error } = await supabase.rpc("create_expense_mvp", {
    p_school_id: input.schoolId,
    p_expense_date: emptyToNull(input.expenseDate),
    p_category_id: input.categoryId,
    p_vendor: emptyToNull(input.vendor),
    p_description: input.description,
    p_amount: normalizeExpenseAmount(input.amount),
    p_currency: emptyToNull(input.currency) || "JPY",
    p_tax_amount: normalizeExpenseAmount(input.taxAmount),
    p_payment_method: input.paymentMethod,
    p_reference: emptyToNull(input.reference),
    p_receipt_reference: emptyToNull(input.receiptReference),
    p_receipt_file_path: emptyToNull(input.receiptFilePath),
    p_receipt_original_name: emptyToNull(input.receiptOriginalName),
    p_notes: emptyToNull(input.notes)
  });

  return { data, error };
}

export async function updateExpense(supabase, input) {
  const { data, error } = await supabase.rpc("update_expense_mvp", {
    p_expense_id: input.expenseId,
    p_school_id: input.schoolId,
    p_expense_date: emptyToNull(input.expenseDate),
    p_category_id: input.categoryId,
    p_vendor: emptyToNull(input.vendor),
    p_description: input.description,
    p_amount: normalizeExpenseAmount(input.amount),
    p_currency: emptyToNull(input.currency) || "JPY",
    p_tax_amount: normalizeExpenseAmount(input.taxAmount),
    p_payment_method: input.paymentMethod,
    p_reference: emptyToNull(input.reference),
    p_receipt_reference: emptyToNull(input.receiptReference),
    p_receipt_file_path: emptyToNull(input.receiptFilePath),
    p_receipt_original_name: emptyToNull(input.receiptOriginalName),
    p_notes: emptyToNull(input.notes)
  });

  return { data, error };
}

export async function voidExpense(supabase, expenseId, voidReason = "") {
  const { data, error } = await supabase.rpc("void_expense_mvp", {
    p_expense_id: expenseId,
    p_void_reason: emptyToNull(voidReason)
  });

  return { data, error };
}

export async function fetchRecurringExpenseTemplates(supabase, filters = {}) {
  let query = supabase
    .from("recurring_expense_templates")
    .select(recurringExpenseTemplateSelect)
    .order("status", { ascending: true })
    .order("name", { ascending: true })
    .limit(filters.limit || 200);

  if (filters.status && filters.status !== "all") {
    query = query.eq("status", filters.status);
  }

  if (filters.schoolId) {
    query = query.eq("school_id", filters.schoolId);
  }

  const { data, error } = await query;
  return { data: data || [], error };
}

export async function createRecurringExpenseTemplate(supabase, input) {
  const { data, error } = await supabase.rpc("create_recurring_expense_template_mvp", {
    p_school_id: input.schoolId,
    p_category_id: input.categoryId,
    p_name: input.name,
    p_vendor: emptyToNull(input.vendor),
    p_amount: normalizeExpenseAmount(input.amount),
    p_currency: emptyToNull(input.currency) || "JPY",
    p_tax_amount: normalizeExpenseAmount(input.taxAmount),
    p_payment_method: input.paymentMethod || "bank_transfer",
    p_recurrence: input.recurrence || "monthly",
    p_start_date: emptyToNull(input.startDate),
    p_end_date: emptyToNull(input.endDate),
    p_notes: emptyToNull(input.notes)
  });

  return { data, error };
}

export async function updateRecurringExpenseTemplate(supabase, input) {
  const { data, error } = await supabase.rpc("update_recurring_expense_template_mvp", {
    p_template_id: input.templateId,
    p_school_id: input.schoolId,
    p_category_id: input.categoryId,
    p_name: input.name,
    p_vendor: emptyToNull(input.vendor),
    p_amount: normalizeExpenseAmount(input.amount),
    p_currency: emptyToNull(input.currency) || "JPY",
    p_tax_amount: normalizeExpenseAmount(input.taxAmount),
    p_payment_method: input.paymentMethod || "bank_transfer",
    p_recurrence: input.recurrence || "monthly",
    p_start_date: emptyToNull(input.startDate),
    p_end_date: emptyToNull(input.endDate),
    p_notes: emptyToNull(input.notes),
    p_status: input.status || "active"
  });

  return { data, error };
}

export async function generateRecurringExpenses(supabase, targetMonth) {
  const { data, error } = await supabase.rpc("generate_recurring_expenses_mvp", {
    p_target_month: emptyToNull(targetMonth)
  });

  return { data: data || [], error };
}

export async function fetchFinancialDocuments(supabase, filters = {}) {
  let query = supabase
    .from("financial_documents")
    .select(financialDocumentSelect)
    .order("received_at", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(filters.limit || 200);

  if (filters.status && filters.status !== "all") {
    query = query.eq("status", filters.status);
  }

  if (filters.unreadOnly) {
    query = query.eq("is_read", false);
  }

  if (filters.schoolId) {
    query = query.eq("school_id", filters.schoolId);
  }

  const { data, error } = await query;
  const search = filters.search?.trim().toLowerCase();
  const documents = search ? filterFinancialDocumentRows(data || [], search) : data || [];

  return { data: documents, error };
}

export async function fetchFinancialDocument(supabase, financialDocumentId) {
  const { data, error } = await supabase
    .from("financial_documents")
    .select(financialDocumentSelect)
    .eq("id", financialDocumentId)
    .maybeSingle();

  return { data, error };
}

export async function fetchFinancialDocumentBadgeCount(supabase) {
  const { count, error } = await supabase
    .from("financial_documents")
    .select("id", { count: "exact", head: true })
    .eq("status", "pending")
    .eq("is_read", false);

  return { count: count ?? 0, error };
}

export async function markFinancialDocumentRead(supabase, financialDocumentId) {
  const { data, error } = await supabase.rpc("mark_financial_document_read_mvp", {
    p_financial_document_id: financialDocumentId
  });

  return { data, error };
}

export async function dismissFinancialDocument(supabase, financialDocumentId) {
  const { data, error } = await supabase.rpc("dismiss_financial_document_mvp", {
    p_financial_document_id: financialDocumentId
  });

  return { data, error };
}

export async function createExpenseFromFinancialDocument(supabase, financialDocumentId, input) {
  const { data, error } = await supabase.rpc("create_expense_from_financial_document_mvp", {
    p_financial_document_id: financialDocumentId,
    p_school_id: input.schoolId,
    p_expense_date: emptyToNull(input.expenseDate),
    p_category_id: input.categoryId,
    p_vendor: emptyToNull(input.vendor),
    p_description: input.description,
    p_amount: normalizeExpenseAmount(input.amount),
    p_currency: emptyToNull(input.currency) || "JPY",
    p_tax_amount: normalizeExpenseAmount(input.taxAmount),
    p_payment_method: input.paymentMethod || "bank_transfer",
    p_reference: emptyToNull(input.reference),
    p_receipt_reference: emptyToNull(input.receiptReference),
    p_notes: emptyToNull(input.notes)
  });

  return { data, error };
}

export async function createOfficeTodoForFinancialDocument(supabase, financialDocumentId, input = {}) {
  const { data, error } = await supabase.rpc("create_office_todo_for_financial_document_mvp", {
    p_financial_document_id: financialDocumentId,
    p_due_date: emptyToNull(input.dueDate),
    p_assigned_profile_id: emptyToNull(input.assignedProfileId)
  });

  return { data, error };
}

export async function fetchFinancialDocumentRules(supabase, filters = {}) {
  let query = supabase
    .from("financial_document_rules")
    .select(financialDocumentRuleSelect)
    .order("status", { ascending: true })
    .order("vendor", { ascending: true })
    .limit(filters.limit || 100);

  if (filters.status && filters.status !== "all") {
    query = query.eq("status", filters.status);
  }

  if (filters.organizationId) {
    query = query.eq("organization_id", filters.organizationId);
  }

  const { data, error } = await query;
  return { data: data || [], error };
}

export async function createFinancialDocumentRule(supabase, input) {
  const row = buildFinancialDocumentRuleInsert(input);
  const { data, error } = await supabase
    .from("financial_document_rules")
    .insert(row)
    .select(financialDocumentRuleSelect)
    .maybeSingle();

  return { data, error, row };
}

export async function fetchOfficeTodos(supabase, filters = {}) {
  let query = supabase
    .from("office_todo_items")
    .select(officeTodoSelect)
    .order("due_date", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(filters.limit || 200);

  if (filters.status && filters.status !== "all") {
    query = query.eq("status", filters.status);
  }

  if (filters.schoolId) {
    query = query.eq("school_id", filters.schoolId);
  }

  const { data, error } = await query;
  const search = filters.search?.trim().toLowerCase();
  const todos = search ? filterOfficeTodoRows(data || [], search) : data || [];

  return { data: todos, error };
}

export async function fetchOfficeTodoBadgeCount(supabase) {
  const { count, error } = await supabase
    .from("office_todo_items")
    .select("id", { count: "exact", head: true })
    .eq("status", "open");

  return { count: count ?? 0, error };
}

export async function createOfficeTodo(supabase, input) {
  const row = buildOfficeTodoInsert(input);
  const { data, error } = await supabase.rpc("create_office_todo_mvp", {
    p_organization_id: row.organizationId,
    p_school_id: row.schoolId,
    p_title: row.title,
    p_description: emptyToNull(row.description),
    p_due_date: emptyToNull(row.dueDate),
    p_source_type: row.sourceType,
    p_source_reference: emptyToNull(row.sourceReference),
    p_assigned_profile_id: emptyToNull(row.assignedProfileId)
  });

  return { data, error, row };
}

export async function markOfficeTodoCompleted(supabase, todoItemId) {
  const { data, error } = await supabase.rpc("mark_office_todo_completed_mvp", {
    p_todo_item_id: todoItemId
  });

  return { data, error };
}

export async function fetchTrialLessons(supabase, filters = {}) {
  let query = supabase
    .from("trial_lessons")
    .select(trialLessonSelect)
    .order("trial_date", { ascending: true })
    .order("trial_time", { ascending: true })
    .limit(500);

  if (filters.scope === "needs_follow_up") {
    query = query
      .eq("status", "no_show")
      .is("phone_follow_up_completed_at", null)
      .in("follow_up_state", ["scheduled", "automated_email_queued", "automated_email_failed", "automated_email_sent"]);
  } else if (filters.status) {
    query = query.eq("status", filters.status);
  }

  if (filters.schoolId) {
    query = query.eq("school_id", filters.schoolId);
  }

  if (filters.teacherId) {
    query = query.eq("assigned_teacher_profile_id", filters.teacherId);
  }

  if (filters.trialLessonId) {
    query = query.eq("id", filters.trialLessonId);
  }

  if (filters.trialLessonIds?.length) {
    query = query.in("id", filters.trialLessonIds);
  }

  if (filters.scope === "upcoming") {
    query = query.gte("trial_date", new Date().toISOString().slice(0, 10));
  }

  const { data, error } = await query;
  const search = filters.search?.trim().toLowerCase();
  const filtered = search
    ? (data || []).filter((trialLesson) => {
        const prospect = trialLesson.prospects || {};
        const participants = trialLesson.trial_lesson_participants || [];
        return [
          prospect.japanese_name,
          prospect.furigana,
          prospect.alphabet_name,
          trialLesson.schools?.name,
          trialLesson.assigned_teacher?.full_name,
          trialLesson.assigned_teacher?.email,
          ...(prospect.prospect_contacts || []).map((contact) => contact.value),
          ...participants.flatMap((participant) => [
            participant.japanese_name,
            participant.furigana,
            participant.alphabet_name
          ])
        ]
          .filter(Boolean)
          .some((value) => value.toLowerCase().includes(search));
      })
    : data;

  return { data: filtered || [], error };
}

export async function fetchTrialLessonDetails(supabase, trialLessonId) {
  const [lessonsResult, packageResult] = await Promise.all([
    fetchTrialLessons(supabase, { trialLessonId }),
    supabase
      .from("trial_package_lessons")
      .select(`
        lesson_number,
        trial_packages:trial_packages!trial_package_lessons_package_id_organization_id_school_id_fkey (
          id,
          package_type,
          status,
          total_lessons
        )
      `)
      .eq("trial_lesson_id", trialLessonId)
      .maybeSingle()
  ]);

  return {
    data: lessonsResult.data?.[0] || null,
    linkedPackage: packageResult.data || null,
    error: lessonsResult.error || packageResult.error
  };
}

export async function updateTrialLessonDetails(supabase, input) {
  const patch = {
    customer_request: emptyToNull(input.customerRequest),
    internal_notes: emptyToNull(input.internalNotes),
    trial_feedback: emptyToNull(input.trialFeedback),
    follow_up_notes: emptyToNull(input.followUpNotes),
    manual_follow_up_date: emptyToNull(input.manualFollowUpDate)
  };
  const { data, error } = await supabase
    .from("trial_lessons")
    .update(patch)
    .eq("id", input.trialLessonId)
    .eq("school_id", input.schoolId)
    .eq("updated_at", input.updatedAt)
    .select("id")
    .maybeSingle();

  return {
    data,
    error: error || (!data ? new Error("This trial lesson changed since it was opened. Close and reopen details before saving.") : null)
  };
}

export async function fetchTrialPackages(supabase, filters = {}) {
  let query = supabase
    .from("trial_packages")
    .select(trialPackageSelect)
    .order("created_at", { ascending: false })
    .limit(200);

  if (filters.status && filters.status !== "all") {
    query = query.eq("status", filters.status);
  }

  if (filters.schoolId) {
    query = query.eq("school_id", filters.schoolId);
  }

  const { data, error } = await query;
  const search = filters.search?.trim().toLowerCase();
  const filtered = search
    ? (data || []).filter((trialPackage) => {
        const prospect = trialPackage.prospects || {};
        return [
          prospect.japanese_name,
          prospect.furigana,
          prospect.alphabet_name,
          trialPackage.schools?.name,
          trialPackage.package_type,
          ...(prospect.prospect_contacts || []).map((contact) => contact.value),
          ...(trialPackage.trial_package_lessons || []).flatMap((lesson) => [
            lesson.linked_trial_lesson?.assigned_teacher?.full_name,
            lesson.linked_trial_lesson?.assigned_teacher?.email,
            lesson.assigned_teacher_staff?.display_name,
            lesson.assigned_teacher_staff?.legal_name,
            lesson.assigned_teacher_staff?.email
          ])
        ]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(search));
      })
    : data;

  return { data: filtered || [], error };
}

export async function fetchPendingTrialBookingImportCount(supabase, filters = {}) {
  let query = supabase
    .from("pending_trial_booking_imports")
    .select("id", { count: "exact", head: true });

  if (filters.reviewStatus === "needs_action") {
    query = query.in("review_status", ["pending_review", "reviewed"]).is("converted_trial_lesson_id", null);
  } else if (filters.reviewStatus) {
    query = query.eq("review_status", filters.reviewStatus);
  }

  const { count, error } = await query;
  return { count: count ?? 0, error };
}

export async function fetchPendingTrialBookingImports(supabase, filters = {}) {
  let query = supabase
    .from("pending_trial_booking_imports")
    .select(pendingTrialBookingImportSelect)
    .order("received_at", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(100);

  if (filters.reviewStatus === "needs_action") {
    query = query.in("review_status", ["pending_review", "reviewed"]).is("converted_trial_lesson_id", null);
  } else if (filters.reviewStatus && filters.reviewStatus !== "all") {
    query = query.eq("review_status", filters.reviewStatus);
  }

  const { data, error } = await query;
  const search = filters.search?.trim().toLowerCase();
  const filtered = search
    ? (data || []).filter((booking) =>
        [
          booking.student_name,
          booking.course,
          booking.lesson_type,
          booking.email,
          booking.phone,
          booking.booking_source,
          booking.trial_type,
          booking.subject
        ]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(search))
      )
    : data;

  return { data: filtered || [], error };
}

export async function fetchPendingTrialBookingImport(supabase, pendingImportId) {
  const { data, error } = await supabase
    .from("pending_trial_booking_imports")
    .select(pendingTrialBookingImportSelect)
    .eq("id", pendingImportId)
    .maybeSingle();

  return { data, error };
}

export async function updatePendingTrialBookingReview(supabase, pendingImportId, input) {
  const patch = buildPendingTrialBookingReviewPatch(input);
  const { data, error } = await supabase
    .from("pending_trial_booking_imports")
    .update(patch)
    .eq("id", pendingImportId)
    .select(pendingTrialBookingImportSelect)
    .maybeSingle();

  return { data, error, patch };
}

export async function dismissPendingTrialBookingImport(supabase, pendingImportId) {
  const patch = { review_status: "dismissed" };
  const { data, error } = await supabase
    .from("pending_trial_booking_imports")
    .update(patch)
    .eq("id", pendingImportId)
    .eq("review_status", "pending_review")
    .select(pendingTrialBookingImportSelect)
    .maybeSingle();

  return { data, error, patch };
}

export async function fetchPendingTrialBookingProspectCandidates(supabase, pendingImport) {
  if (!pendingImport?.organization_id || !pendingImport?.school_id) {
    return { data: [], error: null };
  }

  const { data, error } = await supabase
    .from("prospects")
    .select(prospectCandidateSelect)
    .eq("organization_id", pendingImport.organization_id)
    .eq("school_id", pendingImport.school_id)
    .order("updated_at", { ascending: false })
    .limit(200);

  if (error) return { data: [], error };

  return {
    data: (data || [])
      .map((prospect) => buildProspectCandidateMatch(prospect, pendingImport))
      .filter((candidate) => candidate.matchReasons.length > 0),
    error: null
  };
}

export async function convertPendingTrialBookingImport(supabase, input) {
  const { data, error } = await supabase.rpc("convert_pending_trial_booking_import_to_trial_lesson", {
    p_pending_import_id: input.pendingImportId,
    p_prospect_id: emptyToNull(input.prospectId),
    p_create_new_prospect: Boolean(input.createNewProspect),
    p_trial_date: emptyToNull(input.trialDate),
    p_trial_time: emptyToNull(input.trialTime),
    p_lesson_type: emptyToNull(input.lessonType),
    p_level_id: emptyToNull(input.levelId),
    p_assigned_teacher_profile_id: emptyToNull(input.assignedTeacherProfileId)
  });

  return { data, error };
}

export function normalizeImportedLessonType(value) {
  const normalized = String(value || "").toLowerCase();
  if (normalized.includes("private") || normalized.includes("\u30d7\u30e9\u30a4\u30d9\u30fc\u30c8")) return "private";
  if (normalized.includes("group") || normalized.includes("\u30b0\u30eb\u30fc\u30d7")) return "group";
  return "";
}

export function buildPendingTrialBookingReviewPatch(input = {}) {
  return {
    student_name: emptyToNull(input.student_name),
    email: emptyToNull(input.email),
    phone: emptyToNull(input.phone),
    student_age: normalizeOptionalInteger(input.student_age),
    course: emptyToNull(input.course),
    lesson_type: emptyToNull(input.lesson_type),
    first_preferred_date: normalizeOptionalDate(input.first_preferred_date),
    first_preferred_time: normalizeOptionalTime(input.first_preferred_time),
    second_preferred_date: normalizeOptionalDate(input.second_preferred_date),
    second_preferred_time: normalizeOptionalTime(input.second_preferred_time),
    set_date: normalizeOptionalDate(input.set_date),
    set_time: normalizeOptionalTime(input.set_time),
    customer_message: emptyToNull(input.customer_message),
    review_status: "reviewed"
  };
}

export async function createTrialLesson(supabase, input) {
  const { data, error } = await supabase.rpc("create_trial_lesson_mvp", {
    p_school_id: input.schoolId,
    p_contact_japanese_name: input.contactJapaneseName,
    p_contact_furigana: emptyToNull(input.contactFurigana),
    p_contact_alphabet_name: emptyToNull(input.contactAlphabetName),
    p_contacts: serializeContactRows(input.contacts),
    p_inquiry_method_id: emptyToNull(input.inquiryMethodId),
    p_acquisition_source_id: emptyToNull(input.acquisitionSourceId),
    p_trial_date: emptyToNull(input.trialDate),
    p_trial_time: emptyToNull(input.trialTime),
    p_assigned_teacher_profile_id: emptyToNull(input.assignedTeacherProfileId),
    p_lesson_type: input.lessonType,
    p_level_id: emptyToNull(input.levelId),
    p_status: input.status,
    p_customer_request: emptyToNull(input.customerRequest),
    p_internal_notes: emptyToNull(input.internalNotes),
    p_participants: serializeParticipants(input.participants)
  });

  return { data, error };
}

export async function createPendingTrialBookingImport(supabase, input) {
  const row = buildPendingTrialBookingImport(input);

  if (!row.organization_id || !row.school_id || !row.source_mailbox || !row.gmail_message_id) {
    return {
      data: null,
      error: new Error(row.parse_error || "Pending trial booking import is missing required source metadata."),
      row
    };
  }

  const { data, error } = await supabase
    .from("pending_trial_booking_imports")
    .upsert(row, {
      onConflict: "source_mailbox,gmail_message_id",
      ignoreDuplicates: true
    })
    .select("id")
    .maybeSingle();

  return { data: data?.id || null, error, row };
}

export async function convertTrialLessonParticipant(supabase, trialLessonId, participantId) {
  const { data, error } = await supabase.rpc("convert_trial_lesson_participant_to_student", {
    p_trial_lesson_id: trialLessonId,
    p_participant_id: participantId,
    p_start_date: null
  });

  return { data, error };
}

export async function createTrialPackage(supabase, input) {
  const { data, error } = await supabase.rpc("create_trial_package_mvp", {
    p_school_id: input.schoolId,
    p_contact_japanese_name: input.contactJapaneseName,
    p_contact_furigana: emptyToNull(input.contactFurigana),
    p_contact_alphabet_name: emptyToNull(input.contactAlphabetName),
    p_contacts: serializeContactRows(input.contacts),
    p_inquiry_method_id: emptyToNull(input.inquiryMethodId),
    p_acquisition_source_id: emptyToNull(input.acquisitionSourceId),
    p_package_type: input.packageType || "group_english",
    p_total_lessons: normalizeOptionalInteger(input.totalLessons) || 4,
    p_lesson_type: input.lessonType || "group",
    p_level_id: emptyToNull(input.levelId),
    p_first_lesson_date: emptyToNull(input.trialDate),
    p_first_lesson_time: emptyToNull(input.trialTime),
    p_assigned_teacher_staff_id: emptyToNull(input.assignedTeacherStaffId),
    p_customer_request: emptyToNull(input.customerRequest),
    p_internal_notes: emptyToNull(input.internalNotes)
  });

  return { data, error };
}

export async function createTrialPackageFromTrialLesson(supabase, trialLessonId) {
  const { data, error } = await supabase.rpc("create_trial_package_from_trial_lesson_mvp", {
    p_trial_lesson_id: trialLessonId
  });

  return { data: data?.id || data || null, error };
}

export async function convertTrialLessonProspect(supabase, trialLessonId) {
  const { data, error } = await supabase.rpc("convert_trial_lesson_prospect_to_student", {
    p_trial_lesson_id: trialLessonId,
    p_start_date: null
  });

  return { data, error };
}

export async function updateTrialLessonConversionDetails(supabase, input) {
  const { data, error } = await supabase.rpc("update_trial_lesson_conversion_details_mvp", {
    p_trial_lesson_id: input.trialLessonId,
    p_lesson_type: input.lessonType,
    p_level_id: emptyToNull(input.levelId)
  });

  return { data, error };
}

export async function deleteTrialLesson(supabase, trialLessonId) {
  const { data, error } = await supabase.rpc("delete_trial_lesson_mvp", {
    p_trial_lesson_id: trialLessonId
  });

  return { data, error };
}

export async function deleteTrialLessons(supabase, trialLessonIds) {
  const { data, error } = await supabase.rpc("delete_trial_lessons_mvp", {
    p_trial_lesson_ids: trialLessonIds
  });

  return { data, error };
}

export async function confirmTrialLesson(supabase, input) {
  const { data, error } = await supabase.rpc("confirm_trial_lesson_mvp", {
    p_trial_lesson_id: input.trialLessonId,
    p_trial_date: emptyToNull(input.trialDate),
    p_trial_time: emptyToNull(input.trialTime),
    p_assigned_teacher_profile_id: emptyToNull(input.assignedTeacherProfileId)
  });

  return { data, error };
}

export async function updateTrialPackageLesson(supabase, input) {
  const { data, error } = await supabase.rpc("update_trial_package_lesson_mvp", {
    p_trial_package_lesson_id: input.trialPackageLessonId,
    p_lesson_date: emptyToNull(input.lessonDate),
    p_lesson_time: emptyToNull(input.lessonTime),
    p_assigned_teacher_staff_id: emptyToNull(input.assignedTeacherStaffId),
    p_status: input.status,
    p_notes: emptyToNull(input.notes)
  });

  return { data, error };
}

export async function updateTrialPackageStatus(supabase, input) {
  const { data, error } = await supabase.rpc("update_trial_package_status_mvp", {
    p_trial_package_id: input.trialPackageId,
    p_status: input.status,
    p_converted_student_id: emptyToNull(input.convertedStudentId)
  });

  return { data, error };
}

export async function fetchTrialPackageStudentCandidates(supabase, schoolId, search = "") {
  let query = supabase
    .from("students")
    .select("id,school_id,first_name,last_name,preferred_name,legacy_japanese_name,status")
    .eq("school_id", schoolId)
    .order("last_name", { ascending: true })
    .limit(30);

  const term = String(search).replace(/[^\p{L}\p{N}\s-]/gu, "").trim();
  if (term) {
    const pattern = `%${term}%`;
    query = query.or(`first_name.ilike.${pattern},last_name.ilike.${pattern},preferred_name.ilike.${pattern},legacy_japanese_name.ilike.${pattern}`);
  }

  const { data, error } = await query;
  return { data: data || [], error };
}

export async function convertTrialPackageToStudent(supabase, input) {
  const { data, error } = await supabase.rpc("convert_trial_package_to_student_mvp", {
    p_trial_package_id: input.trialPackageId,
    p_existing_student_id: emptyToNull(input.existingStudentId),
    p_first_name: emptyToNull(input.firstName),
    p_last_name: emptyToNull(input.lastName),
    p_preferred_name: emptyToNull(input.preferredName),
    p_activate_existing: Boolean(input.activateExisting)
  });

  return { data, error };
}

export async function queueCommunication(supabase, input) {
  const { data, error } = await supabase.rpc("queue_communication_mvp", {
    p_organization_id: input.organizationId,
    p_school_id: input.schoolId,
    p_student_id: emptyToNull(input.studentId),
    p_prospect_id: emptyToNull(input.prospectId),
    p_trial_lesson_id: emptyToNull(input.trialLessonId),
    p_communication_type: input.communicationType || "custom",
    p_channel: input.channel || "email",
    p_recipient: emptyToNull(input.recipient),
    p_subject: emptyToNull(input.subject),
    p_body: emptyToNull(input.body),
    p_template_key: emptyToNull(input.templateKey)
  });

  return { data, error };
}

export async function fetchCommunicationTemplates(supabase) {
  return supabase.from("communication_templates")
    .select("id,template_key,name,description,communication_type,channel,subject_template,body_template,variable_keys,is_system,status,category,subcategory,created_at")
    .eq("channel", "email")
    .order("name", { ascending: true });
}

// Create when id is empty (the server generates the key). On update, a missing
// field keeps its stored value, so edits leave status alone.
export async function saveCommunicationTemplate(supabase, template) {
  const input = {
    p_template_id: template.id || null,
    p_name: template.name ?? null,
    p_subject: template.subject_template ?? null,
    p_body: template.body_template ?? null,
    p_status: template.status ?? null,
    p_category: template.category ?? null
  };
  if (Object.hasOwn(template, "subcategory")) input.p_subcategory = template.subcategory || null;
  return supabase.rpc("save_student_email_template_mvp", input);
}

export async function fetchCommunicationTemplateOrders(supabase, schoolId) {
  return supabase.from("communication_template_orders")
    .select("template_id,category,subcategory,display_order")
    .eq("school_id", schoolId);
}

export async function reorderCommunicationTemplates(supabase, schoolId, templateIds) {
  return supabase.rpc("reorder_communication_templates_mvp", {
    p_school_id: schoolId,
    p_template_ids: templateIds
  });
}

export async function setCommunicationTemplateStatus(supabase, templateId, status) {
  return saveCommunicationTemplate(supabase, { id: templateId, status });
}

export async function previewStudentTemplateCommunication(supabase, templateKey, studentId) {
  return supabase.rpc("preview_student_email_template_mvp", {
    p_template_key: templateKey,
    p_student_id: studentId
  });
}

export async function sendStudentTemplateCommunication(supabase, templateKey, studentId) {
  return supabase.rpc("send_student_email_template_mvp", {
    p_template_key: templateKey,
    p_student_id: studentId
  });
}

export async function previewStudentProfileEmail(supabase, input) {
  return supabase.rpc("preview_student_profile_email_mvp", {
    p_template_key: input.templateKey,
    p_student_id: input.studentId,
    p_subject: input.subject,
    p_body: input.body
  });
}

export async function sendStudentProfileEmail(supabase, previewId) {
  return supabase.rpc("send_student_profile_email_mvp", {
    p_preview_id: previewId
  });
}

export async function fetchMonthlyCalendarReminderStatus(supabase, organizationId) {
  return supabase.rpc("monthly_calendar_reminder_status", {
    p_organization_id: organizationId
  });
}

export async function saveMonthlyCalendarReminderSettings(supabase, organizationId, input) {
  return supabase.rpc("save_monthly_calendar_reminder_settings", {
    p_organization_id: organizationId,
    p_enabled: input.enabled,
    p_scheduled_day: input.day ? Number(input.day) : null,
    p_scheduled_time: input.time || null,
    p_template_key: input.template_key,
    p_description: input.description.trim()
  });
}

export async function markTrialLessonPhoneFollowUpComplete(supabase, trialLessonId) {
  const { data, error } = await supabase.rpc("mark_trial_lesson_phone_follow_up_complete", {
    p_trial_lesson_id: trialLessonId
  });

  return { data, error };
}

export async function createStudent(supabase, input) {
  const { data, error } = await supabase.rpc("create_student_with_class_assignment_mvp", {
    p_school_id: input.schoolId,
    p_first_name: input.firstName,
    p_last_name: input.lastName,
    p_preferred_name: emptyToNull(input.preferredName),
    p_status: input.status,
    p_start_date: emptyToNull(input.startDate),
    p_last_lesson_date: emptyToNull(input.lastLessonDate),
    p_legacy_customer_id: emptyToNull(input.legacyCustomerId),
    p_date_of_birth: emptyToNull(input.dateOfBirth),
    p_age_override: normalizeAgeOverride(input.ageOverride),
    p_contacts: serializeContactRows(input.contacts),
    p_billing_plan_id: emptyToNull(input.billingPlanId),
    p_monthly_fee_yen: normalizeOptionalInteger(input.monthlyFeeYen),
    p_assigned_teacher_staff_id: emptyToNull(input.assignedTeacherStaffId),
    p_assigned_teacher_profile_id: emptyToNull(input.assignedTeacherProfileId),
    p_lesson_type: input.lessonType,
    p_class_level_id: emptyToNull(input.classLevelId),
    p_create_new_class: Boolean(input.createNewClass),
    p_existing_class_id: emptyToNull(input.classId),
    p_lesson_day: emptyToNull(input.lessonDay),
    p_lesson_time: emptyToNull(input.lessonTime),
    p_guardian_full_name: emptyToNull(input.guardianFullName),
    p_guardian_relationship: emptyToNull(input.guardianRelationship),
    p_guardian_email: emptyToNull(input.guardianEmail),
    p_guardian_phone: emptyToNull(input.guardianPhone),
    p_internal_note: emptyToNull(input.internalNote)
  });

  return { data, error };
}

export async function updateStudent(supabase, input) {
  const { data, error } = await supabase.rpc("update_student_with_class_assignment_mvp", {
    p_student_id: input.studentId,
    p_school_id: input.schoolId,
    p_first_name: input.firstName,
    p_last_name: input.lastName,
    p_preferred_name: emptyToNull(input.preferredName),
    p_status: input.status,
    p_start_date: emptyToNull(input.startDate),
    p_last_lesson_date: emptyToNull(input.lastLessonDate),
    p_legacy_customer_id: emptyToNull(input.legacyCustomerId),
    p_date_of_birth: emptyToNull(input.dateOfBirth),
    p_age_override: normalizeAgeOverride(input.ageOverride),
    p_contacts: serializeContactRows(input.contacts),
    p_billing_plan_id: emptyToNull(input.billingPlanId),
    p_monthly_fee_yen: normalizeOptionalInteger(input.monthlyFeeYen),
    p_assigned_teacher_staff_id: emptyToNull(input.assignedTeacherStaffId),
    p_assigned_teacher_profile_id: emptyToNull(input.assignedTeacherProfileId),
    p_lesson_type: input.lessonType,
    p_class_level_id: emptyToNull(input.classLevelId),
    p_create_new_class: Boolean(input.createNewClass),
    p_existing_class_id: emptyToNull(input.classId),
    p_lesson_day: emptyToNull(input.lessonDay),
    p_lesson_time: emptyToNull(input.lessonTime),
    p_guardians: serializeGuardianRows(input.guardians),
    p_notes: serializeNoteRows(input.notes)
  });

  return { data, error };
}

export async function fetchStudentDepartureState(supabase, studentId) {
  const { data, error } = await supabase.rpc("get_student_departure_confirmation_state_mvp", {
    p_student_id: studentId
  });
  return { data: Array.isArray(data) ? data[0] || null : data, error };
}

export async function confirmStudentDeparture(supabase, input) {
  return supabase.rpc("confirm_student_departure_mvp", {
    p_student_id: input.studentId,
    p_notice_date: input.noticeDate,
    p_final_lesson_date: input.finalLessonDate,
    p_final_billing_month: `${input.finalBillingMonth}-01`,
    p_billing_profile_id: input.billingProfileId
  });
}

export async function voidStudentDepartureConfirmation(supabase, studentId, reason) {
  return supabase.rpc("void_student_departure_confirmation_mvp", {
    p_student_id: studentId,
    p_reason: reason
  });
}

export async function bulkUpdateStudentStatus(supabase, input, profile) {
  if (!canCreateStudents(profile)) {
    return { data: null, error: new Error("You do not have permission to update student statuses.") };
  }

  const status = String(input?.status || "").trim();
  if (!isValidStudentStatus(status)) {
    return { data: null, error: new Error("Choose a valid student status.") };
  }
  if (status === "withdrawn") {
    return { data: null, error: new Error("Use Confirm Departure in Student Edit for withdrawn students.") };
  }

  const normalizedStudentIds = normalizeStudentIds(input?.studentIds);
  if (normalizedStudentIds.error) {
    return { data: null, error: normalizedStudentIds.error };
  }

  const studentIds = normalizedStudentIds.data;
  if (!studentIds.length) {
    return { data: null, error: new Error("Select at least one student.") };
  }

  const authResult = await supabase.auth.getUser();
  if (authResult.error || !authResult.data?.user) {
    return { data: null, error: authResult.error || new Error("You must be signed in to update student statuses.") };
  }

  for (const studentId of studentIds) {
    const { data: canManageStudent, error } = await supabase.rpc("can_manage_student", {
      p_student_id: studentId
    });

    if (error) {
      return { data: null, error };
    }

    if (canManageStudent !== true) {
      return { data: null, error: new Error("You do not have permission to update one or more selected students.") };
    }
  }

  const { data, error } = await supabase
    .from("students")
    .update({ status })
    .in("id", studentIds)
    .select(studentListSelect);

  if (error) {
    return { data: null, error };
  }

  if ((data || []).length !== studentIds.length) {
    return { data: null, error: new Error("One or more selected students could not be updated.") };
  }

  return { data, error: null };
}

export async function bulkQueueStudentEmails(supabase, input, profile) {
  if (!canCreateStudents(profile)) {
    return { data: null, error: new Error("You do not have permission to send student email.") };
  }

  const subject = String(input?.subject || "").trim();
  if (!subject) {
    return { data: null, error: new Error("Subject is required.") };
  }

  const body = String(input?.body || "").trim();
  if (!body) {
    return { data: null, error: new Error("Message is required.") };
  }

  const normalizedStudentIds = normalizeStudentIds(input?.studentIds);
  if (normalizedStudentIds.error) {
    return { data: null, error: normalizedStudentIds.error };
  }

  const studentIds = normalizedStudentIds.data;
  if (!studentIds.length) {
    return { data: null, error: new Error("Select at least one student.") };
  }

  const authResult = await supabase.auth.getUser();
  if (authResult.error || !authResult.data?.user) {
    return { data: null, error: authResult.error || new Error("You must be signed in to send student email.") };
  }

  for (const studentId of studentIds) {
    const { data: canManageStudent, error } = await supabase.rpc("can_manage_student", {
      p_student_id: studentId
    });

    if (error) {
      return { data: null, error };
    }

    if (canManageStudent !== true) {
      return { data: null, error: new Error("You do not have permission to email one or more selected students.") };
    }
  }

  return bulkQueueLoadedStudentEmails(supabase, {
    body,
    selectedCount: studentIds.length,
    studentIds,
    subject
  });
}

export async function bulkQueueClassStudentEmails(supabase, input, profile) {
  if (!canCreateStudents(profile)) {
    return { data: null, error: new Error("You do not have permission to send class email.") };
  }

  const classId = String(input?.classId || "").trim();
  const normalizedClassId = normalizeStudentIds([classId]);
  if (!classId || normalizedClassId.error) {
    return { data: null, error: new Error("Choose a valid class before sending email.") };
  }

  const subject = String(input?.subject || "").trim();
  if (!subject) {
    return { data: null, error: new Error("Subject is required.") };
  }

  const body = String(input?.body || "").trim();
  if (!body) {
    return { data: null, error: new Error("Message is required.") };
  }

  const authResult = await supabase.auth.getUser();
  if (authResult.error || !authResult.data?.user) {
    return { data: null, error: authResult.error || new Error("You must be signed in to send class email.") };
  }

  const { data: classRow, error: classError } = await fetchClassProfile(supabase, classId);
  if (classError) {
    return { data: null, error: classError };
  }
  if (!classRow) {
    return { data: null, error: new Error("This class could not be loaded.") };
  }

  const studentIds = [
    ...new Set(
      (classRow.student_enrollments || [])
        .filter((enrollment) => enrollment.status === "active" && enrollment.student_id)
        .map((enrollment) => enrollment.student_id)
    )
  ];

  if (!studentIds.length) {
    return { data: null, error: new Error("This class has no active students to email.") };
  }

  for (const studentId of studentIds) {
    const { data: canManageStudent, error } = await supabase.rpc("can_manage_student", {
      p_student_id: studentId
    });

    if (error) {
      return { data: null, error };
    }

    if (canManageStudent !== true) {
      return { data: null, error: new Error("You do not have permission to email one or more active class students.") };
    }
  }

  return bulkQueueLoadedStudentEmails(supabase, {
    body,
    dedupeRecipients: true,
    selectedCount: studentIds.length,
    studentIds,
    subject
  });
}

async function bulkQueueLoadedStudentEmails(supabase, { body, dedupeRecipients = false, selectedCount, studentIds, subject }) {
  const { data: students, error: studentsError } = await supabase
    .from("students")
    .select(studentListSelect)
    .in("id", studentIds);

  if (studentsError) {
    return { data: null, error: studentsError };
  }

  if ((students || []).length !== studentIds.length) {
    return { data: null, error: new Error("One or more selected students could not be loaded.") };
  }

  let queued = 0;
  let skipped = 0;
  let skippedDuplicate = 0;
  const seenRecipients = new Set();
  const communicationIds = [];

  for (const student of students || []) {
    const recipient = getDefaultStudentEmail(student);

    if (!isValidEmail(recipient)) {
      skipped += 1;
      continue;
    }
    const normalizedRecipient = recipient.trim().toLowerCase();
    if (dedupeRecipients && seenRecipients.has(normalizedRecipient)) {
      skippedDuplicate += 1;
      continue;
    }
    if (dedupeRecipients) seenRecipients.add(normalizedRecipient);

    const { data, error } = await queueCommunication(supabase, {
      body,
      channel: "email",
      communicationType: "custom",
      organizationId: student.organization_id,
      recipient,
      schoolId: student.school_id,
      studentId: student.id,
      subject,
      templateKey: ""
    });

    if (error) {
      return { data: null, error };
    }

    queued += 1;
    communicationIds.push(data);
  }

  return {
    data: {
      communicationIds,
      queued,
      skipped,
      skippedDuplicate,
      selected: selectedCount
    },
    error: null
  };
}

function normalizeStudentIds(values) {
  const ids = Array.isArray(values) ? values : [];
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const normalizedIds = ids.map((value) => String(value || "").trim()).filter(Boolean);
  if (normalizedIds.some((value) => !uuidPattern.test(value))) {
    return { data: [], error: new Error("Selected students must use valid student IDs.") };
  }

  return { data: [...new Set(normalizedIds)], error: null };
}

function isValidEmail(value) {
  return /^[^@\s,<>]+@[^@\s,<>]+\.[^@\s,<>]+$/.test(String(value || "").trim());
}

export async function fetchUsers(supabase) {
  const { data, error } = await supabase
    .from("profiles")
    .select(
      `
        id,
        email,
        full_name,
        status,
        created_at,
        organization_memberships (
          id,
          role,
          organizations (
            id,
            name
          )
        ),
        school_memberships (
          id,
          role,
          schools (
            id,
            name
          )
        )
      `
    )
    .order("full_name", { ascending: true });

  return { data, error };
}

async function countRows(supabase, table, filter) {
  let query = supabase.from(table).select("id", { count: "exact", head: true });

  if (filter) {
    query = query.eq(filter.column, filter.value);
  }

  const { count, error } = await query;
  if (error) {
    throw error;
  }

  return count ?? 0;
}

async function fetchRecentStudents(supabase) {
  const { data, error } = await supabase
    .from("students")
    .select(recentStudentsSelect)
    .order("created_at", { ascending: false })
    .limit(6);

  if (error) {
    throw error;
  }

  return data || [];
}

function emptyToNull(value) {
  if (typeof value !== "string") {
    return value ?? null;
  }

  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function normalizeAgeOverride(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const age = Number(value);
  return Number.isInteger(age) ? age : value;
}

function normalizeOptionalInteger(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const parsed = Number(value);
  return Number.isInteger(parsed) ? parsed : value;
}

function normalizeOptionalDate(value) {
  const normalized = emptyToNull(value);
  return normalized ? String(normalized).slice(0, 10) : null;
}

function normalizeOptionalTime(value) {
  const normalized = emptyToNull(value);
  return normalized ? String(normalized).slice(0, 5) : null;
}

function filterBillingRows(rows, search) {
  return rows.filter((row) => {
    const student = row.students || {};
    return [
      row.description,
      row.charge_type,
      row.payment_method,
      row.reference,
      row.status,
      student.first_name,
      student.last_name,
      student.preferred_name,
      student.schools?.name
    ]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(search));
  });
}

function filterExpenseRows(rows, search) {
  return rows.filter((row) =>
    [
      row.vendor,
      row.description,
      row.reference,
      row.payment_method,
      row.status,
      row.expense_categories?.name,
      row.expense_categories?.code,
      row.schools?.name
    ]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(search))
  );
}

function filterFinancialDocumentRows(rows, search) {
  return rows.filter((row) =>
    [
      row.sender,
      row.vendor,
      row.subject,
      row.title,
      row.document_filename,
      row.source,
      row.status,
      row.schools?.name,
      row.expense_categories?.name
    ]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(search))
  );
}

function filterOfficeTodoRows(rows, search) {
  return rows.filter((row) =>
    [
      row.title,
      row.description,
      row.status,
      row.source_type,
      row.source_reference,
      row.schools?.name,
      row.assigned_profile?.full_name,
      row.assigned_profile?.email
    ]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(search))
  );
}

export function buildProspectCandidateMatch(prospect, pendingImport) {
  const contacts = prospect?.prospect_contacts || [];
  const prospectEmails = contacts.filter((contact) => contact.contact_type === "email").map((contact) => contact.value);
  const prospectPhones = contacts.filter((contact) => contact.contact_type === "phone").map((contact) => contact.value);
  const importEmail = normalizeEmail(pendingImport?.email);
  const importPhone = normalizePhone(pendingImport?.phone);
  const importName = normalizeName(pendingImport?.student_name);
  const matchReasons = [];

  if (importEmail && prospectEmails.some((email) => normalizeEmail(email) === importEmail)) {
    matchReasons.push("email");
  }

  if (importPhone && prospectPhones.some((phone) => normalizePhone(phone) === importPhone)) {
    matchReasons.push("phone");
  }

  if (importName && normalizeName(prospect?.japanese_name) === importName) {
    matchReasons.push("name");
  }

  return {
    ...prospect,
    matchReasons,
    contactComparison: {
      importEmail: pendingImport?.email || "",
      importPhone: pendingImport?.phone || "",
      prospectEmails,
      prospectPhones,
      emailAlreadyPresent: Boolean(importEmail && prospectEmails.some((email) => normalizeEmail(email) === importEmail)),
      phoneAlreadyPresent: Boolean(importPhone && prospectPhones.some((phone) => normalizePhone(phone) === importPhone))
    }
  };
}

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizePhone(value) {
  return String(value || "").replace(/\D+/g, "");
}

function normalizeName(value) {
  return String(value || "").replace(/\s+/g, " ").trim().toLowerCase();
}


