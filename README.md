# Productivo

A Safari (and Chrome) extension that blocks short-form and feed content while letting direct links and long-form videos through. There is no "watch anyway" button.

## What it does

| Site | Allowed | Blocked |
|---|---|---|
| YouTube | Search, channels, videos that pass the video check, recommendations if you turn them on | Shorts (every URL and shelf), home feed, trending/explore, subscriptions feed, up-next sidebar, end screens, autoplay |
| Reddit | Single posts, share links, search, messages | Home, r/all, r/popular, subreddit front pages |
| Instagram | Posts, Stories, DMs, profiles, one reel per link | Home feed, Explore, Reels tab |
| Facebook | Posts, single videos, Messenger, groups, events, one reel per link | News Feed, Watch, Reels tab, Stories |

**YouTube video check** (every `/watch` page; the player stays hidden until it finishes):
1. Your allow/block channel lists and blocked keywords.
2. Music (YouTube's Music category) is always allowed, and YouTube Music (music.youtube.com) is left alone. Short videos are fine; only Shorts are blocked.
3. Everything else goes to TypeSafe Jev with the state `[Title]. Posted by [Creator]` and your questions. The video is blocked when any block rule matches (for example `format` is `tv_or_movie_clip` or `youtube_slop` at 50% or more). An `"allow": true` rule (by default: `format` is `music` at 50% or more) lets a video through even when a block rule matches. Verdicts are cached per video.
4. With no TypeSafe key, or if Jev can't be reached, a built-in list of title patterns decides ("best moments", "S03E12", "being iconic for 10 minutes", etc.).

**Links from outside YouTube:** a video opened straight from a link outside YouTube (Messages, Slack, email, Google, a pasted URL) plays without the video check. Videos you click on to from there are checked as usual. Shorts are still blocked, and quiet hours still apply.

**Blocked pages:** nothing redirects. A blocked YouTube video keeps its player covered with the reason; other blocked pages (Shorts, Reddit/Instagram/Facebook feeds) are covered entirely, with scrolling, clicks and the site's keyboard shortcuts off. Use the back button to leave.

**Quiet hours:** optionally block all four sites between two times (e.g. 23:00 to 07:00).

**Reels:** a reel opened from a link plays, but scrolling to a second reel in the same tab is blocked. There is also a daily cap (5 by default).

**Cooling-off period:** changes that make the rules stricter apply immediately. Changes that loosen them (removing a blocked channel, allowing recommendations, changing or removing quiet hours, raising the reel cap, removing the TypeSafe key, any edit to the Jev questions, rules or state template) wait 24 hours.

## Setup

```bash
npm install
npm run safari   # builds, signs with your personal team, installs to ~/Applications and opens it
```

Then in Safari:
1. **Settings → Extensions →** turn on **Productivo**.
2. Set website access to **Allow** for youtube.com, reddit.com, instagram.com, facebook.com (or "All websites").
3. Turn on **Allow in Private Browsing**, otherwise a private window gets around it.
4. Click the toolbar icon → **Settings**, and paste your TypeSafe API key.

### Chrome

```bash
npm run chrome   # builds, copies the path of extension/dist and opens chrome://extensions
```

Then in Chrome:
1. Turn on **Developer mode** (top right).
2. Click **Load unpacked**, press **⌘⇧G**, paste the path and open it.
3. On the Productivo card, click **Details** and turn on **Allow in Incognito**, otherwise an incognito window gets around it.
4. Click the toolbar icon → **Settings**, and paste your TypeSafe API key. Settings are separate from Safari's.

For Brave, Edge or another Chromium browser: `CHROME_APP="Brave Browser" npm run chrome`.

**Pausing Jev:** the **Pause Jev** button at the top of the popup (or the checkbox in Settings) takes effect immediately. While paused, videos are judged by the title patterns; channel lists, keywords and the Shorts length rule still apply.

## Jev test (in the toolbar popup)

- On a YouTube video, click the toolbar icon (or press **⌥⇧J**). The **Jev test** tab runs Jev on the video and shows every answer, plus whether the blocker would block it and which rules matched.
- Edit the State box and press **⌘Enter** to rerun.
- **Questions and rules** holds a test copy you can change freely. **Use for blocking** copies it to the blocker (applies after 24 hours); **Reset to what's blocking** discards your test edits.
- Past test runs are listed at the bottom of **Settings**.

## Development

- `extension/src/`: source. `rules.js` holds the URL policy, `classifier.js` the video check, `jev.js` the Jev questions, rules and API call, `settings.js` the 24-hour delay.
- `npm run safari` rebuilds, regenerates the Xcode project in `safari/` (not committed) and reinstalls.
- `npm run chrome` rebuilds `extension/dist`, which Chrome loads directly. Press the reload arrow on the Productivo card in `chrome://extensions` to pick up the change.
- `npm test` runs the rule tests.
