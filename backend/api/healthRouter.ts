import express from 'express';
import { store } from '../core/store.ts';
import { loadPlatformConfig } from '../core/config.ts';

export function createHealthRouter(): express.Router {
  const router = express.Router();

  router.get('/health', (_req, res) => {
    const cfg = loadPlatformConfig();
    res.json({
      status: 'ok',
      platform: cfg.appName,
      environment: cfg.appEnv,
      version: store.serverConfig.version,
    });
  });

  return router;
}
