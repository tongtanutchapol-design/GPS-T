import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { MapContainer, TileLayer, Polyline, CircleMarker, Tooltip, useMap } from 'react-leaflet';
import type { LatLngExpression, LatLngBoundsExpression } from 'leaflet';
import { useConfig } from '../app/config';
import type { Checkin, Track, TrackPoint } from '../types';
import { REJECTION_REASON, km, time } from '../utils/format';

const CHIANG_RAI: LatLngExpression = [19.9071, 99.831]; // map start before the first GPS fix: the app is used in Mueang Chiang Rai

/** Leaflet map whose tile provider comes from the server config (decoupled from routing). */
export function BaseMap({ children, className = 'map-box', center = CHIANG_RAI, zoom = 12 }: { children?: ReactNode; className?: string; center?: LatLngExpression; zoom?: number }) {
  const config = useConfig();
  if (!config) return <div className={`${className} bg-body-secondary d-flex align-items-center justify-content-center text-secondary`}>กำลังโหลดแผนที่…</div>;
  return (
    <MapContainer center={center} zoom={zoom} className={className} scrollWheelZoom>
      <TileLayer url={config.map.tileUrl} attribution={config.map.attribution} maxZoom={config.map.maxZoom} />
      {children}
    </MapContainer>
  );
}

export function FitBounds({ points }: { points: [number, number][] }) {
  const map = useMap();
  const key = points.length ? `${points[0]}|${points[points.length - 1]}|${points.length}` : '';
  useEffect(() => {
    if (points.length === 1) map.setView(points[0], 16);
    else if (points.length > 1) map.fitBounds(points as LatLngBoundsExpression, { padding: [24, 24] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, map]);
  return null;
}

/** Re-centers on a moving position (live tracking). */
export function Follow({ position }: { position: [number, number] | null }) {
  const map = useMap();
  useEffect(() => {
    if (position) map.panTo(position, { animate: true });
  }, [position, map]);
  return null;
}

export function LocateButton() {
  const map = useMap();
  const [here, setHere] = useState<{ pos: [number, number]; acc: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const locate = () => {
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const pos: [number, number] = [p.coords.latitude, p.coords.longitude];
        setHere({ pos, acc: p.coords.accuracy });
        map.setView(pos, 16);
        setBusy(false);
      },
      () => setBusy(false),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  };
  return (
    <>
      <div className="leaflet-top leaflet-right">
        <div className="leaflet-control">
          <button type="button" className="btn btn-light btn-sm border shadow-sm" onClick={locate} title="ตำแหน่งปัจจุบัน" aria-label="ไปที่ตำแหน่งปัจจุบัน">
            {busy ? <span className="spinner-border spinner-border-sm" /> : <i className="bi bi-crosshair" />}
          </button>
        </div>
      </div>
      {here && <CurrentPosition position={here.pos} accuracy={here.acc} />}
    </>
  );
}

export function CurrentPosition({ position, accuracy }: { position: [number, number]; accuracy?: number }) {
  return (
    <CircleMarker center={position} radius={8} pathOptions={{ color: '#fff', weight: 3, fillColor: '#2563EB', fillOpacity: 1 }}>
      <Tooltip>ตำแหน่งปัจจุบัน{accuracy ? ` (±${Math.round(accuracy)} m)` : ''}</Tooltip>
    </CircleMarker>
  );
}

const ll = (p: { latitude: number; longitude: number }): [number, number] => [p.latitude, p.longitude];

/** Accepted points drawn per GPS segment: a gap is never drawn as a straight line. */
export function TrackLayers({ track, checkins = [], showInvalid = false }: { track: Track; checkins?: Checkin[]; showInvalid?: boolean }) {
  const segments = useMemo(() => {
    const m = new Map<number, [number, number][]>();
    for (const p of track.points) if (p.status === 'ACCEPTED' && p.segmentNo !== null) m.set(p.segmentNo, [...(m.get(p.segmentNo) ?? []), ll(p)]);
    return [...m.values()];
  }, [track]);
  const accepted = segments.flat();
  const estimate = track.estimatedRoute?.coordinates.map(([lng, lat]) => [lat, lng] as [number, number]);

  return (
    <>
      <FitBounds points={accepted.length ? accepted : estimate ?? []} />
      {estimate && (
        <Polyline positions={estimate} pathOptions={{ color: '#64748b', weight: 3, dashArray: '6 8', opacity: 0.8 }}>
          <Tooltip sticky>เส้นทางประมาณการ (OSRM) — ไม่ใช้คิดค่าเบิก</Tooltip>
        </Polyline>
      )}
      {segments.map((seg, i) => (
        <Polyline key={i} positions={seg} pathOptions={{ color: '#2563EB', weight: 4 }} />
      ))}
      {showInvalid &&
        track.points.filter((p) => p.status !== 'ACCEPTED').map((p) => (
          <CircleMarker key={p.clientPointId} center={ll(p)} radius={4} pathOptions={{ color: p.status === 'REJECTED' ? '#DC2626' : '#F59E0B', weight: 1, fillOpacity: 0.7 }}>
            <Tooltip>{time(p.recordedAt)} · {REJECTION_REASON[p.reason ?? ''] ?? p.reason} · ±{Math.round(p.accuracy)} m</Tooltip>
          </CircleMarker>
        ))}
      {accepted.length > 0 && (
        <CircleMarker center={accepted[0]} radius={8} pathOptions={{ color: '#fff', weight: 2, fillColor: '#16A34A', fillOpacity: 1 }}>
          <Tooltip>จุดเริ่มต้น</Tooltip>
        </CircleMarker>
      )}
      {accepted.length > 1 && track.trip.status === 'COMPLETED' && (
        <CircleMarker center={accepted[accepted.length - 1]} radius={8} pathOptions={{ color: '#fff', weight: 2, fillColor: '#DC2626', fillOpacity: 1 }}>
          <Tooltip>จุดสิ้นสุด</Tooltip>
        </CircleMarker>
      )}
      {checkins.map((c) => (
        <CircleMarker key={c.id} center={ll(c)} radius={7} pathOptions={{ color: '#fff', weight: 2, fillColor: '#7C3AED', fillOpacity: 1 }}>
          <Tooltip>{c.locationName}{c.note ? ` — ${c.note}` : ''}</Tooltip>
        </CircleMarker>
      ))}
    </>
  );
}

/** Replays the accepted track with a slider; distance is the server's per-point contribution. */
export function usePlayback(points: TrackPoint[]) {
  const accepted = useMemo(() => points.filter((p) => p.status === 'ACCEPTED'), [points]);
  const cumulative = useMemo(() => {
    let sum = 0;
    return accepted.map((p) => (sum += p.distanceM));
  }, [accepted]);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setIndex((i) => {
      if (i >= accepted.length - 1) { setPlaying(false); return i; }
      return i + 1;
    }), 120);
    return () => clearInterval(id);
  }, [playing, accepted.length]);
  return { accepted, cumulative, index, setIndex, playing, setPlaying };
}

