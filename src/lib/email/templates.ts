import type { Theme } from "../settings/themes";

const escape = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** What every email is dressed in (see emailLook): the shop's colours, address, footer line and phone. */
export type EmailLook = { theme: Theme; site: string; tagline?: string; phone?: string };

const INK = "#1b1b1f";
const MUTED = "#6b7280";
const RULE = "#e5e7eb";

/**
 * The frame every email sits in. Tables and inline styles, because that's what phone mail apps reliably
 * show. Three things keep it from breaking on a narrow screen: the viewport tag (without it phones lay
 * the page out 980px wide and shrink it to unreadable), a fixed-layout table that long links and names
 * can't push wider, and wrapping everywhere.
 */
function frame(look: EmailLook, preheader: string, body: string) {
  const { theme, tagline, phone } = look;
  const site = escape(look.site);
  const link = `color:${theme.brand};font-weight:700;text-decoration:none`;
  // the pencil-and-pen stripe under the header
  const stripe = Array.from(
    { length: 16 },
    (_, i) => `<td height="6" bgcolor="${i % 2 ? theme.offer : theme.brand}" style="height:6px;font-size:0;line-height:0">&nbsp;</td>`,
  ).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"></head><body style="margin:0;padding:0;background:${theme.page};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden">${escape(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${theme.page}"><tr><td align="center" style="padding:16px 10px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;table-layout:fixed;background:#ffffff;border:1px solid ${RULE};border-radius:16px;overflow:hidden;text-align:left;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${INK};word-wrap:break-word;overflow-wrap:anywhere">
<tr><td bgcolor="${theme.band}" style="padding:18px 20px">
<img src="${site}/icons/icon-192.png" width="36" height="36" alt="" style="vertical-align:middle;border:2px solid #ffffff;border-radius:10px;margin-right:8px"><span style="font-size:22px;font-weight:800;color:${theme.onBand};vertical-align:middle">Agarwal</span> <span style="display:inline-block;margin-left:2px;padding:3px 8px;border-radius:99px;background:${theme.onBand};color:${theme.band};font-size:10px;font-weight:800;letter-spacing:2px;vertical-align:middle">ONLINE</span>
</td></tr>
<tr><td style="padding:0;font-size:0;line-height:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="table-layout:fixed"><tr>${stripe}</tr></table></td></tr>
<tr><td style="padding:22px 20px 20px">
${body}
</td></tr>
<tr><td align="center" style="padding:16px 20px 20px;border-top:1px solid ${RULE};font-size:12px;line-height:1.7;color:${MUTED}">
${tagline ? `${escape(tagline)}<br>` : ""}<a href="${site}" style="${link}">${site.replace(/^https?:\/\//, "")}</a>${phone ? ` · Help: <a href="tel:+91${escape(phone)}" style="${link}">+91 ${escape(phone)}</a>` : ""}
</td></tr></table></td></tr></table></body></html>`;
}

// a date or number that a narrow screen mustn't break at its hyphens
const whole = (value: string) => `<span style="white-space:nowrap">${escape(value)}</span>`;
const heading = (title: string) => `<h1 style="margin:0 0 10px;font-size:22px;line-height:1.3;color:${INK}">${title}</h1>`;
const para = (words: string, style = "") => `<p style="margin:0 0 16px;font-size:15px;line-height:1.55;color:#374151;${style}">${words}</p>`;
const small = (words: string) => `<p style="margin:0 0 10px;font-size:13px;line-height:1.5;color:${MUTED}">${words}</p>`;

/** A full-width button, easy to tap, with the address spelt out under it for apps that don't show buttons. */
function button({ theme }: EmailLook, label: string, url: string) {
  // a theme with light buttons gives them dark words, as on the website
  const fill = theme.action ?? theme.brand;
  const href = escape(url);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 16px"><tr><td align="center" bgcolor="${fill}" style="border-radius:10px"><a href="${href}" style="display:block;padding:14px 16px;font-size:16px;font-weight:700;line-height:1.3;color:${theme.action ? INK : "#ffffff"};text-decoration:none">${label}</a></td></tr></table>`;
}
const address = ({ theme }: EmailLook, url: string) =>
  `<p style="margin:0 0 12px;font-size:12px;line-height:1.5;word-break:break-all"><a href="${escape(url)}" style="color:${theme.brand}">${escape(url)}</a></p>`;

/** The "confirm your email" message. */
export function verificationEmail(name: string, url: string, look: EmailLook) {
  const who = escape(name || "there");
  return {
    subject: "Confirm your email for Agarwal Online",
    text: `Hello ${name || "there"},\n\nConfirm this email address for your Agarwal Online account:\n${url}\n\nThe link works for 24 hours. If you didn't create an account with us, ignore this email.\n\nAgarwal Online, Nagothane`,
    html: frame(
      look,
      "One tap confirms your email. The link works for 24 hours.",
      heading("Confirm your email") +
        para(`Hello ${who}, confirm this email address for your account. It lets you sign in with Google and get order updates by email.`) +
        button(look, "Confirm my email", url) +
        small("The link works for 24 hours. If the button doesn't work, open this address:") +
        address(look, url) +
        small("If you didn't create an account with us, ignore this email."),
    ),
  };
}

/** A 6-digit code by email: to create an account with an email address, or to set a new password. */
export function codeEmail(code: string, look: EmailLook) {
  const digits = escape(code);
  const { theme } = look;
  return {
    subject: `${code} is your Agarwal Online code`,
    text: `Your Agarwal Online code is ${code}\n\nEnter it on the page where you asked for it. It works for 10 minutes. If you didn't ask for a code, ignore this email: nothing changes without it.\n\nAgarwal Online, Nagothane`,
    html: frame(
      look,
      `Your code is ${code}. It works for 10 minutes.`,
      heading("Your code") +
        para("Enter it on the page where you asked for it.") +
        // one block of text, not a box per digit: it fits any phone, and one tap selects all of it to copy
        `<div style="margin:0 0 12px;padding:16px 8px 16px 16px;background:${theme.tints[0]};border:1px dashed ${theme.brand};border-radius:12px;text-align:center;font-size:34px;line-height:1.2;font-weight:800;letter-spacing:8px;color:${INK};-webkit-user-select:all;user-select:all">${digits}</div>` +
        small("It works for <b>10 minutes</b>. Never share it: the shop will never ask you for it.") +
        small("Didn't ask for a code? Ignore this email: nothing changes without it."),
    ),
  };
}

const rupees = (paise: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2 }).format(paise / 100);

/** A sent school quotation: the totals with GST, the first lines, and a link to the full quotation. */
export function quotationEmail(input: {
  look: EmailLook;
  repName: string;
  sellerName: string;
  schoolName: string;
  number: string;
  version: number;
  validUntil: string;
  lines: { name: string; label: string; quantity: number; taxablePaise: number; gstRatePercent: number }[];
  totals: { taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number; totalPaise: number };
  supply: "intra" | "inter";
  gstinMissing: boolean;
  url: string;
}) {
  const shown = input.lines.slice(0, 60);
  const more = input.lines.length - shown.length;
  const revised = input.version > 1;
  const subject = `${revised ? "Revised quotation" : "Quotation"} ${input.number}${revised ? ` (version ${input.version})` : ""} from ${input.sellerName}`;
  const taxLines =
    input.supply === "intra"
      ? [["CGST", input.totals.cgstPaise], ["SGST", input.totals.sgstPaise]] as const
      : [["IGST", input.totals.igstPaise]] as const;
  const text = [
    `Hello ${input.repName || "there"},`,
    "",
    `${input.sellerName} has sent ${revised ? "a revised" : "a"} quotation for ${input.schoolName}.`,
    `${input.number}, version ${input.version}, valid until ${input.validUntil}.`,
    "",
    ...shown.map((line) => `- ${line.name} (${line.label}) × ${line.quantity}: ${rupees(line.taxablePaise)} + ${line.gstRatePercent}% GST`),
    ...(more > 0 ? [`and ${more} more on the website`] : []),
    "",
    `Taxable value: ${rupees(input.totals.taxablePaise)}`,
    ...taxLines.map(([label, paise]) => `${label}: ${rupees(paise)}`),
    `Total: ${rupees(input.totals.totalPaise)}`,
    ...(input.gstinMissing ? ["", "The store's GSTIN will be added once registered."] : []),
    "",
    `See it or print it here; anyone you forward the link to can too. To accept it or ask for changes, sign in from that page: ${input.url}`,
  ].join("\n");
  const { look } = input;
  const cell = `padding:10px 0;border-bottom:1px solid #f1f5f9;vertical-align:top`;
  const lines = shown
    .map(
      (line) =>
        `<tr><td width="60%" style="${cell};padding-right:8px">${escape(line.name)}<br><span style="font-size:12px;color:${MUTED}">${escape(line.label)} × ${line.quantity}</span></td><td width="40%" align="right" style="${cell}"><span style="white-space:nowrap">${rupees(line.taxablePaise)}</span><br><span style="font-size:12px;color:${MUTED}">+ ${line.gstRatePercent}% GST</span></td></tr>`,
    )
    .join("\n");
  const total = (label: string, value: string, strong = false) =>
    `<tr><td style="padding:3px 0;color:#374151${strong ? ";font-weight:700;font-size:16px" : ""}">${escape(label)}</td><td align="right" style="padding:3px 0;white-space:nowrap${strong ? ";font-weight:800;font-size:18px" : ""}">${escape(value)}</td></tr>`;
  const html = frame(
    look,
    `${input.number}: ${rupees(input.totals.totalPaise)} with GST, valid until ${input.validUntil}.`,
    heading(`${revised ? "Revised quotation" : "Quotation"} for ${escape(input.schoolName)}`) +
      para(`Hello ${escape(input.repName || "there")}, ${escape(input.sellerName)} has sent ${revised ? "a revised" : "a"} quotation: <strong>${whole(input.number)}</strong>, version ${input.version}, valid until ${whole(input.validUntil)}.`) +
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="table-layout:fixed;margin:0 0 14px;border-top:1px solid ${RULE};font-size:14px;line-height:1.45">
${lines}
${more > 0 ? `<tr><td colspan="2" style="${cell};color:${MUTED}">and ${more} more on the website</td></tr>` : ""}
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;background:${look.theme.tints[0]};border-radius:12px"><tr><td style="padding:10px 14px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;line-height:1.45">
${total("Taxable value", rupees(input.totals.taxablePaise))}
${taxLines.map(([label, paise]) => total(label, rupees(paise))).join("\n")}
${total("Total", rupees(input.totals.totalPaise), true)}
</table></td></tr></table>` +
      button(look, "View quotation", input.url) +
      small("Anyone you forward this link to can see and print the quotation. To accept it or ask for changes, sign in from that page. If the button doesn't work, open this address:") +
      address(look, input.url) +
      (input.gstinMissing ? small("The store's GSTIN will be added once registered.") : ""),
  );
  return { subject, text, html };
}

/** The owners' daily low-stock email; the full list is the attached Excel file. */
export function lowStockEmail(input: {
  look: EmailLook;
  name: string;
  rows: { product: string; pack: string; available: number; alertBelow: number }[];
  day: string;
}) {
  const shown = input.rows.slice(0, 25);
  const more = input.rows.length - shown.length;
  const subject = input.rows.length
    ? `Low stock: ${input.rows.length} ${input.rows.length === 1 ? "pack needs" : "packs need"} reordering (${input.day})`
    : `Low stock: nothing running low (${input.day})`;
  const line = (row: (typeof shown)[number]) => `${row.product} (${row.pack}): ${row.available} left, alert below ${row.alertBelow}`;
  const text = [
    `Hello ${input.name || "there"},`,
    "",
    input.rows.length ? "These packs are running low:" : "Nothing is running low right now.",
    ...shown.map((row) => `- ${line(row)}`),
    ...(more > 0 ? [`and ${more} more in the attached Excel file`] : []),
    "",
    "The attached Excel file has every pack with its purchase price. Change alert levels on the Stock page.",
  ].join("\n");
  const cell = `padding:10px 0;border-bottom:1px solid #f1f5f9;vertical-align:top`;
  const count = input.rows.length;
  const html = frame(
    input.look,
    subject,
    heading(count ? `${count} ${count === 1 ? "pack is" : "packs are"} running low` : "Nothing is running low") +
      para(`Hello ${escape(input.name || "there")}, here is the stock check for ${whole(input.day)}.`) +
      (shown.length
        ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="table-layout:fixed;margin:0 0 16px;border-top:1px solid ${RULE};font-size:14px;line-height:1.45">
${shown.map((row) => `<tr><td width="68%" style="${cell};padding-right:8px">${escape(row.product)}<br><span style="font-size:12px;color:${MUTED}">${escape(row.pack)}</span></td><td width="32%" align="right" style="${cell}"><span style="white-space:nowrap;font-weight:700${row.available === 0 ? ";color:#b91c1c" : ""}">${row.available === 0 ? "Sold out" : `${row.available} left`}</span><br><span style="font-size:12px;color:${MUTED}">alert below ${row.alertBelow}</span></td></tr>`).join("\n")}
${more > 0 ? `<tr><td colspan="2" style="${cell};color:${MUTED}">and ${more} more in the attached file</td></tr>` : ""}
</table>`
        : "") +
      small("The attached Excel file has every pack with its purchase price. Change alert levels on the Stock page."),
  );
  return { subject, text, html };
}
