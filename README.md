# WhatAgenda

Agenda de citas por WhatsApp con IA. Un bot conectado al WhatsApp del negocio conversa con los clientes, agenda, reagenda y cancela citas, y un panel web permite ver los chats, el calendario y configurar el negocio.

**Tecnologías:** Node.js, Express + EJS, PostgreSQL, [Baileys](https://github.com/WhiskeySockets/Baileys) (WhatsApp) y [Groq](https://console.groq.com) (IA y transcripción de audios).

## Qué hace

- **Bot de WhatsApp con IA:** responde en español, agenda dentro del horario de atención, sugiere horarios libres si el que piden no está disponible y espera unos segundos para contestar varios mensajes seguidos en una sola respuesta.
- **Audios:** transcribe las notas de voz y las contesta como texto. Las imágenes, ubicaciones y otros archivos se guardan en el chat sin respuesta automática y el chat se marca para revisión.
- **Alertas:** si la IA falla, el cliente recibe un mensaje cordial ("Déjame revisarlo...") y el chat se marca con ⚠ en el panel.
- **Intervención humana:** al escribir desde el panel la IA se pausa en ese chat; al escribir desde el teléfono se pausa 2 horas y se reactiva sola.
- **Avisos y recordatorios:** el cliente recibe un WhatsApp cuando se le crea, reagenda o cancela una cita desde el panel. Antes de la cita se le pide confirmar asistencia (responde SÍ o NO; con NO la cita se cancela sola) y se le manda un recordatorio. Ambos se configuran en **Negocio**.
- **Perfil del negocio:** nombre, dirección, formas de pago, políticas y preguntas frecuentes que el bot usa para contestar.
- **Horarios y festivos:** varios rangos por día (ej. 10:00-13:00 y 15:00-19:00), horario propio por trabajador y días festivos en que no se agenda.
- **Lealtad y referidos:** se activa por cliente desde su chat (botón o comando `/lealtad`). Tras N visitas completadas, la siguiente cita lleva el descuento configurado; los clientes recomendados y quien los recomendó también reciben descuento.
- **Métricas:** citas, ingresos, faltas, citas agendadas por el bot, clientes nuevos, trabajadores y servicios más pedidos por periodo.
- **Aviso de desconexión:** si WhatsApp se desconecta, todas las páginas del panel lo muestran con un botón para reconectar.
- **Panel web:** chats en vivo, calendario (mes, semana, día y por empleado), reagendar, marcar citas como completadas o no asistidas, trabajadores, catálogo y usuarios.

## Requisitos

- Node.js 18 o superior
- PostgreSQL 13 o superior
- Una API key de Groq ([console.groq.com/keys](https://console.groq.com/keys))
- Un teléfono con el WhatsApp del negocio para vincularlo

## Instalación

1. Instala las dependencias:
   ```bash
   npm install
   ```

2. Crea la base de datos y sus tablas (desde pgAdmin o con `psql`):
   ```bash
   psql -U postgres -f db/create_database.sql
   psql -U postgres -d whatagenda -f db/schema.sql
   ```
   `schema.sql` se puede volver a ejecutar sin perder datos: crea solo lo que falta. Ejecútalo de nuevo cada vez que actualices el proyecto.

3. Copia `.env.example` a `.env` y llena los valores:

   | Variable | Descripción |
   |---|---|
   | `PORT` | Puerto del panel (por defecto 3000) |
   | `DATABASE_URL` | Conexión a PostgreSQL, ej. `postgres://postgres:contraseña@localhost:5432/whatagenda` |
   | `GROQ_API_KEY` | API key de Groq |
   | `GROQ_MODEL` | Modelo de chat (por defecto `openai/gpt-oss-20b`) |
   | `GROQ_WHISPER_MODEL` | Modelo para transcribir audios (por defecto `whisper-large-v3-turbo`) |
   | `BUSINESS_TZ` | Zona horaria del negocio (por defecto `America/Mexico_City`) |
   | `AUTH_DIR` | Carpeta donde se guarda la sesión de WhatsApp (por defecto `./auth`) |
   | `TRUST_PROXY` | Solo en servidor detrás de nginx: `loopback`. En tu computadora déjalo vacío |
   | `VAPID_SUBJECT` | Contacto para las notificaciones push, ej. `mailto:tu@correo.com` (opcional) |

4. Arranca el servidor:
   ```bash
   npm run dev     # desarrollo, se reinicia al guardar cambios
   npm start       # producción
   ```

5. Abre `http://localhost:3000`:
   - La primera vez se pide crear la cuenta de **administrador**.
   - Después aparece el QR: en el teléfono abre WhatsApp → Dispositivos vinculados → Vincular un dispositivo y escanéalo.
   - Configura el horario en **Horarios**, agrega **Trabajadores** y el **Catálogo**, y crea **Usuarios** para tu equipo.

## Roles

| Rol | Puede ver |
|---|---|
| Administrador | Todo: chats, calendario, métricas y toda la configuración (negocio, horarios, trabajadores, catálogo, lealtad y usuarios) |
| Operador | Chats y calendario |

## Pruebas

```bash
npm test
```

Prueban sin tocar la base de datos la lógica de horarios (rangos, festivos, sugerencia de horarios libres), la identificación de contactos `@lid`, las respuestas SÍ/NO, el texto que recibe la IA, los premios y las contraseñas.

## Publicar en un servidor

Recomendado: un VPS con Ubuntu (DigitalOcean, Hetzner, Vultr, etc.; 1 GB de RAM alcanza, unos 5-6 USD al mes) y un dominio apuntando a su IP. Baileys necesita un servidor que esté prendido siempre y que guarde la carpeta `auth/`, por eso no sirven los hostings "serverless".

1. **Instala lo necesario** (como usuario con sudo):
   ```bash
   sudo apt update && sudo apt install -y nginx postgresql git
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs
   sudo npm install -g pm2
   sudo apt install -y certbot python3-certbot-nginx
   ```
2. **Crea la base de datos:**
   ```bash
   sudo -u postgres psql -c "CREATE USER whatagenda WITH PASSWORD 'una-contraseña-larga';"
   sudo -u postgres psql -c "CREATE DATABASE whatagenda OWNER whatagenda;"
   ```
3. **Sube el código e instálalo:**
   ```bash
   git clone <tu-repositorio> ~/whatagenda && cd ~/whatagenda
   npm install --omit=dev
   cp .env.example .env && nano .env    # DATABASE_URL, GROQ_API_KEY y TRUST_PROXY=loopback
   psql "$(grep DATABASE_URL .env | cut -d= -f2-)" -f db/schema.sql
   ```
4. **Arráncalo con pm2** (se reinicia solo si falla o si el servidor se reinicia):
   ```bash
   pm2 start ecosystem.config.js
   pm2 save && pm2 startup    # sigue la instrucción que imprime
   ```
5. **Configura nginx y HTTPS:** copia `deploy/nginx.conf` a `/etc/nginx/sites-available/whatagenda`, cambia `tu-dominio.com`, actívalo y pide el certificado:
   ```bash
   sudo ln -s /etc/nginx/sites-available/whatagenda /etc/nginx/sites-enabled/
   sudo nginx -t && sudo systemctl reload nginx
   sudo certbot --nginx -d tu-dominio.com
   ```
6. **Programa los respaldos diarios** (base de datos + sesión de WhatsApp, guarda 14 días):
   ```bash
   chmod +x deploy/backup.sh
   crontab -e    # agrega: 0 3 * * * /home/<usuario>/whatagenda/deploy/backup.sh
   ```
7. Abre `https://tu-dominio.com`, crea el administrador y escanea el QR.

**Actualizar a una versión nueva:** `git pull && npm install --omit=dev && psql ... -f db/schema.sql && pm2 restart whatagenda`.

**Ver qué está pasando:** `pm2 logs whatagenda`.

## App en el celular (PWA) y notificaciones

El panel se puede instalar como app:

- **Android (Chrome):** abre el panel y toca *Instalar app* (o menú ⋮ → *Agregar a la pantalla principal*).
- **iPhone (Safari):** botón Compartir → *Agregar a inicio*. Las notificaciones solo funcionan con la app instalada y iOS 16.4 o superior.
- **Computadora (Chrome/Edge):** ícono de instalar en la barra de direcciones.

Para recibir avisos toca la campana 🔕 de la barra superior en cada dispositivo. Avisa cuando un chat necesita atención, cuando se crea, reagenda o cancela una cita y cuando WhatsApp se desconecta. Al cerrar sesión el dispositivo deja de recibirlos.

Requiere **HTTPS** en producción (en `localhost` funciona para probar). Las llaves VAPID se generan solas la primera vez y se guardan en la base.

## Problemas comunes

- **`la autentificación password falló para el usuario «postgres»`:** la contraseña de `DATABASE_URL` en `.env` no es correcta.
- **Cerraste la sesión desde el teléfono:** el servidor borra la sesión guardada y muestra un QR nuevo en el panel; solo vuelve a escanearlo.
- **El bot no contesta un chat:** revisa si la IA está pausada en ese chat (etiqueta junto al nombre) o si tiene la alerta ⚠.

## Estructura

```
main.js                 punto de entrada
ecosystem.config.js     configuración de pm2 (producción)
db/                     scripts SQL de la base de datos
deploy/                 nginx y respaldos para el servidor
test/                   pruebas automáticas (npm test)
src/
  ai/                   IA: prompt, herramientas, orquestador, Groq
  appointments/         disponibilidad, avisos, recordatorios y lealtad
  auth.js               usuarios, sesiones y permisos
  business.js           perfil del negocio, avisos y lealtad (configuración)
  calendar/             armado del calendario
  db/                   consultas a PostgreSQL
  routes/               páginas del panel y API
  whatsapp/             conexión, recepción y envío de mensajes
views/                  plantillas EJS
public/                 CSS y JavaScript del panel
```
