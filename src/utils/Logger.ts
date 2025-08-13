import winston from 'winston';
import { Logging } from '@google-cloud/logging';

export class Logger {
  private logger: winston.Logger;
  private gcpLogging: Logging;
  private serviceName: string;

  constructor(serviceName: string) {
    this.serviceName = serviceName;
    this.gcpLogging = new Logging();
    
    this.logger = winston.createLogger({
      level: process.env.LOG_LEVEL || 'info',
      format: winston.format.combine(
        winston.format.timestamp(),
        winston.format.errors({ stack: true }),
        winston.format.json(),
        winston.format.printf(({ timestamp, level, message, service, ...meta }) => {
          return JSON.stringify({
            timestamp,
            level,
            message,
            service: this.serviceName,
            ...meta
          });
        })
      ),
      defaultMeta: { service: this.serviceName },
      transports: [
        new winston.transports.Console({
          format: winston.format.combine(
            winston.format.colorize(),
            winston.format.simple()
          )
        })
      ]
    });

    // Add Cloud Logging transport in production
    if (process.env.NODE_ENV === 'production') {
      this.setupCloudLogging();
    }
  }

  private async setupCloudLogging(): Promise<void> {
    try {
      const log = this.gcpLogging.log('kairo-assessment');
      
      // Custom transport for Cloud Logging
      const cloudTransport = new winston.transports.Stream({
        stream: {
          write: (message: string) => {
            try {
              const logData = JSON.parse(message);
              const metadata = {
                resource: {
                  type: 'cloud_run_revision',
                  labels: {
                    service_name: 'kairo-assessment',
                    revision_name: process.env.K_REVISION || 'unknown'
                  }
                },
                severity: this.mapLogLevel(logData.level),
                labels: {
                  service: this.serviceName
                }
              };

              const entry = log.entry(metadata, logData);
              log.write(entry);
            } catch (error) {
              console.error('Failed to write to Cloud Logging:', error);
            }
          }
        } as any
      });

      this.logger.add(cloudTransport);
    } catch (error) {
      console.error('Failed to setup Cloud Logging:', error);
    }
  }

  private mapLogLevel(level: string): string {
    const levelMap: Record<string, string> = {
      error: 'ERROR',
      warn: 'WARNING',
      info: 'INFO',
      debug: 'DEBUG'
    };
    return levelMap[level] || 'INFO';
  }

  info(message: string, meta?: any): void {
    this.logger.info(message, meta);
  }

  warn(message: string, meta?: any): void {
    this.logger.warn(message, meta);
  }

  error(message: string, error?: any): void {
    if (error instanceof Error) {
      this.logger.error(message, { 
        error: error.message, 
        stack: error.stack,
        name: error.name 
      });
    } else {
      this.logger.error(message, { error });
    }
  }

  debug(message: string, meta?: any): void {
    this.logger.debug(message, meta);
  }

  // Structured logging for security events
  security(event: string, details: any): void {
    this.logger.info(`[SECURITY] ${event}`, {
      securityEvent: true,
      event,
      ...details,
      timestamp: new Date().toISOString()
    });
  }

  // Structured logging for audit events
  audit(action: string, userId: string, resource: string, details?: any): void {
    this.logger.info(`[AUDIT] ${action}`, {
      auditEvent: true,
      action,
      userId,
      resource,
      ...details,
      timestamp: new Date().toISOString()
    });
  }

  // Performance logging
  performance(operation: string, duration: number, details?: any): void {
    this.logger.info(`[PERFORMANCE] ${operation}`, {
      performanceEvent: true,
      operation,
      duration,
      ...details,
      timestamp: new Date().toISOString()
    });
  }
}