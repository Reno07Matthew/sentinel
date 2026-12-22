import argon2 from 'argon2'
import mongoose from 'mongoose'
import { env } from '../../config/env.js'
import { credentials, hashPassword } from '../auth/credentials.js'
import { User } from './user.model.js'

const accounts = ['ADMIN', 'ANALYST'].map(role => {
  const result = credentials.safeParse({
    email: process.env[role + '_EMAIL'],
    password: process.env[role + '_PASSWORD'],
  })
  if (!result.success || result.data.password.trim().length < 15) {
    throw new Error(`Supply ${role}_EMAIL and ${role}_PASSWORD (15–256 characters)`)
  }
  return { role, ...result.data }
})

if (accounts[0].email === accounts[1].email || accounts[0].password === accounts[1].password) {
  throw new Error('Use distinct seed emails and passwords')
}

try {
  await mongoose.connect(env.MONGODB_URI, { serverSelectionTimeoutMS: 3000 })
  await User.init()
  const existingUsers = await User.find({ email: { $in: accounts.map(account => account.email) } })
    .select('+passwordHash')
  for (const { role, email } of accounts) {
    const existing = existingUsers.find(user => user.email === email)
    if (existing) {
      if (existing.role !== role || !existing.active) {
        throw new Error('Account conflict')
      }
      console.log(`${role} already exists. Credentials unchanged.`)
    }
  }
  for (const { role, email, password } of accounts) {
    if (existingUsers.some(user => user.email === email)) continue
    const other = existingUsers.find(user => user.email !== email)
    if (other && await argon2.verify(other.passwordHash, password)) {
      throw new Error('Seed password conflict')
    }
    const name = role === 'ADMIN' ? 'Administrator' : 'Analyst'
    await User.create({ name, email, role, passwordHash: await hashPassword(password) })
    console.log(`${role} created`)
  }
} catch {
  console.error('Seed failed. Check database availability, unique index, account roles/status and distinct passwords.')
  process.exitCode = 1
} finally {
  await mongoose.disconnect()
}
