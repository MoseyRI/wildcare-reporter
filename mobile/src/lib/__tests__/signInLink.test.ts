import { describe, expect, it } from 'vitest';
import { parseSignInLink } from '../signInLink';

const ORIGIN = 'https://abcdefghijklmnopqrst.supabase.co';
const HASH = 'pkce_0123456789abcdef0123456789abcdef0123456789abcdef01234567';

describe('parseSignInLink', () => {
  it('reads the magic link from the email', () => {
    const link = `${ORIGIN}/auth/v1/verify?token=${HASH}&type=magiclink&redirect_to=http://localhost:3000`;
    expect(parseSignInLink(link, ORIGIN)).toEqual({ kind: 'token_hash', tokenHash: HASH, type: 'email' });
  });
  it('reads invite links', () => {
    expect(parseSignInLink(`${ORIGIN}/auth/v1/verify?token=${HASH}&type=invite`, ORIGIN)).toMatchObject({ type: 'invite' });
  });
  it('refuses verify links from another site', () => {
    expect(parseSignInLink(`https://evil.example/auth/v1/verify?token=${HASH}&type=magiclink`, ORIGIN)).toBeNull();
  });
  it('reads tokens from the page the link redirects to', () => {
    const url = 'http://localhost:3000/#access_token=aaa.bbb.ccc&expires_in=3600&refresh_token=r3fr3shTok&token_type=bearer&type=magiclink';
    expect(parseSignInLink(url, ORIGIN)).toEqual({ kind: 'session', accessToken: 'aaa.bbb.ccc', refreshToken: 'r3fr3shTok' });
  });
  it('ignores junk', () => {
    expect(parseSignInLink('hello', ORIGIN)).toBeNull();
    expect(parseSignInLink(`${ORIGIN}/auth/v1/verify?type=magiclink`, ORIGIN)).toBeNull();
    expect(parseSignInLink(`${ORIGIN}/auth/v1/verify?token=${HASH}&type=recovery`, ORIGIN)).toBeNull();
  });
});
