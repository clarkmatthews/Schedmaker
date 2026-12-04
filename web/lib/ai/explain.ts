import { AI_MODEL, anthropic, replyText } from "@/lib/ai/client";

/**
 * Explanation: Claude rewrites the facts code computed for one generated
 * shift as a short paragraph. It sees only those facts.
 */

const SYSTEM = `You explain to a restaurant manager why an automatic schedule generator gave a shift to a person.
Write 2 to 4 short, plain sentences. Use only the facts provided; do not add reasons, numbers or rules that are not in them.
Mention the main reason first (staffing need, a manager's request, shift shape, primary job, weekly hours), then briefly why others did not get it when the facts say so.
No lists, headings or greetings.`;

export async function explainShift(lines: string[]) {
  const response = await anthropic().messages.create({
    model: AI_MODEL,
    max_tokens: 1500,
    system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: `Facts:\n${lines.join("\n")}` }],
    output_config: { effort: "low" },
  });
  return replyText(response);
}
