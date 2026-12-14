
BEGIN;
ALTER TABLE whatsapp.contactos
 ADD COLUMN IF NOT EXISTS foto_perfil text,
 ADD COLUMN IF NOT EXISTS foto_perfil_consultada_en timestamptz;
ALTER TABLE whatsapp.mensajes ADD COLUMN IF NOT EXISTS foto_comercial_id bigint
 REFERENCES whatsapp.fotografias_comerciales(id) ON DELETE SET NULL;
INSERT INTO whatsapp.migraciones(version) VALUES ('005') ON CONFLICT DO NOTHING;
COMMIT;
