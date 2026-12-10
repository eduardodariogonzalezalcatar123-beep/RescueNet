// GET /catalogs (docs/api/openapi.yaml, components.schemas.Catalogs).
import { z } from 'zod';
import { GeoPoint } from './geo.ts';

const CatalogItem = z.object({ code: z.string(), label: z.string() });

/**
 * Zona de la demo (H7-A): dónde abren los mapas del teléfono y de la TV cuando no hay
 * otra referencia. La fija el servidor (RESCUENET_DEMO_AREA); por omisión, el Centro de la CDMX.
 */
export const MapDefaults = z.object({
  center: GeoPoint,
  zoom: z.number().min(1).max(19),
});
export type MapDefaults = z.infer<typeof MapDefaults>;

/** Zona por omisión, sin RESCUENET_DEMO_AREA: la de los ejemplos y las pruebas. */
export const DEFAULT_MAP_DEFAULTS: MapDefaults = { center: { latitude: 19.4326, longitude: -99.1332 }, zoom: 14 };

export const Catalogs = z.object({
  incidentTypes: z.array(CatalogItem.extend({ iconKey: z.string() })),
  priorityLevels: z.array(
    CatalogItem.extend({
      rank: z.number().int().min(1).max(4),
      colorHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
    }),
  ),
  stages: z.array(CatalogItem.extend({ active: z.boolean() })),
  rejectionReasons: z.array(CatalogItem),
  supportTypes: z.array(CatalogItem),
  mapDefaults: MapDefaults,
});
export type Catalogs = z.infer<typeof Catalogs>;
