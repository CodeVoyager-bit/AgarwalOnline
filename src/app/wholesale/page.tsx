import { wholesalePage } from "@/lib/wholesale/viewer";

export default async function WholesaleHome() {
  await wholesalePage("/");
  return <div className="page-container" />;
}
