import { Router, Request, Response } from 'express';
import path from 'path';
import { validateAlbumToken, validateSlideshowParams } from '../middleware/validation';
import icloudService from '../services/icloudService';
import Logger from '../utils/logger';

const router = Router();

router.get('/album/:token',
  validateAlbumToken,
  validateSlideshowParams,
  (req: Request, res: Response): void => {
    const { token } = req.params;

    if (!token) {
      res.status(404).json({ error: 'Not found' });
      return;
    }

    Logger.info('Serving slideshow interface immediately', {
      token: token.substring(0, 3) + '...',
      userAgent: req.get('User-Agent'),
      ip: req.ip
    });

    // Serve UI immediately - no waiting for iCloud data
    res.sendFile(path.join(__dirname, '../../public/album.html'));

    // Trigger background iCloud data fetching for cache warming
    // This happens asynchronously and doesn't block the response
    Logger.info('🔄 Triggering background iCloud fetch for cache warming', {
      token: token.substring(0, 3) + '...',
      requestId: Math.random().toString(36).substring(2, 8),
      triggerTime: new Date().toISOString()
    });

    icloudService.getAlbumData(token, false).catch((error: any) => {
      Logger.warn('⚠️ Background album fetch failed', {
        token: token.substring(0, 3) + '...',
        error: error.message,
        errorType: error.constructor.name,
        backgroundFetch: true
      });
    });
  }
);

export default router;