import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { pool } from '../../config/db.js';
import { createTransport } from './transport.js';
import { WhatsAppError } from './verificationMessages.js';
import { captureOwn, hasPendingSends, queueInbound, receiveHistory, refreshProfile, sendHistory } from './messageHistory.js';
import { resolveChatContact } from './contactAccess.js';
import { backupLocalProfile } from './profileRecovery.js';
import { nextPublishedPhoto } from './commercialPhotos.js';

const backend = fileURLToPath(new URL('../../../', import.meta.url));
const retryDelays = [2_000, 6_000, 15_000];

function startupFailure(error) {
  if (error instanceof WhatsAppError) return ['INSTANCE_BUSY', error.message];
  if (['42P01','42703'].includes(error?.code)) return ['DB_SCHEMA', 'Aplica la migración de WhatsApp antes de conectar.'];
  const detail = typeof error === 'string' ? error : error?.message ?? '';
  if (error?.name === 'TimeoutError' || /(?:auth timeout|waiting failed:)/i.test(detail)) {
    return ['WEB_INIT_TIMEOUT', 'WhatsApp Web no terminó de cargar el perfil guardado. Si Reconectar vuelve a fallar, usa Volver a vincular con QR.'];
  }
  if (/net::ERR_/i.test(detail)) return ['WEB_NETWORK', 'Chrome no pudo acceder a WhatsApp Web. Verifica la conexión o el proxy de la red.'];
  if (/failed to launch|could not find chrome|browser was not found/i.test(detail)) {
    return ['CHROME_START', 'No se pudo iniciar Chrome. Verifica la ruta del navegador o si el perfil está en uso.'];
  }
  return ['WEB_START', 'No se pudo iniciar WhatsApp Web. Intenta reconectar y revisa el código en la terminal del backend.'];
}

export class WhatsAppConnection {
  #directory;
  #enabled;
  #transport;
  #lease;
  #task;
  #timer;
  #stopping = false;
  #retries = 0;
  #qrVersion = 0;
  #account;
  #state = { status: 'desconectado', qr: null, lastConnection: null, error: null };

  constructor({ directory = process.env.WHATSAPP_DATA_DIR || 'storage/whatsapp', enabled = process.env.WHATSAPP_ENABLED !== 'false' } = {}) {
    this.#directory = resolve(backend, directory);
    this.#enabled = enabled;
  }

  get #marker() { return join(this.#directory, 'linked.json'); }

  snapshot() {
    return {
      ...this.#state, enabled: this.#enabled, busy: Boolean(this.#task) || hasPendingSends(),
      account: this.#account ? { phone: this.#account.phone, name: this.#account.name } : null,
    };
  }

