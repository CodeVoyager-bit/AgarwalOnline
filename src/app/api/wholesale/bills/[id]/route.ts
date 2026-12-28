import { paperHtml } from "@/lib/wholesale/paper";
import { paperAccess, paperBar, paperOf } from "@/lib/wholesale/paper-request";

/** A wholesale bill or return as a page to print. ?print=1 prints on opening, ?paper= picks A4, A5 or receipt, ?code= opens it from its link. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const access = await paperAccess(request, (await params).id);
  if ("error" in access) return access.error;
  const paper = paperOf(request);
  const bar = await paperBar(access, { autoPrint: new URL(request.url).searchParams.get("print") === "1", paper });
  return new Response(await paperHtml(access.bill, { bar, paper }), {
    headers: { "Content-Type": "text/html; charset=utf-8", "Content-Disposition": "inline", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex" },
  });
}
