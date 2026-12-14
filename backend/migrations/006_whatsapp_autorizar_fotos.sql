BEGIN;
ALTER TABLE whatsapp.fotografias_comerciales ALTER COLUMN autorizada SET DEFAULT true;
UPDATE whatsapp.fotografias_comerciales SET autorizada=true WHERE NOT autorizada;
INSERT INTO whatsapp.migraciones(version) VALUES ('006') ON CONFLICT DO NOTHING;
COMMIT;
