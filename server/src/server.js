import { env } from './config/env.js'
import { connectDatabase } from './config/database.js'
import { app } from './app.js'

app.listen(env.PORT, '127.0.0.1', error => {
  if (error) throw error
  console.log(`Sentinel API listening on http://127.0.0.1:${env.PORT}`)
  connectDatabase(env.MONGODB_URI)
})
