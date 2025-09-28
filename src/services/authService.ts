import { Request, Response, NextFunction } from 'express';
import config from '../utils/config';
import Logger from '../utils/logger';

export const basicAuth = (req: Request, res: Response, next: NextFunction) => {
  if (!config.requireBasicAuth) {
    return next();
  }

  if (!config.basicAuthUser || !config.basicAuthPass) {
    Logger.error('Basic auth enabled but credentials not configured');
    return res.status(500).json({ error: 'Authentication configuration error' });
  }

  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Basic ')) {
    res.set('WWW-Authenticate', 'Basic realm="Pildiraam Photo Frame"');
    Logger.warn('Basic auth required but not provided', { ip: req.ip, path: req.path });
    return res.status(401).json({ error: 'Authentication required' });
  }

  const credentials = Buffer.from(authHeader.slice(6), 'base64').toString('utf-8');
  const [username, password] = credentials.split(':');

  if (username === config.basicAuthUser && password === config.basicAuthPass) {
    Logger.info('Successful authentication', { username, ip: req.ip });
    return next();
  }

  res.set('WWW-Authenticate', 'Basic realm="Pildiraam Photo Frame"');
  Logger.warn('Failed authentication attempt', { username, ip: req.ip, path: req.path });
  return res.status(401).json({ error: 'Invalid credentials' });
};