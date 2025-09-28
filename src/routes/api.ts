import { Router, Request, Response } from 'express';
import { validateAlbumToken } from '../middleware/validation';
import { asyncHandler } from '../middleware/errorHandler';
import icloudService from '../services/icloudService';
import weatherService from '../services/weatherService';
import cacheService from '../services/cacheService';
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
        dateCreated: photo.dateCreated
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
      dateCreated: photo.dateCreated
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

export default router;