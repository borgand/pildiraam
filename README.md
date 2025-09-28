# Pildiraam - iCloud Shared Album Digital Photo Frame

A TypeScript Node.js web service that creates a digital photo frame slideshow from iCloud shared albums. Optimized for older devices like iPad Mini 1st generation with iOS 9.

## Features

### 🖼️ Slideshow
- **Auto-advancing slideshow** with configurable intervals (5-300 seconds, default: 15s)
- **Manual navigation** with touch/swipe gestures and keyboard controls
- **Smooth fade transitions** between images
- **Fullscreen mode** support across browsers
- **Progress bar** showing slideshow advancement
- **Play/pause controls** for manual management

### 📱 Device Compatibility
- **ES5 JavaScript** for iOS 9 Safari compatibility
- **Responsive design** for tablets and desktops
- **Touch/swipe gestures** for mobile navigation
- **Keyboard shortcuts** (arrows, space, F for fullscreen)

### 🔄 Data Management
- **Immediate UI loading** - No waiting for iCloud data to see the interface
- **Progressive loading** - Start slideshow with first batch, load more in background
- **Smart caching** with TTL and graceful fallbacks
- **Automatic refresh** every 30 minutes (configurable: 5-1440 minutes)
- **Manual refresh** endpoint for immediate updates
- **Image randomization** with deterministic or true random modes
- **Background image preloading** for smooth slideshow experience

### 🌤️ Overlays
- **Clock overlay** with real-time updates
- **Weather overlay** with OpenWeatherMap integration
- **Album information** with photo counter and sync status

### 🔒 Security
- **Token-based access** with 15-character validation
- **Rate limiting** (100 requests per 15 minutes)
- **Security headers** with helmet.js
- **Optional basic HTTP authentication**
- **IP allowlist** support

## Quick Start

### Prerequisites
- Node.js 18+ LTS
- iCloud shared album token (15-character alphanumeric)

### Installation

1. **Clone and install dependencies:**
   ```bash
   git clone <repository>
   cd pildiraam
   npm install
   ```

2. **Create environment file:**
   ```bash
   cp .env.example .env
   # Edit .env with your configuration
   ```

3. **Start development server:**
   ```bash
   npm run dev
   ```

4. **Access slideshow:**
   ```
   http://localhost:3000/album/YOUR_ALBUM_TOKEN
   ```

### URL Parameters

Customize the slideshow behavior with URL parameters:

```
http://localhost:3000/album/B0z5qAGN1JIFd3y?interval=30&clock=true&weather=true&fullscreen=true
```

- `interval=30` - Slideshow interval in seconds (5-300)
- `refresh=60` - Refresh interval in minutes (5-1440)
- `fullscreen=true` - Start in fullscreen mode
- `clock=true` - Show clock overlay
- `weather=true` - Show weather overlay

## Configuration

### Environment Variables

```bash
# Server Configuration
PORT=3000
NODE_ENV=development

# Caching
CACHE_TTL_MINUTES=60

# Weather (Optional)
WEATHER_API_KEY=your_openweathermap_api_key

# Authentication (Optional)
REQUIRE_BASIC_AUTH=false
BASIC_AUTH_USER=admin
BASIC_AUTH_PASS=password

# Security (Optional)
ALLOWED_IPS=127.0.0.1,::1
```

### Getting iCloud Album Token

1. Open an iCloud shared album in your browser
2. Extract the token from the URL: `https://www.icloud.com/sharedalbum/#B0z5qAGN1JIFd3y`
3. The token is the 15-character part: `B0z5qAGN1JIFd3y`

## API Endpoints

### Public Endpoints
- `GET /` - Landing page with setup instructions
- `GET /album/:token` - Serve slideshow interface (immediate response)
- `GET /api/health` - Health check

### Album API
- `GET /api/album/:token/metadata` - Get quick album info (cached or loading state)
- `GET /api/album/:token/images` - Get paginated album images (supports ?limit=20&offset=0)
- `GET /api/album/:token/weather` - Get weather data
- `POST /api/album/:token/refresh` - Force album refresh

### Admin API
- `GET /api/cache/stats` - Cache statistics

## Performance Features

### ⚡ Instant Loading
- **Immediate UI Response** - Slideshow interface loads instantly without waiting for iCloud
- **Progressive Data Loading** - Images load in the background while you see the interface
- **Smart Loading States** - Informative progress messages during iCloud data fetching

