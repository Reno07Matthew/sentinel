import { beforeEach, expect, test, vi } from 'vitest'
import request from 'supertest'
import mongoose from 'mongoose'
import { app } from '../../app.js'

vi.mock('mongoose', async importOriginal => ({
  default: { ...(await importOriginal()).default, connection: { readyState: 0, db: { command: vi.fn() } } },
}))

const connection = mongoose.connection

beforeEach(() => {
  connection.readyState = 1
  connection.db.command.mockReset()
})

test('healthy requires a successful database ping', async () => {
  connection.db.command.mockResolvedValue({ ok: 1 })
  const { body } = await request(app).get('/api/health').expect(200)
  expect(connection.db.command).toHaveBeenCalledWith({ ping: 1 }, { timeoutMS: 2000 })
  expect(body).toEqual({
    success: true,
    data: {
      application: 'Sentinel',
      backend: 'running',
      mongodb: 'connected',
      timestamp: expect.any(String),
    },
  })
  expect(new Date(body.data.timestamp).toISOString()).toBe(body.data.timestamp)
})

test('disconnected MongoDB returns 503 without attempting a ping', async () => {
  connection.readyState = 0
  const { body } = await request(app).get('/api/health').expect(503)
  expect(body).toMatchObject({
    success: false,
    data: { backend: 'running', mongodb: 'unavailable' },
  })
  expect(connection.db.command).not.toHaveBeenCalled()
})

test('a failed ping overrides connected state without leaking details', async () => {
  connection.db.command.mockRejectedValue(new Error('private details'))
  const { body, text } = await request(app).get('/api/health').expect(503)
  expect(body.data.mongodb).toBe('unavailable')
  expect(text).not.toContain('private details')
})

test('unknown routes return JSON', async () => {
  await request(app).get('/api/missing').expect(404, { success: false, error: 'Route not found' })
})

test.each([
  ['{', 400],
  [JSON.stringify({ value: 'x'.repeat(102400) }), 413],
])('invalid JSON request %# returns the expected error', async (payload, status) => {
  const { body } = await request(app).post('/api/health').type('json').send(payload).expect(status)
  expect(body).toEqual({ success: false, error: expect.any(String) })
})
