import { z } from 'zod';
import { policySchema } from './attestations.mjs';
import { canonical } from './canonical.mjs';

export const identifier = z
  .string()
  .min(1)
  .max(128)
  .refine((value) => value === value.trim());
const sourcePolicy = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('declared') }),
  z.strictObject({
    mode: z.literal('signed'),
    issuerId: policySchema.shape.issuerId,
    keyHash: policySchema.shape.keyHash,
    ownerId: identifier,
    independentRequired: z.boolean(),
  }),
]);

export const controlContextSchema = z.strictObject({
  requestId: identifier,
  revision: z.number().int().positive(),
  organizationId: identifier,
  partnerId: identifier,
  moduleId: identifier,
  moduleVersion: z.number().int().positive(),
  periodStart: z.iso.date(),
  periodEnd: z.iso.date(),
  dueDate: z.iso.date(),
  source: sourcePolicy,
  parameters: z.unknown(),
});

export async function hashControlContext(raw) {
  const parsed = controlContextSchema.parse(raw);
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(canonical(['clair-control-context/1', parsed])),
  );
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
