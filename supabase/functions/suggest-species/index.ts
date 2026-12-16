// suggest-species: suggests up to 3 species for a beached bird from its photos.
//
// Flow (spec: "Species suggestions from photos"):
//   1. Caller must be signed in. withSupabase({ auth: "user" }) verifies the JWT.
//   2. begin_species_suggestion() runs with the CALLER's session, so the
//      database checks the account is active and applies the rate limit.
//   3. The photos (already resized and EXIF-stripped on the phone; no GPS is
//      sent) go to Claude with the active species list. The API key lives only
//      in this function's ANTHROPIC_API_KEY secret.
//   4. The checked result is saved with finish_species_suggestion() and
//      returned. Nothing is written to the bird: the volunteer confirms.
//
// Request:  POST { "bird_id": uuid, "images": [base64 JPEG, 1 to 3] }
// Response: 200 { "suggestion_id": uuid, "suggestions": [{ "species_id", "common_name",
//                 "confidence": "high"|"medium"|"low", "reason" }], "note": string }
//           | 400 | 401 | 403 | 405 | 413 | 429 | 502 | 503
import { withSupabase } from "@supabase/server";
import Anthropic from "@anthropic-ai/sdk";
import { corsHeaders } from "../_shared/cors.ts";
import {
  catalogue,
  MAX_BODY_BYTES,
  OUTPUT_SCHEMA,
  parseInput,
  parseModelOutput,
  type SpeciesRow,
  speciesKeys,
  SYSTEM_PROMPT,
} from "./logic.ts";

const MODEL = "claude-opus-5-5";

function json(req: Request, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

const handler = withSupabase({ auth: "user" }, async (req, ctx) => {
  if (req.method !== "POST") return json(req, 405, { error: "method not allowed" });

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) return json(req, 503, { error: "species suggestions are not set up yet" });

  const declared = Number(req.headers.get("Content-Length") ?? "0");
  if (declared > MAX_BODY_BYTES) return json(req, 413, { error: "photos too large" });
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) return json(req, 413, { error: "photos too large" });
  let input = null;
  try {
    input = parseInput(JSON.parse(text));
  } catch {
    input = null;
  }
  if (!input) return json(req, 400, { error: "a bird_id and 1 to 3 JPEG photos are required" });

  // Step 2: authorization and rate limit in the database, as the caller.
  const { data: suggestionId, error: beginErr } = await ctx.supabase.rpc("begin_species_suggestion", {
    p_bird_id: input.bird_id,
    p_image_count: input.images.length,
  });
  if (beginErr || !suggestionId) {
    if (beginErr?.code === "42501") return json(req, 403, { error: "not allowed" });
    if (beginErr?.code === "54000") return json(req, 429, { error: "too many requests; try again later" });
    console.error("begin_species_suggestion failed", beginErr?.code);
    return json(req, 500, { error: "could not start suggestion" });
  }

  const finish = async (
    status: "done" | "failed",
    fields: { model?: string; suggestions?: unknown[]; note?: string; error_code?: string },
  ) => {
    const { error } = await ctx.supabaseAdmin.rpc("finish_species_suggestion", {
      p_id: suggestionId,
      p_status: status,
      p_model: fields.model ?? null,
      p_suggestions: fields.suggestions ?? [],
      p_note: fields.note ?? null,
      p_error_code: fields.error_code ?? null,
    });
    if (error) console.error("finish_species_suggestion failed", error.code);
    return !error;
  };

  // The active species list, read as the caller (RLS applies).
  const { data: species, error: speciesErr } = await ctx.supabase
    .from("species")
    .select("id, common_name, scientific_name, alpha_code, family, is_group")
    .eq("is_active", true)
    .order("sort_order")
    .order("common_name");
  if (speciesErr || !species?.length) {
    await finish("failed", { error_code: "species_list" });
    return json(req, 500, { error: "could not load the species list" });
  }
  const keys = speciesKeys(species as SpeciesRow[]);

  // Step 3: ask Claude.
  const client = new Anthropic({ apiKey, timeout: 60_000, maxRetries: 1 });
  let message;
  try {
    message = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 8000,
      // If the model declines, the API retries on its recommended fallback model.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      thinking: { type: "adaptive" },
      output_config: { effort: "medium", format: { type: "json_schema", schema: OUTPUT_SCHEMA } },
      system: [{ type: "text", text: SYSTEM_PROMPT + catalogue(keys), cache_control: { type: "ephemeral" } }],
      messages: [{
        role: "user",
        content: [
          ...input.images.map((data) => ({
            type: "image" as const,
            source: { type: "base64" as const, media_type: "image/jpeg" as const, data },
          })),
          { type: "text" as const, text: "Which species is this bird? Answer in the required JSON format." },
        ],
      }],
    });
  } catch (err) {
    const status = err instanceof Anthropic.APIError ? err.status : undefined;
    console.error("Claude request failed", status ?? "network");
    await finish("failed", { model: MODEL, error_code: `api_${status ?? "network"}` });
    return json(req, 502, { error: "the suggestion service is unavailable; pick the species yourself" });
  }

  if (message.stop_reason === "refusal") {
    await finish("failed", { model: message.model, error_code: "refusal" });
    return json(req, 502, { error: "no suggestion for these photos; pick the species yourself" });
  }
  const textBlock = message.content.find((b) => b.type === "text");
  const parsed = textBlock && textBlock.type === "text" ? parseModelOutput(textBlock.text, keys) : null;
  if (!parsed) {
    await finish("failed", { model: message.model, error_code: `bad_output_${message.stop_reason ?? "none"}` });
    return json(req, 502, { error: "no suggestion for these photos; pick the species yourself" });
  }

  // Step 4: save and return.
  if (!(await finish("done", { model: message.model, suggestions: parsed.suggestions, note: parsed.note }))) {
    return json(req, 500, { error: "could not save the suggestion" });
  }
  const names = new Map((species as SpeciesRow[]).map((s) => [s.id, s.common_name]));
  return json(req, 200, {
    suggestion_id: suggestionId,
    suggestions: parsed.suggestions.map((s) => ({ ...s, common_name: names.get(s.species_id) ?? "" })),
    note: parsed.note,
  });
});

export default {
  fetch: (req: Request) => {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
    return handler(req);
  },
};
