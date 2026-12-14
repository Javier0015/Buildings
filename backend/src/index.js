import { startAgendaWorker } from './services/whatsapp/agendaWorker.js';
import app from './app.js';
import { whatsapp } from './services/whatsapp/connection.js';

import { attachWhatsAppRealtime } from './services/whatsapp/realtime.js';

const port = Number(process.env.PORT || 3000);

const server = app.listen(port, () => {
  console.log(`API disponible en el puerto ${port}`);
  void whatsapp.restore().catch(() => console.error('No se pudo restaurar la conexión de WhatsApp.'));
});

const realtime = attachWhatsAppRealtime(server);
const stopAgenda = startAgendaWorker(whatsapp);
let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  stopAgenda();
  realtime.disconnectSockets(true);
  server.close();
  const deadline = setTimeout(() => process.exit(1), 12_000);
  deadline.unref();
  try { await whatsapp.stop(); }
  finally { clearTimeout(deadline); process.exit(0); }
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGUSR2']) process.on(signal, shutdown);
