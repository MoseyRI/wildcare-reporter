// When the usual back + belly photos can't be taken, the volunteer says why.
// The bird can then be sent with 1 photo, and staff see the reason in review.
import { useState } from 'react';
import { Text } from 'react-native';
import { Card, Chip, Input, Row, ToggleRow, styles } from './ui';

const REASONS = ['Too decomposed or fragile', 'Couldn’t turn it over', 'Unsafe to handle', 'Other'];

export function PhotoException({
  value,
  editable,
  onChange,
}: {
  value: string | null;
  editable: boolean;
  onChange: (v: string | null) => void;
}) {
  const [text, setText] = useState(value ?? '');
  const on = value !== null;
  const set = (v: string) => {
    setText(v);
    onChange(v.slice(0, 300));
  };
  return (
    <Card>
      <ToggleRow
        label="I can’t take both the back and belly photos"
        value={on}
        disabled={!editable}
        onChange={(v) => {
          setText('');
          onChange(v ? '' : null);
        }}
        help="Then 1 photo is enough. Say why; Wildcare staff will see it when they review."
      />
      {on ? (
        <>
          <Row>
            {REASONS.map((r) => (
              <Chip key={r} label={r} selected={text === r || (r === 'Other' && text.startsWith('Other'))} onPress={() => editable && set(r === 'Other' ? 'Other: ' : r)} />
            ))}
          </Row>
          <Input
            value={text}
            onChangeText={set}
            placeholder="Reason"
            maxLength={300}
            editable={editable}
            accessibilityLabel="Why both photos could not be taken"
          />
          {!text.trim() ? <Text style={styles.help}>Pick or type a reason.</Text> : null}
        </>
      ) : null}
    </Card>
  );
}
