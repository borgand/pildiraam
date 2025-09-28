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
1. **Initial Request**: `GET /album/:token` serves HTML UI
2. **Image Fetch**: Frontend calls `GET /api/album/:token/images`
3. **Backend Fetch**: Server fetches from iCloud using token
4. **Slideshow**: Display randomized images with 15-second default interval
5. **Periodic Refresh**: Frontend timer calls API every 30 minutes for updates
6. **Navigation**: Arrow keys and swipe gestures for manual control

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
GET /album/:token                   # Serve slideshow HTML interface
GET /api/album/:token/images        # Get randomized album images JSON
GET /api/album/:token/weather       # Get weather overlay data (optional)
GET /api/health                     # Health check endpoint
```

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
- In-memory cache for album data (TTL: 60 minutes default)
- Cache invalidation on manual refresh
- Cache key: album token
- Graceful fallback to last cached data if iCloud fetch fails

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
CACHE_TTL_MINUTES: number          # Cache expiration (default: 60)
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
**Containerization**: Docker support for easy deployment
**Target Platforms**:
- DigitalOcean Droplets ($4/month)
- Railway ($5/month)
- Fly.io (free tier)

**Resource Requirements**:
- RAM: 256MB minimum
- CPU: 0.25 cores minimum
- Storage: 1GB (mainly for dependencies)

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
-  [ ] Initialize TypeScript Node.js project with proper tsconfig.json
-  [ ] Set up Express.js with security middleware
-  [ ] Implement token-based routing for /album/:token
-  [ ] Integrate icloud-shared-album package to ftech album data and cache it
-  [ ] Create basic slideshow HTML/CSS/JS
-  [ ] Implement frontend refresh logic
-  [ ] Implement frontend navigation controls
-  [ ] Implement frontend fullscreen mode
-  [ ] Implement frontend error handling
-  [ ] Implement frontend health check endpoint
-  [ ] Implement frontend logging
-  [ ] Implement frontend caching
-  [ ] Implement frontend authentication
-  [ ] Implement frontend clock overlay
-  [ ] Implement frontend weather overlay

### Key Implementation Priorities
1. Security first - token validation and rate limiting
2. when not limiting functionality, try to stick with ES5 for compatibility with older browsers such as iOS 9
3. Error handling - graceful fallbacks for iCloud API failures
4. Caching - minimize API calls to iCloud
5. Direct image linking - no server-side image proxying needed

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
