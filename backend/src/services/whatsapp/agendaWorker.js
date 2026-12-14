
import { pool } from '../../config/db.js';
import { withPropertyTransaction } from '../../controllers/propertyController.js';
import { lockAgenda, recordVisit } from './agenda.js';
import { notifyWhatsApp } from './messageHistory.js';

export function startAgendaWorker(transport){
  let running=false;
  async function tick(){
    if(running)return;
    running=true;
    let lease;
    try{
      const expired=await withPropertyTransaction(async(db)=>{
        await lockAgenda(db);
        const {rows}=await db.query(`UPDATE whatsapp.visitas SET estado='expirada' WHERE estado='pendiente' AND expira_en<=now()
          RETURNING *,fecha_deseada::text AS fecha,hora_deseada::text AS hora`);
        for(const row of rows)await recordVisit(db,row,'expirada',null,'Venció el plazo de respuesta',row.fecha,row.hora);
        await db.query(`UPDATE whatsapp.agenda_envios e SET estado='omitido' FROM whatsapp.visitas v
          WHERE e.visita_id=v.id AND e.estado='pendiente' AND e.clase='recordatorio' AND
          (v.estado<>'confirmada' OR ((v.fecha_deseada+v.hora_deseada) AT TIME ZONE 'America/Mexico_City')<=now())`);
        return rows.length;
      });
      if(expired)notifyWhatsApp('visita');
      if(!transport.agendaConnected())return;
      lease=await pool.connect();
      if(!(await lease.query('SELECT pg_try_advisory_lock(94661,8) AS ok')).rows[0].ok)return;
      const {rows}=await lease.query(`SELECT e.* FROM whatsapp.agenda_envios e JOIN whatsapp.conversaciones c ON c.id=e.conversacion_id
        CROSS JOIN whatsapp.agenda_config s WHERE e.estado='pendiente' AND e.disponible_en<=now() AND
        (c.atencion='automatica' OR (s.reglas->>'notificarHumana')::boolean) ORDER BY e.disponible_en LIMIT 20`);
      for(const row of rows){
        if(!transport.agendaConnected())break;
        try {
          const result=await transport.sendAgenda(row);
          const {rows:[record]}=await lease.query('SELECT envio FROM whatsapp.mensajes WHERE idempotencia=$1',[row.id]);
          if(result||record?.envio==='confirmado')await lease.query("UPDATE whatsapp.agenda_envios SET estado='enviado' WHERE id=$1 AND estado='pendiente'",[row.id]);
          else if(record)await lease.query("UPDATE whatsapp.agenda_envios SET estado='incierto' WHERE id=$1 AND estado='pendiente'",[row.id]);
        } catch(error) {
          if(error.status===502)await lease.query("UPDATE whatsapp.agenda_envios SET estado='incierto' WHERE id=$1 AND estado='pendiente'",[row.id]);
        }
      }
    }catch(error){
      console.warn('[Agenda]',error.code??error.name);
    } finally {
      lease?.release(true);
      running=false;
    }
  }
  const timer=setInterval(()=>void tick(),30000);
  timer.unref();
  void tick();
  return ()=>clearInterval(timer);
}
