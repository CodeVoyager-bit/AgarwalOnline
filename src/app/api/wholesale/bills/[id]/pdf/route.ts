import { rateLimit } from "@/lib/auth/rate-limit";
import { plainText } from "@/lib/documents/bill-request";
import { htmlToPdf } from "@/lib/documents/pdf";
import { log } from "@/lib/logger";
import { paperFileName, paperHtml } from "@/lib/wholesale/paper";
import { paperAccess, paperOf } from "@/lib/wholesale/paper-request";

export const runtime = "nodejs";
export const maxDuration = 60;

/** The same page as a PDF, without its buttons. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const access = await paperAccess(request, (await params).id);
  if ("error" in access) return access.error;
  try {
    // staff send one with every bill, a shop or a link opens a few
    await rateLimit(`bill-pdf:${access.who}`, access.staff ? 400 : 40, 60 * 60 * 1000);
  } catch {
    return plainText("Too many PDFs in a short time. Try again in a while.", 429);
  }
  try {
    const pdf = await htmlToPdf(await paperHtml(access.bill, { paper: paperOf(request) }));
    return new Response(new Uint8Array(pdf), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${paperFileName(access.bill)}"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
    });
  } catch (error) {
    log("error", "wholesale.pdf-failed", { error, billId: access.bill.id });
    return plainText("The PDF couldn’t be made just now. Try again, or use Print bill.", 503);
  }
}
