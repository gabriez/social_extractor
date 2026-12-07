# Plan de Ejecución — Extractor de TikTok (TypeScript + TypeORM + SQLite)

Este plan reemplaza el diseño previo en Python por una implementación en **TypeScript (Node.js 24 + pnpm)** orientada a **auditabilidad**, **mantenibilidad** y **extensibilidad multiplataforma** (TikTok primero, Instagram en la iteración 2), usando **SQLite** con **TypeORM**, **autenticación human-in-the-loop** y un **manifiesto JSON temporal** como fuente de verdad para Grok Bot.

## Decisiones clave

| Área | Decisión | Motivo |
| :--- | :--- | :--- |
| **Lenguaje y Runtime** | TypeScript sobre Node.js 24 (`pnpm`) | Tipado estricto, contratos verificables en compilación y mayor facilidad de auditoría. |
| **Persistencia y ORM** | SQLite (`better-sqlite3`) + TypeORM | Almacenamiento local sin servidor con entidades declarativas, migraciones y trazabilidad de ejecuciones. |
| **Autenticación y Captura** | **Chrome Extension (Manifest V3) + Perfil real de Chrome** | El usuario inicia sesión en su Chrome habitual sin detección ni captchas de login; la extensión intercepta los JSON firmados en la pestaña y los envía al servidor local TypeScript (el código Playwright previo queda como respaldo para pruebas con Instagram). |
| **Intercambio con Grok Bot** | Manifiesto temporal `./temp/tiktok/manifest.json` | Evita depender de `stdout` (que el agente puede olvidar); el agente relee ID, autor, URL y nombre exacto de archivo desde disco. |
| **Convención de notas** | `/<red_social>/<categoria>/<name>-<id>.md` | Prioriza legibilidad en Obsidian manteniendo unicidad por ID. |

---

## Fase 1: Preparación del Entorno y Estructura del Proyecto

Montar el proyecto TypeScript con verificación estricta, dependencias mínimas y separación clara de módulos.

