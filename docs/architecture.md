# Arquitectura — Social Extractor (TypeScript + TypeORM + SQLite)

El proyecto implementa un pipeline modular en **TypeScript** para extraer videos guardados y marcados con "Me gusta" desde redes sociales (iniciando con TikTok y preparado para Instagram), almacenarlos temporalmente con un **manifiesto JSON en disco** y exponer scripts CLI con **guardrails duros** para su procesamiento por Grok Bot hacia una bóveda de Obsidian versionada en Git.

## Vista general del flujo

```mermaid
flowchart TD
    Chrome["Google Chrome (Sesión real del usuario)"] --> Ext["Plasmo Extension MV3 (extension/build/chrome-mv3-prod)"]
    Ext -->|"/api/v1/platforms/:platform/*"| Server["Express 5 API (backend/ -> 127.0.0.1:3847)"]
    Ext -->|Si sesión expiró| AuthAlert["POST /api/v1/platforms/tiktok/auth-required -> Webhook"]
    Server -->|Early Stop / Deduplicación| Repo["ItemRepository (TypeORM + SQLite)"]
    Server --> Downloader["MediaDownloader (.part -> rename)"]
    Downloader --> TempDir["./temp/tiktok/*.mp4"]
    Server --> Manifest["./temp/tiktok/manifest.json"]
    Manifest -->|Fuente de verdad| GrokBot["Grok Bot"]
    GrokBot --> WriteNote["CLI: write-note.ts (flag wx -> name-id.md)"]
    GrokBot --> Cleanup["CLI: cleanup.ts (Regex + Containment)"]
    GrokBot -->|Video corrupto| Fail["CLI: fail.ts (status=failed)"]
    Cleanup --> Repo
    Cleanup --> Manifest
    Cleanup --> TempDir
    Fail --> Repo
    Fail --> Manifest
    Server --> Audit["AuditLogger (logs/audit.jsonl)"]
    Cleanup --> Audit
    WriteNote --> Audit
```

---

## Estructura de directorios

```text
extension/                         # Chrome Extension (Plasmo MV3 + TS)
backend/
└── src/
    ├── api/
    │   ├── app.ts                 # Express 5 app factory (CORS, JSON limit, errorHandler)
    │   ├── routes/                # health.routes.ts, platform.routes.ts (/api/v1)
    │   ├── controllers/           # platform.controller.ts
    │   ├── middlewares/           # validate.ts (Zod), error-handler.ts
    │   └── schemas/               # platform.schemas.ts
    ├── domain/                    # platform-extractor.ts, types.ts, taxonomy.ts
    ├── storage/                   # data-source.ts, entities/, repositories/
    ├── platforms/tiktok/          # parser.ts (+ respaldo Playwright)
    ├── media/                     # downloader.ts, manifest.ts
    ├── shared/                    # config.ts, audit-logger.ts, guardrails.ts, notifier.ts
    └── cli/                       # serve-ingest.ts, write-note.ts, cleanup.ts, fail.ts
```

---

## Modelo de datos (SQLite + TypeORM)

La base de datos local (`data/extracted_media.db`) usa `better-sqlite3` en modo WAL mediante TypeORM.

### Tabla `media_items`

| Columna | Tipo | Restricción | Propósito |
| :--- | :--- | :--- | :--- |
| `id` | INTEGER | PK, auto-increment | Clave interna |
| `platform` | TEXT | NOT NULL, índice compuesto con `itemId` | `tiktok` \| `instagram` |
| `sourceType` | TEXT | NOT NULL | `liked` \| `saved` |
| `itemId` | TEXT | NOT NULL, UNIQUE(`platform`, `itemId`) | ID nativo del video/post |
| `authorUsername` | TEXT | NOT NULL | Creador original |
| `description` | TEXT | NOT NULL | Descripción original |
| `videoUrl` | TEXT | NOT NULL | Enlace canónico del video |
| `tempFilename` | TEXT | NULLABLE | Nombre exacto en `./temp/<platform>/` |
| `status` | TEXT | NOT NULL | `extracted` \| `downloaded` \| `processed` \| `failed` |
| `errorMessage` | TEXT | NULLABLE | Motivo si `status = 'failed'` |
| `rawJson` | TEXT | NOT NULL | Respaldo íntegro del payload interceptado |
| `extractedAt` | DATETIME | NOT NULL | Timestamp de extracción |
| `processedAt` | DATETIME | NULLABLE | Timestamp de cierre/limpieza |

### Tabla `extraction_runs`

| Columna | Tipo | Propósito |
| :--- | :--- | :--- |
| `id` | TEXT (PK) | Identificador único de la corrida |
| `platform` | TEXT | Plataforma ejecutada |
| `startedAt` | DATETIME | Inicio de la ejecución |
| `finishedAt` | DATETIME (nullable) | Fin de la ejecución |
| `status` | TEXT | `running` \| `completed` \| `auth_required` \| `failed` |
| `itemsFound` | INTEGER | Total de ítems nuevos detectados |
| `itemsDownloaded` | INTEGER | Total de videos descargados exitosamente |
| `errorSummary` | TEXT (nullable) | Detalle resumido en caso de error o `AUTH_REQUIRED` |

---

## Contratos críticos y guardrails

### 1. Contrato de Manifiesto Temporal (`./temp/<platform>/manifest.json`)
- Reemplaza el envío de URLs y metadatos por `stdout` para que el agente nunca pierda información durante sesiones largas.
- Se escribe de forma atómica (`manifest.json.tmp` → `rename`) al final de `extract.ts` y tras cada invocación de `cleanup.ts` o `fail.ts`.
- Incluye cualquier ítem previamente en estado `downloaded` en SQLite para reanudar corridas interrumpidas automáticamente.

### 2. Convención de archivos

| Artefacto | Patrón obligatorio | Ejemplo |
| :--- | :--- | :--- |
| **Video temporal** | `<PLATFORM>-<id>-<slug>.<ext>` | `TIKTOK-7348291042-clean-architecture.mp4` |
| **Nota Obsidian** | `/<platform>/<category>/<name>-<id>.md` | `/tiktok/programacion/clean-architecture-7348291042.md` |

### 3. Guardrails duros en código (`src/shared/guardrails.ts`)
- **Validación de nombres:** Regex estricta `^(TIKTOK|INSTAGRAM)-([a-zA-Z0-9_-]+)-([a-zA-Z0-9_-]+)\.(mp4|webm|mov)$`.
- **Contención de rutas:** Toda operación en `./temp/` verifica con `path.resolve` y `fs.realpathSync` que el archivo resida estrictamente dentro de `./temp/<platform>/` (bloquea `../` y symlinks externos).
- **Escritura append-only:** `write-note.ts` usa bandera exclusiva `wx` (`EEXIST` aborta sin sobrescribir) y valida la categoría contra la lista cerrada (`programacion`, `negocios`, `finanzas`, `ia`, `productividad`, `diseno`, `salud`, `ciencia`, `cultura`, `otros`).
- **Aislamiento de borrado:** Ningún agente ejecuta `rm`; solo `cleanup.ts` elimina archivos tras confirmar `status = 'processed'` en SQLite.

---

## Extensibilidad (Iteración 2: Instagram)

Para añadir Instagram sin tocar el núcleo:
1. Implementar `PlatformExtractor` en `src/platforms/instagram/` interceptando `/api/v1/feed/saved/posts/` y `/api/v1/feed/liked/`.
2. Registrar el comando `pnpm extract:instagram`.
3. Reutilizar íntegramente `storage/`, `media/`, `manifest.ts`, `audit-logger.ts`, `write-note.ts`, `cleanup.ts` y `fail.ts`.
