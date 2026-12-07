import { z } from 'zod';

export const platformParamSchema = z.object({
  platform: z.enum(['tiktok', 'instagram']),
});

export const checkKnownBodySchema = z.object({
  itemIds: z.array(z.string().min(1)).min(1),
});

export const ingestBodySchema = z.object({
  runId: z.string().min(1).optional(),
  sourceType: z.enum(['liked', 'saved']),
  cookieHeader: z.string().optional(),
  itemList: z.array(z.record(z.string(), z.unknown())),
});

export const authRequiredBodySchema = z.object({
  reason: z.string().min(1).default('Session expired in Chrome'),
});

export const listRunsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(10),
});

export const listItemsQuerySchema = z.object({
  status: z.enum(['extracted', 'downloaded', 'processed', 'failed']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
