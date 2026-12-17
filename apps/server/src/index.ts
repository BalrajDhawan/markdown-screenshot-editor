import { loadConfig } from './config.js';
import { createContext } from './context.js';
import { buildApp } from './app.js';
import { exportRoutes } from './routes/exports.js';
import { importRoutes } from './routes/imports.js';
import { versionRoutes } from './routes/versions.js';

async function main(): Promise<void> {
  const config = loadConfig();
  console.log(
    `Export profile: ${config.lowMemory ? 'low-memory' : 'standard'} (concurrency ${config.export.concurrency}, ` +
      `${config.export.maxDpi} dpi, ${config.maxImagePixels / 1_000_000} MP upload cap)`,
  );
  const ctx = createContext(config);
  if (config.seedSamples && !ctx.meta.get('samples_seeded')) {
    const imported = await ctx.imports.importSamples(config.samplesDir);
    for (const doc of imported) ctx.versions.capture(doc.id, 'import');
    ctx.meta.set('samples_seeded', new Date().toISOString());
    console.log(`Seeded ${imported.length} sample document(s) from ${config.samplesDir}`);
  }
  const app = await buildApp(ctx, {
    logger: true,
    routes: [exportRoutes, versionRoutes, importRoutes],
  });
  ctx.start();

  const shutdown = async (signal: string) => {
    app.log.info(`${signal} received, shutting down`);
    await app.close();
    await ctx.stop();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ port: config.port, host: config.host });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
