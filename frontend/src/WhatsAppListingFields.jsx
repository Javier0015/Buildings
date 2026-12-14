import { Field } from './ui.jsx'

export default function ListingFields({ unit }) {
  return <>
    <Field label="Nombre público"><input name="comercial_nombre_publico" maxLength={100} defaultValue={unit.nombre_publico?.trim() || unit.nombre?.trim().slice(0, 100) || ''} /></Field>
    <Field label="Ubicación autorizada"><input name="comercial_ubicacion_publica" maxLength={180} defaultValue={unit.ubicacion_publica ?? ''} /></Field>
    <Field label="Descripción comercial"><textarea name="comercial_descripcion" rows={3} maxLength={400} defaultValue={unit.descripcion ?? ''} /></Field>
    <Field label="Servicios incluidos (uno por línea)"><textarea name="comercial_servicios" rows={3} defaultValue={unit.servicios?.join('\n') ?? ''} /></Field>
    <Field label="Requisitos de renta"><textarea name="comercial_requisitos" rows={3} maxLength={500} defaultValue={unit.requisitos ?? ''} /></Field>
    <Field label="Depósito (MXN)"><input name="comercial_deposito" type="number" min="0" max="99999999.99" step="0.01" defaultValue={unit.deposito ?? ''} /></Field>
    <Field label="Amenidades (una por línea)"><textarea name="comercial_amenidades" rows={2} defaultValue={unit.amenidades?.join('\n') ?? ''} /></Field>
    <Field label="Restricciones"><textarea name="comercial_restricciones" rows={2} maxLength={500} defaultValue={unit.restricciones ?? ''} /></Field>
    <label><input type="checkbox" name="comercial_publicado" defaultChecked={unit.publicado} /> Autorizar publicación en WhatsApp</label>
  </>
}

