import React, { useState, useEffect, useRef } from 'react';
import {
  View, Text, StyleSheet, TextInput, TouchableOpacity, ScrollView, Platform, Alert, ActivityIndicator,
  Switch,
} from 'react-native';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { Calendar } from 'react-native-calendars';
import * as DocumentPicker from 'expo-document-picker';
import { BACKEND_URL } from "../constants";

const showAlert = (t: string, m: string) =>
  Platform.OS === 'web' ? window.alert(`${t}\n${m}`) : Alert.alert(t, m);

const MODES = [
  { id: 'own_vehicle', label: 'Own Vehicle',      icon: 'car',             color: '#4f46e5', bg: '#ede9fe' },
  { id: 'cab',         label: 'Cab / Taxi',       icon: 'taxi',            color: '#2563eb', bg: '#dbeafe' },
  { id: 'auto',        label: 'Auto',             icon: 'rickshaw',        color: '#2563eb', bg: '#dbeafe' },
  { id: 'public',      label: 'Public Transport', icon: 'bus',             color: '#2563eb', bg: '#dbeafe' },
  { id: 'other',       label: 'Other',            icon: 'dots-horizontal', color: '#6b7280', bg: '#f3f4f6' },
];

interface Place { display_name: string; lat: string; lon: string; }

