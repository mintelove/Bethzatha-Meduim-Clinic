import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import { corsOptions } from './config/cors.js';
import { env } from './config/env.js';
import { apiLimiter } from './middleware/rateLimit.middleware.js';
import { notFoundHandler, errorHandler } from './middleware/error.middleware.js';
import { sanitizeRequest } from './middleware/sanitize.middleware.js';
import v1Routes from './routes/index.js';
import { getHealthStatus } from './controllers/health.controller.js';

const app = express();

app.set('trust proxy', 1);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);
app.use(cors(corsOptions));
const jsonSmall = express.json({ limit: '1mb' });
const jsonBackupUpload = express.json({ limit: '35mb' });
app.use((req, res, next) => {
  if (
    req.path === '/api/v1/admin/backups/restore-preview-upload' ||
    req.path === '/api/v1/admin/backups/restore-upload'
  ) {
    return jsonBackupUpload(req, res, next);
  }
  return jsonSmall(req, res, next);
});
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(cookieParser());
app.use(sanitizeRequest);

if (env.nodeEnv !== 'test') {
  app.use(morgan(env.nodeEnv === 'production' ? 'combined' : 'dev'));
}

app.use('/api', apiLimiter);
app.get('/health', getHealthStatus);
app.use('/api/v1', v1Routes);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
