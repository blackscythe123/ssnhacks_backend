export interface Score { teamId: string; reviewer: string; total: number }
export interface Ranked { teamId: string; normalized: number; rawMean: number; reviews: number }

/**
 * Judges score on different scales (one gives 6-8, another 3-9), so each judge's
 * scores are turned into z-scores against that judge's own mean and spread,
 * then each team's z-scores are averaged.
 */
export function normalize(scores: Score[]): Ranked[] {
  const byReviewer = new Map<string, number[]>()
  for (const s of scores) byReviewer.set(s.reviewer, [...(byReviewer.get(s.reviewer) ?? []), s.total])
  const stats = new Map<string, { mean: number; sd: number }>()
  for (const [r, list] of byReviewer) {
    const mean = list.reduce((a, b) => a + b, 0) / list.length
    const sd = Math.sqrt(list.reduce((a, b) => a + (b - mean) ** 2, 0) / list.length)
    stats.set(r, { mean, sd })
  }
  const byTeam = new Map<string, { z: number[]; raw: number[] }>()
  for (const s of scores) {
    const { mean, sd } = stats.get(s.reviewer)!
    const t = byTeam.get(s.teamId) ?? { z: [], raw: [] }
    t.z.push(sd === 0 ? 0 : (s.total - mean) / sd)
    t.raw.push(s.total)
    byTeam.set(s.teamId, t)
  }
  const avg = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length
  return [...byTeam]
    .map(([teamId, t]) => ({ teamId, normalized: avg(t.z), rawMean: avg(t.raw), reviews: t.z.length }))
    .sort((a, b) => b.normalized - a.normalized || b.rawMean - a.rawMean || a.teamId.localeCompare(b.teamId))
}

/** Spread teams over reviewers so each team gets `perTeam` different reviewers and loads stay even. */
export function assignReviewers(teamIds: string[], reviewers: string[], perTeam: number): Map<string, string[]> {
  const k = Math.min(perTeam, reviewers.length)
  const load = new Map(reviewers.map((r) => [r, 0]))
  const out = new Map<string, string[]>()
  for (const t of teamIds) {
    const picked = [...reviewers].sort((a, b) => load.get(a)! - load.get(b)! || a.localeCompare(b)).slice(0, k)
    for (const r of picked) load.set(r, load.get(r)! + 1)
    out.set(t, picked)
  }
  return out
}
