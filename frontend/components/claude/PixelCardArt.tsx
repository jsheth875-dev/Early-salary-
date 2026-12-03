/** The PIXEL card visual from the Claude prototype: gradient card, chip, contactless mark, floating tilt. */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path, Rect } from 'react-native-svg';
import { Float, ShineSweep } from './motion';
import { FONT } from '../../lib/fonts';

export default function PixelCardArt({ name, colors, network, width = 300 }: { name: string; colors: [string, string, string]; network?: string; width?: number }) {
  const h = Math.round(width / 1.586);
  return (
    <Float amplitude={4} period={3600}>
      <View style={[s.card, { width, height: h, transform: [{ rotate: '-4deg' }] }]}>
        <LinearGradient colors={colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        <View style={s.glow} />
        <ShineSweep delay={600} every={3800} />
        <View style={s.top}>
          <Text style={s.bank}>HDFC BANK</Text>
          <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={1.8} strokeLinecap="round">
            <Path d="M8 8a6 6 0 0 1 0 8M11.5 6a9 9 0 0 1 0 12M15 4a12 12 0 0 1 0 16" />
          </Svg>
        </View>
        <Svg width={38} height={28} viewBox="0 0 38 28" style={{ marginTop: h * 0.12 }}>
          <Rect x="0.5" y="0.5" width="37" height="27" rx="5" fill="#E9D7A4" stroke="#B38B45" />
          <Path d="M0 10h12M0 18h12M26 10h12M26 18h12M12 0v28M26 0v28" stroke="#B38B45" strokeWidth="1" />
        </Svg>
        <View style={s.bottom}>
          <Text style={s.pixel}>PIXEL</Text>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={s.name}>{name.replace('PIXEL ', '').toUpperCase()}</Text>
            {network ? <Text style={s.net}>{network}</Text> : null}
          </View>
        </View>
      </View>
    </Float>
  );
}

const s = StyleSheet.create({
  card: { borderRadius: 18, padding: 18, overflow: 'hidden', shadowColor: '#12091F', shadowOpacity: 0.35, shadowRadius: 18, shadowOffset: { width: 0, height: 12 }, elevation: 10 },
  glow: { position: 'absolute', right: -40, top: -60, width: 180, height: 180, borderRadius: 180, backgroundColor: 'rgba(255,255,255,0.14)' },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  bank: { fontFamily: FONT.extrabold, color: '#fff', fontSize: 12, fontWeight: 'normal', letterSpacing: 2 },
  bottom: { position: 'absolute', left: 18, right: 18, bottom: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  pixel: { fontFamily: FONT.headBold, color: '#fff', fontSize: 26, fontWeight: 'normal', letterSpacing: 3 },
  name: { fontFamily: FONT.extrabold, color: '#fff', fontSize: 12, fontWeight: 'normal', letterSpacing: 1.5 },
  net: { fontFamily: FONT.bold, color: 'rgba(255,255,255,0.85)', fontSize: 11, fontWeight: 'normal', marginTop: 2 },
});
