import { Router, Request, Response } from 'express';
import { validateAlbumToken } from '../middleware/validation';
import { asyncHandler } from '../middleware/errorHandler';
import icloudService from '../services/icloudService';
import weatherService from '../services/weatherService';
import cacheService from '../services/cacheService';
import imageCacheService from '../services/imageCacheService';
import Logger from '../utils/logger';

const router = Router();

// Quick album metadata endpoint - serves immediately with basic info
router.get('/album/:token/metadata', validateAlbumToken, asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const { token } = req.params;

  if (!token) {
    res.status(404).json({ error: 'Not found' });
    return;
  }

  try {
    const metadataStartTime = Date.now();
    Logger.info('📋 Metadata request', {
      token: token.substring(0, 3) + '...',
      requestTime: new Date().toISOString()
    });

    // First check cache for quick response
    const cachedData = cacheService.getAlbumData(token);
    if (cachedData) {
      const responseDuration = Date.now() - metadataStartTime;
      Logger.info('⚡ Metadata served from cache', {
        token: token.substring(0, 3) + '...',
        albumName: cachedData.metadata.streamName,
        photoCount: cachedData.photos.length,
        responseDuration: `${responseDuration}ms`
      });

      res.json({
        metadata: cachedData.metadata,
        lastSynced: cachedData.lastSynced,
        cached: true
      });
      return;
    }

    // Check for error state
    const errorState = cacheService.getErrorState(token);
    if (errorState) {
      const responseDuration = Date.now() - metadataStartTime;
      Logger.info('⚠️ Metadata error state returned', {
        token: token.substring(0, 3) + '...',
        error: errorState.error,
        errorCode: errorState.errorCode,
        responseDuration: `${responseDuration}ms`
      });

      res.json({
        metadata: {
          streamName: 'Error',
          userFirstName: '',
          userLastName: '',
          streamCtag: '',
          itemsReturned: 0
        },
        lastSynced: errorState.timestamp,
        cached: false,
        loading: false,
        error: true,
        errorMessage: errorState.error,
        errorCode: errorState.errorCode,
        canRetry: errorState.canRetry
      });
      return;
    }

    // Check if fetch is already in progress
    const isPending = cacheService.isPendingFetch(token);

    // If not cached, return minimal metadata immediately and start background fetch if needed
    res.json({
      metadata: {
        streamName: isPending ? 'Loading from iCloud...' : 'Loading...',
        userFirstName: '',
        userLastName: '',
        streamCtag: '',
        itemsReturned: 0
      },
      lastSynced: new Date(),
      cached: false,
      loading: true,
      fetchInProgress: isPending
    });

    // Only trigger background fetch if not already in progress
    if (!isPending) {
      Logger.info('🎯 Starting new background fetch for metadata request', {
        token: token.substring(0, 3) + '...'
      });

      icloudService.getAlbumData(token, false).catch((error: any) => {
        Logger.warn('Background metadata fetch failed', {
          token: token.substring(0, 3) + '...',
          error: error.message
        });
      });
    } else {
      Logger.info('🔄 Fetch already in progress, not starting duplicate', {
        token: token.substring(0, 3) + '...'
      });
    }

  } catch (error: any) {
    Logger.error('Error fetching album metadata', {
      token: token.substring(0, 3) + '...',
      error: error.message
    });
    res.status(503).json({ error: 'Service temporarily unavailable' });
  }
}));

