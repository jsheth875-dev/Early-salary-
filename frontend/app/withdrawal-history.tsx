/**
 * The wallet UI was removed from the app (Claude design has no wallet screens). The wallet
 * backend, ledger and APIs are unchanged; old links and notifications land on Pay.
 */
import React from 'react';
import { Redirect } from 'expo-router';

export default function WalletRedirect() {
  return <Redirect href={'/pay' as any} />;
}
