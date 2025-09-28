import express from 'express';
import cors from 'cors';
import path from 'path';
import config from './utils/config';
import Logger from './utils/logger';
import { securityHeaders, rateLimiter, ipFilter, requestLogger } from './middleware/security';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { basicAuth } from './services/authService';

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

app.get('/api/health', (req, res) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    version: '1.0.0'
  });
});

app.use(notFoundHandler);
app.use(errorHandler);

const server = app.listen(config.port, () => {
  Logger.info(`Pildiraam server started on port ${config.port}`, {
    nodeEnv: config.nodeEnv,
    port: config.port
  });
});

export default app;