router.get('/album/:token/images', validateAlbumToken, asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const { token } = req.params;
  const { shuffle, limit, offset } = req.query;

  if (!token) {
    res.status(404).json({ error: 'Not found' });
    return;
  }

  try {
    const requestStartTime = Date.now();
    Logger.info('📊 API request for images', {
      token: token.substring(0, 3) + '...',
      params: { shuffle, limit, offset },
      requestTime: new Date().toISOString()
    });

    // First check if we have cached data
    const cachedData = cacheService.getAlbumData(token);
    if (cachedData) {
      let images = cachedData.photos;

      // Apply randomization/shuffling
      if (shuffle === 'true') {
        images = icloudService.shuffleImages(images);
      } else {
        images = icloudService.randomizeImages(images);
      }

      // Apply pagination if requested
      const limitNum = limit ? parseInt(limit as string, 10) : undefined;
      const offsetNum = offset ? parseInt(offset as string, 10) : 0;

      if (limitNum) {
        images = images.slice(offsetNum, offsetNum + limitNum);
      }

      const processedImages = images.map(photo => ({
        id: photo.id,
        url: icloudService.getBestImageUrl(photo),
        thumbnailUrl: icloudService.getBestImageUrl(photo, 480),
        caption: photo.caption,
        dateCreated: photo.dateCreated,
        batchNotes: photo.batchNotes
      }));

      res.json({
        images: processedImages,
        metadata: {
          albumName: cachedData.metadata.streamName,
          totalImages: cachedData.photos.length,
          returnedImages: processedImages.length,
          lastSynced: cachedData.lastSynced,
          cached: true
        }
      });

      const responseDuration = Date.now() - requestStartTime;
      Logger.info('⚡ Images served from cache', {
        token: token.substring(0, 3) + '...',
        imageCount: processedImages.length,
        totalImages: cachedData.photos.length,
        shuffled: shuffle === 'true',
        responseDuration: `${responseDuration}ms`,
        performance: 'cache_hit'
      });
      return;
    }

    // If no cache, try to fetch from iCloud (this might be slow)
    Logger.info('⏰ No cached data, fetching from iCloud (this may be slow)', {
      token: token.substring(0, 3) + '...',
      warning: 'This will take time for large albums'
    });

    const icloudFetchStart = Date.now();
    const albumData = await icloudService.getAlbumData(token);
    const icloudFetchDuration = Date.now() - icloudFetchStart;

    let images = albumData.photos;
    if (shuffle === 'true') {
      images = icloudService.shuffleImages(images);
    } else {
      images = icloudService.randomizeImages(images);
    }

    // Apply pagination if requested
    const limitNum = limit ? parseInt(limit as string, 10) : undefined;
    const offsetNum = offset ? parseInt(offset as string, 10) : 0;

    if (limitNum) {
      images = images.slice(offsetNum, offsetNum + limitNum);
    }

    const processedImages = images.map(photo => ({
      id: photo.id,
      url: icloudService.getBestImageUrl(photo),
      thumbnailUrl: icloudService.getBestImageUrl(photo, 480),
      caption: photo.caption,
      dateCreated: photo.dateCreated,
      batchNotes: photo.batchNotes
    }));

    res.json({
      images: processedImages,
      metadata: {
        albumName: albumData.metadata.streamName,
        totalImages: albumData.photos.length,
        returnedImages: processedImages.length,
        lastSynced: albumData.lastSynced,
        cached: false
      }
    });

    // Cache the metadata to disk for fast future access
    imageCacheService.cacheMetadata(token, albumData).catch((error: any) => {
      Logger.warn('⚠️ Failed to cache metadata (non-blocking)', {
        token: token.substring(0, 3) + '...',
        error: error.message
      });
    });

    const totalResponseDuration = Date.now() - requestStartTime;
    Logger.info('🐌 Images served from iCloud (slow path)', {
      token: token.substring(0, 3) + '...',
      imageCount: processedImages.length,
      totalImages: albumData.photos.length,
      shuffled: shuffle === 'true',
      timing: {
        icloudFetch: `${icloudFetchDuration}ms`,
        totalResponse: `${totalResponseDuration}ms`
      },
      performance: 'cache_miss_slow'
    });

  } catch (error: any) {
    Logger.error('Error fetching images', {
      token: token.substring(0, 3) + '...',
      error: error.message
    });

    // Return loading state instead of error for better UX
    res.json({
      images: [],
      metadata: {
        albumName: 'Loading...',
        totalImages: 0,
        returnedImages: 0,
        lastSynced: new Date(),
        cached: false,
        loading: true,
        error: 'Still loading from iCloud, please try again in a moment'
      }
    });
  }
}));

