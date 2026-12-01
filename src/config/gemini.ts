/**
 * Central Gemini configuration constants.
 * Default fast multimodal Gemini model is defined here in one constant.
 */
export const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";

export const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta";

export const MAX_IMAGE_REQUEST_BYTES = 4 * 1024 * 1024; // 4 MB safety ceiling (under Vercel's 4.5 MB limit)

/**
 * Free-tier optimization limits to minimize token/credit usage while maintaining high accuracy.
 */
export const ECONOMY_LIMITS = {
  thinkingBudget: 256,
  maxOutputTokens: 1500,
  maxLearningChars: 2400, // ~600 tokens
  standardLearningChars: 6000, // ~1500 tokens
};

export const CURATED_FALLBACK_MODELS: Array<{ id: string; displayName: string }> = [
  { id: "gemini-2.5-flash", displayName: "Gemini 2.5 Flash (Default)" },
  { id: "gemini-2.5-flash-lite", displayName: "Gemini 2.5 Flash-Lite (Lowest Cost)" },
  { id: "gemini-2.5-pro", displayName: "Gemini 2.5 Pro" },
  { id: "gemini-2.0-flash", displayName: "Gemini 2.0 Flash" },
];
