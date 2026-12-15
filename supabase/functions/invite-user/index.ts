// invite-user: an admin invites a volunteer, reviewer or admin by email.
//
// Flow (spec: "Access is invite-only"):
//   1. Caller must be signed in. withSupabase({ auth: "user" }) verifies the JWT.
//   2. admin_create_invitation() runs with the CALLER's session, so the
//      database itself checks they are an active admin signed in with 2FA.
//   3. Only then is the secret key used, to create the auth user and send the
//      invite email (public sign-up is disabled in Auth settings).
//   4. provision_invited_user() links the new user to a profile and role.
//      If that fails, the auth user is deleted again so nothing is half-made.
//
// Request:  POST { "email": string, "full_name": string, "role"?: "volunteer"|"reviewer"|"admin" }
// Response: 201 { "user_id": uuid } | 400 | 401 | 403 | 409 | 500
import { withSupabase } from "@supabase/server";
import { corsHeaders } from "../_shared/cors.ts";

const ROLES = new Set(["volunteer", "reviewer", "admin"]);
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const MAX_BODY_BYTES = 4096;

type InviteInput = { email: string; full_name: string; role: string };

function parseInput(raw: unknown): InviteInput | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { email, full_name, role = "volunteer" } = raw as Record<string, unknown>;
  if (typeof email !== "string" || typeof full_name !== "string" || typeof role !== "string") return null;
  const cleanEmail = email.trim().toLowerCase();
  const cleanName = full_name.trim();
  if (cleanEmail.length > 320 || !EMAIL_RE.test(cleanEmail)) return null;
  if (cleanName.length < 1 || cleanName.length > 200) return null;
  if (!ROLES.has(role)) return null;
  return { email: cleanEmail, full_name: cleanName, role };
}

function json(req: Request, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

const handler = withSupabase({ auth: "user" }, async (req, ctx) => {
  if (req.method !== "POST") return json(req, 405, { error: "method not allowed" });

  const text = await req.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    return json(req, 413, { error: "request too large" });
  }
  let input: InviteInput | null = null;
  try {
    input = parseInput(JSON.parse(text));
  } catch {
    input = null;
  }
  if (!input) return json(req, 400, { error: "a valid email, full_name and role are required" });

  // Step 2: authorization happens in the database, as the caller.
  const { data: invitationId, error: inviteErr } = await ctx.supabase.rpc("admin_create_invitation", {
    p_email: input.email,
    p_full_name: input.full_name,
    p_role: input.role,
  });
  if (inviteErr) {
    if (inviteErr.code === "42501") return json(req, 403, { error: "admin with two-factor sign-in required" });
    if (inviteErr.code === "23505") return json(req, 409, { error: "a user with this email already exists" });
    console.error("admin_create_invitation failed", inviteErr.code);
    return json(req, 500, { error: "could not create invitation" });
  }

  // Step 3: create the auth user and send the invite email.
  const { data: created, error: createErr } = await ctx.supabaseAdmin.auth.admin.inviteUserByEmail(input.email);
  if (createErr || !created?.user) {
    console.error("inviteUserByEmail failed", createErr?.status);
    const status = createErr?.status === 422 ? 409 : 500;
    return json(req, status, { error: status === 409 ? "a user with this email already exists" : "could not send invite" });
  }

  // Step 4: link profile and role; undo the auth user on failure.
  const { error: provisionErr } = await ctx.supabaseAdmin.rpc("provision_invited_user", {
    p_invitation_id: invitationId,
    p_user_id: created.user.id,
  });
  if (provisionErr) {
    console.error("provision_invited_user failed", provisionErr.code);
    await ctx.supabaseAdmin.auth.admin.deleteUser(created.user.id);
    return json(req, 500, { error: "could not finish invitation" });
  }

  return json(req, 201, { user_id: created.user.id });
});

export default {
  fetch: (req: Request) => {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
    return handler(req);
  },
};
