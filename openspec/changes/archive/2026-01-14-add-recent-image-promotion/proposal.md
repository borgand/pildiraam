# Change: Add Recent Image Promotion

## Why
When new photos are added to an iCloud album, users want to see them more frequently in the slideshow without waiting for the normal rotation to cycle through all images. This feature promotes recently added images (within last 30 days) to appear more often.

## What Changes
- **Backend**: Extract `batchDateCreated` from iCloud data (when image was added to album) and include it in API responses. Compute and return a list of "recent" image IDs.
- **Frontend**: When advancing to the next image, 20% of the time show a randomly selected recent image instead of the normal next image.

## Impact
- Affected specs: `api`, `slideshow-frontend`
- Affected code: `src/services/icloudService.ts`, `src/routes/api.ts`, `src/types/index.ts`, `public/js/slideshow.js`
- No breaking changes - adds new optional data fields
