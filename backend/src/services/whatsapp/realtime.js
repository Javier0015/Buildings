
import { Server } from 'socket.io';
import { verifyAccessToken } from '../../config/jwt.js';
import { pool } from '../../config/db.js';
import { setWhatsAppNotifier } from './messageHistory.js';

export function attachWhatsAppRealtime(server) {
  const io = new Server(server,{path:'/api/whatsapp/realtime'});
  io.use(async (socket,next) => {
    try {
      const claims = verifyAccessToken(socket.handshake.auth?.token);
      const { rows:[user] } = await pool.query('SELECT tipo_usuario FROM public.usuarios WHERE activo=1 AND id=$1',[claims.sub]);
      if (user?.tipo_usuario?.trim().toLowerCase() !== 'admin' || !Number.isFinite(claims.exp)) return next(new Error('Acceso denegado'));
      socket.data.validUntil = claims.exp*1000;
      next();
    } catch {
      next(new Error('Acceso denegado'));
    }
  });
  setWhatsAppNotifier((event) => {
    for (const socket of io.sockets.sockets.values()) {
      if (socket.data.validUntil <= Date.now()) socket.disconnect(true);
      else socket.emit('whatsapp:cambio',event);
    }
  });
  return io;
}
