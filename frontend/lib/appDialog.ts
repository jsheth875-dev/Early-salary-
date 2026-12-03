import { Platform } from 'react-native';

/**
 * In-app popups (our own design) instead of the browser's grey "early-salary.vercel.app says"
 * box with "Suppress dialogues". Shown by <AppDialogHost /> (mounted once in app/_layout.tsx).
 *   appAlert('Title', 'Message')
 *   if (await appConfirm('Title', 'Message', 'Delete')) { ... }
 */
export type AppDialogButton = { text: string; style?: 'default' | 'cancel' | 'destructive'; onPress?: () => void };
export type AppDialog = { id: number; title: string; message?: string; buttons: AppDialogButton[] };

let nextId = 1;
let queue: AppDialog[] = [];
const listeners = new Set<(d: AppDialog | null) => void>();

const emit = () => listeners.forEach((fn) => fn(queue[0] || null));

export function subscribeAppDialog(fn: (d: AppDialog | null) => void): () => void {
  listeners.add(fn);
  fn(queue[0] || null);
  return () => {
    listeners.delete(fn);
  };
}

export function hasAppDialogHost(): boolean {
  return listeners.size > 0;
}

export function showAppDialog(title: string, message?: string, buttons?: AppDialogButton[]): void {
  queue = [...queue, { id: nextId++, title, message, buttons: buttons?.length ? buttons : [{ text: 'OK' }] }];
  emit();
}

export function closeAppDialog(id: number): void {
  queue = queue.filter((d) => d.id !== id);
  emit();
}

export function appAlert(title: string, message?: string): void {
  showAppDialog(title, message);
}

export function appConfirm(title: string, message: string, okText = 'OK', cancelText = 'Cancel', destructive = false): Promise<boolean> {
  return new Promise((resolve) => {
    showAppDialog(title, message, [
      { text: cancelText, style: 'cancel', onPress: () => resolve(false) },
      { text: okText, style: destructive ? 'destructive' : 'default', onPress: () => resolve(true) },
    ]);
  });
}

/** Website only: every old window.alert('Title\nMessage') in the app now opens our own popup. */
export function installWebAlert(): void {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  const w = window as any;
  if (w.__appAlertInstalled) return;
  w.__appAlertInstalled = true;
  const original = window.alert.bind(window);
  window.alert = (text?: any) => {
    if (!hasAppDialogHost()) {
      original(text);
      return;
    }
    const lines = String(text ?? '').split('\n');
    const title = lines.length > 1 ? lines[0] : '';
    const message = (lines.length > 1 ? lines.slice(1) : lines).join('\n').trim();
    showAppDialog(title || 'Advance Money', message);
  };
}