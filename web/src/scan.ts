export interface Seen { token: string; at: number }
/** A ticket still in front of the camera counts once. It counts again after 4 seconds out of view. */
export function scan(seen: Seen, token: string, now: number): { isNew: boolean; seen: Seen } {
  return { isNew: token !== seen.token || now - seen.at > 4000, seen: { token, at: now } }
}
