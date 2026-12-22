export class RequestError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error)

  if (error instanceof RequestError) {
    return res.status(error.status).json({ success: false, error: error.message })
  }

  const messages = {
    400: 'Invalid request body',
    413: 'Request body too large',
    415: 'Unsupported request encoding',
  }
  const status = Object.hasOwn(messages, error.status) ? error.status : 500
  if (status === 500) console.error('Request failed:', error.name)
  res.status(status).json({ success: false, error: messages[status] ?? 'Internal server error' })
}
