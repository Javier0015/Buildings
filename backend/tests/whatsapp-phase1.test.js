import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveChatContact, resolveContactPhone } from '../src/services/whatsapp/contactAccess.js';

test('acepta distintos numeros y conserva el identificador del chat privado cuando falta el telefono', async () => {
  const transport = { resolvePhone: async (address) => address === '10001@lid' ? '5217712345678@c.us' : null };
  assert.equal(await resolveChatContact('5217712345678@c.us',transport),'+527712345678');
  assert.equal(await resolveChatContact('34600123456@c.us',transport),'+34600123456');
  assert.equal(await resolveChatContact('10001@lid',transport),'+527712345678');
  assert.equal(await resolveContactPhone('10002@lid',transport),null);
  assert.equal(await resolveChatContact('10002@lid',transport),'10002@lid');
  for (const address of ['123@g.us','status@broadcast','123@newsletter','1@c.us','']) {
    assert.equal(await resolveChatContact(address,transport),null);
  }
});