router.get('/album/:token/weather', validateAlbumToken, asyncHandler(async (req: Request, res: Response) => {
  const { token } = req.params;
  const { lat, lon, city } = req.query;
  const weatherStartTime = Date.now();

  if (!token) {
    res.status(404).json({ error: 'Not found' });
    return;
  }

  Logger.info('🌤️ Weather request', {
    token: token.substring(0, 3) + '...',
    params: { lat, lon, city },
    requestTime: new Date().toISOString()
  });

  try {
    const weatherData = await weatherService.getWeather(
      lat ? parseFloat(lat as string) : undefined,
      lon ? parseFloat(lon as string) : undefined,
      city as string
    );

    const weatherDuration = Date.now() - weatherStartTime;

    if (weatherData) {
      Logger.info('☀️ Weather data served successfully', {
        token: token.substring(0, 3) + '...',
        location: city || `${lat},${lon}`,
        responseDuration: `${weatherDuration}ms`,
        hasWeatherData: true
      });
      res.json(weatherData);
    } else {
      Logger.warn('⛈️ Weather service unavailable', {
        token: token.substring(0, 3) + '...',
        location: city || `${lat},${lon}`,
        responseDuration: `${weatherDuration}ms`,
        error: 'No weather data returned'
      });
      res.status(503).json({ error: 'Weather service unavailable' });
    }
  } catch (error: any) {
    const weatherDuration = Date.now() - weatherStartTime;
    Logger.error('❌ Weather request failed', {
      token: token.substring(0, 3) + '...',
      error: error.message,
      responseDuration: `${weatherDuration}ms`,
      location: city || `${lat},${lon}`
    });
    res.status(503).json({ error: 'Weather service unavailable' });
  }
}));

router.post('/album/:token/refresh', validateAlbumToken, asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const { token } = req.params;
  const refreshStartTime = Date.now();

  if (!token) {
    res.status(404).json({ error: 'Not found' });
    return;
  }

  Logger.info('🔄 Manual refresh requested', {
    token: token.substring(0, 3) + '...',
    requestTime: new Date().toISOString(),
    userAgent: req.get('User-Agent'),
    ip: req.ip
  });

  try {
    // Check current cache state before invalidation
    const cachedData = cacheService.getAlbumData(token);
    const errorState = cacheService.getErrorState(token);
    const hadCachedData = !!cachedData;
    const hadErrorState = !!errorState;
    const previousPhotoCount = cachedData?.photos?.length || 0;

    Logger.info('💾 Cache invalidation starting', {
      token: token.substring(0, 3) + '...',
      hadCachedData,
      hadErrorState,
      previousPhotoCount,
      previousLastSynced: cachedData?.lastSynced?.toISOString(),
      previousError: errorState?.error
    });

    cacheService.invalidateAlbum(token);
    cacheService.clearErrorState(token);

    const fetchStartTime = Date.now();
    const albumData = await icloudService.getAlbumData(token, false);
    const fetchDuration = Date.now() - fetchStartTime;
    const totalRefreshDuration = Date.now() - refreshStartTime;

    Logger.info('✅ Manual refresh completed successfully', {
      token: token.substring(0, 3) + '...',
      timing: {
        icloudFetch: `${fetchDuration}ms`,
        totalRefresh: `${totalRefreshDuration}ms`
      },
      changes: {
        previousPhotoCount,
        newPhotoCount: albumData.photos.length,
        photoCountChange: albumData.photos.length - previousPhotoCount,
        hadPreviousData: hadCachedData
      },
      newData: {
        albumName: albumData.metadata.streamName,
        lastSynced: albumData.lastSynced.toISOString(),
        totalPhotos: albumData.photos.length
      }
    });

    res.json({
      success: true,
      message: 'Album refreshed successfully',
      lastSynced: albumData.lastSynced,
      photoCount: albumData.photos.length,
      refreshDuration: `${totalRefreshDuration}ms`,
      changes: {
        previousCount: previousPhotoCount,
        newCount: albumData.photos.length,
        difference: albumData.photos.length - previousPhotoCount
      }
    });

  } catch (error: any) {
    const totalRefreshDuration = Date.now() - refreshStartTime;
    Logger.error('❌ Manual refresh failed', {
      token: token.substring(0, 3) + '...',
      error: error.message,
      errorType: error.constructor.name,
      totalRefreshDuration: `${totalRefreshDuration}ms`,
      failurePoint: 'manual_refresh'
    });

    res.status(503).json({
      error: 'Refresh failed',
      message: 'Unable to refresh album data from iCloud',
      duration: `${totalRefreshDuration}ms`
    });
  }
}));

