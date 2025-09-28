import { Request, Response, NextFunction } from 'express';
import Logger from '../utils/logger';
import config from '../utils/config';

export interface AppError extends Error {
  statusCode?: number;
  isOperational?: boolean;
}

export const createError = (message: string, statusCode: number = 500): AppError => {
  const error: AppError = new Error(message);
  error.statusCode = statusCode;
  error.isOperational = true;
  return error;
};

export const errorHandler = (
  err: AppError,
  req: Request,
  res: Response,
  next: NextFunction
) => {
  const statusCode = err.statusCode || 500;
  const message = err.isOperational ? err.message : 'Internal server error';

  Logger.error('Error occurred', {
    statusCode,
    message: err.message,
    stack: config.isDevelopment() ? err.stack : undefined,
    path: req.path,
    method: req.method,
    ip: req.ip
  });

  if (res.headersSent) {
    return next(err);
  }

  res.status(statusCode).json({
    error: message,
    ...(config.isDevelopment() && { stack: err.stack })
  });
};

export const notFoundHandler = (req: Request, res: Response) => {
  Logger.warn('Route not found', { path: req.path, method: req.method, ip: req.ip });
  res.status(404).json({ error: 'Not found' });
};

export const asyncHandler = (fn: Function) => {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
};