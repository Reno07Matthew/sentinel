import { randomBytes } from 'node:crypto'
import dotenv from 'dotenv'
import { z } from 'zod'

if (process.env.VITEST !== 'true' && process.env.NODE_ENV !== 'test') {
  dotenv.config({ quiet: true })
}

const testing = process.env.VITEST === 'true' || process.env.NODE_ENV === 'test'
const testUri = 'mongodb://127.0.0.1:27017/sentinel_test'
const localOrigin = 'http://127.0.0.1:5173'
const production = process.env.NODE_ENV === 'production' && !testing

const config = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535),
  MONGODB_URI: testing
    ? z.literal(testUri)
    : z.string().regex(/^mongodb:\/\/(127\.0\.0\.1|localhost):27017\/sentinel$/),
  APP_ORIGIN: z.string().refine(value => {
    if (!URL.canParse(value)) return false
    const url = new URL(value)
    if (url.origin !== value) return false
    return url.protocol === 'https:' || (!production && url.protocol === 'http:' &&
      ['localhost', '127.0.0.1'].includes(url.hostname))
  }),
  JWT_SECRET: z.string().regex(/^[a-f0-9]{64}$/i).refine(value => new Set(value.toLowerCase()).size >= 10),
}).safeParse(testing ? {
  NODE_ENV: 'test',
  PORT: 5000,
  APP_ORIGIN: localOrigin,
  MONGODB_URI: testUri,
  JWT_SECRET: randomBytes(32).toString('hex'),
} : { ...process.env, APP_ORIGIN: process.env.APP_ORIGIN ?? localOrigin })

if (!config.success) {
  const fields = config.error.issues.map(issue => issue.path.join('.'))
  throw new Error('Invalid server configuration: ' + fields.join(', '))
}

export const env = config.data
