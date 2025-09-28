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
    // First check cache for quick response
    const cachedData = cacheService.getAlbumData(token);
    if (cachedData) {
      res.json({
        metadata: cachedData.metadata,
        lastSynced: cachedData.lastSynced,
        cached: true
      });
      return;
    }

    // If not cached, return minimal metadata immediately and start background fetch
    res.json({
      metadata: {
        streamName: 'Loading...',
        userFirstName: '',
        userLastName: '',
        streamCtag: '',
        itemsReturned: 0
      },
      lastSynced: new Date(),
      cached: false,
      loading: true
    });

    // Trigger background fetch for next request
    icloudService.getAlbumData(token, false).catch((error: any) => {
      Logger.warn('Background metadata fetch failed', {
        token: token.substring(0, 3) + '...',
        error: error.message
      });
    });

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

      Logger.info('Images served from cache', {
        token: token.substring(0, 3) + '...',
        imageCount: processedImages.length,
        totalImages: cachedData.photos.length,
        shuffled: shuffle === 'true'
      });
      return;
    }

    // If no cache, try to fetch from iCloud (this might be slow)
    Logger.info('No cached data, fetching from iCloud', {
      token: token.substring(0, 3) + '...'
    });

    const albumData = await icloudService.getAlbumData(token);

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

    Logger.info('Images served from iCloud', {
      token: token.substring(0, 3) + '...',
      imageCount: processedImages.length,
      totalImages: albumData.photos.length,
      shuffled: shuffle === 'true'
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
  const { lat, lon, city } = req.query;

  const weatherData = await weatherService.getWeather(
    lat ? parseFloat(lat as string) : undefined,
    lon ? parseFloat(lon as string) : undefined,
    city as string
  );

  if (weatherData) {
    res.json(weatherData);
  } else {
    res.status(503).json({ error: 'Weather service unavailable' });
  }
}));

router.post('/album/:token/refresh', validateAlbumToken, asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const { token } = req.params;

  if (!token) {
    res.status(404).json({ error: 'Not found' });
    return;
  }

  Logger.info('Manual refresh requested', { token: token.substring(0, 3) + '...' });

  cacheService.invalidateAlbum(token);
  const albumData = await icloudService.getAlbumData(token, false);

  res.json({
    success: true,
    message: 'Album refreshed successfully',
    lastSynced: albumData.lastSynced,
    photoCount: albumData.photos.length
  });
}));

router.get('/cache/stats', (_req: Request, res: Response) => {
  const stats = cacheService.getCacheStats();
  res.json(stats);
});

export default router;