router.get('/cache/stats', (req: Request, res: Response) => {
  const statsStartTime = Date.now();

  Logger.info('📊 Cache stats requested', {
    requestTime: new Date().toISOString(),
    userAgent: req.get('User-Agent'),
    ip: req.ip
  });

  try {
    const stats = cacheService.getCacheStats();
    const statsDuration = Date.now() - statsStartTime;

    Logger.info('📈 Cache stats served', {
      responseDuration: `${statsDuration}ms`,
      cacheStats: {
        totalKeys: Object.keys(stats).length,
        hasData: Object.keys(stats).length > 0
      }
    });

    res.json(stats);
  } catch (error: any) {
    const statsDuration = Date.now() - statsStartTime;
    Logger.error('❌ Cache stats request failed', {
      error: error.message,
      responseDuration: `${statsDuration}ms`
    });
    res.status(503).json({ error: 'Cache stats unavailable' });
  }
});

// Test endpoint to simulate error states
router.post('/test-error/:token', validateAlbumToken, (req: Request, res: Response) => {
  const { token } = req.params;

  if (!token) {
    res.status(404).json({ error: 'Not found' });
    return;
  }

  // Set a test error state
  cacheService.setErrorState(token, 'Request failed with status code 509', 509);

  res.json({
    success: true,
    message: 'Test error state set for token ' + token.substring(0, 3) + '...'
  });
});

// Image proxy endpoint with cache-first serving
router.get('/album/:token/image-proxy', validateAlbumToken, asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const { token } = req.params;
  const { url } = req.query;

  if (!token) {
    res.status(404).json({ error: 'Not found' });
    return;
  }

  if (!url || typeof url !== 'string') {
    res.status(400).json({ error: 'Image URL required' });
    return;
  }

  // Check if caching is enabled
  const isCacheEnabled = await imageCacheService.isEnabled();

  // Additional security: Ensure URL is from iCloud domains
  try {
    const urlObj = new URL(url);
    const allowedDomains = ['cvws.icloud-content.com', 'cvws.photos.apple.com'];
    if (!allowedDomains.some(domain => urlObj.hostname.endsWith(domain))) {
      Logger.warn('❌ Image proxy rejected - invalid domain', {
        token: token.substring(0, 3) + '...',
        domain: urlObj.hostname,
        requestedUrl: url.substring(0, 50) + '...'
      });
      res.status(403).json({ error: 'Invalid image domain' });
      return;
    }
  } catch (error) {
    Logger.warn('❌ Image proxy rejected - invalid URL format', {
      token: token.substring(0, 3) + '...',
      requestedUrl: url.substring(0, 50) + '...'
    });
    res.status(400).json({ error: 'Invalid URL format' });
    return;
  }

  try {
    Logger.info('🖼️ Image proxy request', {
      token: token.substring(0, 3) + '...',
      imageUrl: url.substring(0, 50) + '...',
      cacheEnabled: isCacheEnabled,
      userAgent: req.get('User-Agent'),
      referer: req.get('Referer')
    });

    // Security check: Verify the requested URL belongs to this album
    const cachedData = cacheService.getAlbumData(token);
    if (!cachedData) {
      Logger.warn('❌ Image proxy rejected - no cached album data', {
        token: token.substring(0, 3) + '...',
        requestedUrl: url.substring(0, 50) + '...'
      });
      res.status(404).json({ error: 'Album not found or not loaded' });
      return;
    }

    // Check if the requested URL matches any image URL in the album
    const isValidImageUrl = cachedData.photos.some(photo => {
      // Check main image URL
      if (photo.url === url) return true;

      // Check derivative URLs
      if (photo.derivatives) {
        return Object.values(photo.derivatives).some(derivative =>
          derivative.url === url
        );
      }

      return false;
    });

    if (!isValidImageUrl) {
      Logger.warn('❌ Image proxy rejected - URL not in album', {
        token: token.substring(0, 3) + '...',
        requestedUrl: url.substring(0, 50) + '...',
        albumPhotoCount: cachedData.photos.length
      });
      res.status(403).json({ error: 'Image URL not authorized for this album' });
      return;
    }

    let imageBuffer: Buffer | null = null;
    let fromCache = false;

    // Step 1: Try to serve from cache first (if caching is enabled)
    if (isCacheEnabled) {
      const isCached = await imageCacheService.isCached(url, token);
      if (isCached) {
        imageBuffer = await imageCacheService.getCachedImage(url, token);
        if (imageBuffer) {
          fromCache = true;
          Logger.debug('💾 Serving image from disk cache', {
            token: token.substring(0, 3) + '...',
            imageUrl: url.substring(0, 50) + '...',
            sizeKB: Math.round(imageBuffer.length / 1024)
          });
        }
      }
    }

    // Step 2: If not in cache, fetch from iCloud
    if (!imageBuffer) {
      Logger.debug('🌐 Fetching image from iCloud', {
        token: token.substring(0, 3) + '...',
        imageUrl: url.substring(0, 50) + '...',
        reason: isCacheEnabled ? 'not_in_cache' : 'cache_disabled'
      });

      const response = await fetch(url);

      if (!response.ok) {
        Logger.warn('❌ Image fetch failed', {
          token: token.substring(0, 3) + '...',
          status: response.status,
          statusText: response.statusText
        });
        res.status(response.status).json({ error: 'Failed to fetch image' });
        return;
      }

      imageBuffer = Buffer.from(await response.arrayBuffer());

      // Step 3: Cache the image for future requests (if caching is enabled)
      if (isCacheEnabled && imageBuffer) {
        imageCacheService.cacheImage(url, token, imageBuffer).catch((error: any) => {
          Logger.warn('⚠️ Failed to cache image (non-blocking)', {
            token: token.substring(0, 3) + '...',
            error: error.message
          });
        });
      }
    }

    // Step 4: Serve the image
    if (!imageBuffer) {
      Logger.error('❌ No image buffer available', {
        token: token.substring(0, 3) + '...',
        imageUrl: url.substring(0, 50) + '...'
      });
      res.status(500).json({ error: 'Failed to retrieve image' });
      return;
    }

    // Set appropriate headers
    res.set('Content-Type', 'image/jpeg');
    res.set('Cache-Control', 'public, max-age=86400'); // Cache for 24 hours
    res.set('Content-Length', imageBuffer.length.toString());

    // Add custom header to indicate cache status
    res.set('X-Cache-Status', fromCache ? 'HIT' : 'MISS');

    res.send(imageBuffer);

    Logger.info('✅ Image served successfully', {
      token: token.substring(0, 3) + '...',
      sizeKB: Math.round(imageBuffer.length / 1024),
      fromCache,
      cacheStatus: fromCache ? 'HIT' : 'MISS'
    });

  } catch (error: any) {
    Logger.error('❌ Image proxy error', {
      token: token.substring(0, 3) + '...',
      error: error.message,
      url: url.substring(0, 50) + '...'
    });
    res.status(500).json({ error: 'Internal server error' });
  }
}));

