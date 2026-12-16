import { Linking, Text } from 'react-native';
import { Banner, colors } from './ui';

// RI DEM avian influenza guidance (https://dem.ri.gov/h5n1).
export function SafetyNotice({ outbreak }: { outbreak?: boolean }) {
  return (
    <Banner>
      <Text style={{ color: colors.warnInk, fontSize: 15, fontWeight: '700' }}>
        {outbreak ? 'Avian flu outbreak: photo-only records are allowed.' : 'Safety first'}
      </Text>
      <Text style={{ color: colors.warnInk, fontSize: 15 }}>
        Don’t touch birds with bare hands. Use gloves or a tool, double-bag any carcass you collect, and wash your
        hands afterward.{' '}
        <Text
          accessibilityRole="link"
          style={{ textDecorationLine: 'underline' }}
          onPress={() => Linking.openURL('https://dem.ri.gov/h5n1')}
        >
          RI DEM guidance
        </Text>
      </Text>
    </Banner>
  );
}
