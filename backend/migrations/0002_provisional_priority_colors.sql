-- 0002: colores PROVISIONALES de prioridad. El contrato exige colorHex en GET /catalogs,
-- pero E5 §3.5 deja los colores para el diseño de la simbología (ADR-008 §3, H8).
-- Se sustituirán con una migración nueva cuando se apruebe la simbología.
UPDATE priority_levels SET color_hex = '#2E7D32' WHERE code = 'LOW';      -- verde
UPDATE priority_levels SET color_hex = '#F9A825' WHERE code = 'MEDIUM';   -- ámbar
UPDATE priority_levels SET color_hex = '#EF6C00' WHERE code = 'HIGH';     -- naranja
UPDATE priority_levels SET color_hex = '#C62828' WHERE code = 'CRITICAL'; -- rojo

ALTER TABLE priority_levels ALTER COLUMN color_hex SET NOT NULL;
