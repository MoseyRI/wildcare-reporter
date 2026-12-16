// Invite-only sign-in with a one-time email code. No passwords, and no
// account is created here: shouldCreateUser is false, and the server only
// accepts invited emails.
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { Text } from 'react-native';
import { Banner, Button, Card, Help, Input, Label, Screen, styles } from '../components/ui';
import { useAuth } from '../lib/auth';
import { supabase } from '../lib/supabase';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function SignIn() {
  const { session } = useAuth();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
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

  return (
    <Screen>
      <Text style={styles.h1}>Wildcare Reporter</Text>
      <Text style={styles.body}>For invited Wildcare beach survey volunteers.</Text>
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
          <Button title="Use a different email" kind="secondary" onPress={() => { setStep('email'); setCode(''); setError(null); }} />
        </Card>
      )}
    </Screen>
  );
}
