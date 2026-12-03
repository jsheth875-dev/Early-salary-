/**
 * Location trail for a conveyance trip, Claude design (timeline). Same APIs:
 * GET /api/location/history/{request_id} or /api/location/employee/{eid}.
 */
import React, { useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { BACKEND_URL } from '../constants';
import { Banner, Card, ClaudeScreen, EmptyState, HeroCard, Skeleton } from '../components/claude/ui';
import { Reveal } from '../components/claude/motion';
import { LineIcon } from '../components/claude/icons';
import { FONT } from '../lib/fonts';
import { EM, P, dateTime } from '../lib/emerald';

type Waypoint = { id: string; latitude: number; longitude: number; address: string; captured_at: string };

export default function LocationHistory() {
  const { request_id, from_location, to_location } = useLocalSearchParams<{ request_id?: string; from_location?: string; to_location?: string }>();
  const [loading, setLoading] = useState(true);
  const [points, setPoints] = useState<Waypoint[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem('user');
        const u = raw ? JSON.parse(raw) : null;
        const url = request_id ? `${BACKEND_URL}/api/location/history/${request_id}` : u?.employee_id ? `${BACKEND_URL}/api/location/employee/${u.employee_id}` : '';
        if (url) setPoints((await axios.get(url)).data.waypoints || []);
      } catch { setError('Failed to load location history.'); }
      finally { setLoading(false); }
    })();
  }, [request_id]);

  const openMap = (lat: number, lon: number) => Linking.openURL(`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}&zoom=16`);

  return (
    <ClaudeScreen title="Location trail" subtitle={request_id ? 'Conveyance trip' : 'All trips'}>
      {from_location || to_location ? (
        <HeroCard eyebrow="Trip" title={`${from_location || '—'} → ${to_location || '—'}`} subtitle={`${points.length} location point${points.length === 1 ? '' : 's'}`} icon="git-branch-outline" />
      ) : null}
      {error ? <Banner tone="danger">{error}</Banner> : null}
      {loading ? <Skeleton rows={4} /> : points.length === 0 ? (
        <EmptyState icon="time-outline" title="No location points" body="Points are saved while a conveyance trip is being tracked." />
      ) : (
        <Card>
          {points.map((w, i) => (
            <Reveal key={w.id} index={Math.min(i, 8)}>
              <View style={s.row}>
                <View style={s.rail}>
                  <View style={[s.dot, i === 0 && { backgroundColor: EM[500] }, i === points.length - 1 && { backgroundColor: EM[900] }]} />
                  {i < points.length - 1 ? <View style={s.line} /> : null}
                </View>
                <View style={{ flex: 1, paddingBottom: 16 }}>
                  <Text style={s.addr}>{w.address || `${w.latitude.toFixed(5)}, ${w.longitude.toFixed(5)}`}</Text>
                  <Text style={s.time}>{dateTime(w.captured_at)}</Text>
                  <TouchableOpacity onPress={() => openMap(w.latitude, w.longitude)} style={s.map} accessibilityLabel="Open in map">
                    <LineIcon glyph="location" size={13} color={EM[700]} />
                    <Text style={s.mapText}>Open map</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </Reveal>
          ))}
        </Card>
      )}
    </ClaudeScreen>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12 },
  rail: { width: 14, alignItems: 'center' },
  dot: { width: 12, height: 12, borderRadius: 6, backgroundColor: EM[300], marginTop: 3 },
  line: { flex: 1, width: 2, backgroundColor: EM[100], marginTop: 2 },
  addr: { fontFamily: FONT.semibold, fontSize: 13.5, color: P.ink },
  time: { fontFamily: FONT.regular, fontSize: 11.5, color: P.inkDim, marginTop: 2 },
  map: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6, alignSelf: 'flex-start', paddingHorizontal: 10, height: 26, borderRadius: 99, backgroundColor: EM[100] },
  mapText: { fontFamily: FONT.semibold, fontSize: 11, color: EM[700] },
});
