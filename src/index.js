const path = require('path');
const express = require('express');
const config = require('./config');
const whatsapp = require('./whatsapp/socket');
const { handleIncomingMessage } = require('./whatsapp/handlers');
const dashboardRoutes = require('./routes/dashboard');
const apiRoutes = require('./routes/api');

function createApp() {
  const app = express();
  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, '..', 'views'));
  app.use(express.json());
  app.use(express.static(path.join(__dirname, '..', 'public')));
  app.use('/', dashboardRoutes);
  app.use('/api', apiRoutes);

  app.use((err, req, res, next) => {
    console.error('[whatagenda] Error en request:', err);
    if (req.path.startsWith('/api/')) {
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

  await whatsapp.connect(handleIncomingMessage);
}

main().catch((err) => {
  console.error('[whatagenda] Error fatal al iniciar:', err);
  process.exit(1);
});
