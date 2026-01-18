# Project Context

## Purpose
Pildiraam is a digital photo frame web service that displays slideshows from iCloud shared albums. It is optimized for older devices like iPad Mini 1st generation with iOS 9, making it ideal for repurposing legacy tablets as dedicated photo frames.

## Tech Stack
- **Backend**: Node.js (LTS) + TypeScript + Express.js
- **Frontend**: Vanilla HTML/CSS/JavaScript (ES5 compatible)
- **Key Library**: `icloud-shared-album` npm package for iCloud integration
- **Deployment**: Docker, targeting cheap cloud hosting ($4-5/month)

## Project Conventions

### Code Style
- TypeScript with strict mode enabled
- ES5 JavaScript in frontend for iOS 9 compatibility
- Structured logging with timestamps via custom Logger utility
- Async/await patterns with proper error handling
- Wrap lines at 80 characters

### Architecture Patterns
- **Cache-First**: Always serve from disk cache first, refresh in background
- **Three-Tier Caching**: Disk cache → Memory cache → iCloud fetch
- **Non-Blocking**: UI and cached responses served immediately, iCloud fetches are background operations
- **Content-Addressed Storage**: Image filenames are SHA-256 hashes enabling immutable caching

### Testing Strategy
- Test with actual iCloud shared album tokens
- Verify iOS 9 Safari compatibility
- Validate rate limiting and security measures
- Test cache behavior under various conditions

### Git Workflow
- Main branch for production-ready code
- Feature branches for new capabilities
- Spec-driven development via OpenSpec for significant changes

## Domain Context
- **Album Token**: 15-character alphanumeric identifier from iCloud shared album URL
- **iCloud CDN**: Direct browser access blocked by CORS, hence server-side caching
- **Rate Limiting**: iCloud API may return 509/429 errors requiring backoff
- **Cache Warming**: First visit downloads all images (slow), subsequent visits instant

## Important Constraints
- **ES5 Compatibility**: No ES6+ features in frontend JavaScript
- **Low Resource Target**: Must run on 256MB RAM, 0.25 cores
- **CORS Workaround**: All images must be served from same origin as API
- **Rate Limit Handling**: Must gracefully handle iCloud API throttling

## External Dependencies
- **iCloud Shared Albums API**: Via `icloud-shared-album` library
- **OpenWeatherMap API**: Optional weather overlay (requires API key)
