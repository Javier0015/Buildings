
BEGIN;
CREATE TABLE IF NOT EXISTS whatsapp.agenda_config (
 id boolean PRIMARY KEY DEFAULT true CHECK (id),
 reglas jsonb NOT NULL DEFAULT '{"semana":{},"duracion":60,"separacion":0,"anticipacion":120,"horizonte":30,"capacidad":1,"enlaceHoras":24,"pendienteHoras":24,"notificarHumana":false,"recordatorios":[],"particulares":[]}'
);
INSERT INTO whatsapp.agenda_config(id) VALUES(true) ON CONFLICT DO NOTHING;
ALTER TABLE whatsapp.visitas DROP CONSTRAINT IF EXISTS visitas_estado_check;
ALTER TABLE whatsapp.visitas ADD CONSTRAINT visitas_estado_check CHECK(estado IN ('pendiente','confirmada','reprogramada','cancelada','realizada','rechazada','no_asistio','expirada'));
ALTER TABLE whatsapp.visitas ADD COLUMN IF NOT EXISTS conversacion_id bigint REFERENCES whatsapp.conversaciones(id);
ALTER TABLE whatsapp.visitas ADD COLUMN IF NOT EXISTS duracion smallint;
ALTER TABLE whatsapp.visitas ADD COLUMN IF NOT EXISTS separacion smallint;
ALTER TABLE whatsapp.visitas ADD COLUMN IF NOT EXISTS expira_en timestamptz;
ALTER TABLE whatsapp.visitas ADD COLUMN IF NOT EXISTS recordatorios_autorizados boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS whatsapp.agenda_excepciones (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 datos jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS whatsapp.agenda_enlaces (
 hash char(64) PRIMARY KEY,
 conversacion_id bigint NOT NULL REFERENCES whatsapp.conversaciones(id),
 contacto_id bigint NOT NULL REFERENCES whatsapp.contactos(id),
 inmueble_id bigint NOT NULL REFERENCES whatsapp.inmuebles_comerciales(id) ON DELETE CASCADE,
 creado_en timestamptz NOT NULL DEFAULT now(),
 expira_en timestamptz NOT NULL,
 visita_id bigint REFERENCES whatsapp.visitas(id)
);
CREATE INDEX IF NOT EXISTS agenda_enlaces_expira_idx ON whatsapp.agenda_enlaces(expira_en);
CREATE TABLE IF NOT EXISTS whatsapp.agenda_historial (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 visita_id bigint NOT NULL REFERENCES whatsapp.visitas(id),
 usuario_id integer REFERENCES public.usuarios(id) ON DELETE SET NULL,
 estado text NOT NULL,
 motivo text NOT NULL DEFAULT '',
 datos jsonb NOT NULL DEFAULT '{}',
 creado_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agenda_historial_visita_idx ON whatsapp.agenda_historial(visita_id,id);
CREATE TABLE IF NOT EXISTS whatsapp.agenda_envios (
 id uuid PRIMARY KEY,
 visita_id bigint NOT NULL REFERENCES whatsapp.visitas(id),
 conversacion_id bigint NOT NULL REFERENCES whatsapp.conversaciones(id),
 clase text NOT NULL,
 texto text NOT NULL,
 disponible_en timestamptz NOT NULL DEFAULT now(),
 estado text NOT NULL DEFAULT 'pendiente' CHECK(estado IN ('pendiente','enviado','omitido','incierto'))
);
CREATE INDEX IF NOT EXISTS agenda_envios_pendientes_idx ON whatsapp.agenda_envios(disponible_en) WHERE estado='pendiente';
INSERT INTO whatsapp.migraciones(version) VALUES ('007') ON CONFLICT DO NOTHING;
COMMIT;
