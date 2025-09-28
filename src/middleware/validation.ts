import { Request, Response, NextFunction } from 'express';
import Logger from '../utils/logger';

export const validateAlbumToken = (req: Request, res: Response, next: NextFunction) => {
  const { token } = req.params;

  if (!token) {
    Logger.warn('Album token missing', { ip: req.ip, path: req.path });
    return res.status(404).json({ error: 'Not found' });
  }

  const tokenPattern = /^[A-Za-z0-9]{15}$/;
  if (!tokenPattern.test(token)) {
    Logger.warn('Invalid album token format', { token: token.substring(0, 3) + '...', ip: req.ip });
    return res.status(404).json({ error: 'Not found' });
  }

  next();
};

export const validateSlideshowParams = (req: Request, res: Response, next: NextFunction) => {
  const { interval, refresh, fullscreen, weather, clock } = req.query;

  if (interval) {
    const intervalNum = parseInt(interval as string, 10);
    if (isNaN(intervalNum) || intervalNum < 5 || intervalNum > 300) {
      return res.status(400).json({
        error: 'Invalid interval parameter. Must be between 5 and 300 seconds.'
      });
    }
  }

  if (refresh) {
    const refreshNum = parseInt(refresh as string, 10);
    if (isNaN(refreshNum) || refreshNum < 5 || refreshNum > 1440) {
      return res.status(400).json({
        error: 'Invalid refresh parameter. Must be between 5 and 1440 minutes.'
      });
    }
  }

  if (fullscreen && !['true', 'false'].includes(fullscreen as string)) {
    return res.status(400).json({
      error: 'Invalid fullscreen parameter. Must be "true" or "false".'
    });
  }

  if (weather && !['true', 'false'].includes(weather as string)) {
    return res.status(400).json({
      error: 'Invalid weather parameter. Must be "true" or "false".'
    });
  }

  if (clock && !['true', 'false'].includes(clock as string)) {
    return res.status(400).json({
      error: 'Invalid clock parameter. Must be "true" or "false".'
    });
  }

  next();
};