// Fast initial load with cached images
router.get('/album/:token/cached-images', validateAlbumToken, asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const { token } = req.params;
  const { count } = req.query;

  if (!token) {
    res.status(404).json({ error: 'Not found' });
    return;
  }

  try {
    const startTime = Date.now();
    const requestedCount = count ? parseInt(count as string, 10) : 40;
    const maxCount = Math.max(1, Math.min(requestedCount, 100)); // Limit between 1-100

    Logger.info('🚀 Fast initial load request', {
      token: token.substring(0, 3) + '...',
      requestedCount: maxCount,
      requestTime: new Date().toISOString()
    });

    // Check if caching is enabled
    const isCacheEnabled = await imageCacheService.isEnabled();
    if (!isCacheEnabled) {
      Logger.info('⚠️ Image cache disabled, falling back to regular images endpoint', {
        token: token.substring(0, 3) + '...'
      });
      // Redirect to regular images endpoint
      res.redirect(`/api/album/${token}/images?limit=${maxCount}&shuffle=true`);
      return;
    }

    // Check if this album has cached images
    const hasCache = await imageCacheService.hasAlbumCache(token);
    if (!hasCache) {
      Logger.info('📭 No cached images for this album, falling back to regular images endpoint', {
        token: token.substring(0, 3) + '...'
      });
      // Redirect to regular images endpoint
      res.redirect(`/api/album/${token}/images?limit=${maxCount}&shuffle=true`);
      return;
    }

    // Get random cached images for this specific album
    const cachedImagePaths = await imageCacheService.getRandomCachedImages(token, maxCount);

    if (cachedImagePaths.length === 0) {
      Logger.info('📭 No cached images available for this album, falling back to regular images endpoint', {
        token: token.substring(0, 3) + '...'
      });
      // Redirect to regular images endpoint
      res.redirect(`/api/album/${token}/images?limit=${maxCount}&shuffle=true`);
      return;
    }

    // Try to get cached metadata
    const cachedMetadata = await imageCacheService.getCachedMetadata(token);

    // Get cache stats for this album
    const cacheStats = await imageCacheService.getCacheStats(token);

    // Create response with cached image URLs
    const cachedImages = cachedImagePaths.map((filePath, index) => {
      const filename = filePath.split('/').pop() || '';
      return {
        id: `cached_${index}_${filename.replace('.jpg', '')}`,
        url: `/api/album/${token}/cached-image/${filename}`,
        thumbnailUrl: `/api/album/${token}/cached-image/${filename}`,
        caption: 'Fast loading from cache',
        dateCreated: null,
        batchNotes: null,
        cached: true
      };
    });

    const responseDuration = Date.now() - startTime;

    res.json({
      images: cachedImages,
      metadata: {
        albumName: cachedMetadata?.metadata?.streamName || 'Cached Preview',
        totalImages: cacheStats.totalFiles,
        returnedImages: cachedImages.length,
        lastSynced: cachedMetadata?.lastSynced || new Date(),
        cached: true,
        fastLoad: true,
        needsMetadataRefresh: true, // Signal frontend to refresh metadata
        cacheStats: {
          totalCachedImages: cacheStats.totalFiles,
          totalCacheSizeGB: Math.round(cacheStats.totalSizeGB * 100) / 100
        }
      }
    });

    Logger.info('⚡ Fast initial load served successfully', {
      token: token.substring(0, 3) + '...',
      servedCount: cachedImages.length,
      availableCount: cacheStats.totalFiles,
      cacheSize: `${Math.round(cacheStats.totalSizeGB * 100) / 100}GB`,
      responseDuration: `${responseDuration}ms`,
      performance: 'fast_cached_load'
    });

  } catch (error: any) {
    Logger.error('❌ Fast initial load failed', {
      token: token.substring(0, 3) + '...',
      error: error.message
    });
    res.status(500).json({ error: 'Failed to load cached images' });
  }
}));

