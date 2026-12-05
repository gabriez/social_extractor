Aquí tienes el plan de ejecución estructurado por fases para construir, probar y desplegar el bot de extracción cada 2 horas (empezando por TikTok y dejando la arquitectura lista para acoplar Instagram).

---

### Fase 1: Preparación del Entorno y Dependencias

El objetivo es montar un entorno limpio en Linux que pase desapercibido ante los sistemas anti-bot (sin huellas de `webdriver` ni modo headless tradicional).

| Tarea | Especificación Técnica | Entregable / Validación |
| --- | --- | --- |
| **1.1 Servidor Gráfico Virtual** | Instalar `xvfb` (`sudo apt install xvfb`) para ejecutar Chromium con `headless=False` en memoria. | Comando `xvfb-run -a chromium --version` funcional. |
| **1.2 Stack de Navegación** | Instalar `patchright` (fork indetectable de Playwright) y descargar su binario de Chromium. | Script base abre `bot.sannysoft.com` sin alertas rojas. |
| **1.3 Servicios de Validación** | Configurar **Contraseña de Aplicación** en Gmail (IMAP) y crear cuenta/API Key en **SadCaptcha** (o CapSolver). | Script aislado lee el último correo de prueba vía `imaplib`. |
| **1.4 Estructura del Proyecto** | Separar módulos: `auth.py` (login/captcha/OTP), `extractor.py` (intercepción de red), `storage.py` (DB) y `main.py`. | Repositorio organizado con variables en `.env`. |

---

### Fase 2: Módulo de Autenticación Autónoma (`auth.py`)

Construir el flujo de inicio de sesión usando un directorio de perfil persistente (`./browser_profile`) para evitar logins repetitivos cada 2 horas.

1. **Verificación de estado:** Al arrancar, navegar a `/foryou` y comprobar si el botón `[data-e2e="top-login-button"]` está ausente. Si hay sesión activa, saltar directamente a la Fase 3.
2. **Inyección de credenciales:** Si no hay sesión, navegar a `/login/phone-or-email/email`, rellenar usuario/contraseña con retrasos humanos (`type` con `delay=80ms`) y enviar.
3. **Manejo del Captcha:** Esperar 3 segundos post-submit y ejecutar `solver.solve_captcha_if_present()`.
4. **Manejo de 2FA / OTP por correo:**
* Detectar si aparece el campo de código de 6 dígitos en el DOM.
* Esperar 12 segundos, consultar IMAP filtrando por `(FROM "tiktok.com")` y extraer el código mediante regex (`\b\d{6}\b`).
* Ingresar el código y volver a invocar el verificador de captcha por si salta una segunda validación.


5. **Persistencia:** Esperar confirmación de redirección al feed para asegurar que Chromium escriba `sessionid`, `ttwid` y `msToken` en disco.

---

### Fase 3: Motor de Extracción e Intercepción (`extractor.py`)

Capturar el tráfico interno firmado por el propio JS de TikTok sin calcular `X-Bogus` ni `X-Gnarly` manualmente.

* **Listeners de Red:** Registrar `page.on("response")` filtrando respuestas `200 OK` de:
* `/api/favorite/item_list/` (Videos con Me gusta)
* `/api/user/collect/item_list/` (Videos guardados / Destacados)


* **Disparo de peticiones y paginación:**
1. Navegar al perfil (`[https://www.tiktok.com/@tu_usuario](https://www.tiktok.com/@tu_usuario)`).
2. Hacer clic en la pestaña **Me gusta** y ejecutar scroll progresivo hacia abajo (`window.scrollBy`).
3. Hacer clic en la pestaña **Favoritos** y repetir el scroll.


* **Corte temprano (Stop Condition):** En cada respuesta JSON interceptada (`itemList`), comparar los `item["id"]` contra los ya guardados en la base de datos. En cuanto aparezca un bloque donde todos los IDs ya existan, detener el scroll de esa pestaña para ahorrar tiempo y ancho de banda.

---

### Fase 4: Almacenamiento y Deduplicación (`storage.py`)

Evitar duplicados entre ejecuciones de cada 2 horas y normalizar los datos para que sirvan tanto para TikTok como para Instagram.

* **Motor:** SQLite (`extracted_media.db`) — ligero, sin servidor y suficiente para miles de registros.
* **Esquema mínimo de tabla `items`:**
* `platform` (`tiktok` | `instagram`)
* `source_type` (`liked` | `saved`)
* `item_id` (TEXT UNIQUE — ID nativo del video/post)
* `author_username` (TEXT)
* `description` (TEXT)
* `video_url` (TEXT)
* `raw_json` (TEXT — respaldo completo del payload por si necesitas metadatos extra luego)
* `extracted_at` (TIMESTAMP)



---

### Fase 5: Orquestación, Monitoreo y Cron (Producción)

Automatizar la ejecución periódica y blindar el bot ante fallos silenciosos.

1. **Lockfile (`flock`):** Evitar que dos instancias se solapen si una ejecución tarda más de lo normal.
2. **Alertas de fallo:** Si tras ejecutar `auth.py` el bot sigue sin sesión o devuelve `0` ítems en ambas listas por 2 ejecuciones seguidas, enviar notificación vía webhook a un bot de Telegram o Discord.
3. **Configuración en Crontab:**
```bash
0 */2 * * * /usr/bin/flock -n /tmp/social_bot.lock xvfb-run -a /ruta/venv/bin/python /ruta/proyecto/main.py >> /var/log/social_bot.log 2>&1

```


4. **Expansión a Instagram (Iteración 2):** Reutilizar `browser_profile`, `obtener_codigo_email()` (cambiando el remitente a `instagram.com`) y `storage.py`, añadiendo únicamente el interceptor para `/api/v1/feed/saved/posts/` y `/api/v1/feed/liked/`.

---

### Riesgos y Mitigaciones a considerar antes de empezar

* **IP bloqueada o reputación baja (especialmente si usas VPS o ISP con CGNAT):** Si TikTok bloquea el login con *"Too many attempts"*, configura un proxy residencial rotativo o fijo (`proxy={"server": "..."}` en `launch_persistent_context`) únicamente para la fase de login.
* **Cambios en selectores del DOM:** TikTok cambia ocasionalmente los atributos `data-e2e`. Usa selectores combinados o de texto/aria-label como respaldo para las pestañas del perfil.
* **Privacidad de la lista de "Me gusta":** Asegúrate en la configuración de privacidad de tu cuenta de TikTok que la lista de *Videos que te gustan* sea visible al menos para ti estando logueado (por defecto lo es, pero verifica que el endpoint devuelva `itemList` y no un código de estado `statusCode: 10222` de privacidad).
