/** Replaced by the Claude app screen #/early-salary (old links and notifications keep working). */
import React from 'react';
import { Redirect } from 'expo-router';

export default function Moved() {
  return <Redirect href={'/?r=early-salary' as any} />;
}
