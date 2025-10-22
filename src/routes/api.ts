import { Router, Request, Response } from 'express';
import { validateAlbumToken } from '../middleware/validation';
import { asyncHandler } from '../middleware/errorHandler';
import icloudService from '../services/icloudService';
import weatherService from '../services/weatherService';
import cacheService from '../services/cacheService';
import imageCacheService from '../services/imageCacheService';
import imageDownloadService from '../services/imageDownloadService';
import Logger from '../utils/logger';
import { AlbumImage } from '../types';

const router = Router();

// Helper function: Apply shuffle/randomization to images
function applyImageRandomization(images: AlbumImage[], shuffle: boolean): AlbumImage[] {
  if (shuffle) {
    return icloudService.shuffleImages(images);
  }
  return icloudService.randomizeImages(images);
}

// Helper function: Filter, paginate, and process images for response
function processCachedImages(
  images: AlbumImage[],
  cacheMapping: Record<string, { filename: string; url: string }>,
  token: string,
  limit?: number,
  offset?: number
) {
  // Filter to only images that are in disk cache
  const diskCachedImages = images.filter(photo => cacheMapping[photo.id]);

  // Apply pagination if requested
  const offsetNum = offset || 0;
  let paginatedImages = diskCachedImages;

  if (limit) {
    paginatedImages = diskCachedImages.slice(offsetNum, offsetNum + limit);
  }

  // Process images to server URL format
  const processedImages = paginatedImages.map(photo => {
    const cached = cacheMapping[photo.id];
    if (!cached) {
      throw new Error(`Cache mapping missing for photo ${photo.id}`);
    }
    return {
      id: photo.id,
      url: `/api/album/${token}/image/${cached.filename}`,
      thumbnailUrl: `/api/album/${token}/image/${cached.filename}`,
      caption: photo.caption,
      dateCreated: photo.dateCreated,
      batchNotes: photo.batchNotes,
      cached: true
    };
  });

  return { processedImages, diskCachedImages };
}

// Helper function: Trigger background refresh if cache is stale
async function triggerBackgroundRefreshIfNeeded(
  token: string,
  lastSynced: Date
): Promise<boolean> {
  const cacheAge = Date.now() - new Date(lastSynced).getTime();
  const oneHourInMs = 60 * 60 * 1000;
  const needsBackgroundRefresh = cacheAge > oneHourInMs;

  if (needsBackgroundRefresh) {
    Logger.info('🔄 Cache is stale, triggering background refresh', {
      token: token.substring(0, 3) + '...',
      cacheAge: `${Math.round(cacheAge / 1000 / 60)} minutes`
    });

    // Trigger non-blocking background refresh
    (async () => {
      try {
        const freshData = await icloudService.getAlbumData(token, false);
        Logger.info('✅ Background metadata refresh completed', {
          token: token.substring(0, 3) + '...',
          photoCount: freshData.photos.length
        });

        // Update disk cache metadata
        await imageCacheService.cacheMetadata(token, freshData);

        // Download any new images
        await imageDownloadService.downloadAlbumImages(token, freshData);
        Logger.info('✅ Background image sync completed', {
          token: token.substring(0, 3) + '...'
        });
      } catch (err: any) {
        Logger.warn('⚠️ Background refresh failed (non-blocking)', {
          token: token.substring(0, 3) + '...',
          error: err.message,
          note: 'Using stale cache - will retry next request'
        });
      }
    })();
  }

  return needsBackgroundRefresh;
}

// Handler: Fast path - serve from disk cache
async function handleFastPathDiskCache(
  token: string,
  requestStartTime: number,
  res: Response
): Promise<boolean> {
  const isCacheEnabled = await imageCacheService.isEnabled();
  const hasCache = isCacheEnabled ? await imageCacheService.hasAlbumCache(token) : false;

  if (!hasCache) {
    return false;
  }

  const cachedImages = await imageCacheService.getCachedImagesWithMetadata(token);
  const cachedMetadata = await imageCacheService.getCachedMetadata(token);

  if (cachedImages.length === 0 || !cachedMetadata) {
    return false;
  }

  Logger.info('⚡ Serving from disk cache (ultra-fast path)', {
    token: token.substring(0, 3) + '...',
    cachedImageCount: cachedImages.length,
    responseDuration: `${Date.now() - requestStartTime}ms`
  });

  const processedImages = cachedImages.map(img => ({
    id: img.id,
    url: `/api/album/${token}/image/${img.cacheFilename}`,
    thumbnailUrl: `/api/album/${token}/image/${img.cacheFilename}`,
    caption: img.caption,
    dateCreated: img.dateCreated,
    batchNotes: img.batchNotes,
    cached: true
  }));

  const needsBackgroundRefresh = await triggerBackgroundRefreshIfNeeded(
    token,
    cachedMetadata.lastSynced
  );

  res.json({
    images: processedImages,
    metadata: {
      albumName: cachedMetadata.metadata.streamName,
      totalImages: cachedMetadata.photos.length,
      returnedImages: processedImages.length,
      lastSynced: cachedMetadata.lastSynced,
      cached: true,
      servedFromDiskCache: true,
      needsBackgroundRefresh
    }
  });

  return true;
}

