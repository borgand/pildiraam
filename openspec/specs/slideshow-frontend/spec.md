# slideshow-frontend Specification

## Purpose
TBD - created by archiving change establish-baseline. Update Purpose after archive.
## Requirements
### Requirement: ES5 JavaScript Compatibility
The system SHALL use ES5-compatible JavaScript for the slideshow to support iOS 9 Safari.

#### Scenario: Slideshow runs on iPad Mini 1st gen
- **WHEN** the slideshow is loaded on iOS 9 Safari
- **THEN** all JavaScript executes without errors
- **AND** slideshow functionality works correctly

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

### Requirement: Manual Navigation
The system SHALL support manual image navigation via multiple input methods.

#### Scenario: Keyboard arrow navigation
- **WHEN** left/right arrow keys are pressed
- **THEN** slideshow navigates to previous/next image
- **AND** slideshow timer resets

#### Scenario: Touch swipe navigation
- **WHEN** user swipes left/right on touch device
- **THEN** slideshow navigates to next/previous image

#### Scenario: Button click navigation
- **WHEN** prev/next buttons are clicked
- **THEN** slideshow navigates accordingly

### Requirement: Play/Pause Control
The system SHALL allow pausing and resuming the slideshow.

#### Scenario: Space bar toggles play/pause
- **WHEN** space bar is pressed
- **THEN** slideshow pauses if playing, or resumes if paused

#### Scenario: Play/pause button updates state
- **WHEN** play/pause button is clicked
- **THEN** slideshow state toggles and button icon updates

### Requirement: Fullscreen Mode
The system SHALL support fullscreen display of the slideshow.

#### Scenario: F key toggles fullscreen
- **WHEN** F key is pressed
- **THEN** slideshow enters or exits fullscreen mode

#### Scenario: URL parameter starts fullscreen
- **WHEN** `?fullscreen=true` is provided
- **THEN** slideshow enters fullscreen mode after load

#### Scenario: Fullscreen button toggles mode
- **WHEN** fullscreen button is clicked
- **THEN** slideshow enters or exits fullscreen mode

### Requirement: Progress Bar
The system SHALL display a progress bar showing time until next image.

#### Scenario: Progress bar animates during playback
- **WHEN** slideshow is playing
- **THEN** progress bar fills from 0% to 100% over the interval duration

#### Scenario: Progress resets on navigation
- **WHEN** user manually navigates to another image
- **THEN** progress bar resets to 0%

### Requirement: Image Preloading
The system SHALL preload images around the current position for smooth transitions.

#### Scenario: Rolling window preloading
- **WHEN** slideshow is displaying an image
- **THEN** images within preload window (default 3 on each side) are loaded
- **AND** older loaded images outside window may be unloaded for memory management

### Requirement: Clock Overlay
The system SHALL display a clock overlay when enabled.

#### Scenario: Clock enabled via URL parameter
- **WHEN** `?clock=true` is provided
- **THEN** current time and date are displayed
- **AND** clock updates every second

### Requirement: Weather Overlay
The system SHALL display weather information when enabled.

#### Scenario: Weather enabled via URL parameter
- **WHEN** `?weather=true` is provided
- **THEN** weather overlay is shown
- **AND** temperature, location, and weather icon are displayed

### Requirement: Album Information Display
The system SHALL display album metadata and photo information.

#### Scenario: Album name and counter shown
- **WHEN** slideshow is active
- **THEN** album name and photo counter (e.g., "5 / 100") are displayed

#### Scenario: Photo caption and date shown
- **WHEN** current photo has caption or date metadata
- **THEN** caption and formatted date are displayed

### Requirement: Loading States
The system SHALL display appropriate loading states during data fetching.

#### Scenario: Loading screen while fetching
- **WHEN** images are being downloaded from iCloud
- **THEN** loading screen shows progress message (e.g., "Downloading: 50/200")

#### Scenario: Slideshow starts with partial data
- **WHEN** some images are available but download continues
- **THEN** slideshow starts with available images
- **AND** new images are added as they download

### Requirement: Error Handling and Recovery
The system SHALL handle errors gracefully with retry capability.

#### Scenario: Error screen with retry button
- **WHEN** an error occurs (e.g., network failure)
- **THEN** error screen is shown with message and retry button

#### Scenario: Rate limit error with auto-recovery
- **WHEN** iCloud returns 429 or 509 rate limit error
- **THEN** error message explains the situation
- **AND** auto-recovery timer is set for 60 minutes

#### Scenario: Manual retry clears error state
- **WHEN** retry button is clicked
- **THEN** error state is cleared via refresh endpoint
- **AND** fresh data fetch is attempted

### Requirement: Polling for New Images
The system SHALL poll for new images during download.

#### Scenario: Fast polling during download
- **WHEN** images are being downloaded
- **THEN** frontend polls every 3 seconds for updates

#### Scenario: Daily refresh check
- **WHEN** download is complete
- **THEN** frontend switches to daily refresh cycle (24 hours)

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

