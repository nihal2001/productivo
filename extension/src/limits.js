// Quiet hours: a time window when the sites are blocked outright.

export const SITE_NAMES = { youtube: "YouTube", reddit: "Reddit", instagram: "Instagram", facebook: "Facebook" };

function minutesOfDay(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm ?? "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

export function inQuietHours(quietHours, now = new Date()) {
  const from = minutesOfDay(quietHours?.from);
  const to = minutesOfDay(quietHours?.to);
  if (from == null || to == null || from === to) return false;
  const t = now.getHours() * 60 + now.getMinutes();
  return from < to ? t >= from && t < to : t >= from || t < to; // wraps past midnight
}

// Returns { block, reason } for a site at the given time.
export function checkTimeRules(site, settings, now = new Date()) {
  if (!site || !inQuietHours(settings.quietHours, now)) return { block: false };
  const name = SITE_NAMES[site] ?? site;
  return { block: true, reason: `${name} is blocked during quiet hours (${settings.quietHours.from} to ${settings.quietHours.to}).` };
}
