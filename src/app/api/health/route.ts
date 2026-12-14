import mongoose from "mongoose";
import { connectDB } from "@/lib/db/connect";

export const runtime = "nodejs";

/**
 * The server's health check (Dockerfile HEALTHCHECK, Coolify before it switches to a new deploy):
 * 200 when the app is up and can reach its database, 503 when it can't.
 */
export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  try {
    await connectDB();
    await mongoose.connection.db!.admin().ping();
    return Response.json({ ok: true }, { headers });
  } catch {
    return Response.json({ ok: false }, { status: 503, headers });
  }
}
