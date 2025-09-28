import { Router } from 'express';
import { validateAlbumToken } from '../middleware/validation';
import { asyncHandler } from '../middleware/errorHandler';
import icloudService from '../services/icloudService';
import weatherService from '../services/weatherService';
import cacheService from '../services/cacheService';
import Logger from '../utils/logger';

const router = Router();

router.get('/album/:token/images', validateAlbumToken, asyncHandler(async (req, res) => {
  const { token } = req.params;
  const { shuffle } = req.query;

  const albumData = await icloudService.getAlbumData(token);

  let images = albumData.photos.map(photo => ({
    id: photo.id,
    url: icloudService.getBestImageUrl(photo),
    thumbnailUrl: icloudService.getBestImageUrl(photo, 480),
    caption: photo.caption,
    dateCreated: photo.dateCreated
  }));

  if (shuffle === 'true') {
    images = icloudService.shuffleImages(images);
  } else {
    images = icloudService.randomizeImages(images);
  }

  res.json({
    images,
    metadata: {
      albumName: albumData.metadata.streamName,
      totalImages: images.length,
      lastSynced: albumData.lastSynced
    }
  });

  Logger.info('Images served', {
    token: token.substring(0, 3) + '...',
    imageCount: images.length,
    shuffled: shuffle === 'true'
  });
}));

router.get('/album/:token/weather', validateAlbumToken, asyncHandler(async (req, res) => {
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

router.post('/album/:token/refresh', validateAlbumToken, asyncHandler(async (req, res) => {
  const { token } = req.params;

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

router.get('/cache/stats', (req, res) => {
  const stats = cacheService.getCacheStats();
  res.json(stats);
});

export default router;