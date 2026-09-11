import { useNotifications } from '../hooks/useNotifications';

export default function NotificationBootstrap() {
  useNotifications({ enabled: true });
  return null;
}
