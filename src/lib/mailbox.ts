/**
 * The mailbox an email address delivers to, for spotting one person behind several
 * addresses: lowercase, "+tag" dropped, and for Gmail the dots too (googlemail.com is
 * gmail.com). "Aarav.K+2@GMAIL.com" and "aaravk@gmail.com" are the same mailbox.
 * Mirrors cr_mailbox() in the database.
 */
export function mailbox(email: string): string {
  const [rawLocal = "", rawDomain = ""] = email.trim().toLowerCase().split("@")
  const local = rawLocal.split("+")[0] ?? ""
  if (rawDomain === "gmail.com" || rawDomain === "googlemail.com") {
    return `${local.replaceAll(".", "")}@gmail.com`
  }
  return `${local}@${rawDomain}`
}
