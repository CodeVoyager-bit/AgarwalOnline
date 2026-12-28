import { ActionForm } from "@/components/action-form";
import { PageHeading } from "@/components/page-heading";
import { ShareLink } from "@/components/share-link";
import { StatusPill } from "@/components/status-pill";
import { WhatsAppButton } from "@/components/whatsapp-button";
import { Crumbs, TestMark } from "@/components/wholesale/parts";
import { formatIst } from "@/lib/display";
import { cancelInviteAction, inviteAgainAction, makeInviteAction } from "@/lib/wholesale/actions";
import { wholesaleUrl } from "@/lib/wholesale/host";
import { inviteList, type Invite } from "@/lib/wholesale/invites";
import { requireWholesale } from "@/lib/wholesale/page";
import { shopSettings } from "@/lib/settings/shop";

export const metadata = { title: "Invite a wholesale shop", robots: { index: false } };

const DAY = { day: "numeric", month: "short" } as const;
const linkOf = (invite: Invite) => wholesaleUrl(`/invite/${invite.code}`);
const messageFor = (invite: Invite) =>
  `Namaste. You can now order wholesale from Agarwal Stores on your phone. Open this link and enter your name to see your rates: ${linkOf(invite)}\nOnly one mobile number can register with it.`;
const STATES = { waiting: ["Waiting", "pending"], used: ["Registered", "approved"], cancelled: ["Cancelled", "cancelled"], ended: ["Ended", "neutral"] } as const;

export default async function InviteShopPage({ searchParams }: { searchParams: Promise<{ made?: string }> }) {
  await requireWholesale("settings:write");
  const [{ made }, invites, settings] = await Promise.all([searchParams, inviteList(), shopSettings("wholesale")]);
  const fresh = invites.find((invite) => invite.id === made && invite.state === "waiting");
  const open = settings.mode === "live" && settings.open;
  return (
    <section className="page-container wa-narrow">
      <Crumbs trail={[["Shops & khata", "/admin/wholesale/shops"]]} here="Invite a shop" />
      <PageHeading eyebrow="Owner" title="Invite a shop" lead="Whoever registers with your invitation is approved. Each one lets in one mobile number, once, and we check that number with a code." />
      {!open && <p className="notice">The site isn’t open to shops yet, so the link says “Opening soon”. It isn’t used up, and its 30 days start when you open the site.</p>}
      {fresh && (
        <section className="panel wa-ask" aria-labelledby="ready-title">
          <h2 id="ready-title">{fresh.phone ? `Send this to ${fresh.phone}` : "Send this to someone you trust"}</h2>
          <ShareLink
            label="Invitation link"
            url={linkOf(fresh)}
            title="Agarwal Wholesale"
            copy="Copy"
            copied="Copied"
            hint={fresh.phone ? "Only this number can register with it." : "The first person to register with it gets in, and then it stops working for anyone else."}
          />
          <WhatsAppButton to={fresh.phone} text={messageFor(fresh)}>
            Send on WhatsApp
          </WhatsAppButton>
        </section>
      )}
      <ActionForm action={makeInviteAction} submit="Make the invitation" className="form-stack panel">
        <label>
          <span>
            Their mobile number <small>leave it empty for a link you can share</small>
          </span>
          <input name="phone" inputMode="tel" autoComplete="off" placeholder="98765 43210" />
        </label>
        <label>
          <span>
            Shop’s name or a note <small>so you can tell your links apart</small>
          </span>
          <input name="note" maxLength={80} autoComplete="off" placeholder="Pen shop, Roha" />
        </label>
      </ActionForm>
      {invites.length > 0 && (
        <section aria-labelledby="sent-title">
          <h2 id="sent-title">Your invitations</h2>
          <ul className="wa-lines wa-invites">
            {invites.map((invite) => (
              <li key={invite.id}>
                <span>
                  <strong>{invite.shopName ?? invite.note ?? (invite.phone ? `For ${invite.phone}` : "A link to share")}</strong> <TestMark test={invite.test} />
                  <small>
                    {invite.state === "used" && invite.usedBy
                      ? `${invite.usedBy.name}, ${invite.usedBy.phone ?? ""} on ${formatIst(invite.usedAt!, DAY)}`
                      : `${invite.phone ? `Only ${invite.phone}` : "Link to share"} · ${invite.state === "waiting" ? `works until ${formatIst(invite.expiresAt, DAY)}` : `made ${formatIst(invite.createdAt, DAY)}`}`}
                  </small>
                </span>
                <StatusPill value={STATES[invite.state][1]}>{STATES[invite.state][0]}</StatusPill>
                {invite.state === "waiting" && (
                  <span className="wa-line-actions">
                    <WhatsAppButton to={invite.phone} text={messageFor(invite)} className="text-button">
                      Send again
                    </WhatsAppButton>
                    <ActionForm action={inviteAgainAction} submit="30 more days" buttonClassName="text-button" className="wa-inline">
                      <input type="hidden" name="inviteId" value={invite.id} />
                    </ActionForm>
                    <ActionForm action={cancelInviteAction} submit="Cancel" buttonClassName="text-button" className="wa-inline" confirmMessage="The link stops working at once.">
                      <input type="hidden" name="inviteId" value={invite.id} />
                    </ActionForm>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}
