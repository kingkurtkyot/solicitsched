import { NextRequest, NextResponse } from "next/server";
import { trackRenterUsageEvent } from "@/lib/accessStore";

export const runtime = "nodejs";
export const maxDuration = 15;

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as { event?: "export" };
    const code = req.headers.get("x-access-code");
    const userAgent = req.headers.get("user-agent");

    if (body.event === "export" && code) {
      await trackRenterUsageEvent({ code, event: "export", userAgent });
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
