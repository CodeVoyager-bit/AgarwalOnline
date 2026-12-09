import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { currentUser } from "@/lib/auth/session";
import { currentLocale } from "@/lib/i18n";
import { deleteAccountAction } from "@/lib/profile/actions";
import { deleteBlocker } from "@/lib/profile/delete-account";

export const metadata = {
  title: "Delete your account",
  description: "How to delete your Agarwal Online account, and what happens to your data.",
  robots: { index: false },
};

/**
 * The web page behind "Delete account" in the Play Store listing (Play Console → Data safety), so it
 * reads without signing in; the button needs a signed-in customer. The same page is the in-app path.
 */
export default async function DeleteAccount({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  const { done } = await searchParams;
  const mr = (await currentLocale()) === "mr";
  if (done)
    return (
      <section className="auth-card utility-card">
        <span className="eyebrow">{mr ? "तुमची माहिती" : "YOUR DATA"}</span>
        <h1>{mr ? "तुमचे खाते हटवले आहे." : "Your account is deleted."}</h1>
        <p className="success-message">
          {mr ? "अग्रवाल ऑनलाइनवर खरेदी केल्याबद्दल धन्यवाद." : "Thank you for shopping with Agarwal Online."}
        </p>
        <Link className="secondary-button" href="/">
          {mr ? "दुकानात जा" : "Back to the shop"}
        </Link>
      </section>
    );
  const user = await currentUser();
  const blocker = user ? await deleteBlocker(user.id) : null;
  return (
    <section className="auth-card utility-card">
      <span className="eyebrow">{mr ? "तुमची माहिती" : "YOUR DATA"}</span>
      <h1>{mr ? "तुमचे अग्रवाल ऑनलाइन खाते हटवा" : "Delete your Agarwal Online account"}</h1>
      <p>
        {mr
          ? "तुम्ही तुमचे खाते स्वतः हटवू शकता, ॲपमध्ये किंवा इथे. यासाठी एक मिनिट लागतो."
          : "You can delete your account yourself, in the Agarwal Online app or here. It takes a minute."}
      </p>
      <h2>{mr ? "काय हटवले जाते" : "What we delete"}</h2>
      <ul>
        {(mr
          ? [
              "तुमचे नाव, मोबाईल क्रमांक आणि ईमेल, आणि साइन-इन (Google सह)",
              "तुमचे पत्ते, बास्केट, सेव्ह केलेल्या वस्तू आणि सूची",
              "दुकानाशी केलेल्या चॅट, तुमचे रिव्ह्यू, सूचना आणि फोनवरील सूचनांची नोंदणी",
              "कुटुंब खात्यात तुम्ही एकमेव प्रौढ असाल तर ते कुटुंब आणि मुलांची माहिती",
            ]
          : [
              "Your name, mobile number and email, and your sign-ins (Google too)",
              "Your addresses, basket, saved items and shopping boards",
              "Your chats with the store, your reviews, your notifications and phone notification sign-up",
              "Your family and the children’s details, if you are its only adult",
            ]
        ).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <h2>{mr ? "काय ठेवले जाते, आणि का" : "What we keep, and why"}</h2>
      <p>
        {mr
          ? "तुमच्या मागील ऑर्डर आणि बिले आम्ही ठेवतो, कारण कर कायद्यानुसार दुकानाला ती ठेवावी लागतात. त्यांच्या तक्रारी आणि परतावेही त्या ऑर्डरसोबतच राहतात. तुमचे खाते नाव, नंबर आणि ईमेलशिवाय रिकामे राहते. तेच नंबर आणि ईमेल वापरून तुम्ही पुन्हा नोंदणी करू शकता."
          : "Your past orders and bills stay, because tax law makes the shop keep them, and so do complaints and returns, which belong to an order. They no longer link to a name, number or email. You can sign up again with the same number or email any time."}
      </p>
      {user ? (
        blocker ? (
          <p className="notice">{blocker}</p>
        ) : (
          <ActionForm
            action={deleteAccountAction}
            submit={mr ? "माझे खाते हटवा" : "Delete my account"}
            confirmMessage={
              mr ? "हे परत करता येत नाही. तुमचे खाते आणि वरील माहिती कायमची हटवली जाईल." : "This can’t be undone. Your account and the details above will be deleted for good."
            }
            danger
          >
            <p>
              {mr ? "तुम्ही साइन इन आहात:" : "You’re signed in as"} <strong>{user.name}</strong>.
            </p>
          </ActionForm>
        )
      ) : (
        <>
          <Link className="primary-button" href="/login?then=%2Fdelete-account">
            {mr ? "खाते हटवण्यासाठी साइन इन करा" : "Sign in to delete your account"}
          </Link>
          <p>
            {mr ? "साइन इन करता येत नाही? " : "Can’t sign in? "}
            <Link href="/p/contact-and-grievance">{mr ? "आम्हाला लिहा" : "Write to us"}</Link>
            {mr ? ", आम्ही ३० दिवसांत हटवू." : " and we’ll delete it within 30 days."}
          </p>
        </>
      )}
    </section>
  );
}
