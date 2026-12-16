import * as Crypto from 'expo-crypto';

/** Record IDs are made on the phone so a retried upload can never create a duplicate. */
export function newId(): string {
  return Crypto.randomUUID();
}

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
