import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { AuthController } from './controllers/AuthController';
import { Logger } from './utils/Logger';
import { ZeroTrustEngine } from './services/security/ZeroTrustEngine';
import { SecretRotationService } from './services/security/SecretRotationService';

const app = express();
const logger = new Logger('Application');
const port = process.env.PORT || 8080;

async function initializeApplication(): Promise<void> {
  try {
    // Security middleware
    app.use(helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          scriptSrc: ["'self'"],
          imgSrc: ["'self'", "data:", "https:"],
          connectSrc: ["'self'"],
          fontSrc: ["'self'"],
          objectSrc: ["'none'"],
          mediaSrc: ["'self'"],
          frameSrc: ["'none'"],
        },
      },
      hsts: {
        maxAge: 31536000,
        includeSubDomains: true,
        preload: true
      }
    }));

    // CORS configuration
    app.use(cors({
      origin: process.env.ALLOWED_ORIGINS?.split(',') || ['http://localhost:3000'],
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-User-ID', 'X-Device-ID']
    }));

    // Body parsing middleware
    app.use(express.json({ limit: '10mb' }));
    app.use(express.urlencoded({ extended: true }));

    // Request logging middleware
    app.use((req, res, next) => {
      logger.info('Request received', {
        method: req.method,
        url: req.url,
        ip: req.ip,
        userAgent: req.headers['user-agent']
      });
      next();
    });

    // Initialize services
    const authController = new AuthController();
    await authController.initialize();

    const secretRotationService = new SecretRotationService();
    await secretRotationService.initialize();

    // Health check endpoint
    app.get('/health', (req, res) => {
      res.json({
        status: 'healthy',
        timestamp: new Date().toISOString(),
        version: process.env.npm_package_version || '1.0.0'
      });
    });

    // Authentication routes
    app.get('/api/v1/auth/initiate', authController.initiateAuth);
    app.get('/api/v1/auth/callback', authController.handleCallback);
    app.post('/api/v1/auth/refresh', authController.refreshToken);
    app.post('/api/v1/auth/validate', authController.validateToken);
    app.post('/api/v1/auth/logout', authController.logout);

    // Secret rotation routes
    app.post('/api/v1/secrets/rotate', async (req, res) => {
      try {
        const { keyType } = req.body;
        
        if (!keyType) {
          res.status(400).json({ error: 'Key type is required' });
          return;
        }

        let result;
        switch (keyType) {
          case 'eloqua_credentials':
            result = await secretRotationService.updateEloquaCredentials();
            break;
          case 'service_account_key':
            result = await secretRotationService.rotateServiceAccountKeys(req.body.accountId);
            break;
          case 'api_key':
            result = await secretRotationService.rotateApiKeys(keyType);
            break;
          default:
            res.status(400).json({ error: 'Invalid key type' });
            return;
        }

        res.json(result);
      } catch (error) {
        logger.error('Secret rotation failed', error);
        res.status(500).json({ error: 'Secret rotation failed' });
      }
    });

    app.get('/api/v1/secrets/schedule', async (req, res) => {
      try {
        const schedule = await secretRotationService.getRotationSchedule();
        res.json(schedule);
      } catch (error) {
        logger.error('Failed to get rotation schedule', error);
        res.status(500).json({ error: 'Failed to get rotation schedule' });
      }
    });

    // Error handling middleware
    app.use((error: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
      logger.error('Unhandled error', error);
      
      res.status(error.status || 500).json({
        error: 'Internal server error',
        message: process.env.NODE_ENV === 'development' ? error.message : 'An error occurred'
      });
    });

    // 404 handler
    app.use('*', (req, res) => {
      res.status(404).json({
        error: 'Not found',
        message: 'The requested resource was not found'
      });
    });

    // Start server
    app.listen(port, () => {
      logger.info(`Kairo Assessment System started`, {
        port,
        nodeEnv: process.env.NODE_ENV,
        version: process.env.npm_package_version || '1.0.0'
      });
    });

  } catch (error) {
    logger.error('Failed to initialize application', error);
    process.exit(1);
  }
}

// Graceful shutdown handling
process.on('SIGINT', () => {
  logger.info('Received SIGINT, shutting down gracefully');
  process.exit(0);
});

process.on('SIGTERM', () => {
  logger.info('Received SIGTERM, shutting down gracefully');
  process.exit(0);
});

process.on('unhandledRejection', (reason, promise) => {
  logger.error('Unhandled Rejection', { reason, promise });
});

process.on('uncaughtException', (error) => {
  logger.error('Uncaught Exception', error);
  process.exit(1);
});

// Initialize and start the application
initializeApplication().catch((error) => {
  logger.error('Application initialization failed', error);
  process.exit(1);
});

export default app;