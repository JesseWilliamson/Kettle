/** "Good afternoon, Ada", by the clock here. Without a name of their own people
    are called by the start of their address, which is no name to greet them by. */
export function greeting(name: string, now = new Date()) {
  const hour = now.getHours();
  const time = hour >= 5 && hour < 12 ? "Good morning" : hour >= 12 && hour < 18 ? "Good afternoon" : "Good evening";
  const first = name.trim().split(/\s+/)[0];
  if (!/^\p{L}[\p{L}\p{M}'’-]*$/u.test(first)) return time;
  return time + ", " + first[0].toUpperCase() + first.slice(1);
}
