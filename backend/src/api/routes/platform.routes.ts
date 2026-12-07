import { Router } from 'express';
import { PlatformController, type PlatformControllerDeps } from '../controllers/platform.controller.js';
import { validateRequest } from '../middlewares/validate.js';
import {
  authRequiredBodySchema,
  checkKnownBodySchema,
  ingestBodySchema,
  listItemsQuerySchema,
  listRunsQuerySchema,
  platformParamSchema,
} from '../schemas/platform.schemas.js';

export function createPlatformRouter(deps: PlatformControllerDeps): Router {
  const router = Router();
  const controller = new PlatformController(deps);

  router.post(
    '/platforms/:platform/check-known',
    validateRequest({ params: platformParamSchema, body: checkKnownBodySchema }),
    controller.checkKnown,
  );

  router.post(
    '/platforms/:platform/ingest',
    validateRequest({ params: platformParamSchema, body: ingestBodySchema }),
    controller.ingest,
  );

  router.post(
    '/platforms/:platform/auth-required',
    validateRequest({ params: platformParamSchema, body: authRequiredBodySchema }),
    controller.authRequired,
  );

  router.get(
    '/platforms/:platform/manifest',
    validateRequest({ params: platformParamSchema }),
    controller.getManifest,
  );

  router.get(
    '/platforms/:platform/runs',
    validateRequest({ params: platformParamSchema, query: listRunsQuerySchema }),
    controller.listRuns,
  );

  router.get(
    '/platforms/:platform/items',
    validateRequest({ params: platformParamSchema, query: listItemsQuerySchema }),
    controller.listItems,
  );

  return router;
}
