# Tasks: Add Hourly Refresh for New Images

## 1. Frontend Changes

- [x] 1.1 Update `public/js/slideshow.js`: Change `dailyRefreshInterval` default from `24 * 60 * 60 * 1000` to `60 * 60 * 1000` (1 hour)
- [x] 1.2 Rename variable from `dailyRefreshInterval` to `refreshInterval` for clarity
- [x] 1.3 Update console log messages from "daily refresh" to "hourly refresh"

## 2. Validation

- [ ] 2.1 Verify default refresh triggers after 1 hour
- [ ] 2.2 Verify `?refresh=30` URL parameter sets 30-minute interval
- [ ] 2.3 Verify new images are added to slideshow on refresh
- [ ] 2.4 Verify `recentImageIds` is updated with newly fetched images
