
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID, randomInt } from 'node:crypto';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { pool } from '../src/config/db.js';
import { signAccessToken } from '../src/config/jwt.js';
import { changeAttention } from '../src/services/whatsapp/attention.js';
import { captureOwn, receiveHistory, sendHistory, notifyWhatsApp } from '../src/services/whatsapp/messageHistory.js';
import { attachWhatsAppRealtime } from '../src/services/whatsapp/realtime.js';

const enabled = process.env.WHATSAPP_INTEGRATION_TEST === 'true';

test('PostgreSQL conserva atención, correlaciona envíos y aísla contactos', {skip:!enabled},async () => {
  const phones = Array.from({length:2},()=>'+999'+randomInt(100000000,999999999));
  const privateAddress = randomInt(100000000,999999999)+'@lid';
  const address = (phone) => phone.slice(1)+'@c.us';
  const inbound = (phone,body) => ({body,type:'chat',timestamp:Math.floor(Date.now()/1000),from:address(phone),id:{_serialized:randomUUID()}});
  const own = (phone,id,deviceType='web') => ({fromMe:true,to:address(phone),id:{_serialized:id},type:'chat',body:'Mensaje',deviceType});
  const state = async (id) => (await pool.query('SELECT atencion FROM whatsapp.conversaciones WHERE id=$1',[id])).rows[0].atencion;
  try {
    const { rows:[admin] } = await pool.query("SELECT id FROM public.usuarios WHERE activo=1 AND lower(trim(tipo_usuario))='admin' LIMIT 1");
    assert.ok(admin);
    const { rows:[settings] } = await pool.query('SELECT asistente_activo FROM whatsapp.configuracion WHERE id=1');
    assert.ok(settings.asistente_activo,'Ejecuta la prueba con el asistente de prueba activo');
    const message = inbound(phones[0],'Quiero hablar con alguien');
    const handoff = await receiveHistory(phones[0],message);
    const id = handoff.conversation;
    assert.equal(handoff.reply.human,true);
    assert.equal(await state(id),'espera');
    assert.equal(await receiveHistory(phones[0],message),null);
    for (const text of ['hola','menú','cancelar','asesor']) {
      assert.equal((await receiveHistory(phones[0],inbound(phones[0],text))).reply,null);
    }
    const second = await receiveHistory(phones[1],inbound(phones[1],'hola'));
    assert.match(second.reply.text,/Buildings/);
    assert.equal(await state(second.conversation),'automatica');
    const privateChat = await receiveHistory(privateAddress,{...inbound(phones[0],'hola'),from:privateAddress});
    assert.match(privateChat.reply.text,/Buildings/);
    const before = await pool.query('SELECT telefono FROM whatsapp.contactos WHERE identificador_externo=$1',['whatsapp:'+privateAddress]);
    assert.equal(before.rows[0].telefono,null);
    let sent = 0;
    const transport = {
      async sendText(to) {
        const phone = phones.find((value)=>address(value)===to);
        const external = randomUUID();
        await captureOwn(phone,own(phone,external));
        sent++;
        return { id:{ _serialized:external } };
      },
    };
    const automatic = {id,phone:phones[0],transport,automatic:true,text:handoff.reply.text,connected:()=>true};
    const requestId = randomUUID();
    assert.equal(await sendHistory({...automatic,transfer:true,requestId}),true);
    assert.equal(await sendHistory({...automatic,transfer:true,requestId}),undefined);
    assert.equal(await state(id),'espera');
    assert.equal(sent,1);
    const results = await Promise.allSettled([changeAttention(id,'tomar',admin.id),changeAttention(id,'tomar',admin.id)]);
    assert.equal(results.filter((result)=>result.status==='fulfilled').length,1);
    assert.equal(await sendHistory(automatic),undefined);
    assert.equal(await sendHistory({...automatic,automatic:false,user:admin.id,text:'Atención manual'}),true);
    const latest = (await pool.query("SELECT identificador_externo FROM whatsapp.mensajes WHERE conversacion_id=$1 AND origen='administrador' ORDER BY id DESC LIMIT 1",[id])).rows[0];
    await captureOwn(phones[0],own(phones[0],latest.identificador_externo));
    assert.equal(await state(id),'humana');
    await captureOwn(phones[1],own(phones[1],randomUUID(),'android'));
    assert.equal(await state(second.conversation),'humana');
    assert.equal((await receiveHistory(phones[1],inbound(phones[1],'menú'))).reply,null);
    await changeAttention(id,'finalizar',admin.id);
    assert.equal((await receiveHistory(phones[0],inbound(phones[0],'hola'))).conversation,id);
    assert.equal(await state(id),'finalizada');
    assert.equal((await receiveHistory(phones[0],inbound(phones[0],'asesor'))).reply,null);
    await changeAttention(id,'reactivar',admin.id);
    assert.equal(sent,2);
    assert.match((await receiveHistory(phones[0],inbound(phones[0],'hola'))).reply.text,/Buildings/);
    await captureOwn(phones[0],own(phones[0],randomUUID()));
    const { rows } = await pool.query("SELECT origen,count(*)::int AS total FROM whatsapp.mensajes WHERE conversacion_id=$1 GROUP BY origen",[id]);
    const counts = Object.fromEntries(rows.map(({origen,total})=>[origen,total]));
    assert.equal(counts.asistente,1);
    assert.equal(counts.administrador,1);
    assert.equal(counts.desconocido,1);
    assert.equal(await state(id),'humana');
  } finally {
    const keys = [...phones.map((phone)=>'prueba:'+phone),'whatsapp:'+privateAddress];
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      const { rows } = await db.query('SELECT id FROM whatsapp.contactos WHERE identificador_externo=ANY($1)',[keys]);
      const ids = rows.map((row)=>row.id);
      await db.query('DELETE FROM whatsapp.historial_atencion WHERE conversacion_id IN (SELECT id FROM whatsapp.conversaciones WHERE contacto_id=ANY($1))',[ids]);
      await db.query('DELETE FROM whatsapp.conversaciones WHERE contacto_id=ANY($1)',[ids]);
      await db.query('DELETE FROM whatsapp.contactos WHERE id=ANY($1)',[ids]);
      await db.query('COMMIT');
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    } finally { db.release(); }
  }
});

