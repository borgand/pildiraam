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

      // Start background fetch without awaiting - fire and forget with proper error handling
      icloudService.getAlbumData(token, false)
        .then(() => {
          Logger.info('✅ Background metadata fetch completed', {
            token: token.substring(0, 3) + '...'
          });
        })
        .catch((error: any) => {
          Logger.warn('⚠️ Background metadata fetch failed - will retry on next request', {
            token: token.substring(0, 3) + '...',
            error: error.message,
            isOperational: error.isOperational,
            statusCode: error.statusCode
          });
          // Intentionally swallow error - background operation should not crash the server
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

  // Parse pagination parameters
  const limit = Math.min(parseInt(req.query['limit'] as string) || 20, 100); // Default 20, max 100
  const offset = Math.max(parseInt(req.query['offset'] as string) || 0, 0); // Default 0

  if (!token) {
    res.status(404).json({ error: 'Not found' });
    return;
  }

  const requestStartTime = Date.now();
  Logger.info('📊 Images request', {
    token: token.substring(0, 3) + '...',
    requestTime: new Date().toISOString(),
    pagination: { limit, offset }
  });

  try {
    // ONLY serve from disk cache - never block, never wait for iCloud
    const cacheMapping = await imageCacheService.getCacheMapping(token);
    const cachedMetadata = await imageCacheService.getCachedMetadata(token);

    // DEBUG: Log what metadata we have on disk
    Logger.info('🔍 DEBUG: Cached metadata check', {
      token: token.substring(0, 3) + '...',
      hasMetadata: !!cachedMetadata,
      metadataPhotos: cachedMetadata?.photos?.length || 0,
      metadataAlbumName: cachedMetadata?.metadata?.streamName || 'N/A'
    });

    const cachedImageIds = Object.keys(cacheMapping);
    const hasImages = cachedImageIds.length > 0;

    if (!hasImages) {
      // No images cached yet - trigger background fetch if not already running
      const isPending = cacheService.isPendingFetch(token);

      if (!isPending) {
        Logger.info('🚀 No cache found, starting background fetch and download', {
          token: token.substring(0, 3) + '...'
        });

        // Trigger background fetch (non-blocking)
        icloudService.getAlbumData(token)
          .then(async (albumData) => {
            Logger.info('📥 iCloud fetch successful', {
              token: token.substring(0, 3) + '...',
              photoCount: albumData.photos.length,
              albumName: albumData.metadata.streamName
            });

            // Cache metadata to disk
            await imageCacheService.cacheMetadata(token, albumData);

            Logger.info('🚀 Starting image downloads', {
              token: token.substring(0, 3) + '...',
              totalToDownload: albumData.photos.length
            });

            // Download images in background
            await imageDownloadService.downloadAlbumImages(token, albumData.photos);

            Logger.info('✅ Background fetch and download completed', {
              token: token.substring(0, 3) + '...',
              photoCount: albumData.photos.length
            });
          })
          .catch(err => {
            Logger.warn('⚠️ Background album fetch failed - will retry on next poll', {
              token: token.substring(0, 3) + '...',
              error: err.message,
              errorType: err.constructor?.name || 'Error',
              isOperational: err.isOperational,
              statusCode: err.statusCode,
              backgroundFetch: true,
              willRetry: true
            });
            // Intentionally swallow error - background operation should not crash the server
            // Frontend will poll again and trigger another fetch attempt
          });
      }

      // Return empty list - frontend will poll again
      res.json({
        images: [],
        metadata: {
          albumName: cachedMetadata?.metadata?.streamName || 'Loading...',
          totalImages: cachedMetadata?.photos?.length || 0,
          returnedImages: 0,
          lastSynced: new Date(),
          cached: false,
          loading: true,
          downloadInProgress: true
        }
      });
      return;
    }

    // We have cached images - get all and apply randomization
    const allCachedImages = await imageCacheService.getCachedImagesWithMetadata(token);

    // Apply deterministic randomization (based on image ID) to all images
    const imagesForRandomization: AlbumImage[] = allCachedImages.map(img => ({
      id: img.id,
      url: img.originalUrl,
      derivatives: {},
      caption: img.caption || '',
      dateCreated: img.dateCreated || '',
      batchDateCreated: img.batchDateCreated || '',
      batchNotes: img.batchNotes || null
    }));

    // Compute recent image IDs (added within last 30 days)
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    const recentImageIds = allCachedImages
      .filter(img => {
        if (!img.batchDateCreated) return false;
        const batchDate = new Date(img.batchDateCreated);
        return batchDate >= thirtyDaysAgo;
      })
      .map(img => img.id);

    const randomizedImages = icloudService.randomizeImages(imagesForRandomization);

    // Apply pagination to randomized images
    const paginatedImages = randomizedImages.slice(offset, offset + limit);

    // Convert to response format
    const processedImages = paginatedImages.map(img => {
      const cached = cacheMapping[img.id];
      if (!cached) {
        return null; // Skip if mapping missing
      }
      return {
        id: img.id,
        url: `/api/album/${token}/image/${cached.filename}`,
        thumbnailUrl: `/api/album/${token}/image/${cached.filename}`,
        caption: img.caption,
        dateCreated: img.dateCreated,
        batchDateCreated: img.batchDateCreated,
        batchNotes: img.batchNotes,
        cached: true
      };
    }).filter(img => img !== null);

    const responseDuration = Date.now() - requestStartTime;

    // Check if download is still in progress
    // Download is in progress if:
    // 1. Active download running, OR
    // 2. We have metadata showing more photos than we have cached (checking total randomized, not paginated)
    const activeDownload = imageDownloadService.isDownloadInProgress(token);
    const totalExpected = cachedMetadata?.photos?.length || randomizedImages.length;
    const hasAllImages = randomizedImages.length >= totalExpected;
    const downloadInProgress = activeDownload || !hasAllImages;

    Logger.info('⚡ Served cached images (paginated)', {
      token: token.substring(0, 3) + '...',
      pagination: { limit, offset, returned: processedImages.length },
      totalAvailable: randomizedImages.length,
      totalExpected,
      activeDownload,
      hasAllImages,
      downloadInProgress,
      responseDuration: `${responseDuration}ms`
    });

    // If we have metadata but not all images, trigger background download
    // BUT: Only if there are actually missing images (not just metadata mismatch)
    if (!hasAllImages && !activeDownload && cachedMetadata) {
      // Check how many images we actually need to download
      const cachedImageCount = Object.keys(cacheMapping).length;
      const metadataImageCount = cachedMetadata.photos?.length || 0;
      const missingCount = metadataImageCount - cachedImageCount;

      if (missingCount > 0) {
        Logger.info('🔄 Resuming incomplete download', {
          token: token.substring(0, 3) + '...',
          cachedImages: cachedImageCount,
          metadataImages: metadataImageCount,
          missing: missingCount
        });

        // Use cached metadata to resume download (has ALL photos, not just downloaded ones)
        const albumData = cachedMetadata;

        imageDownloadService.downloadAlbumImages(token, albumData)
          .then(() => {
            Logger.info('✅ Resumed download completed', {
              token: token.substring(0, 3) + '...',
              photoCount: albumData.photos.length
            });
          })
          .catch(err => {
            Logger.warn('⚠️ Resumed download failed - will retry on next poll', {
              token: token.substring(0, 3) + '...',
              error: err.message,
              errorType: err.constructor?.name || 'Error',
              isOperational: err.isOperational,
              statusCode: err.statusCode,
              resumedDownload: true,
              willRetry: true
            });
            // Intentionally swallow error - background operation should not crash the server
          });
      } else {
        Logger.debug('✅ All images already cached, no download needed', {
          token: token.substring(0, 3) + '...',
          cachedImages: cachedImageCount,
          metadataImages: metadataImageCount
        });
      }
    }

    res.json({
      images: processedImages,
      metadata: {
        albumName: cachedMetadata?.metadata?.streamName || 'Photo Album',
        totalImages: totalExpected,
        returnedImages: processedImages.length,
        lastSynced: cachedMetadata?.lastSynced || new Date(),
        cached: true,
        servedFromDiskCache: true,
        downloadInProgress,
        recentImageIds
      }
    });

  } catch (error: any) {
    Logger.error('❌ Error serving images (caught and handled)', {
      token: token.substring(0, 3) + '...',
      error: error.message,
      errorType: error.constructor?.name || 'Error',
      stack: error.stack?.split('\n').slice(0, 3).join('\n')
    });

    // Check if response was already sent
    if (res.headersSent) {
      Logger.error('Cannot send error response - headers already sent', {
        token: token.substring(0, 3) + '...'
      });
      return;
    }

    res.status(503).json({
      images: [],
      metadata: {
        albumName: 'Error',
        totalImages: 0,
        returnedImages: 0,
        lastSynced: new Date(),
        cached: false,
        loading: false,
        downloadInProgress: false,
        error: error.message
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