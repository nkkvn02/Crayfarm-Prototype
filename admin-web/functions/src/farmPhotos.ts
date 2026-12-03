import type {Database} from 'firebase-admin/database';
import {key} from './core';

// Match the Android app's JPEG size limit.
const maxPhotoBytes = 350_000;

function isFarmPhoto(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > Math.ceil(maxPhotoBytes / 3) * 4) return false;
  const bytes = Buffer.from(value, 'base64');
  return bytes.length >= 5 && bytes.length <= maxPhotoBytes &&
    bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff &&
    bytes[bytes.length - 2] === 0xff && bytes[bytes.length - 1] === 0xd9 &&
    bytes.toString('base64') === value;
}

export async function readFarmPhotos(db: Database, farmIds: unknown) {
  if (!Array.isArray(farmIds) || farmIds.length > 25) throw new Error('invalid-argument');
  const ids = [...new Set(farmIds.map(key))];
  const photos = await Promise.all(ids.map(async farmId => {
    const value: unknown = (await db.ref(`farms/${farmId}/photoBase64`).get()).val();
    return isFarmPhoto(value) ? {farmId, photoBase64: value} : null;
  }));
  return {photos: photos.filter(photo => photo !== null)};
}
