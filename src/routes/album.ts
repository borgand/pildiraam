import { Router } from 'express';
import path from 'path';
import { validateAlbumToken, validateSlideshowParams } from '../middleware/validation';
import { asyncHandler } from '../middleware/errorHandler';
import icloudService from '../services/icloudService';
import Logger from '../utils/logger';

const router = Router();

router.get('/album/:token',
  validateAlbumToken,
  validateSlideshowParams,
  asyncHandler(async (req, res) => {
    const { token } = req.params;

    try {
      await icloudService.getAlbumData(token);

      Logger.info('Serving slideshow interface', {
        token: token.substring(0, 3) + '...',
        userAgent: req.get('User-Agent'),
        ip: req.ip
      });

      res.sendFile(path.join(__dirname, '../../public/index.html'));

    } catch (error: any) {
      if (error.statusCode === 404) {
        Logger.warn('Album not found for slideshow request', {
          token: token.substring(0, 3) + '...',
          ip: req.ip
        });
        return res.status(404).json({ error: 'Not found' });
      }

      Logger.error('Error serving slideshow', {
        token: token.substring(0, 3) + '...',
        error: error.message
      });

      return res.status(503).json({ error: 'Service temporarily unavailable' });
    }
  })
);

export default router;