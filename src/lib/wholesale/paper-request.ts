import { currentUser } from "../auth/session";
import { hasPermission } from "../auth/permissions";
import { plainText } from "../documents/bill-request";
import { getEnv } from "../env";
import { billByLink, billById, billLinkCode, type Bill } from "./bills";
import { paperFileName, PAPERS, paperText, type Paper } from "./paper";
import { shopOf } from "./shops";

/**
 * Who may open a wholesale bill: staff who bill, the shop it was made for, or whoever holds the bill's own link
 * (/wb/<code>). A shop asking for another shop's bill hears that there is no such bill.
 */
export async function paperAccess(request: Request, id: string): Promise<{ bill: Bill; staff: boolean; code: string | null; who: string } | { error: Response }> {
  const code = new URL(request.url).searchParams.get("code");
  if (code) {
    const bill = await billByLink(code);
    return bill && bill.id === id && !bill.cancelled ? { bill, staff: false, code, who: `link:${code}` } : { error: plainText("Bill not found", 404) };
  }
  const user = await currentUser();
  if (!user) return { error: plainText("Sign in to open this bill.", 401) };
  const bill = await billById(id);
  const staff = hasPermission(user.roles, "wholesale:bill");
  if (!bill) return { error: plainText("Bill not found", 404) };
  if (!staff) {
    const shop = bill.shopId ? await shopOf(user.id) : null;
    // approved or paused: what they were given stays theirs to read
    if (!shop || shop.id !== bill.shopId || !user.phoneVerified || !["approved", "paused"].includes(shop.status)) return { error: plainText("Bill not found", 404) };
  }
  return { bill, staff, code: null, who: `user:${user.id}` };
}
export const paperOf = (request: Request): Paper | undefined => PAPERS.find((paper) => paper === new URL(request.url).searchParams.get("paper"));
export const linkTo = (code: string) => `${getEnv().APP_ORIGIN}/wb/${code}`;

/** Print bill and Share PDF on WhatsApp, on the bill's page. */
export async function paperBar(access: { bill: Bill; staff: boolean; code: string | null }, { autoPrint, paper }: { autoPrint: boolean; paper?: Paper }) {
  const { bill, staff, code } = access;
  const query = new URLSearchParams({ ...(code ? { code } : {}), ...(paper ? { paper } : {}) }).toString();
  return {
    autoPrint,
    share: {
      pdfUrl: `/api/wholesale/bills/${bill.id}/pdf${query ? `?${query}` : ""}`,
      fileName: paperFileName(bill),
      text: paperText(bill),
      // a cancelled or a test paper is sent as a file only, if at all
      link: code ? linkTo(code) : staff && !bill.cancelled ? linkTo(await billLinkCode(bill.id)) : undefined,
      ...(staff && bill.buyer.phone ? { phone: `91${bill.buyer.phone}` } : {}),
    },
  };
}
