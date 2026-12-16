// Reads the sign-in link from a Supabase email, so a volunteer can paste it
// into the app when the email has a link instead of a 6-digit code.
// Accepts either:
//   * the link itself: https://<project>.supabase.co/auth/v1/verify?token=...&type=magiclink
//   * the page it redirects to, which carries #access_token=...&refresh_token=...
// No URL class: React Native's URL support is incomplete, so parse by hand.

export type ParsedSignInLink =
  | { kind: 'token_hash'; tokenHash: string; type: 'email' | 'invite' | 'signup' }
  | { kind: 'session'; accessToken: string; refreshToken: string }
  | null;

function params(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of s.split('&')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    try {
      out[decodeURIComponent(part.slice(0, i))] = decodeURIComponent(part.slice(i + 1).replace(/\+/g, ' '));
    } catch {
      // ignore malformed pieces
    }
  }
  return out;
}

/** `expectedOrigin` is the Supabase project URL; verify links from anywhere else are refused. */
export function parseSignInLink(input: string, expectedOrigin: string): ParsedSignInLink {
  const text = input.trim();
  if (text.length > 4000) return null;
  const m = /^(https?:\/\/[^/?#\s]+)([^?#\s]*)(\?[^#\s]*)?(#\S*)?$/i.exec(text);
  if (!m) return null;
  const [, origin, path, query = '', fragment = ''] = m;
  const q = params(query.slice(1));
  const f = params(fragment.slice(1));

  const at = f.access_token ?? q.access_token;
  const rt = f.refresh_token ?? q.refresh_token;
  if (at && rt && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(at) && /^[\w-]{6,200}$/.test(rt)) {
    return { kind: 'session', accessToken: at, refreshToken: rt };
  }

  if (origin.toLowerCase() !== expectedOrigin.replace(/\/$/, '').toLowerCase()) return null;
  if (!/\/auth\/v1\/verify\/?$/.test(path)) return null;
  const token = q.token;
  if (!token || !/^[A-Za-z0-9_-]{10,200}$/.test(token)) return null;
  const type = q.type === 'invite' ? 'invite' : q.type === 'signup' ? 'signup' : q.type === 'magiclink' || q.type === 'email' ? 'email' : null;
  if (!type) return null;
  return { kind: 'token_hash', tokenHash: token, type };
}
