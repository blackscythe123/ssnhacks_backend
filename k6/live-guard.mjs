// Decides what the live load test may touch. Kept apart so test/live-load.test.ts can check it.
export const PS_PREFIX = 'ZZLOAD-'
export const EMAIL_PREFIX = 'success+zzload-' // Amazon's test mailbox: accepts mail, no person reads it
const EVENT_DATA = ['team', 'submission', 'ps', 'review', 'hold', 'payment', 'assign']

/** Real event data in the table means no load test: results and slots would mix with real teams. */
export const blockers = (items) => items.filter((i) => EVENT_DATA.includes(i.type))

/** True only for rows the load test made: tied to one of its own accounts, or one of its problem statements. */
export const isOurs = (item, subs) =>
  (item.PK === 'PS' && item.SK.startsWith(`PS#${PS_PREFIX}`))
  || [item.PK, item.SK].some((k) => { const [kind, id] = k.split('#'); return ['TEAM', 'USER', 'ASSIGN', 'REVIEW'].includes(kind) && subs.has(id) })
  || (item.type === 'payment' && subs.has(item.teamId))

export const isOurFile = (key, subs) => { const [dir, sub] = key.split('/'); return ['ppt', 'receipts'].includes(dir) && subs.has(sub) }
