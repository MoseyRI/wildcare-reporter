// Invite-only sign-in with a one-time email code (or the sign-in link from
// the same email, pasted in). No passwords, and no account is created here:
// shouldCreateUser is false, and the server only accepts invited emails.
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { WildcareLogo } from '../components/Brand';
import { Banner, Button, Card, Help, Input, Label, Screen, styles } from '../components/ui';
import { useAuth } from '../lib/auth';
import { SUPABASE_URL } from '../lib/config';
import { parseSignInLink } from '../lib/signInLink';
import { supabase } from '../lib/supabase';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function SignIn() {
  const { session, signInNotice } = useAuth();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [link, setLink] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (session) return <Redirect href="/" />;

  const sendCode = async () => {
    const e = email.trim().toLowerCase();
    if (!EMAIL.test(e)) return setError('Enter a valid email address.');
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.auth.signInWithOtp({ email: e, options: { shouldCreateUser: false } });
    setBusy(false);
    // Any other error (such as an address that isn't invited) shows the same
    // next step, so this screen can't be used to find out who has an account.
    if (err && /rate|too many/i.test(err.message)) return setError('Too many tries. Wait a minute and try again.');
    if (err && /network|fetch/i.test(err.message)) return setError('No connection. Sign in where you have signal.');
    setEmail(e);
    setStep('code');
  };

  const verify = async () => {
    const c = code.replace(/\D/g, '');
    if (c.length < 6 || c.length > 10) return setError('Enter the code from the email.');
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.auth.verifyOtp({ email, token: c, type: 'email' });
    setBusy(false);
    if (err) setError(/expired|invalid/i.test(err.message) ? 'That code is wrong or has expired. Ask for a new one.' : 'Sign-in failed. Try again.');
  };

  const signInWithLink = async () => {
    const parsed = parseSignInLink(link, SUPABASE_URL);
    if (!parsed) return setError('That doesn’t look like a sign-in link from Wildcare Reporter’s email.');
    setBusy(true);
    setError(null);
    const { error: err } =
      parsed.kind === 'token_hash'
        ? await supabase.auth.verifyOtp({ token_hash: parsed.tokenHash, type: parsed.type })
        : await supabase.auth.setSession({ access_token: parsed.accessToken, refresh_token: parsed.refreshToken });
    setBusy(false);
    if (err) setError('That link has expired or was already used. Ask for a new email.');
  };

  return (
    <Screen>
      <View style={{ alignItems: 'center' }}>
        <WildcareLogo size={96} />
      </View>
      <Text style={styles.h1}>Wildcare Reporter</Text>
      <Text style={styles.body}>For invited Wildcare beach survey volunteers.</Text>
      {signInNotice && !error ? <Banner>{signInNotice}</Banner> : null}
      {error ? <Banner kind="error">{error}</Banner> : null}
      {step === 'email' ? (
        <Card>
          <Label>Email</Label>
          <Input
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            textContentType="emailAddress"
            accessibilityLabel="Email"
            maxLength={320}
          />
          <Button title="Email me a code" onPress={sendCode} busy={busy} />
          <Help>Sign in at home or wherever you have signal. You’ll stay signed in on the beach.</Help>
        </Card>
      ) : (
        <Card>
          <Text style={styles.body}>If {email} is invited, a sign-in code is on its way. It expires in 10 minutes.</Text>
          <Label>Code</Label>
          <Input
            value={code}
            onChangeText={setCode}
            keyboardType="number-pad"
            autoComplete="one-time-code"
            textContentType="oneTimeCode"
            accessibilityLabel="Sign-in code"
            maxLength={10}
          />
          <Button title="Sign in" onPress={verify} busy={busy} />
          <Label>Got a link instead of a code?</Label>
          <Help>Copy the link from the email (press and hold it, then Copy link) and paste it here. Don’t open it first.</Help>
          <Input
            value={link}
            onChangeText={setLink}
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel="Sign-in link"
            maxLength={4000}
          />
          <Button title="Sign in with link" kind="secondary" onPress={signInWithLink} busy={busy} disabled={!link.trim()} />
          <Button title="Use a different email" kind="secondary" onPress={() => { setStep('email'); setCode(''); setError(null); }} />
        </Card>
      )}
    </Screen>
  );
}
