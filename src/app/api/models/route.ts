import { NextRequest, NextResponse } from "next/server";
import { CURATED_FALLBACK_MODELS, GEMINI_API_BASE } from "@/config/gemini";
import { verifyAndTouchAccess } from "@/lib/accessStore";

export const runtime = "nodejs";
export const maxDuration = 30;

interface GeminiModelEntry {
  name?: string;
  displayName?: string;
  description?: string;
  supportedGenerationMethods?: string[];
}

export async function GET(req: NextRequest) {
  const ownApiKey = req.headers.get("x-gemini-api-key")?.trim() || "";
  const access = await verifyAndTouchAccess({
    code: req.headers.get("x-access-code"),
    adminKey: req.headers.get("x-admin-key"),
    userAgent: req.headers.get("user-agent"),
    countSession: false,
  });

  const allowFallback = access.valid && access.permissions.allowFallbackAI;
  const apiKey =
    ownApiKey || (allowFallback ? process.env.GEMINI_API_KEY?.trim() || "" : "");

  if (!apiKey) {
    return NextResponse.json({
      models: CURATED_FALLBACK_MODELS,
      source: "fallback",
      keyConfigured: false,
      fallbackBlocked: !allowFallback,
    });
  }

  try {
    const res = await fetch(`${GEMINI_API_BASE}/models?pageSize=100`, {
      method: "GET",
      headers: {
        "x-goog-api-key": apiKey,
      },
      cache: "no-store",
    });

    if (!res.ok) {
      let errMsg = `Model list failed (${res.status})`;
      try {
        const errJson = (await res.json()) as { error?: { message?: string } };
        if (errJson?.error?.message) errMsg = errJson.error.message;
      } catch {
        // ignore
      }
      return NextResponse.json(
        {
          error: errMsg,
          models: CURATED_FALLBACK_MODELS,
          keyConfigured: true,
        },
        { status: res.status === 401 || res.status === 403 ? 401 : 502 }
      );
    }

    const data = (await res.json()) as { models?: GeminiModelEntry[] };
    const filtered = (data.models ?? [])
      .filter(
        (m) =>
          m.name &&
          m.name.includes("gemini") &&
          Array.isArray(m.supportedGenerationMethods) &&
          m.supportedGenerationMethods.includes("generateContent")
      )
      .map((m) => ({
        id: (m.name || "").replace(/^models\//, ""),
        displayName: m.displayName || (m.name || "").replace(/^models\//, ""),
        description: m.description || "",
      }))
      .sort((a, b) => b.id.localeCompare(a.id));

    return NextResponse.json({
      models: filtered.length > 0 ? filtered : CURATED_FALLBACK_MODELS,
      source: "gemini",
      keyConfigured: true,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Failed to reach Gemini API.",
        models: CURATED_FALLBACK_MODELS,
      },
      { status: 502 }
    );
  }
}