// Handler: Medium path - serve from memory cache with disk images
async function handleMediumPathMemoryCache(
  token: string,
  requestStartTime: number,
  shuffle: string | undefined,
  limit: string | undefined,
  offset: string | undefined,
  res: Response
): Promise<boolean> {
  const cachedData = cacheService.getAlbumData(token);
  if (!cachedData) {
    return false;
  }

  const cacheMapping = await imageCacheService.getCacheMapping(token);
  const hasDiskImages = Object.keys(cacheMapping).length > 0;

  if (!hasDiskImages) {
    return false;
  }

  const images = applyImageRandomization(cachedData.photos, shuffle === 'true');

  const limitNum = limit ? parseInt(limit as string, 10) : undefined;
  const offsetNum = offset ? parseInt(offset as string, 10) : 0;

  const { processedImages, diskCachedImages } = processCachedImages(
    images,
    cacheMapping,
    token,
    limitNum,
    offsetNum
  );

  res.json({
    images: processedImages,
    metadata: {
      albumName: cachedData.metadata.streamName,
      totalImages: cachedData.photos.length,
      returnedImages: processedImages.length,
      lastSynced: cachedData.lastSynced,
      cached: true,
      partialCache: diskCachedImages.length < cachedData.photos.length
    }
  });

  const responseDuration = Date.now() - requestStartTime;
  Logger.info('⚡ Images served from memory cache with disk-cached image URLs only', {
    token: token.substring(0, 3) + '...',
    imageCount: processedImages.length,
    totalImages: cachedData.photos.length,
    diskCachedCount: diskCachedImages.length,
    shuffled: shuffle === 'true',
    responseDuration: `${responseDuration}ms`,
    performance: 'cache_hit'
  });

  return true;
}

