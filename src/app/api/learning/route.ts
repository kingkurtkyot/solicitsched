import { NextRequest, NextResponse } from "next/server";
import { isAdminKeyValid, verifyAndTouchAccess } from "@/lib/accessStore";
import {
  clearAllRootCorrections,
  contributeRootCorrections,
  deleteRootCorrectionById,
  loadRootLearningPool,
  toggleRootLearningEnabled,
  type RootCorrectionInput,
} from "@/lib/learningStore";

export const runtime = "nodejs";
export const maxDuration = 30;

async function authorizeReader(req: NextRequest) {
  const code = req.headers.get("x-access-code");
  const adminKey = req.headers.get("x-admin-key");
  const access = await verifyAndTouchAccess({
    code,
    adminKey,
    userAgent: req.headers.get("user-agent"),
    countSession: false,
  });
  return access;
}

export async function GET(req: NextRequest) {
  const access = await authorizeReader(req);
  if (!access.valid) {
    return NextResponse.json(
      { error: access.message || "Access denied." },
      { status: 403 }
    );
  }

  const pool = await loadRootLearningPool();
  return NextResponse.json({
    enabled: pool.enabled,
    corrections: pool.corrections,
    totalCount: pool.corrections.length,
    totalContributions: pool.totalContributions,
    updatedAt: pool.updatedAt,
  });
}

export async function POST(req: NextRequest) {
  const access = await authorizeReader(req);
  if (!access.valid) {
    return NextResponse.json(
      { error: access.message || "Access denied." },
      { status: 403 }
    );
  }

  const body = (await req.json()) as {
    entries?: Array<Partial<RootCorrectionInput>>;
  };

  if (!Array.isArray(body.entries) || body.entries.length === 0) {
    const pool = await loadRootLearningPool();
    return NextResponse.json({
      savedCount: 0,
      enabled: pool.enabled,
      corrections: pool.corrections,
      totalCount: pool.corrections.length,
      totalContributions: pool.totalContributions,
    });
  }

  const result = await contributeRootCorrections(body.entries, {
    force: access.role === "admin",
  });

  return NextResponse.json({
    savedCount: result.savedCount,
    enabled: result.pool.enabled,
    corrections: result.pool.corrections,
    totalCount: result.pool.corrections.length,
    totalContributions: result.pool.totalContributions,
  });
}

export async function PATCH(req: NextRequest) {
  if (!isAdminKeyValid(req.headers.get("x-admin-key"))) {
    return NextResponse.json(
      { error: "Unauthorized. Valid Admin key required." },
      { status: 401 }
    );
  }

  const body = (await req.json()) as { enabled?: boolean };
  const pool = await toggleRootLearningEnabled(Boolean(body.enabled));

  return NextResponse.json({
    enabled: pool.enabled,
    corrections: pool.corrections,
    totalCount: pool.corrections.length,
    totalContributions: pool.totalContributions,
    updatedAt: pool.updatedAt,
  });
}

export async function DELETE(req: NextRequest) {
  if (!isAdminKeyValid(req.headers.get("x-admin-key"))) {
    return NextResponse.json(
      { error: "Unauthorized. Valid Admin key required." },
      { status: 401 }
    );
  }

  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  const all = searchParams.get("all");

  if (all === "1" || all === "true") {
    const pool = await clearAllRootCorrections();
    return NextResponse.json({
      enabled: pool.enabled,
      corrections: pool.corrections,
      totalCount: pool.corrections.length,
      totalContributions: pool.totalContributions,
    });
  }

  if (id) {
    const pool = await deleteRootCorrectionById(id);
    return NextResponse.json({
      enabled: pool.enabled,
      corrections: pool.corrections,
      totalCount: pool.corrections.length,
      totalContributions: pool.totalContributions,
    });
  }

  return NextResponse.json({ error: "Missing id or all parameter." }, { status: 400 });
}