  async restore() {
    if (!this.#enabled) return;
    try {
      const { lastConnection } = JSON.parse(await readFile(this.#marker, 'utf8'));
      if (typeof lastConnection === 'string') this.#state.lastConnection = lastConnection;
    } catch (error) {
      if (error.code !== 'ENOENT') this.#status('error', 'No se pudo leer la sesión local. Usa Reconectar.');
      return;
    }
    if (!this.#stopping && !this.#task && !this.#transport) this.connect();
  }

  connect(reconnect = false, relink = false) {
    this.#assertEnabled();
    if (this.#task) return;
    if (hasPendingSends()) throw new WhatsAppError('Espera a que termine el envío actual.');
    if (!reconnect && (this.#transport || this.#timer)) return;
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#retries = 0;
    this.#status(reconnect ? 'reconectando' : 'generando_qr');
    this.#run(() => this.#start(reconnect, relink));
  }

  logout() {
    this.#assertEnabled();
    if (hasPendingSends()) throw new WhatsAppError('Espera a que termine el envío actual.');
    if (this.#task || !this.#transport || this.#state.status !== 'conectado') {
      throw new WhatsAppError('La cuenta debe estar conectada para cerrar la sesión de WhatsApp.');
    }
    const transport = this.#transport;
    this.#transport = undefined;
    this.#status('cerrando_sesion');
    this.#run(async () => {
      try {
        await transport.logout();
        await rm(this.#marker, { force: true });
        this.#account = undefined;
        this.#status('desconectado');
      } catch {
        await transport.stop().catch(() => {});
        this.#account = undefined;
        this.#status('error', 'No se pudo confirmar el cierre de sesión. Revisa los dispositivos vinculados en tu teléfono.');
      } finally {
        this.#releaseLease();
      }
    });
  }

  agendaConnected(){
    return this.#state.status==='conectado' && Boolean(this.#transport);
  }

  async sendAgenda(event){
    const transport=this.#transport;
    const connected=()=>this.agendaConnected() && transport===this.#transport;
    if(!connected())return false;
    const {rows:[row]}=await pool.query('SELECT direccion_externa FROM whatsapp.conversaciones WHERE id=$1',[event.conversacion_id]);
    const phone=row?.direccion_externa && await resolveChatContact(row.direccion_externa,transport);
    if(!phone)return false;
    return sendHistory({id:event.conversacion_id,phone,transport,text:event.texto,operational:true,requestId:event.id,connected});
  }

  async sendManual(id,user,{text,requestId,photo}={}) {
    this.#assertEnabled();
    const transport = this.#transport;
    const connected = () => this.#state.status === 'conectado' && transport && transport === this.#transport;
    if (!connected()) throw new WhatsAppError('WhatsApp debe estar conectado para responder.');
    if (typeof requestId !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(requestId)
      || (!photo && (typeof text !== 'string' || !text.trim() || text.includes('\0') || text.length > 2000))) {
      throw new WhatsAppError('Ingresa un mensaje de hasta 2,000 caracteres.',400);
    }
    const { rows:[row] } = await pool.query('SELECT direccion_externa FROM whatsapp.conversaciones WHERE id=$1',[id]);
    const phone = row?.direccion_externa && await resolveChatContact(row.direccion_externa,transport);
    if (!phone) {
      throw new WhatsAppError('No se pudo identificar el chat individual de WhatsApp.',403);
    }
    return sendHistory({id,phone,transport,text:text?.trim(),photo,user,requestId,connected});
  }

  async stop() {
    this.#stopping = true;
    clearTimeout(this.#timer);
    this.#timer = undefined;
    // Closing Chrome also cancels an initialize() still waiting on WhatsApp Web.
    await this.#transport?.stop().catch(() => {});
    await this.#task;
    await this.#dispose();
  }

  #assertEnabled() {
    if (!this.#enabled || this.#stopping) throw new WhatsAppError('WhatsApp no está habilitado en este servidor.', 503);
  }

  #status(status, error = null) {
    this.#qrVersion++;
    this.#state = { ...this.#state, status, qr: null, error };
  }

  #run(operation) {
    const task = Promise.resolve().then(operation).catch(async () => {
      await this.#dispose();
      this.#status('error', 'No se pudo completar la operación de WhatsApp. Revisa la configuración del servidor.');
    }).finally(() => { if (this.#task === task) this.#task = undefined; });
    this.#task = task;
  }

  async #acquireLease() {
    const lease = await pool.connect();
    try {
      const { rows: [result] } = await lease.query('SELECT pg_try_advisory_lock(94661, 1) AS acquired');
      if (!result.acquired) throw new WhatsAppError('Otra instancia de Buildings ya controla WhatsApp.');
      this.#lease = lease;
      lease.on('error', this.#leaseLost);
    } catch (error) {
      lease.release(true);
      throw error;
    }
  }

  #leaseLost = () => {
    this.#status('error', 'Se perdió la conexión con PostgreSQL. Reconecta WhatsApp cuando el servicio esté disponible.');
    const lease = this.#lease;
    const pending = this.#task;
    const cleanup = () => { if (this.#lease === lease) this.#run(() => this.#dispose()); };
    if (pending) void pending.then(cleanup);
    else cleanup();
  };

  #releaseLease() {
    const lease = this.#lease;
    this.#lease = undefined;
    if (lease) {
      lease.removeListener('error', this.#leaseLost);
      lease.release(true);
    }
  }

  async #dispose() {
    const transport = this.#transport;
    this.#transport = undefined;
    this.#account = undefined;
    try { await transport?.stop(); }
    catch { /* The browser may already have closed after a disconnect. */ }
    finally { this.#releaseLease(); }
  }

  async #start(reconnect, relink = false) {
    if (reconnect) await this.#dispose();
    if (this.#stopping) return;
    try {
      await this.#acquireLease();
      await this.#lease.query("UPDATE whatsapp.mensajes SET envio='incierto' WHERE envio='pendiente'");
      await mkdir(this.#directory, { recursive: true, mode: 0o700 });
      if (relink) {
        try {
          await backupLocalProfile(this.#directory);
          this.#state.lastConnection = null;
        } catch (error) {
          await this.#dispose();
          console.warn('[WhatsApp] PROFILE_BACKUP_FAILED', error.code ?? error.name);
          this.#status('error', 'No se pudo respaldar la sesión anterior. Cierra la instancia de Chrome de Buildings y vuelve a intentarlo. (PROFILE_BACKUP_FAILED)');
          return;
        }
      }
      const transport = await createTransport(this.#directory);
      if (this.#stopping) return;
      this.#transport = transport;
      this.#bind(transport);
      await transport.start();
    } catch (error) {
      await this.#dispose();
      if (this.#stopping) return;
      const [code, description] = startupFailure(error);
      const message = `${description} (${code})`;
      console.warn(`[WhatsApp] ${code}`);
      this.#status('error', message);
      if (code !== 'INSTANCE_BUSY' && code !== 'DB_SCHEMA' && reconnect) this.#retry(message);
    }
  }

  #bind(transport) {
    const current = () => this.#transport === transport && !this.#stopping;
    transport.on('qr', (value) => {
      if (!current()) return;
      this.#account = undefined;
      this.#status('generando_qr');
      const version = this.#qrVersion;
      void QRCode.toDataURL(value, { width: 320, margin: 3 }).then((qr) => {
        if (current() && version === this.#qrVersion) this.#state = { ...this.#state, status: 'esperando_vinculacion', qr };
      }).catch(() => this.#lost(transport, 'No se pudo generar el código QR.', false));
    });
    transport.on('authenticated', () => { if (current()) this.#status('autenticando'); });
    transport.on('ready', () => {
      if (!current()) return;
      const account = transport.account();
      if (!account.id) return;
      this.#account = account;
      this.#retries = 0;
      this.#state.lastConnection = new Date().toISOString();
      this.#status('conectado');
      void writeFile(this.#marker, JSON.stringify({ lastConnection: this.#state.lastConnection }), { mode: 0o600 }).catch(() => {
        if (current()) this.#state.error = 'La cuenta está conectada, pero no se pudo guardar el indicador de restauración.';
      });
    });
    const connected = () => current() && this.#account?.id && this.#state.status === 'conectado';
    const failed = () => {
      if (current()) this.#state.error = 'No se pudo procesar o confirmar el mensaje. Revisa el chat antes de reenviar.';
    };
    transport.on('message_create', (message) => {
      if (!connected() || !(message.fromMe || message.id?.fromMe)) return;
      void resolveChatContact(message.to ?? '',transport).then((phone) => {
        if (phone && connected()) return captureOwn(phone,message);
      }).catch(failed);
    });
    transport.on('message', (message) => {
      if (!connected()) return;
      void resolveChatContact(message.from ?? '',transport).then((phone) => {
        if (!phone || !connected()) return;
        return queueInbound(phone,async () => {
          if (!connected()) return;
          const received = await receiveHistory(phone,message);
          if (received?.contact && connected()) void refreshProfile(received.contact,message.from,transport).catch(()=>{});
          if (!received?.reply || !connected()) return;
          const {conversation:id,reply} = received;
          const options = {id,phone,transport,connected,automatic:true};
          const sent = await sendHistory({...options,text:reply.text,transfer:reply.human});
          if (sent && reply.photoUnit) {
            let after;
            for (let i=0;i<5 && connected();i++) {
              const photo = await nextPublishedPhoto(reply.photoUnit,after);
              if (!photo) break;
              if (photo.bytes && !await sendHistory({...options,photo})) break;
              after = photo;
            }
          }
        });
      }).catch(failed);
    });
    transport.on('auth_failure', () => this.#lost(transport, 'WhatsApp rechazó la sesión. Reconecta para volver a vincular.', false));
    transport.on('disconnected', (reason) => {
      if (!current()) return;
      const loggedOut = reason === 'LOGOUT';
      this.#lost(transport, loggedOut ? 'WhatsApp cerró la sesión vinculada.' : 'WhatsApp Web se desconectó.', !loggedOut && reason !== 'Max qrcode retries reached', loggedOut);
    });
  }

  #lost(transport, message, retry, loggedOut = false) {
    if (this.#transport !== transport || this.#stopping) return;
    const pending = this.#task;
    this.#status(retry ? 'reconectando' : loggedOut ? 'desconectado' : 'error', message);
    void Promise.resolve(pending).then(async () => {
      if (this.#transport !== transport || this.#stopping) return;
      this.#run(async () => {
        await this.#dispose();
        if (loggedOut) await rm(this.#marker, { force: true });
        if (retry) this.#retry(message);
      });
    });
  }

  #retry(message) {
    if (this.#stopping) return;
    const delay = retryDelays[this.#retries++];
    if (!delay) { this.#status('error', `${message} Se agotaron los intentos de reconexión.`); return; }
    this.#status('reconectando', message);
    this.#timer = setTimeout(() => {
      this.#timer = undefined;
      this.#run(() => this.#start(true));
    }, delay);
    this.#timer.unref();
  }
}

export const whatsapp = new WhatsAppConnection();