// Handler: Slow path - fetch from iCloud and download images
async function handleSlowPathFirstVisit(
  token: string,
  requestStartTime: number,
  shuffle: string | undefined,
  limit: string | undefined,
  offset: string | undefined,
  res: Response
): Promise<void> {
  Logger.info('⏰ No cached data, fetching from iCloud (this may be slow)', {
    token: token.substring(0, 3) + '...',
    warning: 'First visit - will download images'
  });

  const icloudFetchStart = Date.now();
  const albumData = await icloudService.getAlbumData(token);
  const icloudFetchDuration = Date.now() - icloudFetchStart;

  await imageCacheService.cacheMetadata(token, albumData);

  Logger.info('📥 Starting image download for first visit', {
    token: token.substring(0, 3) + '...',
    totalImages: albumData.photos.length,
    albumName: albumData.metadata.streamName
  });

  const downloadStart = Date.now();
  await imageDownloadService.downloadAlbumImages(token, albumData);
  const downloadDuration = Date.now() - downloadStart;

  const cacheMapping = await imageCacheService.getCacheMapping(token);
  const images = applyImageRandomization(albumData.photos, shuffle === 'true');

  const limitNum = limit ? parseInt(limit as string, 10) : undefined;
  const offsetNum = offset ? parseInt(offset as string, 10) : 0;

  const { processedImages, diskCachedImages: downloadedImages } = processCachedImages(
    images,
    cacheMapping,
    token,
    limitNum,
    offsetNum
  );

  res.json({
    images: processedImages,
    metadata: {
      albumName: albumData.metadata.streamName,
      totalImages: albumData.photos.length,
      returnedImages: processedImages.length,
      lastSynced: albumData.lastSynced,
      cached: true,
      servedFromDiskCache: true,
      firstVisit: true
    }
  });

  const totalResponseDuration = Date.now() - requestStartTime;
  Logger.info('🐌 First visit completed - images downloaded and cached', {
    token: token.substring(0, 3) + '...',
    imageCount: processedImages.length,
    totalImages: albumData.photos.length,
    downloadedCount: downloadedImages.length,
    shuffled: shuffle === 'true',
    timing: {
      icloudFetch: `${icloudFetchDuration}ms`,
      imageDownload: `${downloadDuration}ms`,
      totalResponse: `${totalResponseDuration}ms`
    },
    performance: 'first_visit_slow_but_cached',
    message: 'Subsequent visits will be instant (<100ms)'
  });
}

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

    // FAST PATH: Check disk cache first for instant response
    const isCacheEnabled = await imageCacheService.isEnabled();
    if (isCacheEnabled) {
      const cachedMetadata = await imageCacheService.getCachedMetadata(token);
      if (cachedMetadata) {
        const responseDuration = Date.now() - metadataStartTime;
        Logger.info('⚡ Metadata served from disk cache (ultra-fast)', {
          token: token.substring(0, 3) + '...',
          albumName: cachedMetadata.metadata.streamName,
          photoCount: cachedMetadata.photos.length,
          responseDuration: `${responseDuration}ms`
        });

        res.json({
          metadata: cachedMetadata.metadata,
          lastSynced: cachedMetadata.lastSynced,
          cached: true,
          servedFromDiskCache: true
        });
        return;
      }
    }

    // MEDIUM PATH: Check memory cache for quick response
    const cachedData = cacheService.getAlbumData(token);
    if (cachedData) {
      const responseDuration = Date.now() - metadataStartTime;
      Logger.info('⚡ Metadata served from memory cache', {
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

    // Try FAST PATH first - disk cache
    const fastPathHandled = await handleFastPathDiskCache(token, requestStartTime, res);
    if (fastPathHandled) {
      return;
    }

    // Try MEDIUM PATH - memory cache with disk images
    const mediumPathHandled = await handleMediumPathMemoryCache(
      token,
      requestStartTime,
      shuffle as string | undefined,
      limit as string | undefined,
      offset as string | undefined,
      res
    );
    if (mediumPathHandled) {
      return;
    }

    // SLOW PATH - first visit, download everything
    await handleSlowPathFirstVisit(
      token,
      requestStartTime,
      shuffle as string | undefined,
      limit as string | undefined,
      offset as string | undefined,
      res
    );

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

// Direct image serving by filename (cached images only)
router.get('/album/:token/image/:filename', validateAlbumToken, asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const { token, filename } = req.params;

  if (!token || !filename) {
    res.status(404).json({ error: 'Not found' });
    return;
  }

  // Validate filename format (security check)
  if (!/^[a-f0-9]{64}\.jpg$/.test(filename)) {
    Logger.warn('❌ Invalid image filename format', {
      token: token.substring(0, 3) + '...',
      filename
    });
    res.status(400).json({ error: 'Invalid filename format' });
    return;
  }

  // Check if caching is enabled
  const isCacheEnabled = await imageCacheService.isEnabled();
  if (!isCacheEnabled) {
    res.status(503).json({ error: 'Image cache disabled' });
    return;
  }

  try {
    // Generate the album-specific cache path using imageCacheService
    const fs = require('fs').promises;
    const path = require('path');
    const config = require('../utils/config').default;
    const crypto = require('crypto');

    // Recreate the album hash and path (same logic as imageCacheService)
    const albumHash = crypto.createHash('sha256').update(token).digest('hex').substring(0, 16);
    const albumCacheDir = path.join(config.imageCache.directory, albumHash);
    const fullPath = path.join(albumCacheDir, filename);

    // Read the cached image
    let imageBuffer: Buffer;

    try {
      imageBuffer = await fs.readFile(fullPath);
    } catch (error: any) {
      Logger.warn('❌ Cached image not found', {
        token: token.substring(0, 3) + '...',
        filename,
        fullPath,
        error: error.message
      });
      res.status(404).json({ error: 'Cached image not found' });
      return;
    }

    // Set appropriate headers for optimal caching
    res.set('Content-Type', 'image/jpeg');
    res.set('Cache-Control', 'public, max-age=31536000, immutable'); // Cache for 1 year (immutable)
    res.set('Content-Length', imageBuffer.length.toString());
    res.set('X-Cache-Status', 'HIT');

    res.send(imageBuffer);

    Logger.debug('💾 Cached image served', {
      token: token.substring(0, 3) + '...',
      filename,
      sizeKB: Math.round(imageBuffer.length / 1024)
    });

  } catch (error: any) {
    Logger.error('❌ Image serving error', {
      token: token.substring(0, 3) + '...',
      filename,
      error: error.message
    });
    res.status(500).json({ error: 'Internal server error' });
  }
}));


export default router;