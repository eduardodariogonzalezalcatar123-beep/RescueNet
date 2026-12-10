// Recorrido de una misión (docs/api/openapi.yaml: TrackPoint; RF-33, D-06).
import { z } from 'zod';
import { Timestamp } from './common.ts';
import { GeoPoint } from './geo.ts';
import { LocationSource } from './location.ts';

export const TrackPoint = GeoPoint.extend({
  accuracyM: z.number().nullable().optional(),
  source: LocationSource,
  receivedAt: Timestamp,
});
export type TrackPoint = z.infer<typeof TrackPoint>;

export const TrackList = z.object({ items: z.array(TrackPoint) });
export type TrackList = z.infer<typeof TrackList>;
