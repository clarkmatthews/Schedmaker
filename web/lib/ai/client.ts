import Anthropic from "@anthropic-ai/sdk";
import { ActionError } from "@/lib/permissions";
import { hitRateLimit, isRateLimited } from "@/lib/rate-limit";

/**
 * Claude for the scheduling assistant. Haiku keeps it fast and cheap: the
 * model only reads requests and writes explanations; code checks everything.
 *
 * What is sent: employee names, job and shift-shape names, shift times, dates,
 * and the manager's own words. Never pay rates, phone numbers or email.
 */
export const AI_MODEL = "claude-haiku-5-5";

const AI_LIMIT_PER_HOUR = 60;

let client: Anthropic | null = null;

export function aiConfigured() {
  return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
}

/** On for a company when the server has a key and the company switched it on. */
export function aiAvailable(company: { aiEnabled: boolean } | null | undefined) {
  return aiConfigured() && Boolean(company?.aiEnabled);
}

export function anthropic() {
  if (!aiConfigured()) throw new ActionError("The AI assistant is not set up on this server.");
  client ??= new Anthropic();
  return client;
}

export async function assertAiQuota(companyId: string) {
  const key = `ai:${companyId}`;
  if (await isRateLimited(key, AI_LIMIT_PER_HOUR, 3_600_000)) {
    throw new ActionError("The AI assistant has been used a lot in the last hour. Try again later.");
  }
  await hitRateLimit(key, 3_600_000);
}

/** A message a manager can act on, for any failure of the Claude API call. */
export function aiErrorMessage(error: unknown) {
  if (error instanceof ActionError) return error.message;
  if (error instanceof Anthropic.RateLimitError) return "The AI service is busy. Try again in a minute.";
  if (error instanceof Anthropic.AuthenticationError) return "The AI key on this server is not valid.";
  if (error instanceof Anthropic.APIError) {
    console.error("[ai] API error", error.status, error.message);
    return "The AI service had a problem. Try again in a minute.";
  }
  console.error("[ai] unexpected error", error);
  return "The AI assistant could not answer.";
}

/** Text of a reply, after checking it finished normally. */
export function replyText(message: Anthropic.Message) {
  if (message.stop_reason === "refusal") {
    throw new ActionError("The AI assistant would not answer that. Rephrase the request.");
  }
  if (message.stop_reason === "max_tokens") {
    throw new ActionError("The AI answer was cut off. Try a shorter request.");
  }
  return message.content
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("")
    .trim();
}
