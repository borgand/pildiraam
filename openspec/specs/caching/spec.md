# caching Specification

## Purpose
TBD - created by archiving change establish-baseline. Update Purpose after archive.
## Requirements
### Requirement: Disk Cache Storage
The system SHALL store album images and metadata in album-specific directories using content-addressed filenames.

#### Scenario: Album directory created with hashed name
- **WHEN** an album is cached for the first time
- **THEN** a directory is created at `{IMAGE_CACHE_DIR}/{album_hash}/`
- **AND** the album hash is the first 16 characters of SHA-256 of the token

#### Scenario: Images stored with SHA-256 filenames
- **WHEN** an image is downloaded from iCloud
- **THEN** it is saved with filename `{SHA-256 of URL}.jpg` (64 hex chars + .jpg)

#### Scenario: Metadata stored as JSON
- **WHEN** album metadata is fetched from iCloud
- **THEN** it is saved as `metadata.json` in the album directory
- **AND** includes album info, photo list, and lastSynced timestamp

#### Scenario: Cache mapping maintained
- **WHEN** images are cached
- **THEN** a `cache-mapping.json` file maps image IDs to cache filenames and original URLs

### Requirement: Memory Cache
The system SHALL maintain an in-memory cache of album data for fast access.

#### Scenario: Album data cached in memory
- **WHEN** album data is fetched from iCloud
- **THEN** it is stored in memory cache for subsequent requests

#### Scenario: Memory cache used as fallback
- **WHEN** disk cache is unavailable or being rebuilt
- **THEN** memory cache serves requests

### Requirement: Cache-First Architecture
The system SHALL prioritize disk cache for instant response, with background refresh.

#### Scenario: Disk cache checked first
- **WHEN** an image or metadata request arrives
- **THEN** disk cache is checked before memory cache or iCloud

#### Scenario: Background refresh for stale cache
- **WHEN** cached data is served and `lastSynced` is older than threshold
- **THEN** `needsBackgroundRefresh: true` is set in response
- **AND** background iCloud sync is triggered without blocking response

### Requirement: Image Download Service
The system SHALL download images from iCloud in background with progress tracking.

#### Scenario: Images downloaded concurrently
- **WHEN** album images need downloading
- **THEN** the service downloads them in parallel batches

#### Scenario: Download progress tracked
- **WHEN** downloads are in progress
- **THEN** `downloadInProgress` status is available to API consumers

#### Scenario: Incomplete downloads resume
- **WHEN** some images are missing from a partially cached album
- **THEN** only missing images are downloaded

### Requirement: Cache Size Management
The system SHALL enforce maximum cache size limits with LRU cleanup.

#### Scenario: Old files cleaned when limit reached
- **WHEN** cache size exceeds `IMAGE_CACHE_MAX_SIZE_GB`
- **THEN** oldest 25% of cached images are removed
- **AND** cleanup is logged with freed space details

### Requirement: Pending Fetch Deduplication
The system SHALL prevent duplicate concurrent fetches for the same album.

#### Scenario: Concurrent requests join existing fetch
- **WHEN** a fetch is in progress for an album
- **AND** another request arrives for the same album
- **THEN** the second request joins the existing fetch promise

