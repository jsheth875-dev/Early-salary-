import React, { useState, useEffect } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, RefreshControl, Modal,
} from 'react-native';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';

import { BACKEND_URL } from "../constants";
import LendingPartner from '../components/LendingPartner';

const STATUS_CONFIG: Record<string, { label: string; color: string; bg: string; icon: string }> = {
  pending_l1: { label: 'Pending L1',  color: '#12554F',  bg: '#DCF3E7',  icon: 'time-outline' },
  pending_l2: { label: 'Pending L2',  color: '#C08A2A',  bg: '#FBEBCC',  icon: 'time-outline' },
  pending_hr: { label: 'Pending HR',  color: '#12554F',  bg: '#DCF3E7',  icon: 'time-outline' },
  approved:   { label: 'Approved',    color: '#12554F',  bg: '#DCF3E7',  icon: 'checkmark-circle' },
  rejected_l1:{ label: 'Rejected L1', color: '#D2463D',  bg: '#FBE3E1',  icon: 'close-circle' },
  rejected_l2:{ label: 'Rejected L2', color: '#D2463D',  bg: '#FBE3E1',  icon: 'close-circle' },
  rejected_hr:{ label: 'Rejected HR', color: '#D2463D',  bg: '#FBE3E1',  icon: 'close-circle' },
};

const MODE_ICONS: Record<string, string> = {
  own_vehicle: 'car', cab: 'taxi', auto: 'rickshaw', public: 'bus', other: 'dots-horizontal',
};

