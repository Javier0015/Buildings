import { randomUUID } from 'node:crypto';
import { rename } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

async function moveIfPresent(source, backup) {
  if (dirname(source) !== dirname(backup)) throw new Error('El respaldo debe permanecer en su carpeta original.');
  try {
    await rename(source, backup);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

export async function backupLocalProfile(directory) {
  const root = resolve(directory);
  const auth = join(root, 'auth');
  const profile = join(auth, 'session-buildings');
  const marker = join(root, 'linked.json');
  const suffix = '.respaldo-' + randomUUID();
  const backedUp = await moveIfPresent(profile, profile + suffix);
  try {
    await moveIfPresent(marker, marker + suffix);
  } catch (error) {
    if (backedUp) await rename(profile + suffix, profile);
    throw error;
  }
}
