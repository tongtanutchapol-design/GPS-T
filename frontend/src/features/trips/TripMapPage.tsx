import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../services/api';
import { useApi } from '../../hooks/useApi';
import { AsyncView } from '../../components/ui';
import { BaseMap, LocateButton, PlaybackControls, PlaybackMarker, TrackLayers, usePlayback } from '../../components/maps';
import { km } from '../../utils/format';
import type { Checkin, Paged, Track } from '../../types';

function FullMap({ track, checkins }: { track: Track; checkins: Checkin[] }) {
  const pb = usePlayback(track.points);
  const [showInvalid, setShowInvalid] = useState(false);
  return (
    <>
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-2">
        <Link to={`/trips/${track.trip.id}`} className="btn btn-outline-secondary btn-sm text-nowrap"><i className="bi bi-arrow-left me-1" />{track.trip.tripNumber}</Link>
        <span className="small">Actual <strong>{km(track.trip.actualDistanceKm)}</strong> · Estimated {km(track.trip.estimatedDistanceKm)}</span>
        <div className="form-check form-switch mb-0">
          <input id="inv" type="checkbox" className="form-check-input" checked={showInvalid} onChange={(e) => setShowInvalid(e.target.checked)} />
          <label htmlFor="inv" className="form-check-label small text-nowrap">จุดที่ไม่ผ่าน</label>
        </div>
      </div>
      <BaseMap className="map-full rounded">
        <LocateButton />
        <TrackLayers track={track} checkins={checkins} showInvalid={showInvalid} />
        <PlaybackMarker point={pb.accepted[pb.index]} />
      </BaseMap>
      <PlaybackControls pb={pb} />
    </>
  );
}

export default function TripMapPage() {
  const id = Number(useParams().id);
  const track = useApi((signal) => api.get<Track>(`/trips/${id}/track`, undefined, signal), [id]);
  const checkins = useApi((signal) => api.get<Paged<Checkin>>(`/trips/${id}/checkins`, { pageSize: 100 }, signal), [id]);
  return <AsyncView state={track}>{(t) => <FullMap track={t} checkins={checkins.data?.data ?? []} />}</AsyncView>;
}
