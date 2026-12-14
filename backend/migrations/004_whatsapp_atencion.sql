BEGIN;
ALTER TABLE whatsapp.conversaciones
 ADD COLUMN IF NOT EXISTS atencion text CHECK (atencion IN ('automatica','espera','humana','finalizada')),
 ADD COLUMN IF NOT EXISTS solicitada_en timestamptz,
 ADD COLUMN IF NOT EXISTS iniciada_en timestamptz,
 ADD COLUMN IF NOT EXISTS finalizada_en timestamptz,
 ADD COLUMN IF NOT EXISTS reactivada_en timestamptz,
 ADD COLUMN IF NOT EXISTS direccion_externa text;
UPDATE whatsapp.conversaciones SET atencion=CASE WHEN estado='finalizada' THEN 'finalizada'
 WHEN control='humano' AND estado='pendiente' THEN 'espera'
 WHEN control='humano' THEN 'humana' ELSE 'automatica' END,
 solicitada_en=CASE WHEN control='humano' AND estado='pendiente' THEN actualizado_en END
 WHERE atencion IS NULL;
ALTER TABLE whatsapp.conversaciones ALTER COLUMN atencion SET DEFAULT 'automatica', ALTER COLUMN atencion SET NOT NULL;
CREATE INDEX IF NOT EXISTS conversaciones_atencion_idx ON whatsapp.conversaciones(atencion,solicitada_en);
ALTER TABLE whatsapp.mensajes DROP CONSTRAINT IF EXISTS mensajes_origen_check;
ALTER TABLE whatsapp.mensajes ADD CONSTRAINT mensajes_origen_check
 CHECK (origen IN ('cliente','asistente','administrador','whatsapp','desconocido'));
ALTER TABLE whatsapp.mensajes ADD COLUMN IF NOT EXISTS envio text NOT NULL DEFAULT 'confirmado'
 CHECK (envio IN ('pendiente','confirmado','incierto'));
CREATE TABLE IF NOT EXISTS whatsapp.historial_atencion (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 conversacion_id bigint NOT NULL REFERENCES whatsapp.conversaciones(id),
 anterior text NOT NULL, nuevo text NOT NULL, motivo text NOT NULL,
 usuario_id integer REFERENCES public.usuarios(id) ON DELETE SET NULL,
 creado_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS historial_atencion_conversacion_idx ON whatsapp.historial_atencion(conversacion_id,id);
INSERT INTO whatsapp.migraciones(version) VALUES ('004') ON CONFLICT DO NOTHING;
COMMIT;
