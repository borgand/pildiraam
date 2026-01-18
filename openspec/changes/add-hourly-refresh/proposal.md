# Change: Add Hourly Refresh for New Images

## Why
When users add new photos to their iCloud shared album, they want to see them in the slideshow within a reasonable time. The current 24-hour refresh cycle is too slow. An hourly refresh ensures new images appear within an hour of being added, while still being gentle on iCloud API rate limits.

## What Changes
- **Frontend**: Change the refresh interval from 24 hours to 1 hour (default)
- **Frontend**: Keep the URL parameter `?refresh=N` for custom intervals (5-1440 minutes)
- The recent image promotion feature will automatically apply to newly fetched images

## Impact
- Affected specs: `slideshow-frontend`
- Affected code: `public/js/slideshow.js` (change default interval constant)
- No breaking changes - existing URL parameter override still works
- Minimal additional API load (1 request/hour instead of 1 request/day)
