import dotenv from 'dotenv'
import { z } from 'zod'

dotenv.config({ quiet: true })

const config = z.object({
  PORT: z.coerce.number().int().min(1).max(65535),
  MONGODB_URI: z.string().regex(/^mongodb:\/\/(127\.0\.0\.1|localhost):27017\/sentinel$/),
}).safeParse(process.env)

if (!config.success) {
  const fields = config.error.issues.map(issue => issue.path.join('.'))
  throw new Error('Invalid server configuration: ' + fields.join(', '))
}

export const env = config.data