/* Haversine distance in km */
const haversine = (lat1: number, lon1: number, lat2: number, lon2: number) => {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

/* Nominatim search (OpenStreetMap, free, no key) */
const searchNominatim = async (query: string): Promise<Place[]> => {
  if (query.length < 3) return [];
  try {
    const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json&limit=5&countrycodes=in&addressdetails=0`;
    const res = await fetch(url, { headers: { 'Accept-Language': 'en' } });
    return await res.json();
  } catch { return []; }
};

/* Reverse geocode coordinates → address */
const reverseGeocode = async (lat: number, lon: number): Promise<string> => {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=json`,
      { headers: { 'Accept-Language': 'en' } }
    );
    const data = await res.json();
    return data.display_name || `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
  } catch { return `${lat.toFixed(5)}, ${lon.toFixed(5)}`; }
};

/* LocationInput component */
function LocationInput({
  label, dot, value, onChange, onSelectPlace, showCurrentBtn = false,
}: {
  label: string; dot: string; value: string;
  onChange: (v: string) => void;
  onSelectPlace: (p: Place) => void;
  showCurrentBtn?: boolean;
}) {
  const [suggestions, setSuggestions] = useState<Place[]>([]);
  const [locating, setLocating] = useState(false);
  const debounce = useRef<any>(null);

  const onChangeText = (v: string) => {
    onChange(v);
    if (debounce.current) clearTimeout(debounce.current);
    debounce.current = setTimeout(async () => {
      const results = await searchNominatim(v);
      setSuggestions(results);
    }, 400);
  };

  const handleSelect = (place: Place) => {
    onChange(place.display_name);
    setSuggestions([]);
    onSelectPlace(place);
  };

  const handleCurrentLocation = () => {
    if (Platform.OS !== 'web' || !navigator.geolocation) {
      showAlert('Error', 'Location not available on this device.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const addr = await reverseGeocode(pos.coords.latitude, pos.coords.longitude);
        onChange(addr);
        onSelectPlace({ display_name: addr, lat: String(pos.coords.latitude), lon: String(pos.coords.longitude) });
        setSuggestions([]);
        setLocating(false);
      },
      () => { showAlert('Error', 'Could not get location. Please allow location access.'); setLocating(false); }
    );
  };

  return (
    <View style={li.wrap}>
      <View style={li.row}>
        <View style={[li.dot, { backgroundColor: dot }]} />
        <View style={li.fieldWrap}>
          <Text style={li.fieldLabel}>{label}</Text>
          <View style={li.inputRow}>
            <TextInput
              style={li.input}
              placeholder={`Search ${label.toLowerCase()}...`}
              value={value}
              onChangeText={onChangeText}
              placeholderTextColor="#94a3b8"
              autoCorrect={false}
            />
            {showCurrentBtn && (
              locating
                ? <ActivityIndicator size="small" color="#2563eb" style={{ marginLeft: 8 }} />
                : (
                  <TouchableOpacity onPress={handleCurrentLocation} style={li.locBtn}>
                    <Ionicons name="locate" size={18} color="#2563eb" />
                  </TouchableOpacity>
                )
            )}
          </View>
        </View>
      </View>

      {suggestions.length > 0 && (
        <View style={li.dropdown}>
          {suggestions.map((s, i) => (
            <TouchableOpacity key={i} style={[li.suggestion, i < suggestions.length - 1 && li.suggestionBorder]}
              onPress={() => handleSelect(s)}>
              <Ionicons name="location-outline" size={14} color="#64748b" style={{ marginRight: 8, marginTop: 1 }} />
              <Text style={li.suggestionText} numberOfLines={2}>{s.display_name}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
    </View>
  );
}

const li = StyleSheet.create({
  wrap: { position: 'relative' },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 14 },
  dot: { width: 12, height: 12, borderRadius: 6, marginTop: 22 },
  fieldWrap: { flex: 1 },
  fieldLabel: { fontSize: 10, fontWeight: '400', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 4 },
  inputRow: { flexDirection: 'row', alignItems: 'center' },
  input: { flex: 1, fontSize: 15, fontWeight: '400', color: '#0f172a', paddingVertical: 4 },
  locBtn: { padding: 4, marginLeft: 8 },
  dropdown: {
    backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: '#e5e7eb',
    marginTop: 6, overflow: 'hidden',
    shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.08, shadowRadius: 12, elevation: 6,
    zIndex: 999,
  },
  suggestion: { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: 14, paddingVertical: 12 },
  suggestionBorder: { borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  suggestionText: { flex: 1, fontSize: 13, color: '#374151', lineHeight: 18 },
});

/* ─── Main Screen ─── */
export default function ConveyanceRequest() {
  const [employeeId, setEmployeeId] = useState('');
  const [fromLocation, setFromLocation] = useState('');
  const [toLocation, setToLocation] = useState('');
  const [fromCoords, setFromCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [toCoords, setToCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [travelDate, setTravelDate] = useState(new Date().toISOString().slice(0, 10));
  const [showTravelDatePicker, setShowTravelDatePicker] = useState(false);
  const [mode, setMode] = useState('');
  const [distanceKm, setDistanceKm] = useState('');
  const [amount, setAmount] = useState('');
  const [purpose, setPurpose] = useState('');
  const [returnTrip, setReturnTrip] = useState(false);
  const [receipt, setReceipt] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [gpsVerification, setGpsVerification] = useState<{
    status: 'verified' | 'mismatch' | 'far' | 'unavailable';
    actualLat?: number; actualLon?: number; distanceFromOrigin?: number;
  } | null>(null);
  const [capturingGps, setCapturingGps] = useState(false);
  const waypointsRef = useRef<{ lat: number; lon: number; captured_at: string }[]>([]);

  useEffect(() => {
    AsyncStorage.getItem('user').then(d => {
      if (d) { const u = JSON.parse(d); setEmployeeId(u.employee_id || ''); }
    });
  }, []);

  /* Background GPS waypoint capture every 60 seconds while form is open */
  useEffect(() => {
    if (Platform.OS !== 'web' || !navigator.geolocation) return;
    const capture = () => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          waypointsRef.current.push({
            lat: pos.coords.latitude,
            lon: pos.coords.longitude,
            captured_at: new Date().toISOString(),
          });
        },
        () => {},
        { timeout: 6000, enableHighAccuracy: true }
      );
    };
    capture();
    const timer = setInterval(capture, 60000);
    return () => clearInterval(timer);
  }, []);

  /* Auto-calculate distance when both coords are set */
  useEffect(() => {
    if (fromCoords && toCoords) {
      const km = haversine(fromCoords.lat, fromCoords.lon, toCoords.lat, toCoords.lon);
      const total = returnTrip ? km * 2 : km;
      setDistanceKm(total.toFixed(1));
    }
  }, [fromCoords, toCoords, returnTrip]);

  /* Capture live GPS and compare to claimed origin */
  const captureAndVerifyGps = (): Promise<typeof gpsVerification> => {
    return new Promise((resolve) => {
      if (Platform.OS !== 'web' || !navigator.geolocation) {
        resolve({ status: 'unavailable' }); return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const { latitude: aLat, longitude: aLon } = pos.coords;
          if (!fromCoords) { resolve({ status: 'unavailable', actualLat: aLat, actualLon: aLon }); return; }
          const dist = haversine(aLat, aLon, fromCoords.lat, fromCoords.lon);
          const status = dist <= 0.5 ? 'verified' : dist <= 2 ? 'mismatch' : 'far';
          resolve({ status, actualLat: aLat, actualLon: aLon, distanceFromOrigin: Math.round(dist * 1000) });
        },
        () => resolve({ status: 'unavailable' }),
        { timeout: 8000, enableHighAccuracy: true }
      );
    });
  };

  const pickReceipt = async () => {
    const result = await DocumentPicker.getDocumentAsync({
      type: ['image/*', 'application/pdf'],
      copyToCacheDirectory: true,
    });
    if (!result.canceled) {
      const file = result.assets[0];
      setReceipt({ name: file.name, size: file.size || 0, mimeType: file.mimeType || '', uri: file.uri });
    }
  };

  const handleSubmit = async () => {
    if (!fromLocation.trim()) { showAlert('Error', 'Enter origin location'); return; }
    if (!toLocation.trim())   { showAlert('Error', 'Enter destination'); return; }
    if (!travelDate)          { showAlert('Error', 'Enter travel date'); return; }
    if (!mode)                { showAlert('Error', 'Select mode of transport'); return; }
    if (!amount || parseFloat(amount) <= 0) { showAlert('Error', 'Enter valid amount'); return; }
    if (!purpose.trim())      { showAlert('Error', 'Enter purpose of travel'); return; }

    setLoading(true);
    setCapturingGps(true);
    const gps = await captureAndVerifyGps();
    setGpsVerification(gps);
    setCapturingGps(false);

    try {
      const res = await axios.post(`${BACKEND_URL}/api/conveyance/submit`, {
        employee_id: employeeId,
        from_location: fromLocation.trim(),
        to_location: toLocation.trim(),
        travel_date: travelDate,
        mode_of_transport: mode,
        distance_km: parseFloat(distanceKm) || 0,
        amount_claimed: parseFloat(amount),
        purpose: purpose.trim(),
        return_trip: returnTrip,
        gps_verification: gps?.status || 'unavailable',
        actual_lat: gps?.actualLat,
        actual_lon: gps?.actualLon,
        gps_distance_from_origin_m: gps?.distanceFromOrigin,
        receipt: receipt || {},
        waypoints: waypointsRef.current,
      });
      if (res.data.success) setSubmitted(true);
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Submission failed. Please try again.');
    } finally { setLoading(false); }
  };

  /* ── SUCCESS ── */
  if (submitted) {
    return (
      <MobileSafeScreen style={s.container}>
        <View style={s.successWrap}>
          <View style={s.successIcon}>
            <Ionicons name="checkmark-circle" size={56} color="#2563eb" />
          </View>
          <Text style={s.successTitle}>Request Submitted!</Text>
          <Text style={s.successSub}>Your conveyance claim is now with your manager (L1) for approval.</Text>
          <View style={s.flowCard}>
            {[
              { label: 'L1 – Direct Manager', icon: 'person-circle', color: '#2563eb', bg: '#dbeafe' },
              { label: 'L2 – Senior Manager', icon: 'people-circle', color: '#94a3b8', bg: '#f1f5f9' },
              { label: 'HR – Final Approval',  icon: 'shield-checkmark', color: '#94a3b8', bg: '#f1f5f9' },
            ].map((step, i) => (
              <View key={step.label} style={s.flowStep}>
                <View style={[s.flowDot, { backgroundColor: step.bg }]}>
                  <Ionicons name={step.icon as any} size={18} color={step.color} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.flowLabel}>{step.label}</Text>
                  <Text style={[s.flowStatus, { color: step.color }]}>
                    {i === 0 ? '● Awaiting Review' : '○ Waiting'}
                  </Text>
                </View>
                {i < 2 && <View style={s.flowLine} />}
              </View>
            ))}
          </View>
          {/* GPS verification result */}
          {gpsVerification && (
            <View style={[s.gpsResultCard, {
              backgroundColor:
                gpsVerification.status === 'verified' ? '#eff6ff' :
                gpsVerification.status === 'mismatch' ? '#fefce8' : '#fef2f2',
              borderColor:
                gpsVerification.status === 'verified' ? '#bbf7d0' :
                gpsVerification.status === 'mismatch' ? '#bfdbfe' : '#fecaca',
            }]}>
              <Ionicons
                name={gpsVerification.status === 'verified' ? 'shield-checkmark' : gpsVerification.status === 'unavailable' ? 'shield-outline' : 'warning'}
                size={22}
                color={gpsVerification.status === 'verified' ? '#2563eb' : gpsVerification.status === 'mismatch' ? '#2563eb' : '#dc2626'}
              />
              <View style={{ flex: 1 }}>
                <Text style={[s.gpsResultTitle, {
                  color: gpsVerification.status === 'verified' ? '#15803d' : gpsVerification.status === 'mismatch' ? '#1e3a8a' : '#991b1b',
                }]}>
                  {gpsVerification.status === 'verified' ? 'GPS Verified – At Origin' :
                   gpsVerification.status === 'mismatch' ? 'Location Mismatch – Flagged for Review' :
                   gpsVerification.status === 'far' ? 'Not at Origin – Flagged for Review' :
                   'GPS Unavailable – Manual Review'}
                </Text>
                <Text style={s.gpsResultSub}>
                  {gpsVerification.status === 'verified'
                    ? `You were within ${gpsVerification.distanceFromOrigin}m of the claimed origin.`
                    : gpsVerification.distanceFromOrigin
                    ? `You were ${gpsVerification.distanceFromOrigin}m from the claimed origin.`
                    : 'Location access was not available at submission time.'}
                </Text>
              </View>
            </View>
          )}

          <TouchableOpacity onPress={() => router.push('/conveyance-history' as any)} style={s.primaryBtn}>
            <Text style={s.primaryBtnText}>Track My Request</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.ghostBtn} onPress={() => router.replace('/dashboard')}>
            <Text style={s.ghostBtnText}>Back to Dashboard</Text>
          </TouchableOpacity>
        </View>
      </MobileSafeScreen>
    );
  }

  /* ── FORM ── */
  return (
    <MobileSafeScreen style={s.container}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color="#fff" />
        </TouchableOpacity>
        <View>
          <Text style={s.headerTitle}>Conveyance Request</Text>
          <Text style={s.headerSub}>Travel reimbursement claim</Text>
        </View>
        <View style={{ width: 38 }} />
      </View>

      {/* Approval flow strip */}
      <View style={s.flowStrip}>
        {['L1 Review', 'L2 Review', 'HR Approval', 'Approved'].map((step, i) => (
          <React.Fragment key={step}>
            <View style={s.stripItem}>
              <View style={[s.stripDot, i === 0 && s.stripDotActive]}>
                <Text style={[s.stripDotText, i === 0 && { color: '#fff' }]}>{i + 1}</Text>
              </View>
              <Text style={[s.stripLabel, i === 0 && s.stripLabelActive]}>{step}</Text>
            </View>
            {i < 3 && <View style={s.stripConnector} />}
          </React.Fragment>
        ))}
      </View>

      <ScrollView showsVerticalScrollIndicator={false} style={s.scroll} keyboardShouldPersistTaps="handled">

        {/* Journey */}
        <Text style={s.sectionLabel}>Journey Details</Text>
        <View style={s.journeyCard}>
          <LocationInput
            label="From"
            dot="#2563eb"
            value={fromLocation}
            onChange={setFromLocation}
            onSelectPlace={p => setFromCoords({ lat: parseFloat(p.lat), lon: parseFloat(p.lon) })}
            showCurrentBtn
          />
          <View style={s.journeyConnectorLine} />
          <LocationInput
            label="To"
            dot="#64748b"
            value={toLocation}
            onChange={setToLocation}
            onSelectPlace={p => setToCoords({ lat: parseFloat(p.lat), lon: parseFloat(p.lon) })}
          />
        </View>

        {/* Auto-distance info */}
        {fromCoords && toCoords && (
          <View style={s.distanceInfo}>
            <Ionicons name="navigate-circle-outline" size={16} color="#2563eb" />
            <Text style={s.distanceInfoText}>
              Distance auto-calculated: <Text style={{ fontWeight: '400', color: '#0f172a' }}>{distanceKm} km</Text>
              {returnTrip ? ' (return trip × 2)' : ''}
            </Text>
          </View>
        )}

        {/* Date + Distance */}
        <View style={s.rowInputs}>
          <View style={s.halfInput}>
            <Text style={s.sectionLabel}>Travel Date</Text>
            <TouchableOpacity style={s.inputBox} onPress={() => setShowTravelDatePicker(!showTravelDatePicker)} activeOpacity={0.8}>
              <Ionicons name="calendar-outline" size={16} color="#64748b" style={{ marginRight: 8 }} />
              <Text style={[s.inlineInput, !travelDate && { color: '#94a3b8' }]}>{travelDate || 'Select date'}</Text>
              <Ionicons name={showTravelDatePicker ? 'chevron-up' : 'chevron-down'} size={16} color="#94a3b8" />
            </TouchableOpacity>
          </View>
          <View style={s.halfInput}>
            <Text style={s.sectionLabel}>Distance (km)</Text>
            <View style={s.inputBox}>
              <MaterialCommunityIcons name="map-marker-distance" size={16} color="#64748b" style={{ marginRight: 8 }} />
              <TextInput
                style={s.inlineInput}
                placeholder="Auto / manual"
                value={distanceKm}
                onChangeText={setDistanceKm}
                keyboardType="numeric"
                placeholderTextColor="#94a3b8"
              />
            </View>
          </View>
        </View>

        {showTravelDatePicker && (
          <View style={s.calendarBox}>
            <Calendar
              current={travelDate || new Date().toISOString().slice(0, 10)}
              markedDates={travelDate ? { [travelDate]: { selected: true, selectedColor: '#2563eb', selectedTextColor: '#fff' } } : {}}
              onDayPress={(day) => {
                setTravelDate(day.dateString);
                setShowTravelDatePicker(false);
              }}
              theme={{ todayTextColor: '#2563eb', arrowColor: '#2563eb', selectedDayBackgroundColor: '#2563eb' }}
            />
          </View>
        )}

        {/* Mode */}
        <Text style={s.sectionLabel}>Mode of Transport</Text>
        <View style={s.modeGrid}>
          {MODES.map(m => {
            const active = mode === m.id;
            return (
              <TouchableOpacity key={m.id} onPress={() => setMode(m.id)} activeOpacity={0.8}
                style={[s.modeBtn, active && s.modeBtnActive]}>
                <View style={[s.modeBtnInner, active && { backgroundColor: '#2563eb' }]}>
                  <View style={[s.modeIconBg, { backgroundColor: active ? 'rgba(255,255,255,0.15)' : m.bg }]}>
                    <MaterialCommunityIcons name={m.icon as any} size={22} color={active ? '#fff' : m.color} />
                  </View>
                  <Text style={[s.modeLabel, active && { color: '#fff' }]}>{m.label}</Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Amount */}
        <Text style={s.sectionLabel}>Amount Claimed</Text>
        <View style={s.amtRow}>
          <Text style={s.amtSymbol}>{'₹'}</Text>
          <TextInput
            style={s.amtInput}
            placeholder="Enter fare amount"
            value={amount}
            onChangeText={setAmount}
            keyboardType="numeric"
            placeholderTextColor="#94a3b8"
          />
        </View>

        {/* Purpose */}
        <Text style={s.sectionLabel}>Purpose of Travel</Text>
        <View style={s.descBox}>
          <TextInput
            style={s.descInput}
            placeholder="e.g. Client meeting at Andheri office, Field visit to vendor site..."
            value={purpose}
            onChangeText={setPurpose}
            multiline
            numberOfLines={3}
            placeholderTextColor="#94a3b8"
          />
        </View>

        {/* Return Trip Toggle */}
        <View style={s.toggleRow}>
          <View style={{ flex: 1 }}>
            <Text style={s.toggleLabel}>Return Trip</Text>
            <Text style={s.toggleSub}>Claiming for both onward and return journey</Text>
          </View>
          <Switch
            value={returnTrip}
            onValueChange={setReturnTrip}
            trackColor={{ false: '#e5e7eb', true: '#2563eb' }}
            thumbColor="#fff"
          />
        </View>

        {returnTrip && (
          <View style={s.returnNote}>
            <Ionicons name="information-circle-outline" size={15} color="#64748b" />
            <Text style={s.returnNoteText}>
              Return trip selected. Distance has been doubled automatically.
            </Text>
          </View>
        )}

        {/* GPS Verification Banner */}
        <View style={s.gpsBanner}>
          <Ionicons name="shield-checkmark-outline" size={16} color="#64748b" />
          <Text style={s.gpsBannerText}>
            Your live GPS location will be captured at submission to verify you were at the origin.
          </Text>
        </View>

        {/* Bill / Ticket Upload */}
        <TouchableOpacity style={s.uploadBox} onPress={pickReceipt} activeOpacity={0.85}>
          <Ionicons name={receipt ? 'document-attach' : 'cloud-upload-outline'} size={22} color={receipt ? '#059669' : '#2563eb'} />
          <View style={s.uploadCopy}>
            <Text style={s.uploadTitle}>{receipt ? receipt.name : 'Upload bill or ticket'}</Text>
            <Text style={s.uploadSub}>Attach cab bill, fuel slip, ticket or PDF proof</Text>
          </View>
        </TouchableOpacity>

        {/* Submit */}
        <TouchableOpacity onPress={handleSubmit} disabled={loading} activeOpacity={0.85}
          style={[s.submitBtn, loading && { opacity: 0.5 }]}>
          {capturingGps ? (
            <><ActivityIndicator color="#fff" /><Text style={s.submitText}>Verifying Location...</Text></>
          ) : loading ? <ActivityIndicator color="#fff" /> : (
            <>
              <MaterialCommunityIcons name="send" size={18} color="#fff" />
              <Text style={s.submitText}>Submit Conveyance Claim</Text>
            </>
          ) }
        </TouchableOpacity>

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
  backBtn: { width: 38, height: 38, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.18)', justifyContent: 'center', alignItems: 'center' },
  headerTitle: { fontSize: 17, fontWeight: '400', color: '#fff', textAlign: 'center' },
  headerSub: { fontSize: 11, color: 'rgba(255,255,255,0.65)', textAlign: 'center', marginTop: 2 },

  flowStrip: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff',
    paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#e5e7eb',
  },
  stripItem: { alignItems: 'center', gap: 4 },
  stripDot: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#e5e7eb', justifyContent: 'center', alignItems: 'center' },
  stripDotActive: { backgroundColor: '#2563eb' },
  stripDotText: { fontSize: 11, fontWeight: '400', color: '#94a3b8' },
  stripLabel: { fontSize: 9, color: '#94a3b8', fontWeight: '400', textAlign: 'center' },
  stripLabelActive: { color: '#2563eb' },
  stripConnector: { flex: 1, height: 1.5, backgroundColor: '#e5e7eb', marginHorizontal: 4, marginBottom: 14 },

  scroll: { flex: 1, paddingHorizontal: 16 },
  sectionLabel: { fontSize: 11, fontWeight: '400', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 0.8, marginTop: 20, marginBottom: 10 },

  journeyCard: { backgroundColor: '#fff', borderRadius: 14, padding: 16, borderWidth: 1, borderColor: '#e5e7eb', zIndex: 10 },
  journeyConnectorLine: { width: 1.5, height: 16, backgroundColor: '#e5e7eb', marginLeft: 5, marginVertical: 6 },

  distanceInfo: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: '#eff6ff', borderRadius: 10, padding: 12, marginTop: 10,
    borderWidth: 1, borderColor: '#dbeafe',
  },
  distanceInfoText: { fontSize: 13, color: '#64748b', flex: 1 },

  rowInputs: { flexDirection: 'row', gap: 12 },
  halfInput: { flex: 1 },
  inputBox: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: '#e5e7eb',
    paddingHorizontal: 12, paddingVertical: 10,
  },
  inlineInput: { flex: 1, fontSize: 14, color: '#0f172a', fontWeight: '400' },
  calendarBox: {
    backgroundColor: '#fff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    overflow: 'hidden',
    marginTop: 10,
  },

  modeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  modeBtn: { width: '30%', borderRadius: 12, overflow: 'hidden', borderWidth: 1.5, borderColor: '#e5e7eb' },
  modeBtnActive: { borderColor: '#2563eb' },
  modeBtnInner: { padding: 12, alignItems: 'center', gap: 6, backgroundColor: '#fff' },
  modeIconBg: { width: 42, height: 42, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  modeLabel: { fontSize: 11, fontWeight: '400', color: '#374151', textAlign: 'center' },

  amtRow: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: '#fff', borderRadius: 12, borderWidth: 1.5, borderColor: '#e5e7eb', paddingHorizontal: 16,
  },
  amtSymbol: { fontSize: 26, fontWeight: '400', color: '#2563eb', marginRight: 8 },
  amtInput: { flex: 1, fontSize: 24, fontWeight: '400', color: '#0f172a', paddingVertical: 14 },

  descBox: {
    backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: '#e5e7eb',
    paddingHorizontal: 14, paddingTop: 12, paddingBottom: 8, minHeight: 90,
  },
  descInput: { fontSize: 14, color: '#0f172a', textAlignVertical: 'top', lineHeight: 22 },

  toggleRow: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: '#fff', borderRadius: 12, padding: 16, marginTop: 20,
    borderWidth: 1, borderColor: '#e5e7eb',
  },
  toggleLabel: { fontSize: 15, fontWeight: '400', color: '#0f172a' },
  toggleSub: { fontSize: 12, color: '#64748b', marginTop: 2 },

  returnNote: {
    flexDirection: 'row', gap: 8, alignItems: 'flex-start',
    backgroundColor: '#f8fafc', borderRadius: 10, padding: 12, marginTop: 10,
    borderWidth: 1, borderColor: '#e5e7eb',
  },
  returnNoteText: { flex: 1, fontSize: 12, color: '#64748b', lineHeight: 18 },

  submitBtn: {
    flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10,
    backgroundColor: '#2563eb', borderRadius: 12, paddingVertical: 16, marginTop: 24,
  },
  submitText: { fontSize: 16, fontWeight: '400', color: '#fff' },

  successWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  successIcon: { width: 100, height: 100, borderRadius: 32, backgroundColor: '#dbeafe', justifyContent: 'center', alignItems: 'center', marginBottom: 24 },
  successTitle: { fontSize: 26, fontWeight: '400', color: '#0f172a', marginBottom: 8 },
  successSub: { fontSize: 14, color: '#64748b', textAlign: 'center', lineHeight: 22, marginBottom: 28, paddingHorizontal: 20 },

  flowCard: { width: '100%', backgroundColor: '#fff', borderRadius: 16, padding: 20, marginBottom: 24, borderWidth: 1, borderColor: '#e5e7eb' },
  flowStep: { flexDirection: 'row', alignItems: 'flex-start', gap: 14, position: 'relative', marginBottom: 4 },
  flowDot: { width: 36, height: 36, borderRadius: 11, justifyContent: 'center', alignItems: 'center' },
  flowLabel: { fontSize: 14, fontWeight: '400', color: '#0f172a', marginTop: 2 },
  flowStatus: { fontSize: 12, fontWeight: '400', marginTop: 4 },
  flowLine: { position: 'absolute', left: 17, top: 36, width: 1.5, height: 24, backgroundColor: '#e5e7eb' },

  gpsBanner: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 10,
    backgroundColor: '#f8fafc', borderRadius: 12, padding: 14, marginTop: 20,
    borderWidth: 1, borderColor: '#e2e8f0',
  },
  gpsBannerText: { flex: 1, fontSize: 12, color: '#64748b', lineHeight: 18 },
  uploadBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#93c5fd',
    padding: 14,
    marginTop: 14,
  },
  uploadCopy: { flex: 1, minWidth: 0 },
  uploadTitle: { fontSize: 14, fontWeight: '400', color: '#0f172a' },
  uploadSub: { fontSize: 12, fontWeight: '400', color: '#64748b', marginTop: 3, lineHeight: 17 },

  primaryBtn: { width: '100%', backgroundColor: '#2563eb', borderRadius: 12, paddingVertical: 15, alignItems: 'center', marginBottom: 12 },
  primaryBtnText: { fontSize: 16, fontWeight: '400', color: '#fff' },
  ghostBtn: { alignItems: 'center', paddingVertical: 14 },
  ghostBtnText: { fontSize: 15, fontWeight: '400', color: '#64748b' },

  gpsResultCard: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 12,
    width: '100%', borderRadius: 14, padding: 16, marginBottom: 20,
    borderWidth: 1,
  },
  gpsResultTitle: { fontSize: 14, fontWeight: '400', marginBottom: 4 },
  gpsResultSub: { fontSize: 12, color: '#64748b', lineHeight: 17 },
});

