// Renders one server-defined form field (choice, number, text, yes/no).
import { Text, View } from 'react-native';
import { isFieldActive, visibleOptions } from '../lib/forms';
import type { FormData, FormField, FormValue } from '../lib/types';
import { Chip, Help, Input, Label, Row, colors } from './ui';

export function FieldInput({
  field,
  data,
  onChange,
  error,
  relaxed,
  disabled,
}: {
  field: FormField;
  data: FormData;
  onChange: (key: string, v: FormValue) => void;
  error?: string;
  relaxed?: boolean;
  disabled?: boolean;
}) {
  if (!isFieldActive(field, data)) return null;
  const value = data[field.key];
  const label = field.units ? `${field.label} (${field.units})` : field.label;
  const set = (v: FormValue) => !disabled && onChange(field.key, v);

  let control;
  switch (field.field_type) {
    case 'boolean':
      control = (
        <Row>
          <Chip label="Yes" selected={value === true} onPress={() => set(value === true ? null : true)} />
          <Chip label="No" selected={value === false} onPress={() => set(value === false ? null : false)} />
        </Row>
      );
      break;
    case 'choice':
      control = (
        <Row>
          {visibleOptions(field, value).map((o) => (
            <Chip key={o.value} label={o.label} selected={value === o.value} onPress={() => set(value === o.value ? null : o.value)} />
          ))}
        </Row>
      );
      break;
    case 'multi_choice': {
      const list = Array.isArray(value) ? value : [];
      control = (
        <Row>
          {visibleOptions(field, value).map((o) => (
            <Chip
              key={o.value}
              label={o.label}
              selected={list.includes(o.value)}
              onPress={() => set(list.includes(o.value) ? list.filter((x) => x !== o.value) : [...list, o.value])}
            />
          ))}
        </Row>
      );
      break;
    }
    case 'number':
    case 'integer':
      control = (
        <NumberInput
          value={typeof value === 'number' ? value : null}
          integer={field.field_type === 'integer'}
          onChange={set}
          label={label}
          editable={!disabled}
        />
      );
      break;
    case 'text':
      control = (
        <Input
          value={typeof value === 'string' ? value : ''}
          onChangeText={(t) => set(t)}
          maxLength={field.max_length ?? 1000}
          multiline={(field.max_length ?? 1000) > 100}
          accessibilityLabel={label}
          editable={!disabled}
        />
      );
      break;
  }

  return (
    <View style={{ gap: 6 }}>
      <Label required={field.required && !relaxed}>{label}</Label>
      {field.help_text ? <Help>{field.help_text}</Help> : null}
      {control}
      {error ? <Text style={{ color: colors.danger }}>{error}</Text> : null}
    </View>
  );
}

function NumberInput({
  value,
  integer,
  onChange,
  label,
  editable,
}: {
  value: number | null;
  integer: boolean;
  onChange: (v: FormValue) => void;
  label: string;
  editable: boolean;
}) {
  return (
    <Input
      defaultValue={value == null ? '' : String(value)}
      keyboardType={integer ? 'number-pad' : 'decimal-pad'}
      accessibilityLabel={label}
      editable={editable}
      maxLength={9}
      onChangeText={(t) => {
        const clean = t.replace(',', '.').trim();
        if (clean === '') return onChange(null);
        const n = Number(clean);
        onChange(Number.isFinite(n) ? n : null);
      }}
    />
  );
}
