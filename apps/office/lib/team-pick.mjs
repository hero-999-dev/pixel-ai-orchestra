// docs/karar-PAO-76A.md: choosing who works on a project. The manager is never
// removed here; handing the crown to somebody else comes first.

// The fewest members the project's way of working accepts.
export const leastMembers = (p) =>
  p.direct ? 1 : p.smart || p.rules.pair || p.rules.discuss ? 2 : Math.max(p.rules.reviewers, 2)

export const pickAll = (ids, rows) => [...new Set([...ids, ...rows.map((a) => a.id)])]

export const dropAll = (ids, rows, boss) => ids.filter((id) => id === boss || !rows.some((a) => a.id === id))

// One entry per account, in list order. `state` is all, some or none.
export function accountPicks(rows, ids) {
  const groups = new Map()
  for (const a of rows) groups.set(a.pool, [...(groups.get(a.pool) || []), a])
  return [...groups].map(([pool, seats]) => {
    const on = seats.filter((a) => ids.includes(a.id)).length
    return { pool, seats, on, state: on === seats.length ? 'all' : on ? 'some' : 'none' }
  })
}

// A press adds the whole account. When nothing is left to add, it takes the account out.
export const toggleAccount = (ids, group, boss) =>
  group.state === 'all' ? dropAll(ids, group.seats, boss) : pickAll(ids, group.seats)
