import { siteConfig } from "@/config/site"

/**
 * Transactional email templates. Plain HTML with inline styles (what email clients
 * support) plus a text version. Every interpolated value is escaped.
 */

export type EmailContent = { subject: string; html: string; text: string }

const COLORS = {
  page: "#fbfaf8",
  card: "#ffffff",
  ink: "#231e1a",
  muted: "#6f665e",
  border: "#e8e3dc",
  brand: "#fa982c",
  brandInk: "#291508",
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
}

/**
 * A link target for an email: only absolute http(s) URLs (every caller builds them from
 * the app's URL or Better Auth's). Anything else, like `javascript:`, becomes "#".
 */
function safeHref(value: string): string {
  try {
    const url = new URL(value)
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : "#"
  } catch {
    return "#"
  }
}

/** A row of the details block, e.g. "Coupon code" / "VIDYA-7K2Q". */
export type DetailRow = { label: string; value: string; mono?: boolean }
export type EmailLink = { label: string; url: string }

const paragraph = (p: string) =>
  `<p style="margin:0 0 16px;font-size:15px;line-height:24px;color:${COLORS.ink}">${escapeHtml(p)}</p>`

function detailsTable(rows: DetailRow[]): string {
  if (rows.length === 0) return ""
  const cells = rows
    .map((row, index) => {
      const border = index === 0 ? "" : `border-top:1px solid ${COLORS.border};`
      const valueFont = row.mono
        ? "font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;letter-spacing:1px;"
        : ""
      return `<tr><td width="40%" valign="top" style="${border}padding:10px 0 10px 16px;font-size:13px;line-height:20px;color:${COLORS.muted}">${escapeHtml(row.label)}</td><td valign="top" style="${border}padding:10px 16px 10px 12px;font-size:14px;line-height:20px;font-weight:600;color:${COLORS.ink};${valueFont}word-break:break-word">${escapeHtml(row.value)}</td></tr>`
    })
    .join("")
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;background:${COLORS.page};border:1px solid ${COLORS.border};border-radius:10px;border-collapse:separate">${cells}</table>`
}

