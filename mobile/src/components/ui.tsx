// Shared building blocks. Large touch targets and high contrast for one-handed
// use on a bright, windy beach.
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  InputAccessoryView,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export const colors = {
  ink: '#0f1b24',
  muted: '#4a5a66',
  line: '#c9d3da',
  bg: '#f4f7f9',
  card: '#ffffff',
  primary: '#0b5d7a',
  primaryInk: '#ffffff',
  danger: '#a32020',
  warnBg: '#fff4d6',
  warnInk: '#5c4200',
  okBg: '#e3f4e8',
  okInk: '#1d5b2f',
};

export function Screen({ children, scroll = true }: { children: ReactNode; scroll?: boolean }) {
  return (
    <SafeAreaView style={styles.screen} edges={['bottom', 'left', 'right']}>
      {scroll ? (
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          // Keep the field being typed in, and the buttons below it, reachable above the keyboard.
          automaticallyAdjustKeyboardInsets
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.content, { flex: 1 }]}>{children}</View>
      )}
    </SafeAreaView>
  );
}

// iOS number pads have no return key, so every text box gets a "Done" bar
// above the keyboard to close it.
const DONE_BAR_ID = 'keyboard-done-bar';

/** Rendered once, in the root layout. */
export function KeyboardDoneBar() {
  if (Platform.OS !== 'ios') return null;
  return (
    <InputAccessoryView nativeID={DONE_BAR_ID}>
      <View style={styles.doneBar}>
        <Pressable accessibilityRole="button" onPress={() => Keyboard.dismiss()} hitSlop={12}>
          <Text style={styles.doneText}>Done</Text>
        </Pressable>
      </View>
    </InputAccessoryView>
  );
}

export function Card({ children, title }: { children: ReactNode; title?: string }) {
  return (
    <View style={styles.card}>
      {title ? <Text style={styles.cardTitle}>{title}</Text> : null}
      {children}
    </View>
  );
}

type ButtonKind = 'primary' | 'secondary' | 'danger';

export function Button({
  title,
  onPress,
  kind = 'primary',
  disabled,
  busy,
  accessibilityHint,
}: {
  title: string;
  onPress: () => void;
  kind?: ButtonKind;
  disabled?: boolean;
  busy?: boolean;
  accessibilityHint?: string;
}) {
  const off = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      accessibilityHint={accessibilityHint}
      onPress={off ? undefined : onPress}
      style={({ pressed }) => [
        styles.button,
        kind === 'primary' && { backgroundColor: colors.primary },
        kind === 'secondary' && { backgroundColor: colors.card, borderColor: colors.primary, borderWidth: 2 },
        kind === 'danger' && { backgroundColor: colors.card, borderColor: colors.danger, borderWidth: 2 },
        pressed && { opacity: 0.75 },
        off && { opacity: 0.5 },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={kind === 'primary' ? colors.primaryInk : colors.primary} />
      ) : (
        <Text
          style={[
            styles.buttonText,
            { color: kind === 'primary' ? colors.primaryInk : kind === 'danger' ? colors.danger : colors.primary },
          ]}
        >
          {title}
        </Text>
      )}
    </Pressable>
  );
}

export function Banner({ kind = 'warn', children }: { kind?: 'warn' | 'ok' | 'error'; children: ReactNode }) {
  const bg = kind === 'ok' ? colors.okBg : kind === 'error' ? '#fde6e6' : colors.warnBg;
  const fg = kind === 'ok' ? colors.okInk : kind === 'error' ? colors.danger : colors.warnInk;
  return (
    <View style={[styles.banner, { backgroundColor: bg }]} accessibilityRole="alert">
      {typeof children === 'string' ? <Text style={{ color: fg, fontSize: 15 }}>{children}</Text> : children}
    </View>
  );
}

export function Label({ children, required }: { children: ReactNode; required?: boolean }) {
  return (
    <Text style={styles.label}>
      {children}
      {required ? <Text style={{ color: colors.danger }}> *</Text> : null}
    </Text>
  );
}

export function Help({ children }: { children: ReactNode }) {
  return <Text style={styles.help}>{children}</Text>;
}

export function Input(props: TextInputProps) {
  return (
    <TextInput
      placeholderTextColor="#7b8a95"
      inputAccessoryViewID={Platform.OS === 'ios' ? DONE_BAR_ID : undefined}
      returnKeyType={props.multiline ? 'default' : 'done'}
      {...props}
      style={[styles.input, props.style]}
    />
  );
}

export function ToggleRow({
  label,
  value,
  onChange,
  help,
  disabled,
}: {
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
  help?: string | null;
  disabled?: boolean;
}) {
  return (
    <View style={styles.toggleRow}>
      <View style={{ flex: 1, paddingRight: 12 }}>
        <Text style={styles.toggleLabel}>{label}</Text>
        {help ? <Help>{help}</Help> : null}
      </View>
      <Switch value={value} onValueChange={onChange} disabled={disabled} accessibilityLabel={label} />
    </View>
  );
}

export function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.chip, selected && { backgroundColor: colors.primary, borderColor: colors.primary }]}
    >
      <Text style={[styles.chipText, selected && { color: colors.primaryInk }]}>{label}</Text>
    </Pressable>
  );
}

export function Row({ children }: { children: ReactNode }) {
  return <View style={styles.row}>{children}</View>;
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 14, paddingBottom: 40 },
  card: { backgroundColor: colors.card, borderRadius: 12, padding: 14, gap: 10, borderWidth: 1, borderColor: colors.line },
  cardTitle: { fontSize: 18, fontWeight: '700', color: colors.ink },
  button: { minHeight: 54, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  buttonText: { fontSize: 18, fontWeight: '700' },
  banner: { borderRadius: 10, padding: 12 },
  label: { fontSize: 16, fontWeight: '600', color: colors.ink },
  help: { fontSize: 14, color: colors.muted },
  input: {
    minHeight: 50,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 8,
    paddingHorizontal: 12,
    fontSize: 18,
    color: colors.ink,
    backgroundColor: '#fff',
  },
  toggleRow: { flexDirection: 'row', alignItems: 'center', minHeight: 48 },
  toggleLabel: { fontSize: 16, color: colors.ink },
  chip: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: colors.line,
    justifyContent: 'center',
    backgroundColor: '#fff',
  },
  chipText: { fontSize: 16, color: colors.ink },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  body: { fontSize: 16, color: colors.ink },
  muted: { fontSize: 14, color: colors.muted },
  h1: { fontSize: 24, fontWeight: '800', color: colors.ink },
  doneBar: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: '#f1f3f5',
    borderTopWidth: 1,
    borderColor: colors.line,
  },
  doneText: { fontSize: 17, fontWeight: '700', color: colors.primary },
});
