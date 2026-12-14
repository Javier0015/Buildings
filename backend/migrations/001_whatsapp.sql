BEGIN;

CREATE SCHEMA IF NOT EXISTS whatsapp;

CREATE TABLE IF NOT EXISTS whatsapp.migraciones (
  version text PRIMARY KEY,
  aplicada_en timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS whatsapp.contactos (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  identificador_externo text NOT NULL UNIQUE,
  telefono text,
  nombre text,
  notas text,
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS whatsapp.conversaciones (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  contacto_id bigint NOT NULL REFERENCES whatsapp.contactos(id),
  responsable_id integer REFERENCES public.usuarios(id) ON DELETE SET NULL,
  estado text NOT NULL DEFAULT 'activa' CHECK (estado IN ('activa','pendiente','finalizada')),
  control text NOT NULL DEFAULT 'asistente' CHECK (control IN ('asistente','humano')),
  ultimo_mensaje_en timestamptz,
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS conversaciones_abiertas_contacto_idx ON whatsapp.conversaciones (contacto_id) WHERE estado <> 'finalizada';
CREATE INDEX IF NOT EXISTS conversaciones_estado_fecha_idx ON whatsapp.conversaciones (estado, ultimo_mensaje_en DESC);

CREATE TABLE IF NOT EXISTS whatsapp.mensajes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  conversacion_id bigint NOT NULL REFERENCES whatsapp.conversaciones(id) ON DELETE CASCADE,
  identificador_externo text UNIQUE,
  idempotencia uuid UNIQUE,
  origen text NOT NULL CHECK (origen IN ('cliente','asistente','administrador')),
  usuario_id integer REFERENCES public.usuarios(id) ON DELETE SET NULL,
  texto text,
  leido_en timestamptz,
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mensajes_conversacion_fecha_idx ON whatsapp.mensajes (conversacion_id, creado_en, id);

CREATE TABLE IF NOT EXISTS whatsapp.estados_conversacion (
  conversacion_id bigint PRIMARY KEY REFERENCES whatsapp.conversaciones(id) ON DELETE CASCADE,
  paso text NOT NULL DEFAULT 'inicio',
  datos jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(datos) = 'object'),
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS whatsapp.configuracion (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  nombre_comercial text NOT NULL DEFAULT 'Buildings',
  bienvenida text NOT NULL DEFAULT '¡Hola! Bienvenido a Buildings.',
  despedida text NOT NULL DEFAULT 'Gracias por contactar a Buildings.',
  sin_disponibilidad text NOT NULL DEFAULT 'No encontramos inmuebles disponibles con esos criterios.',
  horario_humano text,
  max_resultados smallint NOT NULL DEFAULT 5 CHECK (max_resultados BETWEEN 1 AND 20),
  asistente_activo boolean NOT NULL DEFAULT false,
  transferencia text NOT NULL DEFAULT 'Un asesor continuará la conversación.',
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);
INSERT INTO whatsapp.configuracion (id) VALUES (1) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS whatsapp.inmuebles_comerciales (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  propiedad_id integer REFERENCES public.propiedad_control(id) ON DELETE CASCADE,
  habitacion_id integer REFERENCES public.habitaciones(id) ON DELETE CASCADE,
  nombre_publico text,
  ubicacion_publica text,
  descripcion text,
  servicios text[] NOT NULL DEFAULT '{}',
  amenidades text[] NOT NULL DEFAULT '{}',
  deposito numeric(12,2) CHECK (deposito >= 0),
  requisitos text,
  restricciones text,
  publicado boolean NOT NULL DEFAULT false,
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(propiedad_id, habitacion_id) = 1)
);
CREATE UNIQUE INDEX IF NOT EXISTS comercial_propiedad_idx ON whatsapp.inmuebles_comerciales (propiedad_id) WHERE propiedad_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS comercial_habitacion_idx ON whatsapp.inmuebles_comerciales (habitacion_id) WHERE habitacion_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS whatsapp.fotografias_comerciales (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  inmueble_id bigint NOT NULL REFERENCES whatsapp.inmuebles_comerciales(id) ON DELETE CASCADE,
  archivo uuid NOT NULL UNIQUE,
  formato text NOT NULL CHECK (formato IN ('image/jpeg','image/png')),
  autorizada boolean NOT NULL DEFAULT false,
  orden smallint NOT NULL DEFAULT 0 CHECK (orden >= 0),
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fotografias_inmueble_idx ON whatsapp.fotografias_comerciales (inmueble_id, orden);

CREATE TABLE IF NOT EXISTS whatsapp.intereses (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  contacto_id bigint NOT NULL REFERENCES whatsapp.contactos(id),
  inmueble_id bigint REFERENCES whatsapp.inmuebles_comerciales(id) ON DELETE SET NULL,
  tipo text CHECK (tipo IN ('casa','habitacion','local')),
  presupuesto numeric(12,2) CHECK (presupuesto >= 0),
  estado text NOT NULL DEFAULT 'nuevo' CHECK (estado IN ('nuevo','seguimiento','cerrado')),
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS intereses_contacto_idx ON whatsapp.intereses (contacto_id);

CREATE TABLE IF NOT EXISTS whatsapp.visitas (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  contacto_id bigint NOT NULL REFERENCES whatsapp.contactos(id),
  inmueble_id bigint REFERENCES whatsapp.inmuebles_comerciales(id) ON DELETE SET NULL,
  nombre_solicitante text NOT NULL,
  fecha_deseada date NOT NULL,
  hora_deseada time NOT NULL,
  comentarios text,
  estado text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','confirmada','reprogramada','cancelada','realizada')),
  fecha_programada timestamptz,
  responsable_id integer REFERENCES public.usuarios(id) ON DELETE SET NULL,
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS visitas_estado_fecha_idx ON whatsapp.visitas (estado, fecha_deseada, hora_deseada);
CREATE INDEX IF NOT EXISTS visitas_contacto_idx ON whatsapp.visitas (contacto_id);

-- Fase 1: sólo huellas de deduplicación; aquí no se guardan textos ni números.
CREATE TABLE IF NOT EXISTS whatsapp.verificacion_mensajes (
  huella char(64) PRIMARY KEY CHECK (huella ~ '^[a-f0-9]{64}$'),
  creado_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS verificacion_mensajes_fecha_idx ON whatsapp.verificacion_mensajes (creado_en);

CREATE OR REPLACE FUNCTION whatsapp.marcar_actualizacion() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.actualizado_en := now();
  RETURN NEW;
END;
$$;

DO $$
DECLARE tabla text;
BEGIN
  FOREACH tabla IN ARRAY ARRAY['contactos','conversaciones','mensajes','estados_conversacion','configuracion','inmuebles_comerciales','fotografias_comerciales','intereses','visitas'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_trigger WHERE tgrelid = to_regclass(format('whatsapp.%I', tabla)) AND tgname = 'marcar_actualizacion'
    ) THEN
      EXECUTE format('CREATE TRIGGER marcar_actualizacion BEFORE UPDATE ON whatsapp.%I FOR EACH ROW EXECUTE FUNCTION whatsapp.marcar_actualizacion()', tabla);
    END IF;
  END LOOP;
END;
$$;

INSERT INTO whatsapp.migraciones (version) VALUES ('001') ON CONFLICT DO NOTHING;
COMMIT;
