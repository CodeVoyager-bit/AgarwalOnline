import { currentUser } from "@/lib/auth/session";
import { isAllowedOrigin } from "@/lib/auth/origin";
import { getEnv } from "@/lib/env";
import { billLinkCode, makeBill } from "@/lib/wholesale/bills";
import type { SavedBill } from "@/lib/wholesale/counter";
import { paperText } from "@/lib/wholesale/paper";
import { linkTo } from "@/lib/wholesale/paper-request";
import { sayWhy } from "@/lib/wholesale/staff";

/**
 * Save on the New bill page. A route instead of a form action, so the page can send the same bill again by itself
 * when the connection drops: its `requestId` makes sure that is still one bill.
 */
export async function POST(request: Request) {
  if (!isAllowedOrigin(request.headers.get("origin"), getEnv().APP_ORIGIN)) return Response.json({ error: "Invalid request origin." }, { status: 403 });
  const user = await currentUser();
  if (!user) return Response.json({ error: "You’ve been signed out. Sign in in another tab, then save again: this bill stays here." }, { status: 401 });
  try {
    const bill = await makeBill(user.id, await request.json());
    return Response.json({
      bill: { id: bill.id, number: bill.number, totalPaise: bill.totalPaise, udhaarPaise: bill.udhaarPaise, name: bill.buyer.name, phone: bill.buyer.phone, test: bill.test, text: `${paperText(bill)} ${linkTo(await billLinkCode(bill.id))}` } satisfies SavedBill,
    });
  } catch (error) {
    return Response.json({ error: sayWhy(error) }, { status: 422 });
  }
}
