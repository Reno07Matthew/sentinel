const accounts = new Map()
const windowMs = 15 * 60 * 1000
const maxAccounts = 10_000

// Reserve before the first await so parallel requests share the same budget.
export function reserveLogin(email) {
  let entry = accounts.get(email)
  if (!entry) {
    if (accounts.size >= maxAccounts) return null
    entry = { failures: 0, pending: 0 }
    accounts.set(email, entry)
    entry.timer = setTimeout(() => accounts.delete(email), windowMs)
    entry.timer.unref()
  }
  if (entry.failures + entry.pending >= 5) return null
  entry.pending++

  return outcome => {
    if (accounts.get(email) !== entry) return
    entry.pending--
    if (outcome === 'failure') entry.failures++
    if (outcome === 'success') entry.failures = 0
    if (!entry.pending && !entry.failures) {
      clearTimeout(entry.timer)
      accounts.delete(email)
    }
  }
}
