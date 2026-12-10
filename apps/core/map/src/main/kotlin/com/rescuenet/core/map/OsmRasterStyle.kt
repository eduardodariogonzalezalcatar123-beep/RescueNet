package com.rescuenet.core.map

/**
 * Estilo mínimo con teselas raster de OpenStreetMap (ADR-008), igual al de VT-04 en la TV.
 * Provisional: el estilo final lo servirá el backend a teléfono y TV (G-05).
 */
internal const val OSM_RASTER_STYLE_JSON = """
{
  "version": 8,
  "sources": {
    "osm": {
      "type": "raster",
      "tiles": ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
      "tileSize": 256,
      "attribution": "© OpenStreetMap contributors",
      "maxzoom": 19
    }
  },
  "layers": [{ "id": "osm", "type": "raster", "source": "osm" }]
}
"""
