import { Platform } from 'react-native';

/**
 * Makes a camera photo small before upload (about 720 px wide, ~100 KB).
 * Phone cameras give 3-5 MB photos; two selfies would go over the server's 4.5 MB request limit
 * and fail before the face check even runs. 720 px is plenty for the face check.
 * Returns plain base64 (no "data:" prefix), or null if the photo could not be shrunk.
 */
const TARGET = 720;

async function shrinkOnWeb(uri: string): Promise<string | null> {
  if (typeof document === 'undefined') return null;
  const img: HTMLImageElement = await new Promise((resolve, reject) => {
    const el = new window.Image();
    el.onload = () => resolve(el);
    el.onerror = reject;
    el.src = uri;
  });
  const scale = Math.min(1, TARGET / Math.max(1, Math.min(img.naturalWidth, img.naturalHeight)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.8).split(',')[1] || null;
}

async function shrinkOnPhone(uri: string, width: number, height: number): Promise<string | null> {
  const mod: any = await import('expo-image-manipulator');
  const scale = Math.min(1, TARGET / Math.max(1, Math.min(width || TARGET, height || TARGET)));
  const resize = width && height ? { width: Math.round(width * scale), height: Math.round(height * scale) } : { width: TARGET };
  // Newer Expo API
  if (mod.ImageManipulator?.manipulate) {
    const ctx = mod.ImageManipulator.manipulate(uri);
    ctx.resize(resize);
    const rendered = await ctx.renderAsync();
    const saved = await rendered.saveAsync({ compress: 0.8, format: mod.SaveFormat?.JPEG ?? 'jpeg', base64: true });
    return saved?.base64 || null;
  }
  // Older Expo API
  if (mod.manipulateAsync) {
    const saved = await mod.manipulateAsync(uri, [{ resize }], { compress: 0.8, format: mod.SaveFormat?.JPEG ?? 'jpeg', base64: true });
    return saved?.base64 || null;
  }
  return null;
}

export async function shrinkPhoto(asset: { uri: string; width?: number; height?: number; base64?: string | null }): Promise<string | null> {
  try {
    if (Platform.OS === 'web') {
      const src = asset.uri || (asset.base64 ? `data:image/jpeg;base64,${asset.base64}` : '');
      return src ? await shrinkOnWeb(src) : null;
    }
    return await shrinkOnPhone(asset.uri, Number(asset.width || 0), Number(asset.height || 0));
  } catch {
    return null;
  }
}