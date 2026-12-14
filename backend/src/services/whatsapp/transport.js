import { existsSync } from 'node:fs';
import { join } from 'node:path';

function chromePath() {
  if (process.env.WHATSAPP_CHROME_PATH) return process.env.WHATSAPP_CHROME_PATH;
  if (process.platform !== 'win32') return undefined;
  return [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
    .filter(Boolean)
    .map((directory) => join(directory, 'Google', 'Chrome', 'Application', 'chrome.exe'))
    .find(existsSync);
}

export async function createTransport(directory) {
  const { default: WhatsApp } = await import('whatsapp-web.js');
  const { Client, LocalAuth, MessageMedia } = WhatsApp;
  const args = process.env.WHATSAPP_CHROME_NO_SANDBOX === 'true' ? ['--no-sandbox', '--disable-setuid-sandbox'] : [];
  const client = new Client({
    authStrategy: new LocalAuth({ dataPath: join(directory, 'auth'), clientId: 'buildings', rmMaxRetries: 8 }),
    puppeteer: { headless: true, executablePath: chromePath(), args, timeout: 45_000 },
    webVersionCache: { type: 'local', path: join(directory, 'cache') },
    authTimeoutMs: 60_000,
    qrMaxRetries: 5,
  });
  return {
    on: (event, callback) => client.on(event, callback),
    start: async () => {
      try {
        await client.initialize();
      } catch (error) {
        if (client.pupPage && !client.pupPage.isClosed()) {
          let timer;
          try {
            const details = await Promise.race([
              client.pupPage.evaluate(() => {
                const version = window.Debug?.VERSION;
                let socket;
                try { socket = window.require?.('WAWebSocketModel')?.Socket?.state; }
                catch { /* WhatsApp Web may not have finished loading its modules. */ }
                return {
                  version: /^\d+(?:\.\d+){2,4}$/.test(version ?? '') ? version : null,
                  socket: ['OPENING','UNLAUNCHED','PAIRING','UNPAIRED','UNPAIRED_IDLE','CONNECTED','TIMEOUT'].includes(socket) ? socket : null,
                };
              }),
              new Promise((resolve) => { timer = setTimeout(() => resolve(null), 2000); }),
            ]);
            if (details) console.warn('[WhatsApp] Estado de inicio:', details);
          } catch { /* Preserve the original startup error if Chrome is already closing. */ }
          finally { clearTimeout(timer); }
        }
        throw error;
      }
      client.pupBrowser?.once('disconnected', () => client.emit('disconnected', 'browser_closed'));
    },
    stop: () => client.destroy(),
    logout: () => client.logout(),
    account: () => {
      const address = client.info?.wid;
      return { id: address?._serialized, phone: address?.server === 'c.us' ? address.user : null, name: client.info?.pushname };
    },
    resolvePhone: async (address) => {
      const [identity] = await client.getContactLidAndPhone([address]);
      return identity?.lid === address || identity?.lid === address.split('@')[0] ? identity.pn : null;
    },
    profilePhoto: (address) => client.getProfilePicUrl(address),
    sendText: (recipient, text) => client.sendMessage(recipient, text, { sendSeen: false }),
    sendPhoto: (recipient, { formato, bytes }) => client.sendMessage(recipient, new MessageMedia(
      formato, bytes.toString('base64'), formato === 'image/png' ? 'foto.png' : 'foto.jpg', bytes.length,
    ), { sendSeen: false }),
  };
}