function layout(input: {
  preheader: string
  heading: string
  paragraphs: string[]
  /** Facts shown in a box under the paragraphs. */
  details?: DetailRow[]
  /** Paragraphs after the details box (e.g. a reply quoted in full). */
  notes?: string[]
  action: { label: string; url: string }
  footnote: string
  /** Shown after the footnote, e.g. email settings and unsubscribe. */
  footerLinks?: EmailLink[]
}): string {
  const { preheader, heading, paragraphs, action, footnote } = input
  const body =
    paragraphs.map(paragraph).join("") +
    detailsTable(input.details ?? []) +
    (input.notes ?? []).map(paragraph).join("")
  const links = (input.footerLinks ?? [])
    .map(
      (link) =>
        `<a href="${escapeHtml(safeHref(link.url))}" style="color:${COLORS.muted};text-decoration:underline">${escapeHtml(link.label)}</a>`,
    )
    .join(" &nbsp;·&nbsp; ")
  const url = escapeHtml(safeHref(action.url))
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(heading)}</title></head>
<body style="margin:0;padding:0;background:${COLORS.page};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<span style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COLORS.page};padding:32px 16px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px">
<tr><td style="padding:0 4px 20px;font-size:17px;font-weight:700;color:${COLORS.ink}">
<span style="display:inline-block;width:14px;height:10px;border-radius:3px;background:${COLORS.brand};margin-right:8px;vertical-align:middle"></span>${escapeHtml(siteConfig.name)}
</td></tr>
<tr><td style="background:${COLORS.card};border:1px solid ${COLORS.border};border-radius:14px;padding:32px">
<h1 style="margin:0 0 16px;font-size:22px;line-height:30px;font-weight:700;color:${COLORS.ink}">${escapeHtml(heading)}</h1>
${body}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px"><tr><td style="border-radius:10px;background:${COLORS.brand}">
<a href="${url}" style="display:inline-block;padding:12px 22px;font-size:15px;font-weight:600;color:${COLORS.brandInk};text-decoration:none;border-radius:10px">${escapeHtml(action.label)}</a>
</td></tr></table>
<p style="margin:0 0 6px;font-size:13px;line-height:20px;color:${COLORS.muted}">If the button doesn't work, copy this link into your browser:</p>
<p style="margin:0;font-size:13px;line-height:20px;word-break:break-all"><a href="${url}" style="color:${COLORS.muted}">${url}</a></p>
</td></tr>
<tr><td style="padding:20px 4px 0;font-size:12px;line-height:18px;color:${COLORS.muted}">${escapeHtml(footnote)}${links ? `<br><br>${links}` : ""}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`
}

function text(lines: string[]): string {
  return `${lines.join("\n\n")}\n\n— ${siteConfig.name}\n`
}

/** The plain-text version of a notification email. */
export function plainText(input: {
  paragraphs: string[]
  details?: DetailRow[]
  notes?: string[]
  action: EmailLink
  footnote: string
  footerLinks?: EmailLink[]
}): string {
  const details = (input.details ?? []).map((row) => `${row.label}: ${row.value}`).join("\n")
  const footer = [
    input.footnote,
    ...(input.footerLinks ?? []).map((link) => `${link.label}: ${link.url}`),
  ].join("\n")
  return text([
    ...input.paragraphs,
    ...(details ? [details] : []),
    ...(input.notes ?? []),
    `${input.action.label}: ${input.action.url}`,
    footer,
  ])
}

/** Builds a notification email from its parts (see src/server/email/notification-email.ts). */
export function composedEmail(input: {
  subject: string
  preheader: string
  heading: string
  paragraphs: string[]
  details?: DetailRow[]
  notes?: string[]
  action: EmailLink
  footnote: string
  footerLinks?: EmailLink[]
}): EmailContent {
  return { subject: input.subject, html: layout(input), text: plainText(input) }
}

export const firstName = (name: string) =>
  name
    .replace(/^Dr\.\s+/, "")
    .trim()
    .split(/\s+/)[0] || "there"

export function passwordResetEmail(input: { name: string; url: string }): EmailContent {
  const intro = `Hi ${firstName(input.name)}, we got a request to reset your ${siteConfig.name} password.`
  const expiry = "The link works once and expires in 1 hour."
  const ignore =
    "If you didn't ask for this, you can ignore this email. Your password won't change."
  return {
    subject: `Reset your ${siteConfig.name} password`,
    html: layout({
      preheader: "Choose a new password. The link expires in 1 hour.",
      heading: "Reset your password",
      paragraphs: [intro, expiry],
      action: { label: "Choose a new password", url: input.url },
      footnote: ignore,
    }),
    text: text([intro, `Choose a new password: ${input.url}`, expiry, ignore]),
  }
}

export function classAccountInviteEmail(input: {
  name: string
  className: string
  url: string
}): EmailContent {
  const intro = `Hi ${firstName(input.name)}, the ${siteConfig.name} team has created a class account for you at ${input.className}.`
  const purpose =
    "You'll use it to verify student coupons at your front desk and update admissions."
  const expiry =
    "Set your password to sign in. The link expires in 1 hour; ask your ClassRefer contact for a new one if it does."
  return {
    subject: `Your ${siteConfig.name} class account for ${input.className}`,
    html: layout({
      preheader: `Set a password to start verifying coupons at ${input.className}.`,
      heading: "Set up your class account",
      paragraphs: [intro, purpose, expiry],
      action: { label: "Set your password", url: input.url },
      footnote: "If you weren't expecting this, you can ignore this email.",
    }),
    text: text([intro, purpose, `Set your password: ${input.url}`, expiry]),
  }
}

export function verifyEmailEmail(input: { name: string; url: string }): EmailContent {
  const intro = `Hi ${firstName(input.name)}, confirm this is your email address so we can send you coupon updates.`
  const expiry = "The link expires in 1 hour."
  return {
    subject: `Confirm your email for ${siteConfig.name}`,
    html: layout({
      preheader: "One click to confirm your email address.",
      heading: "Confirm your email",
      paragraphs: [intro, expiry],
      action: { label: "Confirm email", url: input.url },
      footnote: "If you didn't create an account, you can ignore this email.",
    }),
    text: text([intro, `Confirm your email: ${input.url}`, expiry]),
  }
}
