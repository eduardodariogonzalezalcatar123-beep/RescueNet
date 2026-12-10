import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BRIGADIST_COLORS, mapFrame, mapLayers, sameFrame, SINGLE_POINT_ZOOM } from './map-view.ts';
import type { MapPoints } from './view.ts';

const incident = (id: string, latitude: number, longitude: number) => ({ id, latitude, longitude, color: '#D32F2F', label: id });
const brigadist = (id: string, latitude: number, longitude: number, availability: 'AVAILABLE' | 'ON_MISSION', online = true) => ({
  id,
  latitude,
  longitude,
  availability,
  online,
  label: id,
});

describe('Mapa de la TV (RF-50, H6-F)', () => {
  it('capas: incidentes con su color, brigadistas por disponibilidad y si están en línea', () => {
    const layers = mapLayers({
      incidents: [incident('INC-1', 19.4, -99.1)],
      brigadists: [brigadist('B-01', 19.41, -99.11, 'ON_MISSION'), brigadist('B-02', 19.42, -99.12, 'AVAILABLE', false)],
    });
    assert.deepEqual(layers.incidents.features[0]!.geometry.coordinates, [-99.1, 19.4], 'GeoJSON: longitud primero');
    assert.equal(layers.incidents.features[0]!.properties.color, '#D32F2F');
    assert.equal(layers.brigadists.features[0]!.properties.color, BRIGADIST_COLORS.ON_MISSION);
    assert.equal(layers.brigadists.features[1]!.properties.color, BRIGADIST_COLORS.AVAILABLE);
    assert.equal(layers.brigadists.features[1]!.properties.online, false);
  });

  it('encuadre: sin puntos, la zona de la demo; un punto, centrado; varios, los abarca todos', () => {
    assert.deepEqual(mapFrame({ incidents: [], brigadists: [] }), { kind: 'center', center: [-99.1332, 19.4326], zoom: 14 });
    // Zona configurada en el servidor (H7-A). Monterrey: una ciudad cualquiera, solo para la prueba.
    assert.deepEqual(mapFrame({ incidents: [], brigadists: [] }, { center: { latitude: 25.6866, longitude: -100.3161 }, zoom: 13 }), {
      kind: 'center',
      center: [-100.3161, 25.6866],
      zoom: 13,
    });
    assert.deepEqual(mapFrame({ incidents: [incident('a', 19.4, -99.1)], brigadists: [] }), {
      kind: 'center',
      center: [-99.1, 19.4],
      zoom: SINGLE_POINT_ZOOM,
    });
    assert.deepEqual(mapFrame({ incidents: [incident('a', 19.4, -99.1)], brigadists: [brigadist('b', 19.45, -99.2, 'AVAILABLE')] }), {
      kind: 'bounds',
      southWest: [-99.2, 19.4],
      northEast: [-99.1, 19.45],
    });
  });

  it('un movimiento de pocos metros no cambia el encuadre; uno real, sí', () => {
    const points = (lat: number): MapPoints => ({ incidents: [incident('a', 19.4, -99.1)], brigadists: [brigadist('b', lat, -99.2, 'AVAILABLE')] });
    const before = mapFrame(points(19.45));
    assert.ok(sameFrame(before, mapFrame(points(19.450004))));
    assert.ok(!sameFrame(before, mapFrame(points(19.46))));
    assert.ok(!sameFrame(null, before));
  });
});
