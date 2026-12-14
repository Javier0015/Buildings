import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, mkdtemp, readFile, readdir, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { backupLocalProfile } from '../src/services/whatsapp/profileRecovery.js';

test('respalda el perfil local y deja sus rutas originales libres para generar el QR', async () => {
  const root = await mkdtemp(join(tmpdir(), 'buildings-wa-profile-test-'));
  const auth = join(root, 'auth');
  const profile = join(auth, 'session-buildings');
  const marker = join(root, 'linked.json');
  await mkdir(profile, { recursive: true });
  await writeFile(join(profile, 'fixture'), 'sesión anterior');
  await writeFile(marker, '{"lastConnection":"2026-12-13T00:00:00Z"}');
  await backupLocalProfile(root);
  await backupLocalProfile(root);
  const [profileBackup] = await readdir(auth);
  const [markerBackup] = (await readdir(root)).filter((name) => name.startsWith('linked.json.'));
  assert.match(profileBackup, /^session-buildings\.respaldo-/);
  assert.equal(await readFile(join(auth, profileBackup, 'fixture'), 'utf8'), 'sesión anterior');
  assert.match(await readFile(join(root, markerBackup), 'utf8'), /lastConnection/);
  await assert.rejects(readFile(marker), { code: 'ENOENT' });
  await unlink(join(auth, profileBackup, 'fixture'));
  await rmdir(join(auth, profileBackup));
  await rmdir(auth);
  await unlink(join(root, markerBackup));
  await rmdir(root);
});
