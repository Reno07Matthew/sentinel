import { isIP } from 'node:net'
import { z } from 'zod'

export const recordLimit = 100
export const evidenceTypes = ['IP_ADDRESS', 'DOMAIN', 'URL', 'FILE_HASH', 'LOG_ENTRY', 'OTHER']

function domain(value) {
  const labels = value.split('.')
  return value.length <= 253 && labels.length >= 2 && /[a-z]/i.test(labels.at(-1)) &&
    labels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))
}

function webUrl(value) {
  if (value.length > 2048 || !/^https?:\/\/[^/?#]/i.test(value) ||
      /[\s\\\x00-\x1f\x7f]/.test(value) || !URL.canParse(value)) return false
  const url = new URL(value)
  return !url.username && !url.password && (domain(url.hostname) || isIP(url.hostname.replace(/^\[|\]$/g, '')) > 0)
}

function validValue({ type, value }) {
  switch (type) {
    case 'IP_ADDRESS': return !value.includes('%') && isIP(value) !== 0
    case 'DOMAIN': return domain(value)
    case 'URL': return webUrl(value)
    case 'FILE_HASH': return [32, 40, 64].includes(value.length) && /^[a-f\d]+$/i.test(value)
    case 'LOG_ENTRY':
    case 'OTHER': return value.trim().length > 0
  }
}

export const evidenceFields = z.strictObject({
  type: z.enum(evidenceTypes),
  title: z.string().trim().min(1).max(160),
  value: z.string().min(1).max(4000),
  description: z.string().trim().max(1000).optional(),
}).refine(validValue, { path: ['value'] })

export const noteFields = z.strictObject({ content: z.string().trim().min(1).max(3000) })