// Serve individual cached images by filename
router.get('/album/:token/cached-image/:filename', validateAlbumToken, asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const { token, filename } = req.params;

  if (!token || !filename) {
    res.status(404).json({ error: 'Not found' });
    return;
  }

  // Validate filename format (security check)
  if (!/^[a-f0-9]{64}\.jpg$/.test(filename)) {
    Logger.warn('❌ Invalid cached image filename format', {
      token: token.substring(0, 3) + '...',
      filename
    });
    res.status(400).json({ error: 'Invalid filename format' });
    return;
  }

  try {
    // Check if caching is enabled
    const isCacheEnabled = await imageCacheService.isEnabled();
    if (!isCacheEnabled) {
      res.status(503).json({ error: 'Image cache disabled' });
      return;
    }

    // Generate the album-specific cache path
    const cachePath = imageCacheService.getCachePath('dummy-url', token);
    const albumCacheDir = cachePath.substring(0, cachePath.lastIndexOf('/'));
    const fullPath = `${albumCacheDir}/${filename}`;

    // Read the cached image
    const fs = require('fs').promises;
    let imageBuffer: Buffer;

    try {
      imageBuffer = await fs.readFile(fullPath);
    } catch (error: any) {
      Logger.warn('❌ Cached image not found', {
        token: token.substring(0, 3) + '...',
        filename,
        error: error.message
      });
      res.status(404).json({ error: 'Cached image not found' });
      return;
    }

    // Set appropriate headers
    res.set('Content-Type', 'image/jpeg');
    res.set('Cache-Control', 'public, max-age=86400'); // Cache for 24 hours
    res.set('Content-Length', imageBuffer.length.toString());
    res.set('X-Cache-Status', 'HIT');

    res.send(imageBuffer);

    Logger.debug('💾 Cached image served', {
      token: token.substring(0, 3) + '...',
      filename,
      sizeKB: Math.round(imageBuffer.length / 1024)
    });

  } catch (error: any) {
    Logger.error('❌ Cached image serving error', {
      token: token.substring(0, 3) + '...',
      filename,
      error: error.message
    });
    res.status(500).json({ error: 'Internal server error' });
  }
}));

export default router;