BEGIN;

CREATE OR REPLACE VIEW whatsapp.vw_inmuebles_disponibles AS
SELECT c.id, p.tipo, c.nombre_publico, c.ubicacion_publica, c.descripcion, c.servicios, d.precio
FROM whatsapp.inmuebles_comerciales c
JOIN public.propiedad_control p ON p.id=c.propiedad_id AND p.tipo IN ('casa','local')
JOIN LATERAL (SELECT estatus, precio FROM public.propiedad_detalle WHERE id_control=p.id ORDER BY id DESC LIMIT 1) d ON true
WHERE c.publicado AND NULLIF(btrim(c.nombre_publico),'') IS NOT NULL AND d.estatus='desocupado'
UNION ALL
SELECT c.id, 'habitacion', c.nombre_publico, c.ubicacion_publica, c.descripcion, c.servicios, h.precio
FROM whatsapp.inmuebles_comerciales c
JOIN public.habitaciones h ON h.id=c.habitacion_id
JOIN public.propiedad_control p ON p.id=h.id_control AND p.tipo='edificio'
WHERE c.publicado AND NULLIF(btrim(c.nombre_publico),'') IS NOT NULL AND h.estatus='desocupado';

INSERT INTO whatsapp.migraciones(version) VALUES ('003') ON CONFLICT DO NOTHING;
COMMIT;
