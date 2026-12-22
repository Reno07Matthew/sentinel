import argon2 from 'argon2'
import { z } from 'zod'

export const credentials = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(1).max(256),
})

export function hashPassword(password) {
  return argon2.hash(password, { type: argon2.argon2id })
}
