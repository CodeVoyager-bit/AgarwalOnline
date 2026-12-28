"use client";
import { useActionState, useEffect, useState } from "react";
import { keepTyped } from "@/components/action-form";
import { LegalText } from "@/components/legal-text";
import { PasswordInput } from "@/components/password-input";
import { codeDigits, PhoneInput } from "@/components/phone-input";
import { safeAction } from "@/components/safe-action";
import { registerAction, sendRegisterCodeAction } from "@/lib/wholesale/shop-actions";

const sendCode = safeAction(sendRegisterCodeAction);
const register = safeAction(registerAction);

type Props = {
  /** An invitation's code; without one this only checks the number, for a shop that asks or is already approved. */
  invite?: string;
  /** The last digits of the number an invitation was made for. The page never holds the whole number. */
  last4?: string;
  askShopName?: boolean;
  submit: string;
  /** Codes aren't really sent on a test copy of the site. */
  mock?: boolean;
};
/** A number, a code sent to it, and only what the account doesn't have yet. */
export function Register(props: Props) {
  const [round, setRound] = useState(0);
  return <Steps key={round} {...props} restart={() => setRound((now) => now + 1)} />;
}
function Steps({ invite, last4, askShopName, submit, mock, restart }: Props & { restart: () => void }) {
  const [state, send, sending] = useActionState(sendCode, {});
  const [done, start, starting] = useActionState(register, {});
  const [wait, setWait] = useState(30);
  const sent = state.sent;
  useEffect(() => {
    if (!sent || wait <= 0) return;
    const timer = window.setTimeout(() => setWait((now) => now - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [sent, wait]);
  const hidden = invite && <input type="hidden" name="invite" value={invite} />;
  if (!sent)
    return (
      <form action={send} onReset={keepTyped} className="form-stack">
        {hidden}
        {last4 ? (
          <p>
            We’ll send a code to your number ending <strong>{last4}</strong>.
          </p>
        ) : (
          <label>
            Your mobile number
            <div className="phone-input">
              <span>+91</span>
              <PhoneInput autoComplete="tel-national" placeholder="10-digit mobile number" required />
            </div>
          </label>
        )}
        {state.error && (
          <p role="alert" className="error-message">
            {state.error}
          </p>
        )}
        <button className="primary-button" disabled={sending}>
          {sending ? "Sending…" : "Send me a code"}
        </button>
        <p className="muted">The code comes on WhatsApp (or SMS) from MiniMoth. We ask for it only this once.</p>
        {mock && <p className="notice">Test copy: use the code from the local settings.</p>}
      </form>
    );
  return (
    <form action={start} onReset={keepTyped} className="form-stack">
      {hidden}
      {sent.phone && <input type="hidden" name="phone" value={sent.phone} />}
      <p>
        Enter the code sent to your number ending <strong>{sent.last4}</strong>.
      </p>
      <label>
        Code
        <input name="code" type="text" inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code" onInput={codeDigits} className="otp-input" required />
      </label>
      {sent.needsName && (
        <label>
          Your name
          <input name="name" autoComplete="name" minLength={2} maxLength={80} required />
        </label>
      )}
      {askShopName && (
        <label>
          Your shop’s name
          <input name="shopName" autoComplete="organization" minLength={2} maxLength={80} required />
        </label>
      )}
      {sent.needsPassword && (
        <label>
          Choose a password
          <PasswordInput name="password" autoComplete="new-password" minLength={8} describedBy="password-help" />
          <small className="muted" id="password-help">
            At least 8 characters. Next time you sign in with your number and this password.
          </small>
        </label>
      )}
      {sent.needsName && (
        <p className="muted">
          <LegalText newTab mr={false} text="This makes your account. By going on you agree to our [Terms & Conditions](/p/terms-and-conditions) and [Privacy Policy](/p/privacy-policy)." />
        </p>
      )}
      {(done.error ?? state.error) && (
        <p role="alert" className="error-message">
          {done.error ?? state.error}
        </p>
      )}
      {sent.again && !state.error && !sending && (
        <p role="status" className="success-message">
          New code sent.
        </p>
      )}
      <button className="primary-button" disabled={starting}>
        {starting ? "Checking…" : submit}
      </button>
      <div className="split-actions">
        {!last4 && (
          <button type="button" className="secondary-button" onClick={restart}>
            Use another number
          </button>
        )}
        <button className="secondary-button" 
          formAction={(form) => {
            setWait(30);
            send(form);
          }}
          formNoValidate
          disabled={sending || wait > 0}
        >
          {wait > 0 ? `Send again in ${wait}s` : "Send the code again"}
        </button>
      </div>
    </form>
  );
}