export function PlaybackMarker({ point }: { point: TrackPoint | undefined }) {
  if (!point) return null;
  return <CircleMarker center={ll(point)} radius={9} pathOptions={{ color: '#fff', weight: 3, fillColor: '#F59E0B', fillOpacity: 1 }} />;
}

export function PlaybackControls({ pb }: { pb: ReturnType<typeof usePlayback> }) {
  if (pb.accepted.length < 2) return null;
  const p = pb.accepted[pb.index];
  return (
    <div className="d-flex align-items-center gap-2 mt-2 no-print">
      <button className="btn btn-outline-primary btn-sm" onClick={() => { if (pb.index >= pb.accepted.length - 1) pb.setIndex(0); pb.setPlaying(!pb.playing); }} aria-label={pb.playing ? 'หยุดเล่น' : 'เล่นย้อนหลัง'}>
        <i className={`bi bi-${pb.playing ? 'pause-fill' : 'play-fill'}`} />
      </button>
      <input type="range" className="form-range flex-grow-1" min={0} max={pb.accepted.length - 1} value={pb.index} onChange={(e) => { pb.setPlaying(false); pb.setIndex(Number(e.target.value)); }} aria-label="ตำแหน่งการเล่นย้อนหลัง" />
      <span className="small num text-nowrap">{time(p?.recordedAt)} · {km(pb.cumulative[pb.index] / 1000)}</span>
    </div>
  );
}
