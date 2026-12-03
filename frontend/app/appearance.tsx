/** Replaced by the Claude app screen #/profile/appearance (old links and notifications keep working). */
import React from 'react';
import { Redirect } from 'expo-router';

export default function Moved() {
  return <Redirect href={'/?r=profile/appearance' as any} />;
}
