### 1. Planificación de la Rutina Operativa

Cada ejecución programada (cada X horas) debe seguir un ciclo estricto de 6 fases secuenciales. Si una fase falla de forma crítica, la rutina se detiene sin alterar el estado previo.

| Fase | Responsable | Acción | Condición de Salida |
| --- | --- | --- | --- |
| **1. Extracción y Sincronización** | Grok Bot ejecuta tu script de extracción | Lanza el script en modo interactivo (`stdout`/`stdin`) para consultar los endpoints, cruzar contra SQLite y descargar los videos nuevos en `./temp/<red_social>/`. | Script devuelve la lista de archivos nuevos (con su metadata: ID, autor, URL) o indica `0` novedades. |
| **2. Handshake OTP (Condicional)** | Grok Bot ↔ Script | Si el script emite la señal de OTP con timestamp, Grok pausa el flujo, busca en Gmail el correo posterior a ese timestamp, extrae el código de 6 dígitos y lo inyecta por terminal. | Sesión autenticada y reanudación automática de la Fase 1. Si falla tras 2 intentos, abortar rutina y notificar. |
| **3. Análisis Individual** | Grok Bot | Procesa **un video a la vez** de la carpeta temporal siguiendo el orden entregado por el script. Extrae título, sinopsis, características, puntos clave, tags y categoría principal. | Objeto de análisis completo en memoria para ese video específico. |
| **4. Escritura Inmutable** | Grok Bot (vía tu script de escritura o creación exclusiva) | Genera el archivo `.md` dentro de `/<red_social>/<categoria>/` en la carpeta de Git usando la plantilla de Obsidian. | Confirmación de creación de archivo nuevo (nunca sobrescritura). |
| **5. Cierre y Limpieza** | Grok Bot ejecuta tu script de borrado | Invoca el script de cierre pasando el nombre exacto `<SOCIALMEDIA>-<id>-<title>.ext`. El script registra el ID en SQLite y elimina el video temporal. | Confirmación `OK` de SQLite + archivo temporal inexistente. |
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

* **Alcance cerrado:** Solo analiza los videos listados explícitamente en la salida de la ejecución actual. Ignora cualquier otro archivo en el sistema.
* **Prohibición de edición retroactiva:** Nunca abrir, leer ni modificar notas `.md` existentes en la bóveda de Obsidian, incluso si detecta un error o un video duplicado.
* **Integridad de nombres:** Prohibido renombrar, mover o alterar los archivos de video dentro de `./temp/`.
* **Atomicidad por video:** No borrar el video temporal antes de confirmar que la nota `.md` fue creada y guardada correctamente. Orden obligatorio: *Analizar → Crear Nota → Ejecutar Script de Limpieza*.
* **Taxonomía cerrada de categorías:** Obligar al bot a elegir **una sola categoría principal** de una lista predefinida (por ejemplo: `programacion`, `negocios`, `finanzas`, `ia`, `productividad`, `diseno`, `salud`, `otros`) en minúsculas, sin tildes ni espacios. Esto evita la fragmentación de carpetas (`/Programación`, `/programacion`, `/dev`, `/codigo`).
* **Fidelidad de metadatos:** El creador y el enlace del video deben copiarse textualmente de la metadata entregada por el script de extracción; nunca inferirlos del audio o del texto en pantalla.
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
> 1. Ejecuta el script de extracción proporcionado. Si emite una señal de OTP con timestamp, consulta Gmail para obtener el código de 6 dígitos recibido después de ese timestamp e ingrésalo por terminal.
> 2. Recibe la lista de videos descargados en la carpeta temporal junto con sus metadatos (ID, creador, enlace).
> 3. Procesa cada video de uno en uno:
> * Analiza el contenido y genera una nota Markdown en la ruta `/<red_social>/<categoria>/<id>-<slug>.md`.
> * La nota debe incluir obligatoriamente: Título, Tags (3 a 6, en minúsculas con guiones), Características, Puntos importantes, Sinopsis, Creador y Enlace original.
> * Usa únicamente una categoría principal de esta lista cerrada: `[programacion, negocios, finanzas, ia, productividad, diseno, salud, otros]`.
> * Solo después de confirmar que la nota fue creada con éxito, ejecuta el script de limpieza pasando el nombre exacto del archivo de video.
> 
> 
> 
> 
> **Prohibiciones absolutas (Guardrails):**
> * **NUNCA** edites, sobrescribas, muevas ni borres archivos `.md` ya existentes en la carpeta de Git. Solo puedes crear archivos nuevos durante la rutina.
> * **NUNCA** renombres, muevas ni modifiques los archivos de video descargados.
> * **NUNCA** elimines videos usando comandos del sistema (`rm`, `del`, etc.); el borrado debe hacerse exclusivamente mediante el script de limpieza provisto.
> * **NUNCA** analices archivos fuera de la lista provista en la ejecución actual ni inventes enlaces o nombres de creadores.
> * Si un video no puede analizarse o un archivo destino ya existe, detén el procesamiento de ese ítem, registra el motivo en el log y continúa con el siguiente sin alterar archivos previos.
> 
>
