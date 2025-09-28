import { Request, Response, NextFunction } from 'express';
import Logger from '../utils/logger';

export const validateAlbumToken = (req: Request, res: Response, next: NextFunction): void => {
  const { token } = req.params;

  if (!token) {
    Logger.warn('Album token missing', { ip: req.ip, path: req.path });
    res.status(404).json({ error: 'Not found' });
    return;
  }

  const tokenPattern = /^[A-Za-z0-9]{15}$/;
  if (!tokenPattern.test(token)) {
    Logger.warn('Invalid album token format', { token: token.substring(0, 3) + '...', ip: req.ip });
    res.status(404).json({ error: 'Not found' });
    return;
  }

  next();
};

export const validateSlideshowParams = (req: Request, res: Response, next: NextFunction): void => {
  const { interval, refresh, fullscreen, weather, clock } = req.query;

  if (interval) {
    const intervalNum = parseInt(interval as string, 10);
    if (isNaN(intervalNum) || intervalNum < 5 || intervalNum > 300) {
      res.status(400).json({
        error: 'Invalid interval parameter. Must be between 5 and 300 seconds.'
      });
      return;
    }
  }

  if (refresh) {
    const refreshNum = parseInt(refresh as string, 10);
    if (isNaN(refreshNum) || refreshNum < 5 || refreshNum > 1440) {
      res.status(400).json({
        error: 'Invalid refresh parameter. Must be between 5 and 1440 minutes.'
      });
      return;
    }
  }

  if (fullscreen && !['true', 'false'].includes(fullscreen as string)) {
    res.status(400).json({
      error: 'Invalid fullscreen parameter. Must be "true" or "false".'
    });
    return;
  }

  if (weather && !['true', 'false'].includes(weather as string)) {
    res.status(400).json({
      error: 'Invalid weather parameter. Must be "true" or "false".'
    });
    return;
  }

  if (clock && !['true', 'false'].includes(clock as string)) {
    res.status(400).json({
      error: 'Invalid clock parameter. Must be "true" or "false".'
    });
    return;
  }

  next();
};