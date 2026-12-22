import mongoose from 'mongoose'

const schema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, trim: true, lowercase: true, unique: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['ADMIN', 'ANALYST'], required: true },
  sessionVersion: { type: Number, default: 0, required: true, min: 0, validate: Number.isSafeInteger },
  active: { type: Boolean, default: true, required: true },
}, { timestamps: true })

export const User = mongoose.model('User', schema)

export function publicUser({ id, name, email, role, active }) {
  return { id, name, email, role, active }
}

export function changeAccountSecurity(id, { role, active, passwordHash }) {
  const changes = {}
  if (role !== undefined) changes.role = role
  if (active !== undefined) changes.active = active
  if (passwordHash !== undefined) changes.passwordHash = passwordHash
  return User.updateOne({ _id: id }, {
    $set: changes,
    $inc: { sessionVersion: 1 },
  }, { runValidators: true })
}
