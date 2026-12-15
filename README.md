# WhatAgenda

WhatAgenda conecta el WhatsApp de un negocio con un asistente que agenda citas. Los clientes escriben como lo harían con una persona ("¿tienes lugar el viernes en la tarde?") y el bot revisa el horario, propone opciones y deja la cita guardada. El equipo del negocio trabaja desde un panel web donde ve las conversaciones, el calendario y la configuración, y puede entrar a un chat en cualquier momento para contestar en persona.

Está pensado para negocios que reciben sus citas por WhatsApp, como barberías, consultorios o estéticas.

## Qué puede hacer

El bot contesta en español, solo agenda dentro del horario del negocio y, si el horario que piden está ocupado, ofrece los más cercanos. Cuando un cliente manda varios mensajes seguidos, espera unos segundos y contesta todo junto en lugar de responder cada uno. También entiende notas de voz: las transcribe y las contesta como si fueran texto.

Si alguien del equipo escribe desde el panel, el bot deja de contestar en ese chat hasta que se reactive. Si contestan desde el teléfono del negocio, se pausa dos horas y vuelve solo. Cuando la IA falla por cualquier motivo, el cliente recibe un mensaje de "déjame revisarlo" y el chat queda marcado para que alguien lo atienda.

Además:

- Avisa al cliente por WhatsApp cuando se crea, cambia o cancela su cita, le pide confirmar asistencia (responde SÍ o NO) y le manda un recordatorio antes.
- Permite varios horarios por día (por ejemplo de 10 a 1 y de 3 a 7), horario propio para cada trabajador y días festivos.
- Tiene un programa de lealtad que se activa cliente por cliente: después de cierto número de visitas, la siguiente lleva descuento. También da descuento a quien recomienda y al recomendado.
- Muestra métricas del periodo: citas, ingresos, faltas, cuántas agendó el bot, clientes nuevos y servicios más pedidos.
- El panel se instala en el celular como app y manda notificaciones cuando algo necesita atención.

## Cómo está hecho

Es una aplicación de Node.js con Express. Las páginas del panel se arman en el servidor con EJS, y el JavaScript del navegador está escrito sin frameworks. Los datos viven en PostgreSQL.

