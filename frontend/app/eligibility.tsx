import { Redirect } from 'expo-router';

/** The eligibility check is now step 4 of the KYC flow (after PAN, Aadhaar and the selfie). */
export default function EligibilityRedirect() {
  return <Redirect href={'/kyc?step=cibil' as any} />;
}