### 🔄 Optimized Data Flow
1. **UI First** - Interface appears immediately when visiting `/album/token`
2. **Metadata Quick** - Basic album info loads first
3. **Batch Loading** - Images load in chunks of 20 for faster initial display
4. **Background Loading** - Remaining images load while slideshow starts
5. **Cache Warmth** - Subsequent visits are instant thanks to intelligent caching

### 📊 Large Album Support
- **Pagination** - Handles albums with 1000+ photos efficiently
- **Memory Management** - Only keeps necessary images in memory
- **Retry Logic** - Automatic retry for failed iCloud requests
- **Graceful Degradation** - Works even when iCloud is slow or unresponsive

## Controls

### Keyboard Shortcuts
- **Arrow Keys** - Navigate between photos
- **Space Bar** - Play/pause slideshow
- **F Key** - Toggle fullscreen mode

### Touch/Mouse
- **Swipe Left/Right** - Navigate between photos
- **Click Controls** - Use on-screen navigation buttons
- **Hover** - Show controls overlay

## Deployment

### Docker (Recommended)

1. **Build and run with Docker Compose:**
   ```bash
   docker-compose up -d
   ```

2. **Or build manually:**
   ```bash
   docker build -t pildiraam .
   docker run -p 3000:3000 -e NODE_ENV=production pildiraam
   ```

### Cloud Platforms

The application is designed for cheap cloud hosting ($4-5/month):

- **DigitalOcean Droplets** - $4/month
- **Railway** - $5/month
- **Fly.io** - Free tier available

### Resource Requirements
- **RAM:** 256MB minimum
- **CPU:** 0.25 cores minimum
- **Storage:** 1GB (mainly for dependencies)
- **Startup Time:** <30 seconds

## Development

### Scripts
```bash
npm run dev          # Start development server
npm run build        # Build TypeScript
npm run start        # Start production server
npm run lint         # Lint TypeScript files
npm run test         # Run tests (when implemented)
```

### Project Structure
```
pildiraam/
├── src/
│   ├── app.ts                    # Express app entry point
│   ├── types/index.ts           # TypeScript interfaces
│   ├── routes/
│   │   ├── album.ts             # Album routes
│   │   └── api.ts               # API routes
│   ├── services/
│   │   ├── icloudService.ts     # iCloud integration
│   │   ├── cacheService.ts      # Caching logic
│   │   ├── weatherService.ts    # Weather API
│   │   └── authService.ts       # Authentication
│   ├── middleware/
│   │   ├── security.ts          # Security middleware
│   │   ├── validation.ts        # Input validation
│   │   └── errorHandler.ts      # Error handling
│   └── utils/
│       ├── config.ts            # Configuration
│       └── logger.ts            # Logging
├── public/
│   ├── index.html               # Slideshow interface
│   ├── css/slideshow.css        # Slideshow styles
│   └── js/slideshow.js          # ES5 slideshow logic
├── Dockerfile                   # Container configuration
├── docker-compose.yml          # Docker Compose setup
└── package.json                # Dependencies and scripts
```

## Troubleshooting

### Common Issues

1. **"Album not found" error**
   - Verify the 15-character token is correct
   - Ensure the iCloud album is public/shared
   - Check network connectivity

2. **Images not loading**
   - Verify iCloud album contains photos
   - Check browser console for CORS errors
   - Ensure album is publicly accessible

3. **Weather not showing**
   - Set `WEATHER_API_KEY` in environment
   - Get API key from [OpenWeatherMap](https://openweathermap.org/api)
   - Check API key permissions and quota

4. **Slow loading issues**
   - **UI should appear instantly** - If the slideshow interface doesn't load immediately, check network connectivity
   - **Images loading slowly** - This is normal for large albums. The slideshow will start with the first batch of images
   - **"Loading from iCloud" messages** - Normal for first-time access or cache misses. Subsequent visits will be faster
   - **Increase cache TTL** - Set `CACHE_TTL_MINUTES=1440` (24 hours) for longer caching
   - **Check album size** - Albums with 1000+ photos may take several minutes for initial load

### Debug Mode

Enable debug logging in development:
```bash
NODE_ENV=development npm run dev
```

View detailed logs in browser console and server output.

## License

MIT License - see LICENSE file for details.

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Run tests and linting
5. Submit a pull request

## Support

For issues and questions:
1. Check the troubleshooting section
2. Review the logs for error details
3. Open an issue with detailed information

---

Built with ❤️ for preserving and sharing memories through beautiful photo slideshows.