test('Socket.IO rechaza conexiones sin JWT y entrega eventos a un administrador', {skip:!enabled},async () => {
  const server = createServer();
  const realtime = attachWhatsAppRealtime(server);
  await new Promise((resolve)=>server.listen(0,'127.0.0.1',resolve));
  const {io} = createRequire(new URL('../../frontend/package.json',import.meta.url))('socket.io-client');
  const url = 'http://127.0.0.1:'+server.address().port;
  const opts = {path:'/api/whatsapp/realtime',autoConnect:false,reconnection:false};
  const { rows:[admin] } = await pool.query("SELECT id FROM public.usuarios WHERE activo=1 AND lower(trim(tipo_usuario))='admin' LIMIT 1");
  const denied = io(url,opts);
  const authorized = io(url,{...opts,auth:{token:signAccessToken(admin.id)}});
  const wait = (socket,event) => new Promise((resolve,reject)=>{
    const timer = setTimeout(()=>reject(new Error('Tiempo agotado: '+event)),3000);
    socket.once(event,(value)=>{clearTimeout(timer);resolve(value);});
  });
  try {
    const blocked = wait(denied,'connect_error');
    denied.connect();
    assert.match((await blocked).message,/denegado/);
    const ready = wait(authorized,'connect');
    authorized.connect();
    await ready;
    const event = wait(authorized,'whatsapp:cambio');
    notifyWhatsApp('mensaje');
    assert.equal(await event,'mensaje');
  } finally {
    denied.disconnect();
    authorized.disconnect();
    await realtime.close();
  }
});

test.after(async ()=>pool.end());
