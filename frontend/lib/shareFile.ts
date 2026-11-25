import { Platform, Share } from 'react-native';
import * as Sharing from 'expo-sharing';

/**
 * Share or save a file (from base64) with any app: WhatsApp, Gmail, Drive, Telegram, Bluetooth,
 * "Save to Files"... (the phone's share sheet). On the website: the browser's share sheet when the
 * phone browser supports it, otherwise the file is downloaded.
 */
const safeName = (name: string) => (name || 'document').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);

function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.split(',').pop() || '';
  const bin = typeof atob === 'function' ? atob(clean) : '';
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function writeTempFile(base64: string, name: string): Promise<string> {
  const fs: any = await import('expo-file-system');
  // Newer Expo file API (File / Paths)
  if (fs.File && fs.Paths) {
    const file = new fs.File(fs.Paths.cache, safeName(name));
    try { if (file.exists) file.delete(); } catch { /* ignore */ }
    file.create();
    file.write(base64ToBytes(base64));
    return file.uri;
  }
  if (fs.writeAsStringAsync && fs.cacheDirectory) {
    const uri = `${fs.cacheDirectory}${safeName(name)}`;
    await fs.writeAsStringAsync(uri, base64, { encoding: 'base64' });
    return uri;
  }
  throw new Error('Saving files is not available on this phone');
}

function downloadOnWeb(base64: string, mime: string, name: string) {
  const blob = new Blob([base64ToBytes(base64)], { type: mime || 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name || 'document';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Opens the share sheet with the file (or downloads it on a desktop browser). */
export async function shareFile(opts: { base64: string; mime: string; name: string; title?: string }): Promise<void> {
  const { base64, mime, name, title } = opts;
  if (Platform.OS === 'web') {
    const nav: any = typeof navigator !== 'undefined' ? navigator : null;
    try {
      const file = new File([base64ToBytes(base64)], name || 'document', { type: mime || 'application/octet-stream' });
      if (nav?.canShare && nav.canShare({ files: [file] })) {
        await nav.share({ files: [file], title: title || name });
        return;
      }
    } catch (error: any) {
      if (error?.name === 'AbortError') return; // the person closed the share sheet
    }
    downloadOnWeb(base64, mime, name);
    return;
  }
  const uri = await writeTempFile(base64, name);
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: mime || 'application/octet-stream', dialogTitle: title || name, UTI: mime === 'application/pdf' ? 'com.adobe.pdf' : undefined });
  } else {
    throw new Error('Sharing is not available on this phone');
  }
}

/** Saves the file: on the website it downloads; on the phone it opens the share sheet ("Save to Files" / Drive). */
export async function saveFile(opts: { base64: string; mime: string; name: string }): Promise<void> {
  if (Platform.OS === 'web') {
    downloadOnWeb(opts.base64, opts.mime, opts.name);
    return;
  }
  await shareFile({ ...opts, title: `Save ${opts.name}` });
}

/** Share plain text (e.g. PAN details) with any app. */
export async function shareText(title: string, message: string): Promise<void> {
  if (Platform.OS === 'web') {
    const nav: any = typeof navigator !== 'undefined' ? navigator : null;
    if (nav?.share) {
      try {
        await nav.share({ title, text: message });
        return;
      } catch (error: any) {
        if (error?.name === 'AbortError') return;
      }
    }
    if (nav?.clipboard?.writeText) {
      await nav.clipboard.writeText(message);
      window.alert(`${title}\nCopied. Paste it in any app to share.`);
    }
    return;
  }
  await Share.share({ title, message });
}