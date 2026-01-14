# API Specification Delta

## MODIFIED Requirements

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

## ADDED Requirements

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