export default function ConveyanceHistory() {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [requests, setRequests] = useState<any[]>([]);
  const [employeeId, setEmployeeId] = useState('');
  const [selected, setSelected] = useState<any>(null);

  useEffect(() => { init(); }, []);

  const init = async () => {
    const d = await AsyncStorage.getItem('user');
    if (d) { const u = JSON.parse(d); setEmployeeId(u.employee_id); fetchData(u.employee_id); }
    else setLoading(false);
  };

  const fetchData = async (eid?: string) => {
    const id = eid || employeeId;
    if (!id) { setLoading(false); return; }
    try {
      const res = await axios.get(`${BACKEND_URL}/api/conveyance/my/${id}`);
      setRequests(res.data.requests || []);
    } catch { } finally { setLoading(false); setRefreshing(false); }
  };

  const onRefresh = () => { setRefreshing(true); fetchData(); };

  const getProgress = (status: string) => {
    const map: Record<string, number> = {
      pending_l1: 0, pending_l2: 1, pending_hr: 2, approved: 3,
      rejected_l1: 0, rejected_l2: 1, rejected_hr: 2,
    };
    return map[status] ?? 0;
  };

  if (loading) {
    return <View style={s.loader}><ActivityIndicator size="large" color="#12554F" /></View>;
  }

  return (
    <MobileSafeScreen style={s.container}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color="#fff" />
        </TouchableOpacity>
        <View>
          <Text style={s.headerTitle}>My Conveyances</Text>
          <Text style={s.headerSub}>{requests.length} total claim{requests.length !== 1 ? 's' : ''}</Text>
        </View>
        <TouchableOpacity onPress={() => router.push('/conveyance-request' as any)} style={s.newBtn}>
          <Ionicons name="add" size={20} color="#fff" />
        </TouchableOpacity>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#12554F" />}
        style={s.scroll}
      >
        {requests.length === 0 ? (
          <View style={s.emptyCard}>
            <View style={s.emptyIconBg}>
              <MaterialCommunityIcons name="car-clock" size={40} color="#5E7370" />
            </View>
            <Text style={s.emptyTitle}>No conveyance claims yet</Text>
            <Text style={s.emptySub}>Submit your first travel reimbursement claim</Text>
            <TouchableOpacity onPress={() => router.push('/conveyance-request' as any)} style={s.emptyBtn}>
              <Text style={s.emptyBtnText}>New Claim</Text>
            </TouchableOpacity>
          </View>
        ) : (
          requests.map(req => {
            const cfg = STATUS_CONFIG[req.status] || STATUS_CONFIG.pending_l1;
            const progress = getProgress(req.status);
            const rejected = req.status?.startsWith('rejected');
            return (
              <TouchableOpacity key={req.id} style={s.card} onPress={() => setSelected(req)} activeOpacity={0.85}>
                <View style={s.routeRow}>
                  <View style={s.routeLocations}>
                    <View style={s.routeDot} />
                    <Text style={s.routeFrom} numberOfLines={1}>{req.from_location}</Text>
                    <View style={s.routeArrow}>
                      <MaterialCommunityIcons name="arrow-right" size={14} color="#94A6A2" />
                    </View>
                    <View style={[s.routeDot, { backgroundColor: '#5E7370' }]} />
                    <Text style={s.routeTo} numberOfLines={1}>{req.to_location}</Text>
                  </View>
                  <View style={[s.statusPill, { backgroundColor: cfg.bg }]}>
                    <Ionicons name={cfg.icon as any} size={11} color={cfg.color} />
                    <Text style={[s.statusText, { color: cfg.color }]}>{cfg.label}</Text>
                  </View>
                </View>

                <View style={s.infoRow}>
                  <View style={s.infoChip}>
                    <MaterialCommunityIcons name={(MODE_ICONS[req.mode_of_transport] || 'car') as any} size={13} color="#5E7370" />
                    <Text style={s.infoChipText}>{req.mode_of_transport?.replace('_', ' ')}</Text>
                  </View>
                  {req.distance_km > 0 && (
                    <View style={s.infoChip}>
                      <MaterialCommunityIcons name="map-marker-distance" size={13} color="#5E7370" />
                      <Text style={s.infoChipText}>{req.distance_km} km</Text>
                    </View>
                  )}
                  <View style={s.infoChip}>
                    <Ionicons name="calendar-outline" size={13} color="#5E7370" />
                    <Text style={s.infoChipText}>{req.travel_date}</Text>
                  </View>
                  {req.return_trip && (
                    <View style={[s.infoChip, { backgroundColor: '#FBEBCC', borderColor: '#F4CC7C' }]}>
                      <Text style={[s.infoChipText, { color: '#C08A2A' }]}>Return</Text>
                    </View>
                  )}
                </View>

                <View style={s.cardFooter}>
                  <Text style={s.amtText}>Rs. {(req.amount_claimed || 0).toLocaleString('en-IN')}</Text>
                  <View style={s.progressRow}>
                    {['L1', 'L2', 'HR', 'Done'].map((label, i) => {
                      const done = !rejected && i < progress;
                      const current = !rejected && i === progress && req.status !== 'approved';
                      const isRejected = rejected && i === progress;
                      const color = isRejected ? '#D2463D' : done ? '#12554F' : current ? '#12554F' : '#E7EEEB';
                      const textColor = (done || current || isRejected) ? '#fff' : '#94A6A2';
                      return (
                        <React.Fragment key={label}>
                          <View style={[s.progDot, { backgroundColor: color }]}>
                            <Text style={[s.progDotText, { color: textColor }]}>{label}</Text>
                          </View>
                          {i < 3 && <View style={[s.progLine, { backgroundColor: done ? '#12554F' : '#E7EEEB' }]} />}
                        </React.Fragment>
                      );
                    })}
                  </View>
                </View>
              </TouchableOpacity>
            );
          })
        )}
        <View style={{ height: 32 }} />
        <LendingPartner />
      </ScrollView>

      <Modal visible={!!selected} animationType="slide" transparent onRequestClose={() => setSelected(null)}>
        <View style={s.modalOverlay}>
          <View style={s.modalSheet}>
            {selected && <DetailSheet req={selected} onClose={() => setSelected(null)} />}
          </View>
        </View>
      </Modal>
    </MobileSafeScreen>
  );
}

