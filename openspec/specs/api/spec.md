# api Specification

## Purpose
TBD - created by archiving change establish-baseline. Update Purpose after archive.
## Requirements
### Requirement: Album HTML Endpoint
The system SHALL serve the slideshow HTML interface immediately when `GET /album/:token` is requested, without waiting for iCloud data.

#### Scenario: Valid token serves HTML immediately
- **WHEN** a request is made to `/album/:token` with a valid 15-character alphanumeric token
- **THEN** the server responds immediately with the slideshow HTML page
- **AND** triggers background iCloud fetch for cache warming

#### Scenario: Invalid token returns 404
- **WHEN** a request is made to `/album/:token` with an invalid token format
- **THEN** the server returns HTTP 404 without exposing system details

### Requirement: Album Metadata Endpoint
The system SHALL provide album metadata via `GET /api/album/:token/metadata` with cache-first serving.

#### Scenario: Metadata served from disk cache
- **WHEN** the album has cached metadata on disk
- **THEN** the server returns metadata instantly with `servedFromDiskCache: true`
- **AND** includes album name, photo count, and last synced timestamp

#### Scenario: Metadata served from memory cache
- **WHEN** disk cache is unavailable but memory cache exists
- **THEN** the server returns metadata from memory cache with `cached: true`

#### Scenario: Loading state returned when no cache
- **WHEN** no cached metadata exists
- **THEN** the server returns `loading: true` with placeholder metadata
- **AND** triggers background iCloud fetch if not already in progress

#### Scenario: Error state returned for failed albums
- **WHEN** a previous fetch failed with a rate limit or other error
- **THEN** the server returns error details including `errorCode`, `errorMessage`, and `canRetry`

### Requirement: Album Images Endpoint
The system SHALL provide paginated album images via `GET /api/album/:token/images`.

#### Scenario: Cached images served with pagination
- **WHEN** images are cached on disk
- **THEN** the server returns paginated images (default 20, max 100) with server-side URLs
- **AND** applies deterministic randomization based on image ID
- **AND** includes `downloadInProgress` status

#### Scenario: Empty list while downloading
- **WHEN** no images are cached yet
- **THEN** the server returns empty images array with `loading: true`
- **AND** triggers background download from iCloud

#### Scenario: Incomplete download resumes automatically
- **WHEN** metadata shows more images than are cached
- **THEN** the server triggers background download for missing images

#### Scenario: Recent images identified in response
- **WHEN** images are returned
- **THEN** each image includes `batchDateCreated` field (when added to album)
- **AND** response metadata includes `recentImageIds` array containing IDs of images added within last 30 days

### Requirement: Image Serving Endpoint
The system SHALL serve cached images via `GET /api/album/:token/image/:filename` with immutable caching.

#### Scenario: Cached image served with long-term caching
- **WHEN** a valid SHA-256 filename is requested
- **THEN** the server serves the image from disk cache
- **AND** sets `Cache-Control: public, max-age=31536000, immutable`
- **AND** sets `X-Cache-Status: HIT`

#### Scenario: Invalid filename format rejected
- **WHEN** a filename not matching `/^[a-f0-9]{64}\.jpg$/` is requested
- **THEN** the server returns HTTP 400 with error message

#### Scenario: Missing image returns 404
- **WHEN** a valid filename format is requested but file does not exist
- **THEN** the server returns HTTP 404

### Requirement: Weather Endpoint
The system SHALL provide weather data via `GET /api/album/:token/weather` when configured.

#### Scenario: Weather data returned for location
- **WHEN** weather API is configured and location parameters provided
- **THEN** the server returns temperature, location, and weather icon

#### Scenario: Weather unavailable returns 503
- **WHEN** weather API is not configured or fails
- **THEN** the server returns HTTP 503 with appropriate message

### Requirement: Manual Refresh Endpoint
The system SHALL support forced album refresh via `POST /api/album/:token/refresh`.

#### Scenario: Successful refresh returns new data
- **WHEN** refresh is triggered
- **THEN** the server invalidates cache and fetches fresh data from iCloud
- **AND** returns success with photo count and refresh duration

#### Scenario: Failed refresh returns 503
- **WHEN** iCloud fetch fails during refresh
- **THEN** the server returns HTTP 503 with error details

### Requirement: Health Check Endpoint
The system SHALL provide a health check via `GET /api/health`.

#### Scenario: Health check returns service status
- **WHEN** health endpoint is called
- **THEN** the server returns OK status for monitoring systems

### Requirement: Cache Stats Endpoint
The system SHALL provide cache statistics via `GET /api/cache/stats`.

#### Scenario: Cache stats returned
- **WHEN** cache stats are requested
- **THEN** the server returns current cache state information

### Requirement: Recent Image Data
The system SHALL extract and provide batch date information for images to enable recency-based promotion.

#### Scenario: Batch date extracted from iCloud
- **WHEN** album data is fetched from iCloud
- **THEN** the `batchDateCreated` field is extracted for each image
- **AND** stored in cache alongside other image metadata

#### Scenario: Recent images computed based on 30-day window
- **WHEN** images endpoint is called
- **THEN** server computes which images were added within last 30 days
- **AND** returns their IDs in `metadata.recentImageIds` array

