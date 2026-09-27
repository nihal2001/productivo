// Time rules: a daily time limit per site, and quiet hours when the sites are blocked outright.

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

// Returns { block, reason } for a site given the seconds it has been used today.
export function checkTimeRules(site, usedSeconds, settings, now = new Date()) {
  if (!site) return { block: false };
  const name = SITE_NAMES[site] ?? site;
  if (inQuietHours(settings.quietHours, now)) {
    return { block: true, reason: `${name} is blocked during quiet hours (${settings.quietHours.from} to ${settings.quietHours.to}).` };
  }
  const limitMin = settings.dailyLimits?.[site] ?? 0;
  if (limitMin > 0 && usedSeconds >= limitMin * 60) {
    const what = site === "youtube" ? `watched ${limitMin} minutes of YouTube` : `spent ${limitMin} minutes on ${name}`;
    return { block: true, reason: `You've ${what} today, which is your daily limit. It resets at midnight.` };
  }
  return { block: false };
}

export function remainingSeconds(site, usedSeconds, settings) {
  const limitMin = settings.dailyLimits?.[site] ?? 0;
  return limitMin > 0 ? Math.max(0, limitMin * 60 - usedSeconds) : null;
}
