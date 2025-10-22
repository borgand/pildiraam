# Pildiraam - iCloud Shared Album Digital Photo Frame

## Project Overview
Build a TypeScript Node.js web service that creates a digital photo frame slideshow from iCloud shared albums. The service fetches images from public iCloud shared albums and displays them in a web-based slideshow interface optimized for older devices (iPad Mini 1st gen with iOS 9).

## Technical Stack
- **Backend**: Node.js (latest LTS) + TypeScript + Express.js
- **Frontend**: Vanilla HTML/CSS/JavaScript (ES5 compatible)
- **Key Library**: `icloud-shared-album` npm package
- **Deployment**: Containerized for cheap cloud hosting ($4-5/month)

## Architecture: Cache-First Server-Side Storage

Due to CORS restrictions preventing direct browser access to iCloud CDN, all images are cached server-side and served from the Pildiraam server. This architecture prioritizes **instant display from cache** with background refresh.

```mermaid
sequenceDiagram
    participant Browser
    participant Server
    participant DiskCache as Disk Cache
    participant iCloud

    Note over Browser,iCloud: Initial Request (Instant Display)
    Browser->>Server: 1. GET /album/xyz
    Server-->>Browser: 2. HTML UI (immediate)

    Browser->>Server: 3. GET /api/album/xyz/images
    Server->>DiskCache: 4. Check cache

    alt Cache Hit (Instant)
        DiskCache-->>Server: Images exist
        Server-->>Browser: 5a. Cached images (instant)<br/>{needsBackgroundRefresh: true}
        Browser->>Browser: 6. Display slideshow immediately

        opt Background Refresh (if stale)
            Server->>iCloud: 7. Fetch updates (background)
            iCloud-->>Server: Updated images
            Server->>DiskCache: 8. Update cache
        end
    else Cache Miss (First Visit)
        DiskCache-->>Server: No cache
        Server->>iCloud: 5b. Fetch from iCloud (slow)
        iCloud-->>Server: Images
        Server->>DiskCache: 6. Cache images
        Server-->>Browser: 7. Serve images
        Browser->>Browser: 8. Display slideshow
    end

    Note over Browser,Server: Image Requests
    Browser->>Server: GET /api/album/xyz/image/hash.jpg
    Server->>DiskCache: Serve from disk (immutable)
    DiskCache-->>Server: Image file
    Server-->>Browser: Image (1 year cache)

    Note over Browser,iCloud: Periodic Refresh (30 min)
    Browser->>Server: Refresh metadata
    Server->>DiskCache: Check freshness
    opt If Stale
        Server->>iCloud: Background sync
    end
```

## Request Flow (Cache-First Architecture)

### First Visit (No Cache)
1. **Initial Request**: `GET /album/:token` serves HTML UI immediately
2. **Image Metadata Request**: Frontend calls `GET /api/album/:token/images`
3. **Cache Miss**: Server detects no cached data, fetches from iCloud (slow - minutes)
4. **Download & Cache**: Server downloads all images from iCloud, stores in disk cache
5. **Response**: Server returns image metadata with server-based URLs
6. **Display**: Frontend loads images from `/api/album/:token/image/:filename` and starts slideshow

### Subsequent Visits (Cache Hit - Instant)
1. **Initial Request**: `GET /album/:token` serves HTML UI immediately
2. **Image Metadata Request**: Frontend calls `GET /api/album/:token/images`
3. **Cache Hit**: Server finds cached data, returns instantly with `{needsBackgroundRefresh: true}`
4. **Immediate Display**: Frontend displays slideshow instantly from cached images
5. **Background Refresh**: If cache is stale (>1 hour), server triggers background iCloud sync
6. **Periodic Frontend Refresh**: Frontend timer checks for updates every 30 minutes

### Image Serving
- All images served via `/api/album/:token/image/:filename`
- Images served from disk cache (ultra-fast)
- Browser caching enabled (1 year) due to content-addressed filenames
- No CORS issues as images come from same origin as the app

## Core Requirements

