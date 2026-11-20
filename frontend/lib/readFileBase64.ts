import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system';

/**
 * Read a picked file (photo / PDF) as base64, on web, Android and iOS.
 *
 * Newer Expo versions moved the old `readAsStringAsync` call; on some versions it throws
 * on phones. So we try it, and if it fails we read the file with fetch + FileReader,
 * which works everywhere.
 */
const blobToBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || '').split(',')[1] || '');
    reader.onerror = () => reject(new Error('Could not read the file'));
    reader.readAsDataURL(blob);
  });

export async function readFileBase64(uri: string): Promise<string> {
  if (Platform.OS !== 'web') {
    try {
      const fs = FileSystem as any;
      if (typeof fs.readAsStringAsync === 'function') {
        const data = await fs.readAsStringAsync(uri, { encoding: fs.EncodingType?.Base64 || 'base64' });
        if (data) return data;
      }
    } catch {
      // fall through to the universal method
    }
  }
  const response = await fetch(uri);
  const blob = await response.blob();
  return blobToBase64(blob);
}