import React, { useState, useEffect } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, Linking,
} from 'react-native';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { BACKEND_URL } from '../constants';

interface Waypoint {
  id: string;
  conveyance_request_id: string;
  employee_id: string;
  latitude: number;
  longitude: number;
  address: string;
  captured_at: string;
}

export default function LocationHistory() {
  const { request_id, from_location, to_location } = useLocalSearchParams<{
    request_id?: string;
    from_location?: string;
    to_location?: string;
  }>();

  const [loading, setLoading] = useState(true);
  const [waypoints, setWaypoints] = useState<Waypoint[]>([]);
  const [employeeId, setEmployeeId] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const load = async () => {
      try {
        const userData = await AsyncStorage.getItem('user');
        if (userData) {
          const u = JSON.parse(userData);
          setEmployeeId(u.employee_id || '');
        }
        if (request_id) {
          const res = await axios.get(`${BACKEND_URL}/api/location/history/${request_id}`);
          setWaypoints(res.data.waypoints || []);
        } else if (userData) {
          const u = JSON.parse(userData);
          const res = await axios.get(`${BACKEND_URL}/api/location/employee/${u.employee_id}`);
          setWaypoints(res.data.waypoints || []);
        }
      } catch (e) {
        setError('Failed to load location history');
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [request_id]);

  const openMap = (lat: number, lon: number) => {
    const url = `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}&zoom=16`;
    Linking.openURL(url);
  };

  const formatTime = (ts: string) => {
    try {
      return new Date(ts).toLocaleString('en-IN', {
        day: '2-digit', month: 'short', year: 'numeric',
        hour: '2-digit', minute: '2-digit',
      });
    } catch { return ts; }
  };

  if (loading) {
    return (
      <MobileSafeScreen style={s.container}>
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
          <ActivityIndicator size="large" color="#2563eb" />
        </View>
      </MobileSafeScreen>
    );
  }

  return (
    <MobileSafeScreen style={s.container}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color="#fff" />
        </TouchableOpacity>
        <View>
          <Text style={s.headerTitle}>Location History</Text>
          <Text style={s.headerSub}>GPS waypoints recorded during trip</Text>
        </View>
        <View style={{ width: 38 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} style={{ flex: 1, paddingHorizontal: 16 }}>
        {from_location || to_location ? (
          <View style={s.tripCard}>
            <View style={s.tripRow}>
              <View style={[s.dot, { backgroundColor: '#2563eb' }]} />
              <Text style={s.tripText} numberOfLines={2}>{from_location || '—'}</Text>
            </View>
            <View style={s.connector} />
            <View style={s.tripRow}>
              <View style={[s.dot, { backgroundColor: '#64748b' }]} />
              <Text style={s.tripText} numberOfLines={2}>{to_location || '—'}</Text>
            </View>
          </View>
        ) : null}

        <Text style={s.sectionLabel}>
          {waypoints.length} GPS Point{waypoints.length !== 1 ? 's' : ''} Recorded
        </Text>

        {error ? (
          <View style={s.emptyCard}>
            <Ionicons name="alert-circle-outline" size={40} color="#ef4444" />
            <Text style={s.emptyText}>{error}</Text>
          </View>
        ) : waypoints.length === 0 ? (
          <View style={s.emptyCard}>
            <Ionicons name="location-outline" size={48} color="#94a3b8" />
            <Text style={s.emptyText}>No location data</Text>
            <Text style={s.emptySub}>GPS waypoints are captured while the conveyance form is open.</Text>
          </View>
        ) : (
          waypoints.map((wp, i) => (
            <View key={wp.id || i} style={s.waypointCard}>
              <View style={s.waypointLeft}>
                <View style={s.waypointIndex}>
                  <Text style={s.waypointIndexText}>{i + 1}</Text>
                </View>
                {i < waypoints.length - 1 && <View style={s.waypointLine} />}
              </View>
              <View style={s.waypointInfo}>
                <Text style={s.waypointCoords}>
                  {wp.latitude.toFixed(5)}, {wp.longitude.toFixed(5)}
                </Text>
                <Text style={s.waypointTime}>{formatTime(wp.captured_at)}</Text>
                {wp.address ? <Text style={s.waypointAddress} numberOfLines={2}>{wp.address}</Text> : null}
              </View>
              <TouchableOpacity onPress={() => openMap(wp.latitude, wp.longitude)} style={s.mapBtn}>
                <Ionicons name="map-outline" size={18} color="#2563eb" />
              </TouchableOpacity>
            </View>
          ))
        )}

        {waypoints.length > 0 && (
          <TouchableOpacity
            style={s.viewAllBtn}
            onPress={() => {
              const coords = waypoints.map(w => `${w.latitude},${w.longitude}`).join('|');
              const first = waypoints[0];
              const last = waypoints[waypoints.length - 1];
              const url = `https://www.openstreetmap.org/?mlat=${first.latitude}&mlon=${first.longitude}&zoom=13`;
              Linking.openURL(url);
            }}
          >
            <Ionicons name="earth" size={18} color="#fff" />
            <Text style={s.viewAllBtnText}>View Route on Map</Text>
          </TouchableOpacity>
        )}

        <View style={{ height: 40 }} />
      </ScrollView>
    </MobileSafeScreen>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9' },

  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: '#2563eb', paddingHorizontal: 20, paddingVertical: 14,
  },
  backBtn: {
    width: 38, height: 38, borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.18)', justifyContent: 'center', alignItems: 'center',
  },
  headerTitle: { fontSize: 17, fontWeight: '400', color: '#fff', textAlign: 'center' },
  headerSub: { fontSize: 11, color: 'rgba(255,255,255,0.65)', textAlign: 'center', marginTop: 2 },

  tripCard: {
    backgroundColor: '#fff', borderRadius: 14, padding: 16,
    marginTop: 16, borderWidth: 1, borderColor: '#e5e7eb',
  },
  tripRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  connector: { width: 1.5, height: 18, backgroundColor: '#e5e7eb', marginLeft: 4, marginVertical: 4 },
  tripText: { flex: 1, fontSize: 14, fontWeight: '400', color: '#0f172a' },

  sectionLabel: {
    fontSize: 11, fontWeight: '400', color: '#94a3b8',
    textTransform: 'uppercase', letterSpacing: 0.8,
    marginTop: 20, marginBottom: 12,
  },

  emptyCard: {
    backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: '#e5e7eb',
    padding: 40, alignItems: 'center',
  },
  emptyText: { fontSize: 16, fontWeight: '400', color: '#0f172a', marginTop: 16 },
  emptySub: { fontSize: 13, color: '#94a3b8', marginTop: 6, textAlign: 'center', lineHeight: 20 },

  waypointCard: {
    flexDirection: 'row', alignItems: 'flex-start',
    marginBottom: 0,
  },
  waypointLeft: { alignItems: 'center', width: 36, marginTop: 4 },
  waypointIndex: {
    width: 26, height: 26, borderRadius: 13,
    backgroundColor: '#2563eb', justifyContent: 'center', alignItems: 'center',
  },
  waypointIndexText: { fontSize: 11, fontWeight: '400', color: '#fff' },
  waypointLine: { width: 1.5, flex: 1, backgroundColor: '#e5e7eb', minHeight: 32, marginTop: 4 },
  waypointInfo: {
    flex: 1, backgroundColor: '#fff', borderRadius: 12, padding: 14,
    marginBottom: 8, marginLeft: 10, borderWidth: 1, borderColor: '#e5e7eb',
  },
  waypointCoords: { fontSize: 13, fontWeight: '400', color: '#0f172a', fontVariant: ['tabular-nums'] as any },
  waypointTime: { fontSize: 11, color: '#94a3b8', marginTop: 4 },
  waypointAddress: { fontSize: 12, color: '#64748b', marginTop: 6, lineHeight: 17 },
  mapBtn: {
    padding: 10, marginTop: 4,
    backgroundColor: '#eff6ff', borderRadius: 10,
    marginLeft: 6, alignSelf: 'flex-start',
  },

  viewAllBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    backgroundColor: '#2563eb', borderRadius: 12, paddingVertical: 14, marginTop: 16,
  },
  viewAllBtnText: { fontSize: 15, fontWeight: '400', color: '#fff' },
});

