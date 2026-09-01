const config = require('./config');
const whatsapp = require('./whatsapp/socket');
const { handleIncomingMessage } = require('./whatsapp/handlers');

async function main() {
  console.log(`[whatagenda] Iniciando (zona horaria del negocio: ${config.businessTz})`);
  await whatsapp.connect(handleIncomingMessage);
}

main().catch((err) => {
  console.error('[whatagenda] Error fatal al iniciar:', err);
  process.exit(1);
});
