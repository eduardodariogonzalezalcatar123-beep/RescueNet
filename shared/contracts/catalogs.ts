// GET /catalogs (docs/api/openapi.yaml, components.schemas.Catalogs).
import { z } from 'zod';

const CatalogItem = z.object({ code: z.string(), label: z.string() });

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
});
export type Catalogs = z.infer<typeof Catalogs>;
