import { NextRequest, NextResponse } from "next/server";
import {
  DEFAULT_GEMINI_MODEL,
  ECONOMY_LIMITS,
  GEMINI_API_BASE,
  MAX_IMAGE_REQUEST_BYTES,
} from "@/config/gemini";
import { authorizeAndRecordAIScan } from "@/lib/accessStore";

export const runtime = "nodejs";
export const maxDuration = 60;

const EXTRACTION_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    kind: {
      type: "STRING",
      enum: ["schedule", "solicit"],
      description:
        "Primary type: 'schedule' for events, meetings, masses, or deadlines; 'solicit' for fundraising, donation requests, or sponsorship letters.",
    },
    dualPurpose: {
      type: "BOOLEAN",
      description:
        "True if this notice is BOTH a scheduled event (has event date/time/program) AND a solicitation/fundraising/donation request.",
    },
    title: { type: "STRING", nullable: true },
    summary: { type: "STRING", nullable: true },
    category: { type: "STRING", nullable: true },
    topics: { type: "ARRAY", items: { type: "STRING" } },
    groupName: { type: "STRING", nullable: true },
    organizerName: { type: "STRING", nullable: true },
    startDate: {
      type: "STRING",
      nullable: true,
      description: "Normalized YYYY-MM-DD if known, else null.",
    },
    endDate: {
      type: "STRING",
      nullable: true,
      description: "Normalized YYYY-MM-DD if known, else null.",
    },
    startTime: {
      type: "STRING",
      nullable: true,
      description: "24-hour HH:MM if known, else null.",
    },
    endTime: {
      type: "STRING",
      nullable: true,
      description: "24-hour HH:MM if known, else null.",
    },
    timezone: { type: "STRING", nullable: true },
    recurrence: { type: "STRING", nullable: true },
    rsvpDeadline: {
      type: "STRING",
      nullable: true,
      description:
        "ISO date YYYY-MM-DD or YYYY-MM-DDTHH:MM for RSVP/registration/solicitation deadline, else null.",
    },
    yearInferred: {
      type: "BOOLEAN",
      description: "True if the year was missing from the source and had to be inferred.",
    },
    venue: { type: "STRING", nullable: true },
    fullAddress: { type: "STRING", nullable: true },
    city: { type: "STRING", nullable: true },
    mapLink: { type: "STRING", nullable: true },
    contacts: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING" },
          role: { type: "STRING", nullable: true },
          phone: { type: "STRING", nullable: true },
          email: { type: "STRING", nullable: true },
        },
        required: ["name"],
      },
    },
    socialLinks: { type: "ARRAY", items: { type: "STRING" } },
    website: { type: "STRING", nullable: true },
    fees: { type: "STRING", nullable: true },
    paymentDetails: { type: "STRING", nullable: true },
    dressCode: { type: "STRING", nullable: true },
    requirements: { type: "STRING", nullable: true },
    agenda: { type: "STRING", nullable: true },
    sponsors: { type: "ARRAY", items: { type: "STRING" } },
    notes: { type: "STRING", nullable: true },
    rawText: { type: "STRING", nullable: true },
    confidence: {
      type: "OBJECT",
      properties: {
        kind: { type: "NUMBER" },
        title: { type: "NUMBER" },
        summary: { type: "NUMBER" },
        category: { type: "NUMBER" },
        groupName: { type: "NUMBER" },
        startDate: { type: "NUMBER" },
        startTime: { type: "NUMBER" },
        venue: { type: "NUMBER" },
        contacts: { type: "NUMBER" },
        fees: { type: "NUMBER" },
        paymentDetails: { type: "NUMBER" },
        agenda: { type: "NUMBER" },
      },
    },
    ambiguities: {
      type: "ARRAY",
      items: { type: "STRING" },
    },
  },
  required: [
    "kind",
    "dualPurpose",
    "title",
    "topics",
    "yearInferred",
    "contacts",
    "socialLinks",
    "sponsors",
    "confidence",
    "ambiguities",
  ],
};

