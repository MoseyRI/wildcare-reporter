// Photo handling on the phone: copy into the app's private storage, make a
// ~2048 px JPEG for upload, and keep the original until the upload succeeds.
//
// Re-encoding through the image manipulator writes a fresh JPEG with no EXIF
// block, so the phone's embedded GPS, time and device details never leave the
// phone. Location is stored once, in the record, where access rules protect it.
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import type { LocalPhoto } from './types';

export const LONG_EDGE_PX = 2048;
export const JPEG_QUALITY = 0.8;

function photoDir(birdId: string): Directory {
  const dir = new Directory(Paths.document, 'outbox-photos', birdId);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

export async function preparePhoto(
  sourceUri: string,
  width: number,
  height: number,
  birdId: string,
  photoId: string,
): Promise<{ fileUri: string; originalUri: string }> {
  const dir = photoDir(birdId);

  // Keep the untouched original privately, in case COASST asks for full size.
  const ext = (sourceUri.split('?')[0].split('.').pop() ?? 'jpg').toLowerCase().slice(0, 5);
  const original = new File(dir, `${photoId}.original.${/^[a-z0-9]+$/.test(ext) ? ext : 'jpg'}`);
  new File(sourceUri).copySync(original);

  const longEdge = Math.max(width, height);
  const ctx = ImageManipulator.manipulate(sourceUri);
  if (longEdge > LONG_EDGE_PX) {
    if (width >= height) ctx.resize({ width: LONG_EDGE_PX });
    else ctx.resize({ height: LONG_EDGE_PX });
  }
  const image = await ctx.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: JPEG_QUALITY });

  const upload = new File(dir, `${photoId}.jpg`);
  new File(saved.uri).moveSync(upload);
  return { fileUri: upload.uri, originalUri: original.uri };
}

export function deletePhotoFiles(photos: Pick<LocalPhoto, 'file_uri' | 'original_uri'>[]): void {
  for (const p of photos) {
    for (const uri of [p.file_uri, p.original_uri]) {
      if (!uri) continue;
      try {
        const f = new File(uri);
        if (f.exists) f.delete();
      } catch {
        // Already gone; nothing to do.
      }
    }
  }
}

export function wipePhotoFiles(): void {
  try {
    const dir = new Directory(Paths.document, 'outbox-photos');
    if (dir.exists) dir.delete();
  } catch {
    // ignore
  }
}

export function readPhotoBytes(uri: string): Promise<Uint8Array> {
  return new File(uri).bytes();
}
