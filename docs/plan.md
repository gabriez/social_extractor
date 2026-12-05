### 1. Planificación de la Rutina Operativa

Cada ejecución programada (cada X horas) debe seguir un ciclo estricto de 6 fases secuenciales. Si una fase falla de forma crítica, la rutina se detiene sin alterar el estado previo.

| Fase | Responsable | Acción | Condición de Salida |
| --- | --- | --- | --- |
| **1. Extracción y Sincronización** | Grok Bot ejecuta el script de extracción (TypeScript) | Lanza el script para consultar los endpoints autenticados, cruzar contra SQLite (TypeORM), descargar los videos nuevos en `./temp/<red_social>/` y generar el manifiesto temporal `./temp/<red_social>/manifest.json` con la lista y metadata exacta (ID, autor, URL, nombre de archivo). | Archivo `./temp/<red_social>/manifest.json` creado/actualizado con los ítems pendientes (o lista vacía `0` novedades). Si la sesión expiró o hay desafío manual, aborta con estado `AUTH_REQUIRED`. |
| **2. Handshake OTP (Condicional)** | Grok Bot ↔ Script | Si el script emite una solicitud de OTP con timestamp (2FA por correo), Grok pausa el flujo, busca en Gmail el correo posterior a ese timestamp, extrae el código de 6 dígitos y lo inyecta por `stdin`. Para captchas o bloqueos manuales no se automatiza: se aborta para intervención humana. | Sesión autenticada y reanudación automática de la Fase 1. Si falla tras 2 intentos o requiere intervención manual, abortar rutina y notificar. |
| **3. Análisis Individual** | Grok Bot | Lee `./temp/<red_social>/manifest.json` como fuente única de verdad y procesa **un video a la vez** siguiendo el orden del manifiesto. Extrae título, sinopsis, características, puntos clave, tags y categoría principal. | Objeto de análisis completo en memoria para ese video específico. |
| **4. Escritura Inmutable** | Grok Bot (vía script de escritura exclusiva) | Genera el archivo `.md` dentro de `/<red_social>/<categoria>/<name>-<id>.md` en la carpeta de Git usando la plantilla de Obsidian y copiando creador y URL directamente desde `manifest.json`. | Confirmación de creación de archivo nuevo (modo exclusivo `wx`, nunca sobrescritura). |
| **5. Cierre y Limpieza** | Grok Bot ejecuta el script de borrado | Invoca el script de cierre pasando el nombre exacto `<SOCIALMEDIA>-<id>-<title>.ext`. El script marca el ID como `processed` en SQLite, elimina el video temporal y retira el ítem de `./temp/<red_social>/manifest.json`. | Confirmación `OK` de SQLite + archivo temporal inexistente + manifiesto actualizado. |
| **6. Versionado (Git)** | Grok Bot o script final | Al terminar toda la cola, ejecuta `git status` para verificar que solo hay archivos nuevos (`Untracked`), hace commit con el conteo de notas creadas y sube al remoto. | Repositorio limpio y sincronizado. |

---

### 2. Guardrails de Actuación

Para evitar que el LLM alucine comandos, modifique notas antiguas o borre archivos equivocados, divide los límites en dos capas: **guardrails de entorno** (que el bot físicamente no puede violar) y **guardrails de instrucción** (reglas de conducta).

#### A. Guardrails Duros (Controlados por tu código y permisos)

* **Aislamiento de borrado:** El bot **no tiene permiso** para usar `rm`, `unlink`, `mv` ni `rename` sobre la carpeta temporal. La única vía permitida para eliminar un video es invocar tu script de limpieza.
* **Escritura solo de creación (Append-Only):** El mecanismo que crea notas en el repositorio de Git debe abrir archivos en modo exclusivo (`x` / fail-if-exists). Si el archivo ya existe, debe devolver error y rechazar la operación.
* **Validación de nombres estricta:** Tu script de limpieza debe validar por regex que el archivo recibido cumple exactamente con `<SOCIALMEDIA>-<id>-<title>.<ext>` y reside dentro de `./temp/`. Si el nombre fue alterado o apunta fuera de la carpeta, aborta.
* **Protección de Git:** Antes del commit automático, valida con `git diff --name-only` que haya **cero archivos modificados o eliminados**; solo deben existir archivos nuevos en `git ls-files --others`. Si detecta ediciones a archivos viejos, aborta el commit y revierte (`git checkout -- .`).

#### B. Guardrails de Comportamiento (Reglas para el Grok Bot)

