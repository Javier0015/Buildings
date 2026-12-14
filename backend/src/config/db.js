import 'dotenv/config';
import pg from 'pg';

export const pool = new pg.Pool();

pool.on('error', (error) => {
  console.error('Error en una conexión inactiva de PostgreSQL:', error.message);
});
