// Asks the suggest-species Edge Function for likely species from a bird's photos.
// Sends small (~1024 px) JPEG copies of the already metadata-stripped photos,
// and no location. Needs a connection; the result is advisory only.
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as Network from 'expo-network';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { parseSuggestResult, pickSuggestPhotos, SUGGEST_LONG_EDGE_PX, type SuggestResult } from './suggestions';
import type { LocalPhoto } from './types';

async function smallJpegBase64(uri: string): Promise<string> {
  const probe = await ImageManipulator.manipulate(uri).renderAsync();
  const ctx = ImageManipulator.manipulate(uri);
  if (Math.max(probe.width, probe.height) > SUGGEST_LONG_EDGE_PX) {
    if (probe.width >= probe.height) ctx.resize({ width: SUGGEST_LONG_EDGE_PX });
    else ctx.resize({ height: SUGGEST_LONG_EDGE_PX });
  }
  const image = await ctx.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.7, base64: true });
  if (!saved.base64) throw new Error('Could not prepare the photo.');
  return saved.base64;
}

export class SuggestError extends Error {}

export async function requestSuggestions(birdId: string, photos: LocalPhoto[]): Promise<SuggestResult> {
  const net = await Network.getNetworkStateAsync();
  if (net.isInternetReachable === false || net.isConnected === false) {
    throw new SuggestError('Suggestions need a connection. Pick the species yourself, or try again with signal.');
  }
  const chosen = pickSuggestPhotos(photos);
  if (!chosen.length) throw new SuggestError('Add a photo first.');
  const images = await Promise.all(chosen.map((p) => smallJpegBase64(p.file_uri)));

  const { data, error } = await supabase.functions.invoke('suggest-species', {
    body: { bird_id: birdId, images },
  });
  if (error) {
    let message = 'Suggestions are not available right now. Pick the species yourself.';
    if (error instanceof FunctionsHttpError) {
      try {
        const body = (await error.context.json()) as { error?: unknown };
        if (typeof body?.error === 'string') message = body.error.slice(0, 200);
      } catch {
        // keep the generic message
      }
    }
    throw new SuggestError(message.charAt(0).toUpperCase() + message.slice(1) + (message.endsWith('.') ? '' : '.'));
  }
  const parsed = parseSuggestResult(data);
  if (!parsed) throw new SuggestError('Suggestions are not available right now. Pick the species yourself.');
  return parsed;
}
