/** Replaced by the Claude app screen #/profile/ticketnew (old links and notifications keep working). */
import React from 'react';
import { Redirect } from 'expo-router';

export default function Moved() {
  return <Redirect href={'/?r=profile/ticketnew' as any} />;
}
