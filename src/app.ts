import axios from 'axios';
import express from 'express';
import cors from 'cors';
import path from 'path';
import config from './utils/config';
import Logger from './utils/logger';
import { securityHeaders, rateLimiter, ipFilter, requestLogger } from './middleware/security';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { basicAuth } from './services/authService';
import albumRoutes from './routes/album';
import apiRoutes from './routes/api';

// Configure axios with a longer timeout for iCloud library operations
// iCloud can take several minutes to fetch large albums (1500+ photos)
axios.defaults.timeout = 5 * 60 * 1000; // 5 minutes

const app = express();

app.disable('x-powered-by');

app.use(requestLogger);
app.use(securityHeaders);
app.use(rateLimiter);
app.use(ipFilter);
app.use(cors({
  origin: config.isDevelopment() ? true : false,
  credentials: true
}));

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

app.use(express.static(path.join(__dirname, '../public')));

app.use(basicAuth);

app.use('/', albumRoutes);
app.use('/api', apiRoutes);

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    version: '1.0.0'
  });
});

app.use(notFoundHandler);
app.use(errorHandler);

// Handle unhandled promise rejections globally
process.on('unhandledRejection', (reason: any) => {
  // Only log as error if it's not an operational error (those are expected from background tasks)
  const isOperational = reason?.isOperational === true;

  const logData: any = {
    message: reason?.message || String(reason),
    type: reason?.constructor?.name || typeof reason,
    isOperational
  };

  if (reason?.statusCode) {
    logData.statusCode = reason.statusCode;
  }

  if (!isOperational) {
    logData.stack = reason?.stack;
  }

  if (isOperational) {
    Logger.warn('⚠️ Unhandled Promise Rejection (Background Task - Operational Error)', logData);
  } else {
    Logger.error('🚨 Unhandled Promise Rejection (Background Task - Unexpected Error)', logData);
  }
  // Don't crash - background tasks should not crash the server
});

// Handle uncaught exceptions
process.on('uncaughtException', (error: Error) => {
  Logger.error('🚨 Uncaught Exception', {
    message: error.message,
    stack: error.stack
  });
  // In production, we should exit gracefully, but for background tasks we continue
  if (config.isDevelopment()) {
    process.exit(1);
  }
});

const server = app.listen(config.port, () => {
  Logger.info(`Pildiraam server started on port ${config.port}`, {
    nodeEnv: config.nodeEnv,
    port: config.port
  });
});

// Graceful shutdown
process.on('SIGTERM', () => {
  Logger.info('SIGTERM received, shutting down gracefully...');
  server.close(() => {
    Logger.info('Server closed');
    process.exit(0);
  });
});

export default app;