import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Register } from "@/components/wholesale/register";
import { taxProfile } from "@/lib/tax/profile";
import { inviteByCode } from "@/lib/wholesale/invites";
import { takeInvitationAction } from "@/lib/wholesale/shop-actions";
import { wholesalePage } from "@/lib/wholesale/viewer";

export const metadata: Metadata = {
  title: "Your invitation",
  description: "Agarwal Stores invites you to order wholesale from your phone.",
  referrer: "no-referrer",
};

/** What an invitation opens. Looking at it uses nothing up: only the last tap does. */
export default async function Invitation({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const [viewer, invite, seller] = await Promise.all([wholesalePage(`/invite/${code}`), inviteByCode(code), taxProfile()]);
  const { user, shop, staff } = viewer;
  // whoever registered with it, or buys already, goes straight in
  if (user && (shop?.status === "approved" || invite?.usedById === user.id)) redirect("/");
  const phone = viewer.phone || seller.phone;
  const call = phone && (
    <p className="ws-status-actions">
      <a className="secondary-button" href={`tel:+91${phone}`}>
        Call us
      </a>
    </p>
  );
  const plain = (title: string, body: React.ReactNode, extra?: React.ReactNode) => (
    <section className="page-container ws-join">
      <h1>{title}</h1>
      <p>{body}</p>
      {extra}
      {call}
    </section>
  );
  if (staff) return plain("You work here", "This page is what the shop you invite will see. Send them the link: opening it uses nothing up.");
  if (invite?.state === "used")
    return plain(
      "This invitation has been used",
      "Each one registers one mobile number. Ask us for your own.",
      !user && (
        <p>
          Was it you? <Link href="/login">Sign in</Link>
        </p>
      ),
    );
  if (!invite || invite.state !== "waiting") return plain("This invitation doesn’t work any more", "It was cancelled or its 30 days are over. Ask us for a new one.");
  if (!invite.ready) return plain("We are opening soon", "Keep this link. Open it again once we tell you, and register then.");
  const mine = Boolean(viewer.confirmed && (!invite.phone || invite.phone === user?.phone));
  return (
    <section className="page-container ws-join">
      <h1>{seller.legalName} invites you to buy wholesale</h1>
      <p>
        {invite.shopName ? `For ${invite.shopName}. ` : ""}See your own rates, send your list from your phone, and find your bills and khata in one place.
      </p>
      {mine && user ? (
        <ActionForm action={takeInvitationAction} submit="Start">
          <input type="hidden" name="invite" value={code} />
          <p>
            You are signed in as <strong>{user.name}</strong>, number ending {user.phone?.slice(-4)}.
          </p>
          {!invite.shopId && (
            <label>
              Your shop’s name
              <input name="shopName" autoComplete="organization" minLength={2} maxLength={80} required />
            </label>
          )}
        </ActionForm>
      ) : (
        <>
          {user?.phone && <p className="notice">You are signed in with another number. This invitation is for the number ending {invite.phone?.slice(-4)}, and going on signs you in with that one.</p>}
          <Register invite={code} last4={invite.phone?.slice(-4)} askShopName={!invite.shopId} submit="Start" mock={process.env.MOCK_OTP === "true"} />
          {!user && (
            <p>
              Already have an Agarwal Online account? <Link href={`/login?then=/invite/${code}`}>Sign in first</Link>
            </p>
          )}
        </>
      )}
      <p className="muted">Only one mobile number can register with this link.</p>
    </section>
  );
}
