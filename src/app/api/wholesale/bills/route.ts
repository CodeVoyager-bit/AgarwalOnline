import { currentUser } from "@/lib/auth/session";
import { isAllowedOrigin } from "@/lib/auth/origin";
import { getEnv } from "@/lib/env";
import { makeBill } from "@/lib/wholesale/bills";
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
    return Response.json({ bill: { id: bill.id, number: bill.number, totalPaise: bill.totalPaise, udhaarPaise: bill.udhaarPaise, name: bill.buyer.name, test: bill.test } });
  } catch (error) {
    const said = sayWhy(error);
    return Response.json({ error: said }, { status: 422 });
  }
}
