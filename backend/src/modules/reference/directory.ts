// Directorio público de emergencias de México (CU-20, RF-72; decisión H7-F).
// Contenido fijo y versionado con el código (P-08): cambiarlo es un commit revisable.
// Fuentes oficiales consultadas el 2026-12-10. Revisarlas antes de cada demo pública.
//
// Solo consulta: la app muestra los números como texto y nunca marca (RNF-10).
// RescueNet es una simulación y no contacta servicios reales.
import type { Directory } from '../../../../shared/contracts/reference.ts';

export const DIRECTORY: Directory = {
  items: [
    {
      name: 'Número Único de Armonización Nacional para emergencias',
      number: '911',
      notes: 'Emergencias médicas, de seguridad y de protección civil que requieren ayuda inmediata.',
    },
    {
      name: 'Denuncia Anónima',
      number: '089',
      notes: 'Reportar de forma anónima hechos que podrían ser delitos y no ocurren en este momento.',
    },
  ],
  sources: [
    {
      title: 'Gobierno de México, 911: Llamadas de denuncia, cómo debes realizarlas',
      url: 'https://www.gob.mx/911/articulos/llamadas-de-denuncia-como-debes-realizarlas-para-obtener-el-mejor-resultado',
    },
    {
      title: 'SSPC: SESNSP lanza campaña de difusión del Número Nacional de Denuncia Anónima 089',
      url: 'https://www.gob.mx/sspc/prensa/sesnsp-lanza-campana-de-difusion-del-numero-nacional-de-denuncia-anonima-089',
    },
  ],
};