### 1. Backend API Service
**Framework**: Express.js with TypeScript
**Main Dependencies**:
- `express` - Web framework
- `icloud-shared-album` - iCloud shared album scraping
- `node-cache` - In-memory image metadata caching
- `axios` - HTTP requests for weather API
- `dotenv` - Environment configuration
- `helmet` - Security headers
- `express-rate-limit` - Rate limiting
- `cors` - CORS handling

### 2. Security & Privacy Implementation
**URL Structure**: `/album/:token` where token is the iCloud album identifier
- Example: `pildiraam.mydomain.com/album/B0z5qAGN1JIFd3y`
- Token validation: 15-character alphanumeric format
- Return 404 for invalid tokens (don't reveal invalidity)
- Optional basic HTTP authentication via environment variables

**Security Measures**:
- Hide Express version headers
- Rate limiting (100 requests per 15 minutes per IP)
- Input validation for album tokens
- Error handling that doesn't expose system details

### 3. API Endpoints
```
GET /                               # Landing page with instructions
GET /album/:token                   # Serve slideshow HTML interface (immediate response)
GET /api/album/:token/metadata      # Get quick album metadata (cached or loading state)
GET /api/album/:token/images        # Get paginated album images (disk cache -> memory cache -> iCloud)
                                    # Returns: { images[], metadata: { servedFromDiskCache, needsBackgroundRefresh }}
GET /api/album/:token/image/:filename  # Serve cached image by filename (ultra-fast, immutable)
GET /api/album/:token/weather       # Get weather overlay data (optional)
GET /api/health                     # Health check endpoint
POST /api/album/:token/refresh      # Force manual album refresh
GET /api/cache/stats                # Cache statistics (admin)
```

**Image Serving Flow (Cache-First - CORS Solution):**
1. Frontend requests `/api/album/:token/images`
2. Backend checks disk cache first (album-specific directory)
3. **Cache Hit**: Return image list instantly with server URLs: `/api/album/:token/image/abc123...def.jpg`
   - Response includes `{servedFromDiskCache: true, needsBackgroundRefresh: true/false}`
   - Frontend displays immediately (zero wait time)
   - Background refresh triggered if `lastSynced` > 1 hour old
4. **Cache Miss**: Server fetches from iCloud, downloads all images to disk cache, then returns
   - First visit is slow (minutes) but all subsequent visits are instant
5. **Image Requests**: Browser loads images via `/api/album/:token/image/:filename`
   - Server serves directly from disk cache (ultra-fast)
   - Content-addressed filenames enable 1-year browser caching
   - No CORS issues (same origin as API)
6. **Background Sync**: Server periodically checks iCloud for new images and updates cache

### 4. Data Models (TypeScript Interfaces)
```
interface AlbumImage {
    id: string;
    url: string;
    derivatives: {
        [height: string]: {
            checksum: string;
            fileSize: number;
            width: number;
            height: number;
            url: string;
            };
        };
    dateCreated?: string;
    caption?: string;
}

interface AlbumMetadata {
    streamName: string;
    userFirstName: string;
    userLastName: string;
    streamCtag: string;
    itemsReturned: number;
}

interface AlbumData {
    metadata: AlbumMetadata;
    photos: AlbumImage[];
    lastSynced: Date;
}
```

### 5. Image Randomization Strategy
**Default**: Sort by image hash/ID for deterministic randomization
```
const randomizeImages = (images: AlbumImage[]): AlbumImage[] => {
    return [...images].sort((a, b) => a.id.localeCompare(b.id));
};
```

**Alternative**: True random shuffle

```
const shuffleArray = <T>(array: T[]): T[] => {
    const shuffled = [...array];
    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
};
```

### 6. Caching Strategy (CORS Solution via Server-Side Storage)

**Problem**: Browsers cannot load images directly from iCloud CDN due to CORS restrictions.
**Solution**: Server downloads and caches all images, serves them from same origin.

**Three-Tier Caching System for Ultra-Fast Loading:**

**Tier 1: Disk Cache - Images + Metadata (Primary Storage)**
- **Purpose**: Permanent storage of downloaded iCloud images
- **Structure**: Album-specific subdirectories: `cache/images/{album_hash}/`
- **Album Hash**: Album tokens hashed to 16-character directory names (SHA-256)
- **Image Files**: Downloaded from iCloud, stored as SHA-256 filename hashes (64 chars + .jpg)
- **Metadata**: `metadata.json` per album (album info, photo list, timestamps)
- **Cache Mapping**: `cache-mapping.json` (imageId -> filename -> iCloud URL lookup)
- **Timestamps**:
  - `lastSynced`: When iCloud data was last fetched
  - `lastAccessed`: When album was last viewed (for cleanup)
- **Serving**: Via `/api/album/:token/image/:filename` endpoint
- **Browser Caching**: 1 year (immutable content-addressed filenames)
- **CORS**: No issues - same origin as API

**Tier 2: Memory Cache - Metadata Only (Speed Optimization)**
- **Purpose**: Avoid disk I/O for frequently accessed album metadata
- **Contents**: Album metadata only (not image files)
- **TTL**: 60 minutes default
- **Fallback**: Always backed by disk cache

**Tier 3: iCloud Fetch (Last Resort - Slow)**
- **When**: No disk cache exists (first visit or cache cleared)
- **Process**:
  1. Fetch album metadata from iCloud
  2. Download all image files from iCloud CDN
  3. Save images to disk cache with hashed filenames
  4. Save metadata and mapping to disk
  5. Load metadata into memory cache
  6. Return to frontend
- **Duration**: Minutes (downloads all images)

**Cache Priority Flow (Optimized for Instant Display):**
```
1. Check Disk Cache
   ├─ Cache Hit → Serve instantly
   │  ├─ Load metadata from disk (or memory cache)
   │  ├─ Return image list with server URLs
   │  ├─ Set needsBackgroundRefresh if lastSynced > 1 hour
   │  └─ Update lastAccessed timestamp
   └─ Cache Miss → Fetch from iCloud (slow)
      ├─ Download all images from iCloud
      ├─ Save to disk cache
      ├─ Load to memory cache
      └─ Return to frontend

2. Background Refresh (if stale)
   ├─ Check iCloud for new photos
   ├─ Download only new images
   ├─ Update cache files
   └─ Don't block frontend display
```

**Cache Benefits:**
- **First Visit**: Slow (minutes) - downloads everything from iCloud
- **All Subsequent Visits**: Instant (<100ms) - serves from disk cache
- **Background Refresh**: Keeps cache fresh without blocking display
- **No CORS Issues**: All images served from same origin
- **Bandwidth Savings**: Images downloaded once, served many times
- **Offline Capable**: Can serve cached albums without iCloud access


#### 6.1 Cache Cleanup

TODO: Add script/tool for periodic cleanup of old images from cache.

- Periodic cleanup of old images from cache
- Remove albums and images when `lastAccessed` is older than `CACHE_CLEANUP_INTERVAL_MINUTES`

### 7. Frontend Slideshow Interface
**Features**:
- Auto-advancing slideshow (URL param-configurable interval: 15 seconds default)
- Touch/click navigation (next/previous)
- Fullscreen mode support
- Loading states and error handling
- Responsive design (tablet and desktop)
- Smooth CSS transitions between images
- **Image loading from server cache** (no CORS issues - same origin)
- Progressive loading: Rolling window of 20 images loaded at a time
- Navigation: Moving back/forth resets the slideshow timer
- All images loaded via `/api/album/:token/image/:filename` endpoint

**Frontend Controls**:
- **Default Duration**: 15 seconds per image
- **URL Parameters**:
    - `?interval=30` - Custom interval in seconds (5-300 range)
    - `?refresh=60` - Custom refresh interval in minutes (5-1440 range)
    - `?fullscreen=true` - Start in fullscreen mode
    - `?weather=true` - Show weather overlay
    - `?clock=true` - Show clock overlay
- **Manual Controls**:
    - Arrow keys (left/right) - Previous/Next image
    - Space bar - Pause/Resume slideshow
    - F key - Toggle fullscreen
    - Touch/swipe gestures for mobile

### 8. Frontend Refresh Logic
```
// Frontend refresh implementation
const refreshImages = async () => {
    try {
        const response = await fetch(`/api/album/${albumToken}/images`);
        const newImages = await response.json();
        updateSlideshow(newImages);
    } catch (error) {
        console.error('Refresh failed:', error);
        // Continue with existing images
    }
};

// Set up periodic refresh (default: 30 minutes)
setInterval(refreshImages, refreshIntervalMs);
```

### 9. Environment Configuration
```
// Required environment variables
PORT: number                        # Server port (default: 3000)
NODE_ENV: string                    # development | production

// Optional configuration
CACHE_TTL_MINUTES: number          # Memory cache expiration (default: 60)
CACHE_CLEANUP_INTERVAL_MINUTES: number  # Cache cleanup interval for albums that are not accessed within this interval (default: 1440)
IMAGE_CACHE_ENABLED: boolean       # Enable disk image caching (default: true)
IMAGE_CACHE_DIR: string            # Cache directory path (default: ./cache/images)
IMAGE_CACHE_MAX_SIZE_GB: number    # Max cache size in GB (default: 5)
WEATHER_API_KEY: string            # Optional weather service key
REQUIRE_BASIC_AUTH: boolean        # Enable HTTP basic auth
BASIC_AUTH_USER: string            # Basic auth username
BASIC_AUTH_PASS: string            # Basic auth password
ALLOWED_IPS: string                # Comma-separated IP allowlist
```

### 10. Error Handling & Logging
- Structured logging with timestamps
- Error boundaries for iCloud API failures
- Graceful degradation when services unavailable
- Health check endpoint for monitoring
- Request logging for security audit

### 11. Deployment Requirements
Aimed at low-cost hosting on cheap cloud providers.

**Containerization**: Docker support for easy deployment
**Target Platforms**:
- DigitalOcean Droplets ($4/month)
- Railway ($5/month)
- Fly.io (free tier)

**Resource Requirements**:
- RAM: 256MB minimum
- CPU: 0.25 cores minimum
- Storage: 1GB (mainly for image cache)

### 12. Development Setup
```
{
    "scripts": {
        "dev": "ts-node-dev src/app.ts",
        "build": "tsc",
        "start": "node dist/app.js",
        "test": "jest",
        "lint": "eslint src/**/*.ts"
    }
}
```

## Project Structure
```
digital-photo-frame/
├── src/
│   ├── app.ts                      # Express app entry point
│   ├── types/
│   │   └── index.ts               # TypeScript interfaces
│   ├── routes/
│   │   ├── album.ts               # Album routes
│   │   ├── api.ts                 # API routes
│   │   └── health.ts              # Health check
│   ├── services/
│   │   ├── icloudService.ts       # iCloud album fetching
│   │   ├── weatherService.ts      # Weather API integration
│   │   ├── cacheService.ts        # Caching logic
│   │   └── authService.ts         # Authentication middleware
│   ├── middleware/
│   │   ├── security.ts            # Security middleware
│   │   ├── validation.ts          # Input validation
│   │   └── errorHandler.ts        # Error handling
│   └── utils/
│       ├── logger.ts              # Logging utility
│       └── config.ts              # Configuration management
├── public/
│   ├── index.html                 # Slideshow interface
│   ├── css/
│   │   └── slideshow.css          # Slideshow styles
│   └── js/
│       └── slideshow.js           # Slideshow logic (ES5)
├── Dockerfile
├── docker-compose.yml
├── package.json
├── tsconfig.json
├── .env.example
└── README.md
```

## DEVELOPMENT NOTES FOR CLAUDE CODE

### Implementation Steps
-  [x] Initialize TypeScript Node.js project with proper tsconfig.json
-  [x] Set up Express.js with security middleware
-  [x] Implement token-based routing for /album/:token
-  [x] Integrate icloud-shared-album package to fetch album data and cache it
-  [x] Create basic slideshow HTML/CSS/JS
-  [x] Implement frontend refresh logic
-  [x] Implement frontend navigation controls
-  [x] Implement frontend fullscreen mode
-  [x] Implement frontend error handling
-  [x] Implement health check endpoint
-  [x] Implement backend logging
-  [x] Implement backend caching
-  [x] Implement authentication middleware
-  [x] Implement frontend clock overlay
-  [x] Implement frontend weather overlay
-  [x] Create beautiful landing page with instructions
-  [x] Optimize performance with progressive loading
-  [x] Implement streaming/background image loading

### Key Implementation Priorities
1. **Cache-first architecture** - Instant display from disk cache, background refresh for updates
2. **CORS solution** - Server downloads and serves all images (no direct iCloud CDN access)
3. **Performance first** - UI loads immediately, cached images served in <100ms
4. **Security** - Token validation and rate limiting
5. **ES5 compatibility** - For older browsers such as iOS 9
6. **Progressive loading** - Start slideshow with first batch, load more in background
7. **Error handling** - Graceful fallbacks for iCloud API failures
8. **Smart caching** - Three-tier system minimizes iCloud API calls and download bandwidth

### Performance Optimizations Implemented

**Cache-First Architecture (CORS Solution):**
- **Disk cache priority**: Check disk cache first, serve instantly if available
- **Zero wait time**: Cached albums display in <100ms
- **Background refresh**: Update check happens after display, not before
- **Server-side image storage**: All images downloaded from iCloud and cached locally
- **Same-origin serving**: Images served from `/api/album/:token/image/:filename` (no CORS)

**Immediate UI Response:**
- Album route serves HTML immediately without waiting for iCloud data
- Image metadata API responds from cache instantly
- Loading states provide user feedback only on first visit (cache miss)
- Background iCloud fetching triggered asynchronously when cache stale

**Smart Caching Strategy:**
- **Three-tier cache**: Disk (images + metadata) → Memory (metadata only) → iCloud (slow)
- **Content-addressed filenames**: SHA-256 hashes enable immutable caching
- **Browser caching**: 1-year cache headers for image files
- **Incremental updates**: Only download new images during background refresh
- **Cache persistence**: Albums remain available even if iCloud is down

**Progressive Loading:**
- Paginated image loading (20 images initially, more in background)
- Slideshow starts with first batch while remaining images load
- Automatic retry mechanisms for failed requests
- Rolling window keeps memory usage low

**Frontend Optimizations:**
- Loading progress indicators and informative messages
- Automatic retry logic with exponential backoff
- Background image preloading while slideshow is active
- Direct server image loading (no CORS preflight delays)

### Testing Strategy
- Test with actual iCloud shared album token
- Verify iOS 9 Safari compatibility
- Test rate limiting and security measures
- Validate image randomization works correctly

## Acceptance Criteria
1. **Cache-first architecture**: Cached albums display instantly (<100ms), no wait for iCloud
2. **CORS solution**: All images served from server cache, not iCloud CDN directly
3. **Image downloading**: Server successfully downloads and caches images from iCloud
4. **Instant subsequent visits**: Second+ visits to album display immediately from disk cache
5. **Background refresh**: Stale cache triggers background iCloud sync without blocking display
6. **Slideshow functionality**: Displays images with smooth transitions on iOS 9 Safari
7. **Security**: Invalid tokens return 404 without revealing system information
8. **Performance**: Service deploys to $5/month hosting with <30 second startup time
9. **TypeScript**: All code compiles without errors
10. **Security headers**: Rate limiting and security headers implemented
11. **Monitoring**: Health check endpoint returns service status
12. **Overlays**: Weather and clock overlays work correctly (if enabled)
13. **Error handling**: Service handles iCloud API failures gracefully
14. **Randomization**: Image randomization works consistently
15. **No CORS errors**: Browser can load all images from server cache

## Nice-to-Have Features
- Multiple album support via comma-separated tokens
- Admin interface for cache management
- Image preloading for smoother transitions
- Keyboard shortcuts for manual navigation
- Configuration UI for slideshow settings
- Prometheus metrics endpoint for monitoring

This specification provides a complete foundation for building a secure, performant, and cost-effective digital photo frame solution using modern TypeScript and Node.js practices.