* **Alcance cerrado:** Solo analiza los videos listados explícitamente en `./temp/<red_social>/manifest.json`. Ignora cualquier otro archivo en el sistema.
* **Prohibición de edición retroactiva:** Nunca abrir, leer ni modificar notas `.md` existentes en la bóveda de Obsidian, incluso si detecta un error o un video duplicado.
* **Integridad de nombres:** Prohibido renombrar, mover o alterar los archivos de video dentro de `./temp/`, así como editar manualmente `./temp/<red_social>/manifest.json`.
* **Atomicidad por video:** No borrar el video temporal antes de confirmar que la nota `.md` fue creada y guardada correctamente. Orden obligatorio: *Leer `manifest.json` → Analizar → Crear Nota → Ejecutar Script de Limpieza*.
* **Taxonomía cerrada de categorías:** Obligar al bot a elegir **una sola categoría principal** de una lista predefinida (por ejemplo: `programacion`, `negocios`, `finanzas`, `ia`, `productividad`, `diseno`, `salud`, `otros`) en minúsculas, sin tildes ni espacios. Esto evita la fragmentación de carpetas (`/Programación`, `/programacion`, `/dev`, `/codigo`).
* **Fidelidad de metadatos:** El creador y el enlace del video deben copiarse textualmente desde `./temp/<red_social>/manifest.json`; nunca confiar en memoria conversacional (`stdout` previo) ni inferirlos del audio o del texto en pantalla.
* **Tags para Obsidian:** Limitar a 3–6 tags por nota, en minúsculas y usando guiones medios (`#machine-learning`, no `#Machine Learning`), para mantener limpio el grafo de relaciones.

---

### 3. Protocolo de Casos Borde y Fallos

Define explícitamente qué debe hacer el bot cuando algo se sale del camino feliz para que no improvise:

* **Video corrupto, sin audio o ilegible:** No intentar repararlo ni renombrarlo. Omitir la creación de la nota, registrar el fallo en el log de la rutina y **no** llamar al script de borrado (o marcarlo con un estado `FAILED` en SQLite para revisión manual) para evitar bucles infinitos en la siguiente ejecución.
* **OTP no recibido tras 60 segundos:** No reintentar el login en bucle (provoca bloqueo temporal de TikTok). Abortar la rutina limpia y emitir una alerta de fallo de sesión.
* **Video con múltiples temas:** Asignar la carpeta de la categoría dominante según el propósito principal del video y enviar los temas secundarios exclusivamente al campo `tags` de Obsidian.
* **Interrupción a mitad de la rutina:** Como cada video se marca y borra individualmente al terminar su nota, la siguiente ejecución retomará automáticamente solo los videos que quedaron pendientes en `./temp/` o fuera de SQLite.

---

### 4. Base de System Prompt (Guardrails listos para tu Grok Bot)

Puedes usar este bloque como base de las instrucciones del sistema de tu bot:

> Eres un asistente autónomo de análisis y archivo de contenido de redes sociales para una bóveda de Obsidian versionada en Git.
> **Flujo obligatorio por rutina:**
> 1. Ejecuta el script de extracción proporcionado. Si emite una señal de OTP con timestamp, consulta Gmail para obtener el código de 6 dígitos recibido después de ese timestamp e ingrésalo por terminal. Si devuelve estado `AUTH_REQUIRED`, aborta la rutina e informa al usuario.
> 2. Lee el archivo temporal `./temp/<red_social>/manifest.json`, que contiene la lista exacta de videos descargados junto con sus metadatos (ID, creador, enlace original, nombre de archivo).
> 3. Procesa cada video de uno en uno consultando sus metadatos directamente desde `manifest.json`:
> * Analiza el contenido y genera una nota Markdown en la ruta `/<red_social>/<categoria>/<name>-<id>.md` (donde `<name>` es un slug legible en minúsculas con guiones y `<id>` es el identificador exacto del video).
> * La nota debe incluir obligatoriamente: Título, Tags (3 a 6, en minúsculas con guiones), Características, Puntos importantes, Sinopsis, Creador y Enlace original (copiados textualmente desde `manifest.json`).
> * Usa únicamente una categoría principal de esta lista cerrada: `[programacion, negocios, finanzas, ia, productividad, diseno, salud, otros]`.
> * Solo después de confirmar que la nota fue creada con éxito, ejecuta el script de limpieza pasando el nombre exacto del archivo de video.
>
> **Prohibiciones absolutas (Guardrails):**
> * **NUNCA** edites, sobrescribas, muevas ni borres archivos `.md` ya existentes en la carpeta de Git. Solo puedes crear archivos nuevos durante la rutina.
> * **NUNCA** renombres, muevas ni modifiques los archivos de video descargados ni edites manualmente `manifest.json`.
> * **NUNCA** elimines videos usando comandos del sistema (`rm`, `del`, etc.); el borrado debe hacerse exclusivamente mediante el script de limpieza provisto.
> * **NUNCA** analices archivos fuera de `./temp/<red_social>/manifest.json` ni inventes enlaces o nombres de creadores.
> * Si un video no puede analizarse o un archivo destino ya existe, detén el procesamiento de ese ítem, registra el motivo en el log y continúa con el siguiente sin alterar archivos previos.
> 
>
