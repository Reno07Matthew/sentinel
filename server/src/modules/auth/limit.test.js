import { test } from 'vitest'
import request from 'supertest'
import { app } from '../../app.js'

test('login rate limit blocks the eleventh failed attempt', async () => {
  const attempt = () => request(app).post('/api/auth/login')
    .set({ Origin: 'http://127.0.0.1:5173', 'X-Sentinel': '1' }).send({})
  for (let i = 0; i < 10; i++) await attempt().expect(400)
  await attempt().expect(429)
})
