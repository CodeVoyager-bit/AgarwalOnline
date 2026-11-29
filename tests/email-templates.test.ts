import { describe, expect, it } from "vitest";
import { codeEmail, lowStockEmail, quotationEmail, verificationEmail, type EmailLook } from "../src/lib/email/templates";
import { themeOf } from "../src/lib/settings/themes";

const look: EmailLook = { theme: themeOf("pencil"), site: "https://agarwalonline.in", tagline: "Your <neighbourhood> store", phone: "9000000000" };
const url = "https://agarwalonline.in/api/auth/verify-email?token=" + "x".repeat(200);
const mails = [
  verificationEmail("<b>Asha</b>", url, look),
  codeEmail("482913", look),
  quotationEmail({
    look, repName: "Asha", sellerName: "Agarwal Online", schoolName: "Vidya Mandir", number: "AGSQ-1", version: 1, validUntil: "2026-12-13",
    lines: [{ name: "Register", label: "Pack", quantity: 2, taxablePaise: 8500, gstRatePercent: 18 }],
    totals: { taxablePaise: 8500, cgstPaise: 765, sgstPaise: 765, igstPaise: 0, totalPaise: 10030 }, supply: "intra", gstinMissing: false, url,
  }),
  lowStockEmail({ look, name: "Krish", day: "2026-11-28", rows: [{ product: "Pen", pack: "Box", available: 0, alertBelow: 5 }] }),
];

describe("emails on a phone", () => {
  it("all carry what keeps them from shrinking or spilling sideways", () => {
    for (const { html } of mails) {
      expect(html).toContain('<meta name="viewport" content="width=device-width,initial-scale=1">');
      expect(html).toContain('<meta charset="utf-8">');
      expect(html).toContain("max-width:520px;table-layout:fixed");
      expect(html).toContain("overflow-wrap:anywhere");
    }
  });

  it("wear the shop's footer and escape what people typed", () => {
    for (const { html } of mails) {
      expect(html).toContain("Your &lt;neighbourhood&gt; store");
      expect(html).toContain('href="tel:+919000000000"');
      expect(html).not.toContain("<b>Asha</b>");
    }
    expect(mails[1].html).toContain(">482913</div>");
    expect(mails[2].html).toContain("₹100.30");
  });
});