La conexión con WhatsApp usa [Baileys](https://github.com/WhiskeySockets/Baileys), que se comporta como WhatsApp Web: se vincula escaneando un QR y no necesita la API oficial de Meta. La parte de IA corre en [Groq](https://console.groq.com), tanto el modelo de chat como Whisper para las notas de voz. Para las fechas usamos Luxon, porque todo el manejo de horarios depende de la zona horaria del negocio.

Las actualizaciones en vivo del panel (mensajes nuevos, citas, estado de WhatsApp) llegan por Server-Sent Events, y las notificaciones al celular usan Web Push con llaves VAPID. En producción corre con pm2 detrás de nginx.

Dependencias principales: `express`, `ejs`, `pg`, `@whiskeysockets/baileys`, `groq-sdk`, `luxon`, `web-push`, `qrcode` y `pino`. Las pruebas usan `node:test`, que ya viene con Node.

## Arquitectura

Todo corre en un solo proceso: el servidor web, la conexión con WhatsApp y las tareas que mandan recordatorios. Los módulos se avisan entre sí a través de un `EventEmitter` (`src/realtime/hub.js`); por ahí pasa, por ejemplo, el aviso de que llegó un mensaje para que el panel lo muestre sin recargar.

```mermaid
flowchart LR
    subgraph Fuera["Fuera del servidor"]
        Cliente["Clientes en WhatsApp"]
        Panel["Panel web / app"]
        Groq["Groq"]
    end

    subgraph Node["Proceso de Node"]
        Socket["whatsapp/socket.js"]
        Handlers["whatsapp/handlers.js"]
        Orq["ai/orchestrator.js"]
        Citas["appointments/"]
        Hub(("hub"))
        Web["Express"]
        Push["push.js"]
    end

    DB[("PostgreSQL")]
    Auth[/"carpeta auth"/]

    Cliente <--> Socket
    Socket --> Handlers --> Orq
    Orq <--> Groq
    Orq --> Citas --> DB
    Handlers --> DB
    Socket <--> Auth
    Handlers & Orq & Socket --> Hub --> Web
    Web <--> Panel
    Web --> DB
    Handlers & Orq & Socket --> Push --> Panel
```

A grandes rasgos, el código se reparte así:

- `src/whatsapp/` recibe y envía mensajes y mantiene viva la conexión.
- `src/ai/` arma el contexto para el modelo, le pasa las herramientas disponibles y ejecuta la que elija.
- `src/appointments/` tiene las reglas del negocio: si un horario está libre, cuándo mandar avisos y cómo funcionan los premios.
- `src/db/` son las consultas SQL, un archivo por tabla.
- `src/routes/` separa las páginas del panel (`dashboard.js`) de la API en JSON (`api.js`).

## Qué pasa cuando llega un mensaje

```mermaid
sequenceDiagram
    participant C as Cliente
    participant H as handlers.js
    participant O as orchestrator.js
    participant G as Groq
    participant DB as PostgreSQL

    C->>H: Mensaje o nota de voz
    H->>DB: Guarda el mensaje
    alt Responde SI o NO a una confirmación
        H->>DB: Confirma o cancela la cita
        H->>C: Respuesta fija, sin IA
    else La IA está activa en el chat
        Note over H: Espera 5 segundos por si llegan más mensajes
        H->>O: Procesa la conversación
        O->>DB: Historial, citas, horario, catálogo y perfil
        O->>G: Conversación más herramientas
        G-->>O: Herramienta elegida
        O->>DB: Crea, cambia o cancela la cita si aplica
        O-->>H: Texto de respuesta
        H->>C: Respuesta del bot
    end
```

Cuando el contacto escribe con una nota de voz, primero se transcribe con Whisper y a partir de ahí se trata igual que un texto.

Al modelo no lo dejamos contestar libremente: siempre tiene que elegir una de estas herramientas, y el código valida lo que pide antes de tocar la base de datos.

- `reply_text`: contesta una pregunta.
- `ask_clarification`: pide un dato que falta (fecha, servicio, trabajador).
- `create_appointment`, `reschedule_appointment`, `cancel_appointment`: manejan las citas.
- `confirm_attendance`: registra si el cliente va a asistir.

Antes de guardar una cita, `checkAvailability()` revisa que no sea en el pasado ni en día festivo, que quepa completa dentro de un horario y que el trabajador esté libre. Si algo falla, regresa el motivo y el bot lo usa para explicarle al cliente y ofrecerle otras horas.

## Base de datos

```mermaid
erDiagram
    contacts ||--o{ messages : ""
    contacts ||--o{ appointments : ""
    contacts ||--o{ rewards : ""
    workers |o--o{ appointments : ""
    appointments ||--o{ appointment_items : ""
    catalog_items |o--o{ appointment_items : ""
    users ||--o{ sessions : ""
    users ||--o{ push_subscriptions : ""
```

- `contacts`: cada cliente de WhatsApp. Guarda si la IA está activa o pausada, si necesita atención, su progreso de lealtad y quién lo recomendó.
- `messages`: el historial de cada chat, con quién lo escribió (cliente, bot o persona del equipo).
- `appointments`: las citas, con su estado (`confirmed`, `cancelled`, `completed`, `no_show`), el trabajador y si el cliente ya confirmó.
- `appointment_items` y `catalog_items`: los productos y servicios de cada cita.
- `workers`: trabajadores, con un horario propio opcional.
- `rewards`: descuentos ganados por lealtad o por recomendar.
- `users`, `sessions` y `push_subscriptions`: cuentas del panel, sesiones abiertas y dispositivos con notificaciones.
- `settings`: configuración en JSON (horario, festivos, datos del negocio, avisos, lealtad y llaves de notificaciones).

El archivo `db/schema.sql` se puede correr las veces que haga falta: solo crea lo que no existe. Conviene correrlo cada vez que se actualiza el proyecto.

## Citas y avisos

Toda cita nace como `confirmed`. Desde ahí se puede reagendar, cancelar o, una vez que pasó, marcar como completada o como "no asistió". Si el cliente responde NO a la confirmación, se cancela sola.

```mermaid
stateDiagram-v2
    [*] --> confirmed
    confirmed --> confirmed: reagendada
    confirmed --> cancelled
    confirmed --> completed
    confirmed --> no_show
```

Cada minuto el servidor revisa qué avisos toca mandar. Por defecto, la confirmación sale 24 horas antes y el recordatorio 30 minutos antes; las dos cosas se ajustan en Configuración, Negocio.

## Lealtad y referidos

La lealtad no está activa para todos: se prende por cliente desde su chat, con un botón o escribiendo `/lealtad` (ese comando no le llega al cliente). Cada cita completada suma una visita, y al llegar al número configurado se genera un descuento para la siguiente.

Para los referidos, desde el chat de un cliente nuevo se indica quién lo recomendó. El nuevo recibe un descuento de bienvenida y quien lo recomendó recibe el suyo cuando el nuevo completa su primera cita. Los descuentos se apartan para la siguiente cita del cliente y, si esa cita se cancela, vuelven a quedar disponibles.

## Estructura de carpetas

```
main.js                 punto de entrada
ecosystem.config.js     configuración de pm2
db/                     creación de la base y tablas
deploy/                 configuración de nginx y script de respaldos
test/                   pruebas
src/
  index.js              arranca el servidor, WhatsApp y los recordatorios
  config.js             variables de entorno
  auth.js               contraseñas, sesiones y permisos
  business.js           datos del negocio, avisos y lealtad
  push.js               notificaciones al celular
  ai/                   prompt, herramientas y llamada a Groq
  appointments/         disponibilidad, avisos y lealtad
  calendar/             vistas del calendario
  db/                   consultas a PostgreSQL
  realtime/             eventos internos
  routes/               páginas y API
  whatsapp/             conexión, recepción y envío
views/                  plantillas EJS
public/                 CSS, JavaScript, íconos, manifest y service worker
```

## Instalación

Necesitas Node.js 18 o más reciente, PostgreSQL 13 o más reciente, una API key de Groq ([console.groq.com/keys](https://console.groq.com/keys)) y el teléfono con el WhatsApp del negocio.

1. Instala las dependencias:
   ```bash
   npm install
   ```

2. Crea la base de datos y las tablas, desde pgAdmin o con `psql`:
   ```bash
   psql -U postgres -f db/create_database.sql
   psql -U postgres -d whatagenda -f db/schema.sql
   ```

3. Copia `.env.example` a `.env` y llénalo:

   | Variable | Para qué sirve |
   |---|---|
   | `PORT` | Puerto del panel. Si no se pone, 3000 |
   | `DATABASE_URL` | Conexión a PostgreSQL, por ejemplo `postgres://postgres:contraseña@localhost:5432/whatagenda` |
   | `GROQ_API_KEY` | Tu API key de Groq |
   | `GROQ_MODEL` | Modelo de chat. Por defecto `openai/gpt-oss-20b` |
   | `GROQ_WHISPER_MODEL` | Modelo para notas de voz. Por defecto `whisper-large-v3-turbo` |
   | `BUSINESS_TZ` | Zona horaria del negocio. Por defecto `America/Mexico_City` |
   | `AUTH_DIR` | Dónde se guarda la sesión de WhatsApp. Por defecto `./auth` |
   | `TRUST_PROXY` | Ponlo en `loopback` si el servidor está detrás de nginx; si no, déjalo vacío |
   | `VAPID_SUBJECT` | Opcional. Un contacto para las notificaciones, como `mailto:tu@correo.com` |

4. Arranca el servidor:
   ```bash
   npm run dev     # mientras desarrollas, se reinicia al guardar
   npm start       # en producción
   ```

5. Entra a `http://localhost:3000`. La primera vez te pide crear la cuenta de administrador y luego muestra el QR. En el teléfono ve a WhatsApp, Dispositivos vinculados, Vincular un dispositivo, y escanéalo. Después llena la sección de Configuración: datos del negocio, horarios, trabajadores, productos y servicios, y usuarios para tu equipo.

## Usuarios

Hay dos tipos de cuenta. El administrador ve todo, incluida la configuración y las métricas. El operador solo ve los chats y el calendario, que es lo que necesita quien atiende el día a día.

Las contraseñas se guardan con scrypt y las sesiones duran 7 días. El archivo `.env` y la carpeta `auth/` tienen datos sensibles y ya están en `.gitignore`; no los subas al repositorio.

## Pruebas

```bash
npm test
```

No necesitan base de datos. Revisan sobre todo la lógica de horarios (rangos, festivos y sugerencias), cómo se identifican los contactos, las respuestas SÍ y NO, el texto que recibe la IA, los premios y las contraseñas.

## Instalar el panel en el celular

El panel funciona como una app web: no está en la Play Store ni en la App Store, se instala desde el navegador.

- En Android, abre el panel en Chrome y en el menú elige "Instalar app".
- En iPhone, ábrelo en Safari, toca Compartir y luego "Agregar a inicio". Para recibir notificaciones hay que abrirlo desde ese ícono y tener iOS 16.4 o más reciente.
- En la computadora, Chrome y Edge muestran un botón de instalar en la barra de direcciones.

Las notificaciones se activan con la campana de la barra superior, una vez en cada dispositivo. Llegan cuando un chat necesita atención, cuando se crea, cambia o cancela una cita y cuando WhatsApp se desconecta. Al cerrar sesión, ese dispositivo deja de recibirlas.

Todo esto necesita HTTPS, salvo en `localhost`.

## Publicarlo en un servidor

Baileys necesita estar conectado todo el tiempo y conservar la carpeta `auth/`, así que hace falta un servidor que no se apague. Los hostings que se duermen cuando no hay visitas (como el plan gratis de Render) o las funciones serverless no sirven. Opciones que sí funcionan:

- Oracle Cloud tiene un plan gratuito permanente con máquinas ARM más que suficientes. Pide tarjeta para verificar la cuenta.
- Google Cloud ofrece una e2-micro gratis con 1 GB de RAM; alcanza si le agregas swap.
- Un VPS de pago (Hetzner, DigitalOcean, Vultr) cuesta alrededor de 5 dólares al mes.

Para el dominio puedes usar un subdominio gratis de [DuckDNS](https://www.duckdns.org).

```mermaid
flowchart LR
    Usuarios -- HTTPS --> nginx
    nginx --> pm2["pm2: node main.js"]
    pm2 --> DB[("PostgreSQL")]
    pm2 --> Auth[/"carpeta auth"/]
    cron["cron diario"] --> DB & Auth
```

Los pasos en Ubuntu:

1. Instala lo necesario:
   ```bash
   sudo apt update && sudo apt install -y nginx postgresql git
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs
   sudo npm install -g pm2
   sudo apt install -y certbot python3-certbot-nginx
   ```

2. Crea la base de datos:
   ```bash
   sudo -u postgres psql -c "CREATE USER whatagenda WITH PASSWORD 'una-contraseña-larga';"
   sudo -u postgres psql -c "CREATE DATABASE whatagenda OWNER whatagenda;"
   ```

3. Baja el código e instálalo:
   ```bash
   git clone <tu-repositorio> ~/whatagenda && cd ~/whatagenda
   npm install --omit=dev
   cp .env.example .env && nano .env    # DATABASE_URL, GROQ_API_KEY y TRUST_PROXY=loopback
   psql "$(grep DATABASE_URL .env | cut -d= -f2-)" -f db/schema.sql
   ```

4. Arráncalo con pm2, que lo reinicia si se cae o si se reinicia el servidor:
   ```bash
   pm2 start ecosystem.config.js
   pm2 save && pm2 startup    # sigue la instrucción que imprime
   ```

5. Copia `deploy/nginx.conf` a `/etc/nginx/sites-available/whatagenda`, cambia `tu-dominio.com` por tu dominio y saca el certificado:
   ```bash
   sudo ln -s /etc/nginx/sites-available/whatagenda /etc/nginx/sites-enabled/
   sudo nginx -t && sudo systemctl reload nginx
   sudo certbot --nginx -d tu-dominio.com
   ```

6. Programa el respaldo diario de la base y de la sesión de WhatsApp (guarda los últimos 14 días):
   ```bash
   chmod +x deploy/backup.sh
   crontab -e    # agrega: 0 3 * * * /home/<usuario>/whatagenda/deploy/backup.sh
   ```

7. Entra a `https://tu-dominio.com`, crea el administrador y escanea el QR.

Para actualizar después:

```bash
git pull && npm install --omit=dev && psql "$(grep DATABASE_URL .env | cut -d= -f2-)" -f db/schema.sql && pm2 restart whatagenda
```

Los logs se ven con `pm2 logs whatagenda`.