function sanitizeBase64Payload(input: string): { mimeType: string; data: string } {
  const dataUrlMatch = input.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (dataUrlMatch) {
    return { mimeType: dataUrlMatch[1], data: dataUrlMatch[2] };
  }
  return { mimeType: "image/jpeg", data: input };
}

function supportsThinkingBudget(modelId: string): boolean {
  const lower = modelId.toLowerCase();
  return lower.includes("2.5") && lower.includes("flash");
}

export async function POST(req: NextRequest) {
  try {
    const accessCode = req.headers.get("x-access-code");
    const adminKey = req.headers.get("x-admin-key");
    const userAgent = req.headers.get("user-agent");
    const ownApiKey = req.headers.get("x-gemini-api-key")?.trim() || "";

    const authCheck = await authorizeAndRecordAIScan({
      code: accessCode,
      adminKey,
      userAgent,
      increment: false,
      hasOwnApiKey: Boolean(ownApiKey),
    });
    if (!authCheck.allowed) {
      return NextResponse.json({ error: authCheck.error }, { status: authCheck.status });
    }

    const contentLengthHeader = req.headers.get("content-length");
    if (contentLengthHeader && Number(contentLengthHeader) > MAX_IMAGE_REQUEST_BYTES) {
      return NextResponse.json(
        {
          error:
            "Image payload exceeds 4MB safety limit. Reduce image max size or quality in Settings.",
        },
        { status: 413 }
      );
    }

    const body = (await req.json()) as {
      imageBase64?: string;
      model?: string;
      temperature?: number;
      learningContext?: string;
      referenceDateISO?: string;
      defaultTimezone?: string;
      dateFormatPref?: string;
      economyMode?: boolean;
    };

    const apiKey =
      ownApiKey ||
      (authCheck.allowFallbackAI ? process.env.GEMINI_API_KEY?.trim() || "" : "");

    if (!apiKey) {
      return NextResponse.json(
        {
          error: authCheck.allowFallbackAI
            ? "Missing Gemini API key. Add your key in Settings or set GEMINI_API_KEY on the server."
            : "Your plan requires your own free Google Gemini API key. Follow the 4-step guide in Settings to add your key.",
        },
        { status: 401 }
      );
    }

    if (!body?.imageBase64 || typeof body.imageBase64 !== "string") {
      return NextResponse.json({ error: "Missing imageBase64 payload." }, { status: 400 });
    }

    if (Buffer.byteLength(body.imageBase64, "utf8") > MAX_IMAGE_REQUEST_BYTES) {
      return NextResponse.json(
        { error: "Image payload exceeds 4MB limit after encoding." },
        { status: 413 }
      );
    }

    const { mimeType, data } = sanitizeBase64Payload(body.imageBase64);
    const modelId = (body.model || DEFAULT_GEMINI_MODEL).replace(/^models\//, "").trim();
    const temperature =
      typeof body.temperature === "number" && Number.isFinite(body.temperature)
        ? Math.min(2, Math.max(0, body.temperature))
        : 0.1;
    const economyMode = body.economyMode !== false;

    const todayStr = body.referenceDateISO || new Date().toISOString().slice(0, 10);
    const tzHint = body.defaultTimezone || "UTC";
    const datePrefHint = body.dateFormatPref || "locale";

    const promptParts = [
      "Extract visible facts from this flyer, poster, solicitation letter, or event notice into JSON.",
      "RULES:",
      "1. Never guess missing fields; use null if absent.",
      "2. Dual allocation: If the document is BOTH a scheduled event (party, meeting, fiesta, benefit with event date/time) AND a solicitation/donation/sponsorship request, set dualPurpose=true and extract BOTH event schedule fields and donation/payment fields. Set kind='solicit' if its primary purpose is requesting donations/support, or 'schedule' if primarily an event notice.",
      `3. Today=${todayStr}; defaultTimezone=${tzHint}; datePref=${datePrefHint}. Normalize dates to YYYY-MM-DD and times to 24h HH:MM. If year is missing, infer nearest plausible year and set yearInferred=true.`,
      "4. Legible handwritten corrections/additions (e.g. crossed-out printed date replaced by handwritten date/time, handwritten phone/addressee) are authoritative updates: extract the corrected value and score confidence 0.95-0.99 when legible. Only add an ambiguity note if a value is genuinely unreadable or MM/DD vs DD/MM is ambiguous.",
      "5. Confidence calibration: Score 0.96-0.99 for clearly legible text and fields matching PAST USER CORRECTIONS or KNOWN GROUP PROFILES. For optional fields absent from the source (null), set confidence=1.0 so missing optional fields do not lower overall confidence.",
      economyMode
        ? "6. Concise mode: Keep summary to 1-2 sentences and rawText to key names, dates, amounts, and phone numbers (under 550 chars) to save tokens."
        : "6. Capture complete details including agenda, payment/e-wallet/bank numbers, contacts, and rawText OCR transcript.",
    ];

    if (body.learningContext && body.learningContext.trim()) {
      promptParts.push("\nCONTEXT:\n" + body.learningContext.trim());
    }

    const endpoint = `${GEMINI_API_BASE}/models/${encodeURIComponent(modelId)}:generateContent`;

    const buildRequestBody = (useThinkingConfig: boolean) => {
      const generationConfig: Record<string, unknown> = {
        temperature,
        responseMimeType: "application/json",
        responseSchema: EXTRACTION_RESPONSE_SCHEMA,
      };
      if (economyMode) {
        generationConfig.maxOutputTokens = ECONOMY_LIMITS.maxOutputTokens;
        if (useThinkingConfig && supportsThinkingBudget(modelId)) {
          generationConfig.thinkingConfig = {
            thinkingBudget: ECONOMY_LIMITS.thinkingBudget,
          };
        }
      }
      return JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              { text: promptParts.join("\n") },
              { inlineData: { mimeType, data } },
            ],
          },
        ],
        generationConfig,
      });
    };

    let geminiRes = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: buildRequestBody(true),
    });

    // Graceful retry without thinkingConfig if a model variant rejects it
    if (geminiRes.status === 400 && economyMode && supportsThinkingBudget(modelId)) {
      const errClone = await geminiRes.clone().text();
      if (errClone.toLowerCase().includes("thinking")) {
        geminiRes = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey,
          },
          body: buildRequestBody(false),
        });
      }
    }

    if (!geminiRes.ok) {
      let errMsg = `Gemini API error (${geminiRes.status})`;
      try {
        const errJson = (await geminiRes.json()) as { error?: { message?: string } };
        if (errJson?.error?.message) {
          errMsg = errJson.error.message;
        }
      } catch {
        // ignore parse failure
      }
      const statusOut =
        geminiRes.status === 401 || geminiRes.status === 403
          ? 401
          : geminiRes.status === 429
            ? 429
            : geminiRes.status >= 400 && geminiRes.status < 500
              ? 400
              : 502;
      return NextResponse.json({ error: errMsg }, { status: statusOut });
    }

    const geminiJson = (await geminiRes.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };

    const rawJsonText = geminiJson.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawJsonText) {
      return NextResponse.json(
        {
          error:
            "Gemini returned an empty response. Try a clearer image or different model.",
        },
        { status: 502 }
      );
    }

    const parsed = JSON.parse(rawJsonText);

    await authorizeAndRecordAIScan({
      code: accessCode,
      adminKey,
      userAgent,
      increment: true,
      hasOwnApiKey: Boolean(ownApiKey),
    });

    return NextResponse.json({ extracted: parsed, modelUsed: modelId });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Extraction failed.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
