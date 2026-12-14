BEGIN;
CREATE TABLE IF NOT EXISTS whatsapp.agenda_notificaciones_lectura (
  usuario_id integer PRIMARY KEY REFERENCES public.usuarios(id) ON DELETE CASCADE,
  hasta bigint NOT NULL CHECK (hasta >= 0)
);
CREATE INDEX IF NOT EXISTS agenda_notificaciones_historial_idx ON whatsapp.agenda_historial(id)
  WHERE estado IN ('pendiente','reprogramada','cancelada');
INSERT INTO whatsapp.migraciones(version) VALUES ('009') ON CONFLICT DO NOTHING;
COMMIT;
