import { NextRequest, NextResponse } from "next/server";
import { verifyAndTouchAccess } from "@/lib/accessStore";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      code?: string;
      countSession?: boolean;
    };
    const headerCode = req.headers.get("x-access-code");
    const adminKey = req.headers.get("x-admin-key");
    const userAgent = req.headers.get("user-agent");

    const result = await verifyAndTouchAccess({
      code: body.code ?? headerCode,
      adminKey,
      userAgent,
      countSession: Boolean(body.countSession),
    });

    return NextResponse.json(result, { status: result.valid ? 200 : 403 });
  } catch (err) {
    return NextResponse.json(
      {
        valid: false,
        role: "renter",
        lockEnabled: true,
        message: err instanceof Error ? err.message : "Failed to verify access.",
        permissions: {
          allowAI: false,
          allowExport: false,
          scansRemainingToday: 0,
          scansRemainingTotal: 0,
        },
      },
      { status: 500 }
    );
  }
}
