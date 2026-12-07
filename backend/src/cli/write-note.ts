import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { ALLOWED_CATEGORIES, validateTags } from '../domain/taxonomy.js';
import { AuditLogger } from '../shared/audit-logger.js';
import { loadConfig } from '../shared/config.js';
import { buildNotePath, writeNoteExclusive } from '../shared/guardrails.js';

const noteInputSchema = z.object({
  platform: z.enum(['tiktok', 'instagram']),
  category: z.enum(ALLOWED_CATEGORIES),
  itemId: z.string().min(1),
  title: z.string().min(1),
  slug: z.string().min(1).optional(),
  creator: z.string().min(1),
  videoUrl: z.string().url(),
  synopsis: z.string().min(1),
  contentType: z.string().min(1),
  focusLevel: z.string().min(1),
  format: z.string().min(1),
  keyPoints: z.array(z.string().min(1)).min(1),
  tags: z.array(z.string().min(1)),
  analysisDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

export type NoteInput = z.infer<typeof noteInputSchema>;

export function renderObsidianNote(input: NoteInput): string {
  const date = input.analysisDate ?? new Date().toISOString().slice(0, 10);
  const creatorHandle = input.creator.startsWith('@') ? input.creator : `@${input.creator}`;
  const tagsYaml = input.tags.map((tag) => `  - ${tag}`).join('\n');
  const pointsMd = input.keyPoints.map((point) => `- ${point}`).join('\n');

  return [
    '---',
    `titulo: ${JSON.stringify(input.title)}`,
    `plataforma: ${JSON.stringify(input.platform)}`,
    `categoria: ${JSON.stringify(input.category)}`,
    `creador: ${JSON.stringify(creatorHandle)}`,
    `enlace: ${JSON.stringify(input.videoUrl)}`,
    `video_id: ${JSON.stringify(input.itemId)}`,
    `fecha_analisis: ${date}`,
    'tags:',
    tagsYaml,
    '---',
    '',
    `# ${input.title}`,
    '',
    '## Sinopsis',
    input.synopsis,
    '',
    '## Características',
    `- **Tipo de contenido:** ${input.contentType}`,
    `- **Enfoque / Nivel:** ${input.focusLevel}`,
    `- **Formato:** ${input.format}`,
    '',
    '## Puntos importantes',
    pointsMd,
    '',
    '## Metadatos',
    `- **Creador:** ${creatorHandle}`,
    `- **Enlace:** [Ver video original](${input.videoUrl})`,
    '',
  ].join('\n');
}

export function createNoteFromPayload(
  vaultRootDir: string,
  rawPayload: unknown,
): { notePath: string; noteFilename: string } {
  if (!vaultRootDir) {
    throw new Error('OBSIDIAN_VAULT_DIR is required to write notes');
  }

  const parsed = noteInputSchema.parse(rawPayload);
  const tagCheck = validateTags(parsed.tags);
  if (!tagCheck.valid) {
    throw new Error(`Tag validation failed: ${tagCheck.errors.join('; ')}`);
  }

  const { notePath, noteFilename } = buildNotePath(
    vaultRootDir,
    parsed.platform,
    parsed.category,
    parsed.slug ?? parsed.title,
    parsed.itemId,
  );

  const markdown = renderObsidianNote(parsed);
  writeNoteExclusive(notePath, markdown);

  return { notePath, noteFilename };
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function main(): Promise<void> {
  const config = loadConfig();
  const logger = new AuditLogger(config.AUDIT_LOG_PATH, `write-note-${Date.now()}`);

  const inputFlagIndex = process.argv.indexOf('--input');
  const rawJson =
    inputFlagIndex !== -1 && process.argv[inputFlagIndex + 1]
      ? fs.readFileSync(process.argv[inputFlagIndex + 1], 'utf8')
      : await readStdin();

  const result = createNoteFromPayload(config.OBSIDIAN_VAULT_DIR, JSON.parse(rawJson));
  logger.info('note.created', result);
  process.stdout.write(`${JSON.stringify({ status: 'ok', ...result })}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`write-note failed: ${message}\n`);
    process.exit(1);
  });
}
