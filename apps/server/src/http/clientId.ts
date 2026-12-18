import type { FastifyRequest } from 'fastify';

/** Browser tabs send a stable random id; fall back to the IP for other clients. */
export function clientIdOf(request: FastifyRequest): string {
  const header = request.headers['x-client-id'];
  const value = Array.isArray(header) ? header[0] : header;
  return value && /^[A-Za-z0-9_-]{6,64}$/.test(value) ? value : `ip:${request.ip}`;
}
