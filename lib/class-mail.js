import { getDefaultStudentEmail, selectStudentEmailTemplates } from "./communication-templates.js";
import { isValidStudentEmail } from "./students.js";

// Class email offers the same templates as the student composers.
export const selectClassEmailTemplates = selectStudentEmailTemplates;

export function summarizeClassEmailRecipients(students = []) {
  const validEmails = students.map((student) => getDefaultStudentEmail(student))
    .filter((email) => isValidStudentEmail(email));
  const recipientCount = new Set(validEmails.map((email) => email.trim().toLowerCase())).size;
  return {
    recipientCount,
    missingCount: students.length - validEmails.length,
    duplicateCount: validEmails.length - recipientCount
  };
}
