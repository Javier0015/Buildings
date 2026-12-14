export const normalizePhone = (value) => value.replace(/^\+/,'').replace(/@c\.us$/,'').replace(/^521(?=\d{10}$)/,'52');
const valid = /^\+?[1-9]\d{7,14}$/;
export async function resolveContactPhone(address,transport) {
  if (/^\d+@c\.us$/.test(address)) {
    const phone = '+'+normalizePhone(address);
    return valid.test(phone) ? phone : null;
  }
  if (!/^\d+@lid$/.test(address)) return null;
  try {
    const raw = await transport.resolvePhone(address);
    if (typeof raw !== 'string' || !/^\+?\d+(?:@c\.us)?$/.test(raw)) return null;
    const phone = '+'+normalizePhone(raw);
    return valid.test(phone) ? phone : null;
  } catch {
    return null;
  }
}

export async function resolveChatContact(address, transport) {
  const phone = await resolveContactPhone(address, transport);
  return phone ?? (/^\d+@lid$/.test(address) ? address : null);
}
