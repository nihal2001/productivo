# Productivo

A Safari (and Chrome) extension that blocks short-form and feed content while letting direct links and long-form videos through. There is no "watch anyway" button.

## What it does

| Site | Allowed | Blocked |
|---|---|---|
| YouTube | Search, channels, videos that pass the video check | Shorts (every URL and shelf), home feed, trending/explore, subscriptions feed, up-next sidebar, end screens, autoplay |
| Reddit | Single posts, share links, search, messages | Home, r/all, r/popular, subreddit front pages |
| Instagram | Posts, DMs, profiles, one reel per link | Home feed, Explore, Reels tab, Stories |
| Facebook | Posts, single videos, Messenger, groups, events, one reel per link | News Feed, Watch, Reels tab, Stories |

**YouTube video check** (every `/watch` page; the player stays hidden until it finishes):
1. Your allow/block channel lists and blocked keywords.
2. Anything under 61 seconds is blocked as a Short.
3. Anything else goes to Claude with the title, channel, duration, category, tags and description, and Claude returns allow or block. Verdicts are cached per video.
4. With no API key, or if the call fails, a built-in list of compilation patterns decides ("best moments", "S03E12", "being iconic for 10 minutes", etc.).

**Reels:** a reel opened from a link plays, but scrolling to a second reel in the same tab is blocked. There is also a daily cap (5 by default).

**Cooling-off period:** changes that make the rules stricter apply immediately. Changes that loosen them (removing a blocked channel, raising the reel cap, turning off Claude, editing your rules text) wait 24 hours.

## Setup

```bash
npm install
npm run safari   # builds, signs with your personal team, installs to ~/Applications and opens it
```

Then in Safari:
1. **Settings → Extensions →** turn on **Productivo**.
2. Set website access to **Allow** for youtube.com, reddit.com, instagram.com, facebook.com (or "All websites").
3. Turn on **Allow in Private Browsing**, otherwise a private window gets around it.
4. Click the toolbar icon → **Settings**, and paste an Anthropic API key to turn on the Claude check.

For Chrome: `npm run build`, then load `extension/dist` as an unpacked extension.

## Jev test (in the toolbar popup)

Tries TypeSafe Jev questions against real videos. It doesn't affect blocking.

- On a YouTube video, click the toolbar icon (or press **⌥⇧J**). The **Jev test** tab loads the video, fills the state as `[Title]. Posted by [Creator]` and runs.
- Change the state for one run in the State box, or change the template under **Questions**.
- Edit the questions JSON under **Questions**; it saves as you type. **⌘Enter** runs again.
- **Previous runs** keeps the last 50. Click one to restore its state, questions and answers.
- Paste your TypeSafe key under **TypeSafe API key** once.

## Development

- `extension/src/`: source. `rules.js` holds the URL policy, `classifier.js` the video check, `settings.js` the 24-hour delay.
- `npm run watch` rebuilds on change and syncs into the Safari project. Re-run `npm run safari` to reinstall.
- `npm test` runs the rule tests.
