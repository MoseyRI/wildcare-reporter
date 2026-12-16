// The Wildcare owl logo (copied from the Wildcare app's public/owl.png).
import { Image, Text, View } from 'react-native';
import { colors } from './ui';

const OWL = require('../../assets/wildcare-owl.png');

export function WildcareLogo({ size }: { size: number }) {
  return (
    <Image
      source={OWL}
      style={{ width: size, height: size }}
      resizeMode="contain"
      accessibilityRole="image"
      accessibilityLabel="Wildcare"
    />
  );
}

/** Header title for the home screen: the owl beside the app name. */
export function BrandHeaderTitle() {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <WildcareLogo size={28} />
      <Text style={{ fontSize: 17, fontWeight: '700', color: colors.ink }}>Wildcare Reporter</Text>
    </View>
  );
}
