const path = require('path');
const express = require('express');
const config = require('./config');
const auth = require('./auth');
const whatsapp = require('./whatsapp/socket');
const { handleIncomingMessage, repairLidContacts } = require('./whatsapp/handlers');
const { startReminders } = require('./appointments/notify');
const { initPush } = require('./push');
const dashboardRoutes = require('./routes/dashboard');
const apiRoutes = require('./routes/api');

function createApp() {
  const app = express();
  if (config.trustProxy) app.set('trust proxy', config.trustProxy);
  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, '..', 'views'));
  app.use(express.json());
  app.use(express.urlencoded({ extended: false }));
  app.use(express.static(path.join(__dirname, '..', 'public')));
  app.use(auth.loadUser);
  app.use('/api', auth.requireAuth, apiRoutes);
  app.use('/', dashboardRoutes);

  app.use((err, req, res, next) => {
    console.error('[whatagenda] Error en request:', err);
    if (req.originalUrl.startsWith('/api/')) {
      res.status(500).json({ error: 'Error interno del servidor' });
    } else {
      res.status(500).send('Ocurrio un error interno. Revisa la consola del servidor.');
    }
  });

  return app;
}

async function main() {
  console.log(`[whatagenda] Iniciando (zona horaria del negocio: ${config.businessTz})`);

  const app = createApp();
  app.listen(config.port, () => {
    console.log(`[whatagenda] Dashboard en http://localhost:${config.port}`);
  });

  await repairLidContacts().catch((err) => console.error('[contactos] No se pudieron corregir los contactos @lid:', err.message));
  await initPush().catch((err) => console.error('[push] No se pudieron preparar las notificaciones:', err.message));
  startReminders();
  await whatsapp.connect(handleIncomingMessage);
}

main().catch((err) => {
  console.error('[whatagenda] Error fatal al iniciar:', err);
  process.exit(1);
});
