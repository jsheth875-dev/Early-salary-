/**
 * Conveyance claims, Claude design. Same API: GET /api/conveyance/my/{eid}.
 * Each claim shows the L1 → L2 → HR approval timeline, the GPS check and the location trail.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { router } from 'expo-router';
import axios from 'axios';
import { BACKEND_URL } from '../constants';
import { useAuth } from '../lib/session';
import { Banner, Card, ClaudeScreen, EmptyState, GhostButton, KeyValue, PrimaryButton, Skeleton, StatusPill } from '../components/claude/ui';
import Timeline, { Step } from '../components/claude/Timeline';
import { Reveal } from '../components/claude/motion';
import { LineIcon, TileIcon } from '../components/claude/icons';
import { FONT } from '../lib/fonts';
import { EM, P, money, shortDate, titleCase } from '../lib/emerald';

const LEVELS = [['l1', 'Direct manager'], ['l2', 'Senior manager'], ['hr', 'HR']] as const;
const statusLabel = (st: string) => (st === 'approved' ? 'Approved' : st?.startsWith('rejected') ? 'Rejected' : st === 'pending_l1' ? 'With manager' : st === 'pending_l2' ? 'With senior manager' : st === 'pending_hr' ? 'With HR' : titleCase(st));
const pillStatus = (st: string) => (st === 'approved' ? 'approved' : st?.startsWith('rejected') ? 'rejected' : 'pending');
const GPS: Record<string, [string, 'good' | 'warn' | 'danger' | 'info']> = {
  verified: ['Verified at the start point', 'good'], mismatch: ['Location mismatch', 'warn'], far: ['Not at the start point', 'danger'], unavailable: ['Location not captured', 'info'], captured: ['Location captured', 'info'],
};

function steps(r: any): Step[] {
  const rejectedAt = r.status?.startsWith('rejected_') ? r.status.replace('rejected_', '') : '';
  const current = r.status?.startsWith('pending_') ? r.status.replace('pending_', '') : '';
  const out: Step[] = [{ key: 'sub', title: 'Submitted', status: 'done', at: r.created_at || r.submitted_at }];
  let stop = false;
  for (const [k, label] of LEVELS) {
    if (stop) { out.push({ key: k, title: label, status: 'skipped' }); continue; }
    const st = r[`${k}_status`];
    const status: Step['status'] = rejectedAt === k || st === 'rejected' ? 'failed' : st === 'approved' || r.status === 'approved' ? 'done' : current === k ? 'current' : 'pending';
    if (status === 'failed') stop = true;
    out.push({ key: k, title: label, status, by: r[`${k}_reviewer_name`], at: r[`${k}_reviewed_at`], note: r[`${k}_comment`] });
  }
  return out;
}

export default function ConveyanceHistory() {
  const { user } = useAuth();
  const eid = (user as any)?.employee_id;
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!eid) { setLoading(false); return; }
    try { setRows((await axios.get(`${BACKEND_URL}/api/conveyance/my/${eid}`)).data.requests || []); setError(''); }
    catch { setError('Could not load your conveyance claims.'); }
    finally { setLoading(false); setRefreshing(false); }
  }, [eid]);
  useEffect(() => { load(); }, [load]);

  return (
    <ClaudeScreen title="Conveyance" subtitle="Local travel claims" refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }}
      right={<TouchableOpacity onPress={() => router.push('/conveyance-request' as any)} style={s.add} accessibilityLabel="New conveyance claim"><LineIcon glyph="plus" size={18} color="#fff" /></TouchableOpacity>}>
      {error ? <Banner tone="danger">{error}</Banner> : null}
      {loading ? <Skeleton rows={4} /> : rows.length === 0 ? (
        <EmptyState icon="card-outline" title="No conveyance claims" body="Claim local rides, fuel and parking for work trips." action={<PrimaryButton title="New claim" onPress={() => router.push('/conveyance-request' as any)} />} />
      ) : rows.map((r, i) => {
        const isOpen = open === String(r.id);
        const gps = GPS[r.gps_verification] || null;
        return (
          <Reveal key={r.id} index={Math.min(i, 8)}>
            <Card>
              <TouchableOpacity onPress={() => setOpen(isOpen ? null : String(r.id))} style={s.row} accessibilityRole="button" accessibilityState={{ expanded: isOpen }}>
                <TileIcon glyph="car" tone="cyan" size={42} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.title} numberOfLines={1}>{r.from_location} → {r.to_location}</Text>
                  <Text style={s.sub}>{shortDate(r.travel_date)} · {titleCase(String(r.mode_of_transport || '').replace('_', ' '))}{r.distance_km > 0 ? ` · ${r.distance_km} km` : ''}{r.return_trip ? ' · return' : ''}</Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <Text style={s.amt}>{money(r.amount_claimed)}</Text>
                  <StatusPill status={pillStatus(r.status)} label={statusLabel(r.status)} />
                </View>
              </TouchableOpacity>
              {isOpen ? (
                <View style={s.more}>
                  <Timeline steps={steps(r)} />
                  <KeyValue label="Purpose" value={r.purpose || '—'} />
                  {gps ? <Banner tone={gps[1]}>{`GPS: ${gps[0]}${r.gps_distance_from_origin_m != null ? ` (${r.gps_distance_from_origin_m} m from the start)` : ''}`}</Banner> : null}
                  <GhostButton title="View location trail" onPress={() => router.push({ pathname: '/location-history' as any, params: { request_id: r.id, from_location: r.from_location, to_location: r.to_location } })} />
                </View>
              ) : null}
            </Card>
          </Reveal>
        );
      })}
    </ClaudeScreen>
  );
}

const s = StyleSheet.create({
  add: { width: 38, height: 38, borderRadius: 12, backgroundColor: EM[700], alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { fontFamily: FONT.head, fontSize: 14, color: P.ink },
  sub: { fontFamily: FONT.regular, fontSize: 11.5, color: P.inkDim, marginTop: 2 },
  amt: { fontFamily: FONT.headBold, fontSize: 14.5, color: P.ink },
  more: { marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: P.line, gap: 8 },
});
