/** One sign-up only: the Advance Money sign-in screen (mobile -> OTP -> your details) creates new accounts.
 * Old links to /signup open it. Admin and employer accounts are created by the admin, not here. */
import React from 'react';
import { Redirect } from 'expo-router';

export default function Moved() {
  return <Redirect href={'/' as any} />;
}