| Tarea | Especificación Técnica | Entregable / Validación |
| :--- | :--- | :--- |
| **1.1 Runtime y TypeScript** | Configurar `package.json` (`"type": "module"`, scripts con `pnpm`), `tsconfig.json` (`strict: true`, `experimentalDecorators: true`, `emitDecoratorMetadata: true`). | `pnpm typecheck` (`tsc --noEmit`) pasa sin errores. |
| **1.2 Stack de Navegación** | Instalar `playwright` (Chromium) y en servidor Linux sin entorno gráfico usar `xvfb` (`sudo apt install xvfb`). | Comando `xvfb-run -a pnpm exec playwright --version` funcional. |
| **1.3 Capa de Datos** | Instalar `typeorm`, `reflect-metadata`, `better-sqlite3` y `zod` para validación de configuración y payloads. | Conexión verificada contra SQLite (`data/extracted_media.db` y `:memory:` en tests). |
| **1.4 Estructura Modular** | Organizar `src/` en capas: `domain/`, `storage/`, `platforms/tiktok/`, `media/`, `shared/` y `cli/` (ver [architecture.md](file:///media/gabriel/40f3ef7e-7a3e-4058-a5f4-9679ea70a943/ipsistemas/social_extracter/docs/architecture.md)). | Variables documentadas en `.env.example` y datos sensibles en `.gitignore`. |

---

## Fase 2: Captura en Navegador Real (`extension/` — Plasmo + TypeScript MV3)

En lugar de automatizar el login con Playwright (donde TikTok bloquea o exige captchas en `/login`), la captura se ejecuta directamente dentro del Chrome real del usuario mediante **Plasmo**:

1. **Sesión en Chrome real:** El usuario mantiene su sesión iniciada en Google Chrome normalmente. Si la sesión llegara a expirar, la extensión notifica `AUTH_REQUIRED` al servidor local (alerta por webhook) para que el usuario inicie sesión en su pestaña.
2. **Interceptor en `MAIN` world (`extension/src/contents/tiktok-interceptor.ts`):** Clona las respuestas `200 OK` ya ejecutadas y firmadas por TikTok (`fetch` / `XMLHttpRequest`) en `https://www.tiktok.com/*`:
   - `/api/favorite/item_list/` (`sourceType: 'liked'`)
   - `/api/user/collect/item_list/` (`sourceType: 'saved'`)
3. **Controlador de pestañas y scroll (`extension/src/contents/tiktok-scroller.ts` + `extension/src/background/index.ts`):**
   - Navega al perfil del usuario en Chrome, abre **Me gusta** y **Favoritos** y hace scroll progresivo.
   - Consulta `POST http://127.0.0.1:3847/api/tiktok/check-known` tras cada página; si todos los IDs ya existen en SQLite, detiene el scroll de esa pestaña (**corte temprano**).
   - Se dispara manualmente desde `extension/src/popup.tsx` (`@plasmohq/storage`) o automáticamente cada 2 horas mediante `chrome.alarms`.
   - Para cargar en Chrome: `pnpm build:extension` y seleccionar `extension/build/chrome-mv3-prod`.

---

## Fase 3: Motor de Extracción, Descarga y Manifiesto Temporal

Capturar las respuestas JSON autenticadas del perfil, descargar los videos nuevos y persistir un manifiesto JSON temporal confiable para Grok Bot.

### 3.1 API Local Express (`backend/src/api/`)
- Escucha exclusivamente en `127.0.0.1:3847` (`pnpm serve:ingest`) bajo el prefijo `/api/v1`:
  - `GET /api/v1/health`: Estado del servidor y SQLite.
  - `POST /api/v1/platforms/:platform/check-known`: Evalúa `ItemRepository.hasAllItemIds` para habilitar corte temprano en la extensión.
  - `POST /api/v1/platforms/:platform/ingest`: Recibe lotes de la extensión, normaliza con `parseTikTokResponse`, deduplica en SQLite (TypeORM), descarga videos nuevos y regenera `./temp/:platform/manifest.json`.
  - `POST /api/v1/platforms/:platform/auth-required`: Registra `AUTH_REQUIRED` en `extraction_runs` y envía alerta por webhook.
  - `GET /api/v1/platforms/:platform/manifest`, `/runs` y `/items`: Consulta de manifiesto pendiente y auditoría en SQLite.

### 3.2 Descarga Atómica (`src/media/downloader.ts`)
- Descargar cada video nuevo usando la sesión autenticada del contexto del navegador en `./temp/tiktok/`.
- Escribir primero en un archivo temporal `.part` y renombrar atómicamente al nombre final validado:
  `TIKTOK-<id>-<slug>.<ext>` (ejemplo: `TIKTOK-7348291042-clean-architecture-tips.mp4`).

### 3.3 Generación del Manifiesto Temporal (`./temp/tiktok/manifest.json`)
- Al concluir la extracción, generar (mediante escritura atómica `.tmp` → `rename`) `./temp/tiktok/manifest.json` incluyendo tanto los videos descargados en esta corrida como cualquier video previamente en estado `downloaded` que haya quedado pendiente tras una interrupción.
- Grok Bot lee este archivo directamente en disco para procesar cada video sin riesgo de perder URLs, IDs o autores del historial conversacional.

```json
{
  "runId": "2026-12-05T14:00:00.000Z-tiktok",
  "platform": "tiktok",
  "generatedAt": "2026-12-05T14:00:42.120Z",
  "items": [
    {
      "itemId": "7348291042",
      "sourceType": "saved",
      "authorUsername": "creator_handle",
      "description": "Original video description",
      "videoUrl": "https://www.tiktok.com/@creator_handle/video/7348291042",
      "tempFilename": "TIKTOK-7348291042-clean-architecture-tips.mp4",
      "suggestedSlug": "clean-architecture-tips",
      "extractedAt": "2026-12-05T14:00:18.000Z"
    }
  ]
}
```

---

## Fase 4: Almacenamiento, Auditoría y Guardrails CLI

Garantizar trazabilidad completa en SQLite (TypeORM) y aplicar guardrails duros en código para las operaciones de Grok Bot.

### 4.1 Entidades TypeORM (`data/extracted_media.db`)
- **`MediaItem` (`media_items`):** `id`, `platform` (`tiktok` | `instagram`), `sourceType` (`liked` | `saved`), `itemId` (único por plataforma), `authorUsername`, `description`, `videoUrl`, `tempFilename`, `status` (`extracted` | `downloaded` | `processed` | `failed`), `errorMessage`, `rawJson`, `extractedAt`, `processedAt`.
- **`ExtractionRun` (`extraction_runs`):** `id`, `platform`, `startedAt`, `finishedAt`, `status` (`running` | `completed` | `auth_required` | `failed`), `itemsFound`, `itemsDownloaded`, `errorSummary`.

### 4.2 Scripts CLI con Guardrails Duros (`src/cli/`)
- `pnpm extract:tiktok`: Ejecuta la extracción, descarga nuevos videos, actualiza SQLite y escribe `./temp/tiktok/manifest.json`.
- `pnpm write-note`: Crea notas Markdown en `/<red_social>/<categoria>/<name>-<id>.md` en modo exclusivo (`wx`, falla si ya existe), validando categoría cerrada y 3–6 tags en minúsculas con guiones.
- `pnpm cleanup -- <filename>`: Valida el nombre por regex estricta y contención de ruta dentro de `./temp/<red_social>/`, marca el registro como `processed` en SQLite, elimina el archivo temporal y retira el ítem de `manifest.json`.
- `pnpm fail -- <filename> --reason "<motivo>"`: Marca un video corrupto o ilegible como `failed` en SQLite y lo retira de `manifest.json` para evitar bucles infinitos.

### 4.3 Registro de Auditoría (`logs/audit.jsonl`)
- Cada acción relevante (inicio de corrida, estado de sesión, ítems interceptados, descargas, creación de notas, limpieza y errores) se registra como línea JSON inmutable en `logs/audit.jsonl`.

---

## Fase 5: Orquestación, Monitoreo y Expansión

1. **Bloqueo contra solapamiento (`flock`):** Evitar ejecuciones concurrentes en cron.
2. **Alertas de fallo:** Notificar vía webhook (Telegram/Discord) cuando una corrida termine en `auth_required`, `failed`, o devuelva `0` ítems en 2 corridas consecutivas con anomalía.
3. **Configuración en Crontab:**
   ```bash
   0 */2 * * * /usr/bin/flock -n /tmp/social_bot.lock xvfb-run -a /usr/bin/env pnpm --dir /ruta/proyecto extract:tiktok >> /var/log/social_bot.log 2>&1
   ```
4. **Expansión a Instagram (Iteración 2):** Reutilizar `storage/`, `media/`, `cli/`, `audit-logger` y `manifest.json`, implementando únicamente `src/platforms/instagram/` para `/api/v1/feed/saved/posts/` y `/api/v1/feed/liked/`.

---

## Riesgos y Mitigaciones

- **Expiración de sesión o desafío interactivo:** Mitigado por el flujo human-in-the-loop (`AUTH_REQUIRED` + alerta inmediata + `pnpm auth:bootstrap`) sin reintentos agresivos que provoquen bloqueo de cuenta.
- **Cambios en selectores del DOM:** Usar selectores combinados (`data-e2e`, `aria-label` y texto) y pruebas de contrato contra fixtures JSON reales.
- **Privacidad de la lista de "Me gusta":** Verificar en la configuración de TikTok que *Videos que te gustan* sea visible estando autenticado (evitar respuestas `statusCode: 10222`).
- **Pérdida de contexto del agente:** Eliminada al persistir `./temp/<red_social>/manifest.json` en disco y actualizarlo atómicamente tras cada limpieza o fallo.
