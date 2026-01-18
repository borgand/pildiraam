import { Request, Response, NextFunction } from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import config from '../utils/config';
import Logger from '../utils/logger';

export const securityHeaders = helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:", "https://*.icloud.com", "https://*.apple.com"],
      connectSrc: ["'self'", "https://api.openweathermap.org"],
      // Disable upgrade-insecure-requests to allow HTTP in local/non-TLS environments
      // TLS termination should be handled by reverse proxy in production
      upgradeInsecureRequests: null
    }
  },
  crossOriginEmbedderPolicy: false
});

export const rateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 1000,
  message: {
    error: 'Too many requests from this IP, please try again later.'
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req: Request, res: Response) => {
    Logger.warn('Rate limit exceeded', {
      ip: req.ip,
      userAgent: req.get('User-Agent'),
      path: req.path
    });
    res.status(429).json({
      error: 'Too many requests from this IP, please try again later.'
    });
  }
});

export const ipFilter = (req: Request, res: Response, next: NextFunction) => {
  if (config.allowedIps.length === 0) {
    return next();
  }

  const clientIp = req.ip || req.connection.remoteAddress;

  if (config.allowedIps.includes(clientIp || '')) {
    return next();
  }

  Logger.warn('IP access denied', { ip: clientIp, path: req.path });
  res.status(403).json({ error: 'Access denied' });
};

export const requestLogger = (req: Request, res: Response, next: NextFunction) => {
  const start = Date.now();

  res.on('finish', () => {
    const duration = Date.now() - start;
    Logger.info('Request completed', {
      method: req.method,
      path: req.path,
      statusCode: res.statusCode,
      duration: `${duration}ms`,
      ip: req.ip,
      userAgent: req.get('User-Agent')
    });
  });

  next();
};
