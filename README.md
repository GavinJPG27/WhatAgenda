# WhatAgenda

Agenda de citas por WhatsApp con IA. Un bot conectado al WhatsApp del negocio conversa con los clientes, agenda, reagenda y cancela citas, y un panel web permite ver los chats, el calendario y configurar el negocio.

**Tecnologías:** Node.js, Express + EJS, PostgreSQL, [Baileys](https://github.com/WhiskeySockets/Baileys) (WhatsApp) y [Groq](https://console.groq.com) (IA y transcripción de audios).

## Qué hace

- **Bot de WhatsApp con IA:** responde en español, agenda dentro del horario de atención, sugiere horarios libres si el que piden no está disponible y espera unos segundos para contestar varios mensajes seguidos en una sola respuesta.
- **Audios:** transcribe las notas de voz y las contesta como texto. Las imágenes, ubicaciones y otros archivos se guardan en el chat sin respuesta automática y el chat se marca para revisión.
- **Alertas:** si la IA falla, el cliente recibe un mensaje cordial ("Déjame revisarlo...") y el chat se marca con ⚠ en el panel.
- **Intervención humana:** al escribir desde el panel la IA se pausa en ese chat; al escribir desde el teléfono se pausa 2 horas y se reactiva sola.
- **Avisos y recordatorios:** el cliente recibe un WhatsApp cuando se le crea, reagenda o cancela una cita desde el panel, y un recordatorio 30 minutos antes.
- **Panel web:** chats en vivo, calendario (mes, semana, día y por empleado), reagendar, marcar citas como completadas o no asistidas, trabajadores con horario propio, catálogo de productos y servicios, horario del negocio y usuarios.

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
| Administrador | Todo: chats, calendario, trabajadores, catálogo, horarios y usuarios |
| Operador | Chats y calendario |

## Problemas comunes

- **`la autentificación password falló para el usuario «postgres»`:** la contraseña de `DATABASE_URL` en `.env` no es correcta.
- **Cerraste la sesión desde el teléfono:** el servidor borra la sesión guardada y muestra un QR nuevo en el panel; solo vuelve a escanearlo.
- **El bot no contesta un chat:** revisa si la IA está pausada en ese chat (etiqueta junto al nombre) o si tiene la alerta ⚠.

## Estructura

```
main.js                 punto de entrada
db/                     scripts SQL de la base de datos
src/
  ai/                   IA: prompt, herramientas, orquestador, Groq
  appointments/         disponibilidad, avisos y recordatorios
  auth.js               usuarios, sesiones y permisos
  calendar/             armado del calendario
  db/                   consultas a PostgreSQL
  routes/               páginas del panel y API
  whatsapp/             conexión, recepción y envío de mensajes
views/                  plantillas EJS
public/                 CSS y JavaScript del panel
```
