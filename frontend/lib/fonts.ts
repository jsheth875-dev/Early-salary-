/**
 * Claude typography: Sora for headings and amounts, Inter for everything else
 * (the prototype loads Sora 500/600/700 and Inter 400/500/600/700 from Google Fonts).
 * Fonts are bundled with the app (expo-google-fonts), so they work offline and on every platform.
 * Text styles across the app carry the matching family (added by the codemod in docs/CHANGES).
 */
import { useFonts } from 'expo-font';
import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { Inter_700Bold } from '@expo-google-fonts/inter/700Bold';
import { Inter_800ExtraBold } from '@expo-google-fonts/inter/800ExtraBold';
import { Sora_500Medium } from '@expo-google-fonts/sora/500Medium';
import { Sora_600SemiBold } from '@expo-google-fonts/sora/600SemiBold';
import { Sora_700Bold } from '@expo-google-fonts/sora/700Bold';

export const FONT = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
  extrabold: 'Inter_800ExtraBold',
  headMedium: 'Sora_500Medium',
  head: 'Sora_600SemiBold',
  headBold: 'Sora_700Bold',
} as const;

/** Loads the fonts once at start-up. Returns true when ready (or on error: the system font is used). */
export function useClaudeFonts(): boolean {
  const [loaded, error] = useFonts({
    Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, Inter_800ExtraBold,
    Sora_500Medium, Sora_600SemiBold, Sora_700Bold,
  });
  return loaded || Boolean(error);
}
