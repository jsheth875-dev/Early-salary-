/**
 * Scan and pay: no live scanner or UPI provider is connected, so it shows an honest
 * Coming soon (the old screen was a camera mock that did nothing).
 */
import React from 'react';
import { ComingSoonScreen } from '../components/claude/ComingSoon';

export default function Scan() {
  return (
    <ComingSoonScreen
      title="Scan and pay"
      glyph="qr"
      tone="royal"
      body="Pay any UPI QR from the app. We'll switch it on as soon as our payments partner is live."
      alternatives={[{ label: 'Go to Pay', route: '/pay' }]}
    />
  );
}
