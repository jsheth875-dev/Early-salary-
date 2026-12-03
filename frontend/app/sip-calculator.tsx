/** Replaced by the Claude app screen #/calc/sip (old links and notifications keep working). */
import React from 'react';
import { Redirect } from 'expo-router';

export default function Moved() {
  return <Redirect href={'/?r=calc/sip' as any} />;
}
