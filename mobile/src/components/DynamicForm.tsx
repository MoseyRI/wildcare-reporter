import { Text, View } from 'react-native';
import { groupBySection } from '../lib/forms';
import type { FormData, FormField, FormValue } from '../lib/types';
import { FieldInput } from './FieldInput';
import { Card, colors } from './ui';

export function DynamicForm({
  fields,
  data,
  onChange,
  errors,
  relaxed,
  disabled,
}: {
  fields: FormField[];
  data: FormData;
  onChange: (key: string, v: FormValue) => void;
  errors?: Record<string, string>;
  relaxed?: boolean;
  disabled?: boolean;
}) {
  if (!fields.length) {
    return <Text style={{ color: colors.muted }}>The form hasn’t downloaded yet. Connect once to fetch it.</Text>;
  }
  return (
    <View style={{ gap: 14 }}>
      {groupBySection(fields).map((g) => (
        <Card key={g.section} title={g.section || undefined}>
          {g.fields.map((f) => (
            <FieldInput key={f.key} field={f} data={data} onChange={onChange} error={errors?.[f.key]} relaxed={relaxed} disabled={disabled} />
          ))}
        </Card>
      ))}
    </View>
  );
}
