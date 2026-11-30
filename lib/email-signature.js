export const OFFICIAL_EMAIL_SIGNATURE = `━━━━━━━━━━━━━━━
Bee Language School
公式サイト：https://beeschool.jp
オンライン学習サイト：https://ai-eigo.com`;

export function withOfficialEmailSignature(body) {
  let message = String(body || "").replace(/\r\n?/g, "\n").trimEnd();
  for (;;) {
    if (message.endsWith(OFFICIAL_EMAIL_SIGNATURE)) {
      message = message.slice(0, -OFFICIAL_EMAIL_SIGNATURE.length).trimEnd();
      continue;
    }
    const withoutLegacy = message.replace(/(?:^|\n)(?:Bee School|BEE SCHOOL|Bee Language School|\{\{\s*school_name\s*\}\})[ \t]*$/, "").trimEnd();
    if (withoutLegacy === message) break;
    message = withoutLegacy;
  }

  return `${message}${message ? "\n\n" : ""}${OFFICIAL_EMAIL_SIGNATURE}`;
}
