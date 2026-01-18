# Slideshow Frontend Specification Delta

## MODIFIED Requirements

### Requirement: Polling for New Images
The system SHALL poll for new images during download and periodically check for updates.

#### Scenario: Fast polling during download
- **WHEN** images are being downloaded
- **THEN** frontend polls every 3 seconds for updates

#### Scenario: Hourly refresh check
- **WHEN** download is complete
- **THEN** frontend switches to hourly refresh cycle (60 minutes default)
- **AND** on each refresh, new images are fetched and added to the slideshow
- **AND** the `recentImageIds` list is updated for promotion logic

#### Scenario: Custom refresh interval via URL parameter
- **WHEN** `?refresh=N` is provided in URL (N in minutes, 5-1440 range)
- **THEN** the refresh interval is set to N minutes instead of the default 60 minutes
