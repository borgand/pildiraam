# Tasks: Add Recent Image Promotion

## 1. Backend Changes

- [x] 1.1 Update `src/types/index.ts` to add `batchDateCreated?: string` to `AlbumImage` interface
- [x] 1.2 Update `src/services/icloudService.ts` to extract `batchDateCreated` from iCloud response
- [x] 1.3 Update `src/services/imageCacheService.ts` to store and retrieve `batchDateCreated`
- [x] 1.4 Update `src/routes/api.ts` images endpoint to:
  - Include `batchDateCreated` in each image response
  - Compute `recentImageIds` (images added within last 30 days)
  - Add `recentImageIds` array to response metadata

## 2. Frontend Changes

- [x] 2.1 Update `public/js/slideshow.js` to:
  - Store `recentImageIds` from API response in state
  - Add promotion logic in `nextImageWithPromotion()` function (20% chance when recent images exist)
  - Ensure manual navigation (prev/next buttons, keyboard, swipe) bypasses promotion

## 3. Validation

- [ ] 3.1 Test with album containing recently added images
- [ ] 3.2 Verify batchDateCreated appears in API response
- [ ] 3.3 Verify recentImageIds computed correctly (30-day window)
- [ ] 3.4 Verify promotion triggers approximately 20% of the time
- [ ] 3.5 Verify manual navigation still works normally
- [ ] 3.6 Test on iOS 9 Safari for ES5 compatibility