function DetailSheet({ req, onClose }: { req: any; onClose: () => void }) {
  const cfg = STATUS_CONFIG[req.status] || STATUS_CONFIG.pending_l1;

  const stages = [
    { key: 'l1', label: 'L1 - Direct Manager', icon: 'person-circle-outline', status: req.l1_status, reviewer: req.l1_reviewer_name, comment: req.l1_comment, at: req.l1_reviewed_at },
    { key: 'l2', label: 'L2 - Senior Manager', icon: 'people-circle-outline', status: req.l2_status, reviewer: req.l2_reviewer_name, comment: req.l2_comment, at: req.l2_reviewed_at },
    { key: 'hr', label: 'HR - Human Resources', icon: 'shield-checkmark-outline', status: req.hr_status, reviewer: req.hr_reviewer_name, comment: req.hr_comment, at: req.hr_reviewed_at },
  ];

  const stageColor = (status: string) =>
    status === 'approved' ? '#12554F' : status === 'rejected' ? '#D2463D' : '#12554F';

  return (
    <ScrollView showsVerticalScrollIndicator={false}>
      <View style={s.dsHeader}>
        <TouchableOpacity onPress={onClose} style={s.dsClose}>
          <Ionicons name="close" size={22} color="#fff" />
        </TouchableOpacity>
        <Text style={s.dsTitle}>{req.from_location} to {req.to_location}</Text>
        <Text style={s.dsSub}>{req.travel_date} - {req.mode_of_transport?.replace('_', ' ')}</Text>
        <View style={[s.dsStatusBadge, { backgroundColor: cfg.bg }]}>
          <Text style={[s.dsStatusText, { color: cfg.color }]}>{cfg.label}</Text>
        </View>
        <Text style={s.dsAmount}>Rs. {(req.amount_claimed || 0).toLocaleString('en-IN')}</Text>
      </View>

      <View style={s.dsBody}>
        <View style={s.dsInfoCard}>
          <DetailRow icon="navigate-outline" label="From" value={req.from_location} />
          <DetailRow icon="flag-outline" label="To" value={req.to_location} />
          <DetailRow icon="calendar-outline" label="Date" value={req.travel_date} />
          <DetailRow icon="car-outline" label="Mode" value={req.mode_of_transport?.replace('_', ' ')} />
          {req.distance_km > 0 && <DetailRow icon="map-outline" label="Distance" value={`${req.distance_km} km`} />}
          <DetailRow icon="repeat-outline" label="Return Trip" value={req.return_trip ? 'Yes' : 'No'} />
          <DetailRow icon="document-text-outline" label="Purpose" value={req.purpose} last />
        </View>

        {/* GPS verification result */}
        {req.gps_verification && (
          <View style={[s.gpsCard, {
            backgroundColor: req.gps_verification === 'verified' ? '#E4F0EE' : req.gps_verification === 'mismatch' ? '#fefce8' : '#FDF1EF',
            borderColor: req.gps_verification === 'verified' ? '#BFE6D2' : req.gps_verification === 'mismatch' ? '#CFE8DD' : '#F0B4AC',
          }]}>
            <Ionicons
              name={req.gps_verification === 'verified' ? 'shield-checkmark' : req.gps_verification === 'unavailable' ? 'shield-outline' : 'warning'}
              size={18}
              color={req.gps_verification === 'verified' ? '#12554F' : req.gps_verification === 'mismatch' ? '#12554F' : '#D2463D'}
            />
            <View style={{ flex: 1 }}>
              <Text style={[s.gpsTitle, {
                color: req.gps_verification === 'verified' ? '#1E7A72' : req.gps_verification === 'mismatch' ? '#0B3B3A' : '#B3483F',
              }]}>
                GPS: {req.gps_verification === 'verified' ? 'Verified at Origin' : req.gps_verification === 'mismatch' ? 'Location Mismatch' : req.gps_verification === 'far' ? 'Not at Origin' : 'Unavailable'}
              </Text>
              {req.gps_distance_from_origin_m != null && (
                <Text style={s.gpsSub}>{req.gps_distance_from_origin_m}m from claimed origin</Text>
              )}
            </View>
          </View>
        )}

        <TouchableOpacity
          style={s.locationHistoryBtn}
          onPress={() => router.push({ pathname: '/location-history' as any, params: { request_id: req.id, from_location: req.from_location, to_location: req.to_location } })}
        >
          <Ionicons name="map" size={16} color="#12554F" />
          <Text style={s.locationHistoryBtnText}>View Location History</Text>
          <Ionicons name="chevron-forward" size={14} color="#12554F" />
        </TouchableOpacity>

        <Text style={s.dsTimelineTitle}>Approval Timeline</Text>
        <View style={s.timeline}>
          {stages.map((stage, i) => {
            const color = stage.status === 'pending' ? '#94A6A2' : stageColor(stage.status);
            const isPending = stage.status === 'pending';
            return (
              <View key={stage.key} style={s.timelineItem}>
                <View style={s.timelineLeft}>
                  <View style={[s.timelineDot, { backgroundColor: isPending ? '#F3F7F5' : color, borderWidth: isPending ? 1.5 : 0, borderColor: '#E7EEEB' }]}>
                    <Ionicons
                      name={isPending ? 'ellipse-outline' : stage.status === 'approved' ? 'checkmark' : 'close'}
                      size={14} color={isPending ? '#94A6A2' : '#fff'}
                    />
                  </View>
                  {i < stages.length - 1 && (
                    <View style={[s.timelineConnector, { backgroundColor: stage.status !== 'pending' ? color : '#E7EEEB' }]} />
                  )}
                </View>
                <View style={s.timelineContent}>
                  <View style={s.timelineHeader}>
                    <Text style={s.timelineLabel}>{stage.label}</Text>
                    <View style={[s.timelineBadge, {
                      backgroundColor: isPending ? '#F3F7F5' : stage.status === 'approved' ? '#DCF3E7' : '#FBE3E1'
                    }]}>
                      <Text style={[s.timelineBadgeText, { color }]}>
                        {isPending ? 'Pending' : stage.status.charAt(0).toUpperCase() + stage.status.slice(1)}
                      </Text>
                    </View>
                  </View>
                  {!isPending && (
                    <>
                      {stage.reviewer && <Text style={s.timelineReviewer}>By: {stage.reviewer}</Text>}
                      {stage.at && (
                        <Text style={s.timelineDate}>
                          {new Date(stage.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                        </Text>
                      )}
                      {stage.comment ? (
                        <View style={s.timelineComment}>
                          <Ionicons name="chatbubble-ellipses-outline" size={13} color={color} />
                          <Text style={s.timelineCommentText}>{stage.comment}</Text>
                        </View>
                      ) : null}
                    </>
                  )}
                </View>
              </View>
            );
          })}
        </View>
      </View>
    </ScrollView>
  );
}

function DetailRow({ icon, label, value, last }: { icon: string; label: string; value: string; last?: boolean }) {
  return (
    <View style={[s.dsRow, !last && s.dsRowBorder]}>
      <View style={s.dsRowIcon}>
        <Ionicons name={icon as any} size={15} color="#5E7370" />
      </View>
      <Text style={s.dsRowLabel}>{label}</Text>
      <Text style={s.dsRowValue} numberOfLines={2}>{value || '-'}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F3F7F5' },
  loader: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#F3F7F5' },

  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#12554F', paddingHorizontal: 20, paddingVertical: 14 },
  backBtn: { width: 38, height: 38, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.18)', justifyContent: 'center', alignItems: 'center' },
  headerTitle: { fontSize: 17, fontWeight: '400', color: '#fff' },
  headerSub: { fontSize: 11, color: 'rgba(255,255,255,0.65)', marginTop: 2 },
  newBtn: { width: 38, height: 38, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.18)', justifyContent: 'center', alignItems: 'center' },

  scroll: { flex: 1, padding: 16 },

  card: {
    backgroundColor: '#fff', borderRadius: 14, padding: 16, marginBottom: 10,
    borderWidth: 1, borderColor: '#E7EEEB',
  },
  routeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  routeLocations: { flexDirection: 'row', alignItems: 'center', flex: 1, gap: 6, marginRight: 10 },
  routeDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#12554F' },
  routeFrom: { fontSize: 13, fontWeight: '400', color: '#0E2321', maxWidth: 80 },
  routeArrow: { paddingHorizontal: 2 },
  routeTo: { fontSize: 13, fontWeight: '400', color: '#0E2321', maxWidth: 80 },
  statusPill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10 },
  statusText: { fontSize: 11, fontWeight: '400' },

  infoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 },
  infoChip: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: '#F3F7F5', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8,
    borderWidth: 1, borderColor: '#E7EEEB',
  },
  infoChipText: { fontSize: 11, color: '#5E7370', fontWeight: '400' },

  cardFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 12, borderTopWidth: 1, borderTopColor: '#F3F7F5' },
  amtText: { fontSize: 18, fontWeight: '400', color: '#0E2321' },
  progressRow: { flexDirection: 'row', alignItems: 'center' },
  progDot: { width: 26, height: 20, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  progDotText: { fontSize: 8, fontWeight: '400', color: '#fff' },
  progLine: { width: 12, height: 2 },

  emptyCard: {
    backgroundColor: '#fff', borderRadius: 16, padding: 40, alignItems: 'center', marginTop: 20,
    borderWidth: 1, borderColor: '#E7EEEB',
  },
  emptyIconBg: { width: 80, height: 80, borderRadius: 24, backgroundColor: '#F3F7F5', justifyContent: 'center', alignItems: 'center', marginBottom: 16 },
  emptyTitle: { fontSize: 17, fontWeight: '400', color: '#0E2321', marginBottom: 8 },
  emptySub: { fontSize: 13, color: '#94A6A2', textAlign: 'center', marginBottom: 24 },
  emptyBtn: { backgroundColor: '#12554F', borderRadius: 10, paddingHorizontal: 28, paddingVertical: 12 },
  emptyBtnText: { fontSize: 15, fontWeight: '400', color: '#fff' },

  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalSheet: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '90%', overflow: 'hidden', borderTopWidth: 1, borderColor: '#E7EEEB' },

  dsHeader: { padding: 24, alignItems: 'center', backgroundColor: '#12554F' },
  dsClose: { position: 'absolute', top: 16, right: 20, width: 36, height: 36, borderRadius: 11, backgroundColor: 'rgba(255,255,255,0.18)', justifyContent: 'center', alignItems: 'center' },
  dsTitle: { fontSize: 16, fontWeight: '400', color: '#fff', textAlign: 'center', marginTop: 8 },
  dsSub: { fontSize: 12, color: 'rgba(255,255,255,0.7)', marginTop: 4 },
  dsStatusBadge: { marginTop: 12, paddingHorizontal: 14, paddingVertical: 6, borderRadius: 20 },
  dsStatusText: { fontSize: 13, fontWeight: '400' },
  dsAmount: { fontSize: 32, fontWeight: '400', color: '#fff', marginTop: 10 },

  dsBody: { padding: 20, backgroundColor: '#F3F7F5' },
  dsInfoCard: { backgroundColor: '#fff', borderRadius: 14, overflow: 'hidden', borderWidth: 1, borderColor: '#E7EEEB', marginBottom: 24 },
  dsRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 12 },
  dsRowBorder: { borderBottomWidth: 1, borderBottomColor: '#F3F7F5' },
  dsRowIcon: { width: 28, height: 28, borderRadius: 8, backgroundColor: '#F3F7F5', justifyContent: 'center', alignItems: 'center' },
  dsRowLabel: { fontSize: 13, color: '#94A6A2', width: 70 },
  dsRowValue: { flex: 1, fontSize: 14, fontWeight: '400', color: '#0E2321' },

  dsTimelineTitle: { fontSize: 11, fontWeight: '400', color: '#94A6A2', textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 16 },
  timeline: { gap: 0 },
  timelineItem: { flexDirection: 'row', gap: 14 },
  timelineLeft: { alignItems: 'center', width: 32 },
  timelineDot: { width: 32, height: 32, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  timelineConnector: { width: 2, flex: 1, minHeight: 20, marginVertical: 4 },
  timelineContent: { flex: 1, paddingBottom: 20 },
  timelineHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  timelineLabel: { fontSize: 14, fontWeight: '400', color: '#0E2321' },
  timelineBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  timelineBadgeText: { fontSize: 11, fontWeight: '400' },
  timelineReviewer: { fontSize: 12, color: '#5E7370', marginBottom: 2 },
  timelineDate: { fontSize: 11, color: '#94A6A2', marginBottom: 6 },
  timelineComment: { flexDirection: 'row', gap: 6, alignItems: 'flex-start', backgroundColor: '#F3F7F5', borderRadius: 8, padding: 10, borderWidth: 1, borderColor: '#E7EEEB' },
  timelineCommentText: { flex: 1, fontSize: 12, color: '#5E7370', fontStyle: 'italic', lineHeight: 18 },

  gpsCard: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 10,
    borderRadius: 12, padding: 12, marginBottom: 16,
    borderWidth: 1,
  },
  gpsTitle: { fontSize: 13, fontWeight: '400', marginBottom: 2 },
  gpsSub: { fontSize: 11, color: '#5E7370' },

  locationHistoryBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: '#E4F0EE', borderRadius: 12, padding: 14,
    marginBottom: 20, borderWidth: 1, borderColor: '#CFE8DD',
  },
  locationHistoryBtnText: { flex: 1, fontSize: 14, fontWeight: '400', color: '#12554F' },
});

