# Pildiraam - iCloud Shared Album Digital Photo Frame

## Project Overview
Build a TypeScript Node.js web service that creates a digital photo frame slideshow from iCloud shared albums. The service fetches images from public iCloud shared albums and displays them in a web-based slideshow interface optimized for older devices (iPad Mini 1st gen with iOS 9).

## Technical Stack
- **Backend**: Node.js (latest LTS) + TypeScript + Express.js
- **Frontend**: Vanilla HTML/CSS/JavaScript (ES5 compatible)
- **Key Library**: `icloud-shared-album` npm package
- **Deployment**: Containerized for cheap cloud hosting ($4-5/month)

## Architecture: Frontend-Driven Refresh

```
┌─────────────┐    ┌─────────────┐    ┌─────────────┐
│   Browser   │───▶│ Pildiraam   │    │   iCloud    │
│             │    │   Server    │    │   Shared    │
│   1. GET    │    │             │    │   Album     │
│ /album/xyz  │    │ 2. Serves   │    │             │
│             │◀───│   HTML UI   │    │             │
└─────────────┘    └─────────────┘    └─────────────┘
       │                   ▲                   ▲
       │ 3. GET            │                   │ 4. Fetch
       │ /api/album/xyz    │                   │   images
       │ /images           │                   │
       ▼                   │                   │
┌─────────────┐           │                   │
│   Frontend  │───────────┘                   │
│ JS Timer    │ 5. Periodic refresh           │
│             │    every X minutes            │
│ 6. Update   │───────────────────────────────┘
│ slideshow   │
└─────────────┘
```

## Request Flow
1. **Initial Request**: `GET /album/:token` serves HTML UI immediately (no waiting for iCloud)
2. **Metadata Fetch**: Frontend calls `GET /api/album/:token/metadata` for quick album info
3. **Progressive Loading**: Frontend calls `GET /api/album/:token/images?limit=20` for initial batch
4. **Background Loading**: Automatically load more images while slideshow starts
5. **Slideshow**: Display randomized images with 15-second default interval
6. **Periodic Refresh**: Frontend timer calls API every 30 minutes for updates
7. **Navigation**: Arrow keys and swipe gestures for manual control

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

**Image Serving Flow:**
1. Frontend requests `/api/album/:token/images`
2. Backend checks disk cache first (album-specific directory)
3. If cached: Return images instantly with filenames like `/api/album/:token/image/abc123...def.jpg`
4. Frontend receives `needsBackgroundRefresh: true` flag
5. Frontend displays images immediately and triggers background metadata refresh
    1. NOTE: The image is referenced by it's filename on disk, not iCloud URL
6. Fresh data cached for next visit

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

### 6. Caching Strategy
**Three-Tier Caching System for Ultra-Fast Loading:**

**Tier 1: Disk Cache (images + metadata)**
- Album-specific subdirectories: `cache/images/{album_hash}/`
- Album tokens hashed to 16-character directory names (SHA-256)
- Images cached as SHA-256 filename hashes (64 chars + .jpg)
- Metadata cached to disk: `metadata.json` per album
- Cache mapping file: `cache-mapping.json` (imageId -> filename lookup)
- Keeps `lastSynced` timestamp in `metadata.json`
- Keeps `lastAccessed` timestamp in `cache-mapping.json` for image cleanup
- Immutable browser caching (1 year) with content-addressed filenames
- Served via `/api/album/:token/image/:filename` endpoint

**Tier 2: Memory Cache (only metadata)**
- In-memory cache for album data (TTL: 60 minutes default)
- Automatic fallback if disk cache unavailable
- Cache key: album token

**Tier 3: iCloud Fetch (Slow - minutes)**
- Direct fetch from iCloud API when no cache available
- Automatically caches to disk and memory for future requests

**Cache Priority Flow:**
1. Check Disk Cache → Serve instantly if available (with `needsBackgroundRefresh: true` if `lastSynced` is older than 1 hour)
2. Check Memory Cache → Serve quickly if available
3. Fetch from iCloud → Cache to disk and memory, then serve

**Cache Benefits:**
- First visit: Slow iCloud fetch (cached for future)
- Subsequent visits: Instant disk cache serving
- Frontend triggers background refresh for fresh data
- Zero wait time for cached albums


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
- Direct image loading from iCloud CDN (no CORS issues)
- a rolling window of 20 images are fetched - on each advance, the oldest image is removed from the cache and new images are fetched from iCloud
- moving back and forth between images is supported within this rolling window
- moving back and forth resets the slideshow timer each time (as if the image was just loaded and the timer started over)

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
1. **Performance first** - UI loads immediately, iCloud data fetches in background
2. **Security** - token validation and rate limiting
3. **ES5 compatibility** - for older browsers such as iOS 9
4. **Progressive loading** - start slideshow with first batch, load more in background
5. **Error handling** - graceful fallbacks for iCloud API failures
6. **Caching** - minimize API calls to iCloud
7. **Direct image linking** - no server-side image proxying needed

### Performance Optimizations Implemented

**Immediate UI Response:**
- Album route serves HTML immediately without waiting for iCloud data
- Background iCloud fetching triggered asynchronously
- Loading states provide user feedback during data fetching

**Progressive Loading:**
- Metadata endpoint provides quick album info
- Paginated image loading (20 images initially, more in background)
- Slideshow starts with first batch while remaining images load
- Automatic retry mechanisms for failed iCloud requests

**Smart Caching:**
- In-memory cache prevents repeated iCloud API calls
- Cache-first strategy for instant responses
- Background cache warming on album access
- Graceful fallback to cached data on iCloud failures

**Frontend Optimizations:**
- Chunked image loading to avoid overwhelming slower connections
- Loading progress indicators and informative messages
- Automatic retry logic with exponential backoff
- Background image preloading while slideshow is active

### Testing Strategy
- Test with actual iCloud shared album token
- Verify iOS 9 Safari compatibility
- Test rate limiting and security measures
- Validate image randomization works correctly

## Acceptance Criteria
1. Service successfully fetches images from valid iCloud shared album tokens
2. Slideshow displays images with smooth transitions on iOS 9 Safari
3. URLs with invalid tokens return 404 without revealing system information
4. Caching reduces iCloud API calls and improves performance
5. Service deploys successfully to $5/month hosting with <30 second startup time
6. All TypeScript code compiles without errors
7. Basic security headers and rate limiting are implemented
8. Health check endpoint returns service status
9. Weather and clock overlays work correctly (if enabled)
10. Service handles iCloud API failures gracefully
11. Image randomization works consistently
12. Frontend refresh mechanism works without server-side cron jobs

## Nice-to-Have Features
- Multiple album support via comma-separated tokens
- Admin interface for cache management
- Image preloading for smoother transitions
- Keyboard shortcuts for manual navigation
- Configuration UI for slideshow settings
- Prometheus metrics endpoint for monitoring

This specification provides a complete foundation for building a secure, performant, and cost-effective digital photo frame solution using modern TypeScript and Node.js practices.
