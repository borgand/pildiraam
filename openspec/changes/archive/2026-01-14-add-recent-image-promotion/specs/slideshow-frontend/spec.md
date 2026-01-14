# Slideshow Frontend Specification Delta

## MODIFIED Requirements

### Requirement: Auto-Advancing Slideshow
The system SHALL automatically advance through images at a configurable interval, with promotion of recently added images.

#### Scenario: Default 15-second interval
- **WHEN** slideshow starts without interval parameter
- **THEN** images advance every 15 seconds

#### Scenario: Custom interval via URL parameter
- **WHEN** `?interval=30` is provided in URL
- **THEN** images advance every 30 seconds
- **AND** interval is clamped to 5-300 seconds range

#### Scenario: Recent images promoted during auto-advance
- **WHEN** slideshow auto-advances to next image
- **AND** recent images exist (added within last 30 days)
- **THEN** there is a 20% chance of showing a random recent image instead of the normal next image

#### Scenario: Normal progression without recent images
- **WHEN** slideshow auto-advances
- **AND** no recent images exist
- **THEN** slideshow follows normal sequential order

## ADDED Requirements

### Requirement: Recent Image Promotion
The system SHALL promote recently added images to appear more frequently in the slideshow rotation.

#### Scenario: Recent images stored on load
- **WHEN** images are loaded from API
- **THEN** the `recentImageIds` from metadata are stored for promotion logic

#### Scenario: 20% promotion chance on auto-advance
- **WHEN** slideshow auto-advances (not manual navigation)
- **AND** recent images list is not empty
- **THEN** with 20% probability, a random image from `recentImageIds` is shown instead

#### Scenario: Manual navigation bypasses promotion
- **WHEN** user manually navigates via keyboard, touch, or buttons
- **THEN** promotion logic is not applied
- **AND** normal prev/next behavior occurs

#### Scenario: Promoted image does not affect position
- **WHEN** a recent image is shown via promotion
- **THEN** the current position in the main sequence is preserved
- **AND** next auto-advance continues from that position (or promotes again)
