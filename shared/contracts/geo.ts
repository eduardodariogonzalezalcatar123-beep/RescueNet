// Coordenadas WGS84 (docs/api/openapi.yaml: GeoPoint, Latitude, Longitude).
import { z } from 'zod';

export const Latitude = z.number().min(-90).max(90);
export const Longitude = z.number().min(-180).max(180);

export const GeoPoint = z.object({ latitude: Latitude, longitude: Longitude });
export type GeoPoint = z.infer<typeof GeoPoint>;
