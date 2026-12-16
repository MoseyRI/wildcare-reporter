// COASST shot list: back (dorsal) and belly (ventral) are required, close-ups
// optional, 2 to 8 photos in all. Photos are taken in-app or picked from the
// gallery, then resized and stripped of metadata before they are saved.
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { Alert, Image, Pressable, Text } from 'react-native';
import { newId } from '../lib/ids';
import { MAX_PHOTOS } from '../lib/payload';
import { preparePhoto } from '../lib/photos';
import { addPhoto, deletePhoto, setPhotoView } from '../lib/repo';
import type { LocalPhoto, PhotoView } from '../lib/types';
import { Banner, Button, Card, Chip, Row, colors, styles } from './ui';

const VIEW_LABEL: Record<PhotoView, string> = { dorsal: 'Back', ventral: 'Belly', closeup: 'Close-up' };

const TIPS: Record<PhotoView, string> = {
  dorsal: 'Back (dorsal): brush off sand, spread the wings, show the feet, turn the head to the side.',
  ventral: 'Belly (ventral): turn the bird over, spread the wings, show the feet, head to the side.',
  closeup: 'Close-up: bill, feet, bands, oil or entanglement, anything that helps the ID.',
};

export function PhotoSection({
  birdId,
  photos,
  editable,
}: {
  birdId: string;
  photos: LocalPhoto[];
  editable: boolean;
}) {
  const [busy, setBusy] = useState<PhotoView | null>(null);
  const has = (v: PhotoView) => photos.some((p) => p.view === v);
  const next: PhotoView = !has('dorsal') ? 'dorsal' : !has('ventral') ? 'ventral' : 'closeup';
  const full = photos.length >= MAX_PHOTOS;

  const add = async (view: PhotoView, source: 'camera' | 'library') => {
    try {
      setBusy(view);
      const perm =
        source === 'camera'
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission needed', `Allow ${source === 'camera' ? 'camera' : 'photo'} access in Settings to add bird photos.`);
        return;
      }
      const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, exif: false, allowsEditing: false };
      const res = source === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
      if (res.canceled || !res.assets?.length) return;
      const a = res.assets[0];
      const id = newId();
      const { fileUri, originalUri } = await preparePhoto(a.uri, a.width, a.height, birdId, id);
      await addPhoto({ id, bird_id: birdId, view, file_uri: fileUri, original_uri: originalUri });
    } catch (e) {
      Alert.alert('Photo not saved', (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const manage = (p: LocalPhoto) => {
    if (!editable || p.uploaded) return;
    Alert.alert(`${VIEW_LABEL[p.view]} photo`, undefined, [
      { text: 'Mark as back', onPress: () => setPhotoView(p.id, 'dorsal') },
      { text: 'Mark as belly', onPress: () => setPhotoView(p.id, 'ventral') },
      { text: 'Mark as close-up', onPress: () => setPhotoView(p.id, 'closeup') },
      { text: 'Delete', style: 'destructive', onPress: () => deletePhoto(p.id) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  return (
    <Card title={`Photos (${photos.length} of ${MAX_PHOTOS})`}>
      <Row>
        <Chip label={`Back ${has('dorsal') ? '✓' : '(required)'}`} selected={has('dorsal')} onPress={() => undefined} />
        <Chip label={`Belly ${has('ventral') ? '✓' : '(required)'}`} selected={has('ventral')} onPress={() => undefined} />
      </Row>
      <Row>
        {photos.map((p) => (
          <Pressable key={p.id} onPress={() => manage(p)} accessibilityLabel={`${VIEW_LABEL[p.view]} photo. Tap to change or delete.`}>
            <Image source={{ uri: p.file_uri }} style={{ width: 96, height: 96, borderRadius: 8, backgroundColor: colors.line }} />
            <Text style={[styles.muted, { textAlign: 'center' }]}>{VIEW_LABEL[p.view]}</Text>
          </Pressable>
        ))}
      </Row>
      {editable && !full ? (
        <>
          <Banner>
            <Text style={{ color: colors.warnInk, fontSize: 15 }}>{TIPS[next]}</Text>
            <Text style={{ color: colors.warnInk, fontSize: 14, marginTop: 4 }}>
              Put a ruler or common object beside the bird for scale. If you carry the COASST slate, show beach, date and tag
              number on it.
            </Text>
          </Banner>
          <Button title={`Take ${VIEW_LABEL[next].toLowerCase()} photo`} onPress={() => add(next, 'camera')} busy={busy === next} />
          <Button title="Choose from gallery" kind="secondary" onPress={() => add(next, 'library')} disabled={!!busy} />
        </>
      ) : null}
      {photos.length ? <Text style={styles.muted}>Tap a photo to relabel or delete it.</Text> : null}
    </Card>
  );
}
