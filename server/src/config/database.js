import mongoose from 'mongoose'

export async function connectDatabase(uri) {
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 3000 })
    console.log('MongoDB connected')
  } catch (error) {
    const name = error?.name
    const identifier = ['MongooseServerSelectionError', 'MongoNetworkError', 'MongoParseError'].includes(name)
      ? name
      : 'MongoConnectionError'
    console.error(`MongoDB unavailable (${identifier}). Retrying in 5 seconds.`)
    setTimeout(() => connectDatabase(uri), 5000)
  }
}

export async function isDatabaseHealthy() {
  const { readyState, db } = mongoose.connection
  if (readyState !== 1) return false

  try {
    const result = await db.command({ ping: 1 }, { timeoutMS: 2000 })
    return result.ok === 1
  } catch {
    return false
  }
}
