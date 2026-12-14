
BEGIN;
ALTER TABLE whatsapp.mensajes DROP CONSTRAINT IF EXISTS mensajes_origen_check;
ALTER TABLE whatsapp.mensajes ADD CONSTRAINT mensajes_origen_check
 CHECK (origen IN ('cliente','asistente','administrador','whatsapp','desconocido','agenda'));
INSERT INTO whatsapp.migraciones(version) VALUES ('008') ON CONFLICT DO NOTHING;
COMMIT;
