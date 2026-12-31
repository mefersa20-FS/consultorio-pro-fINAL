import { neon } from '@neondatabase/serverless';
import { createRemoteJWKSet, jwtVerify } from 'jose';

let jwks;
export async function requireUser(req) {
  const token = /^Bearer (\S+)$/.exec(req.headers.authorization || '')?.[1];
  if (!token) throw Object.assign(new Error('Inicia sesión para continuar'), { status: 401 });
  const base = process.env.NEON_AUTH_BASE_URL;
  if (!base || !process.env.NEON_AUTH_JWKS_URL) throw Object.assign(new Error('Acceso Neon pendiente de configurar'), { status: 503 });
  jwks ||= createRemoteJWKSet(new URL(process.env.NEON_AUTH_JWKS_URL));
  try {
    const { payload } = await jwtVerify(token, jwks, { issuer: new URL(base).origin, algorithms: ['EdDSA'] });
    if (!payload.sub || !payload.exp) throw new Error('Missing identity');
    const sql = database();
    const accounts = await sql.query('SELECT email FROM neon_auth."user" WHERE id::text=$1 LIMIT 1', [payload.sub]);
    const email = accounts[0]?.email?.trim().toLowerCase();
    if (!email) throw Object.assign(new Error('No se pudo identificar la cuenta'), { status: 401 });
    const adminEmail = (process.env.ADMIN_EMAIL || 'mefersa20@gmail.com').trim().toLowerCase();
    if (email !== adminEmail) {
      const access = await sql.query("SELECT status FROM subscription_access_requests WHERE lower(email)=$1 LIMIT 1", [email]);
      if (access[0]?.status !== 'APPROVED') {
        throw Object.assign(new Error('Tu acceso está pendiente de autorización por la administradora de PsicoVida.'), { status: 403 });
      }
    }
    return { id: payload.sub, email };
  } catch (error) {
    if (error?.status) throw error;
    throw Object.assign(new Error('Sesión no válida'), { status: 401 });
  }
}

export function database() {
  if (!process.env.DATABASE_URL) throw Object.assign(new Error('Base Neon pendiente de configurar'), { status: 503 });
  const sql = neon(process.env.DATABASE_URL, { fetchOptions: { signal: AbortSignal.timeout(15000) } });
  // API handlers use a query(text, params) interface. Neon HTTP returns a callable function.
  return { query: (text, params = []) => sql.query(text, params) };
}

export function fail(res, error) {
  if (!error.status) console.error('PsicoVida API database error', { code:error.code, name:error.name, message:error.message });
  return res.status(error.status || 500).json({ error: error.status ? error.message : 'Error interno al guardar. Código: '+(typeof error.code === 'string' && /^[A-Z0-9]{3,8}$/.test(error.code) ? error.code : 'SERVIDOR') });
}
