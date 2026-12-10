import { createApp } from './app.ts';
import { loadConfig } from './platform/config.ts';
import { createPool } from './platform/db.ts';
import { runMigrations } from './platform/migrations.ts';
import { createRealtime } from './modules/realtime/index.ts';
import { createServices } from './services.ts';

// Arranque (docs/09 §A.1): config → db (migraciones) → app http → socket.
const config = loadConfig();
const pool = createPool(config.databaseUrl);

try {
  // Antes de abrir el puerto: nunca se atiende con un esquema desactualizado (decisión H2-E).
  const { applied, alreadyApplied } = await runMigrations(pool);
  console.log(
    applied.length > 0
      ? `Migraciones aplicadas: ${applied.join(', ')} (ya estaban: ${alreadyApplied})`
      : `Base de datos al día (${alreadyApplied} migraciones)`,
  );
} catch (error) {
  console.error('No se pudieron aplicar las migraciones:', error);
  await pool.end();
  process.exit(1);
}

const services = createServices(pool);
const app = createApp({
  ...services,
  verificationsEnabled: config.verificationsEnabled,
  tvDir: config.tvDir,
  mapDefaults: config.mapDefaults,
});

const server = app.listen(config.port, config.host, () => {
  console.log(`RescueNet backend escuchando en http://${config.host}:${config.port}`);
  console.log(`TV web en /tv/, desde ${config.tvDir}`);
  // Sin las coordenadas: el registro puede compartirse.
  console.log(process.env.RESCUENET_DEMO_AREA ? 'Zona de la demo: la de RESCUENET_DEMO_AREA' : 'Zona de la demo: la de omisión (CDMX)');
  if (config.verificationsEnabled) {
    console.log('Verificaciones de la Fase 2 activas (Socket.IO /vt y /api/v1/vt)');
  }
});

const io = createRealtime(server, {
  verificationsEnabled: config.verificationsEnabled,
  authenticate: (token) => services.auth.authenticate(token),
  bus: services.bus,
});

server.on('error', (error) => {
  console.error('No se pudo iniciar el servidor HTTP:', error);
  process.exit(1);
});

// Docker envía SIGTERM al detener el contenedor: cerramos ordenadamente.
// io.close() desconecta los sockets y cierra también el servidor HTTP; después, el pool.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    console.log(`${signal} recibido, cerrando servidor…`);
    void io.close(() => {
      void pool.end().finally(() => process.exit(0));
    });
  });
}
