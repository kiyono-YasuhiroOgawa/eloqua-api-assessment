import { Request, Response } from 'express';
import { OAuthService } from '../services/auth/OAuthService';
import { ZeroTrustEngine } from '../services/security/ZeroTrustEngine';
import { Logger } from '../utils/Logger';

export class AuthController {
  private oauthService: OAuthService;
  private zeroTrustEngine: ZeroTrustEngine;
  private logger: Logger;

  constructor() {
    this.oauthService = new OAuthService();
    this.zeroTrustEngine = new ZeroTrustEngine();
    this.logger = new Logger('AuthController');
  }

  async initialize(): Promise<void> {
    await this.oauthService.initialize();
  }

  initiateAuth = async (req: Request, res: Response): Promise<void> => {
    try {
      // Generate zero trust context for the authentication request
      const context = await this.zeroTrustEngine.generateZeroTrustContext({
        userId: req.headers['x-user-id'] as string || 'anonymous',
        deviceId: req.headers['x-device-id'] as string || 'unknown',
        ipAddress: req.ip || req.connection.remoteAddress || 'unknown',
        userAgent: req.headers['user-agent'] || 'unknown',
        resource: '/auth/initiate',
        action: 'authenticate',
        timestamp: new Date()
      });

      // Enforce conditional access
      const accessDecision = await this.zeroTrustEngine.enforceConditionalAccess(context);

      if (!accessDecision.allowed) {
        this.logger.security('Authentication initiation blocked', {
          reason: accessDecision.auditInfo.reason,
          riskScore: context.riskScore,
          ipAddress: req.ip
        });

        res.status(403).json({
          error: 'Access denied',
          message: 'Authentication request blocked due to security policy',
          requiresMfa: accessDecision.requiresMfa
        });
        return;
      }

      // Proceed with OAuth initiation
      const authUrl = await this.oauthService.initiateAuth();

      this.logger.audit('Authentication initiated', context.userIdentity.userId, '/auth/initiate', {
        riskScore: context.riskScore,
        requiresMfa: accessDecision.requiresMfa
      });

      res.json({
        authUrl,
        requiresMfa: accessDecision.requiresMfa,
        restrictions: accessDecision.restrictions
      });
    } catch (error) {
      this.logger.error('Failed to initiate authentication', error);
      res.status(500).json({
        error: 'Internal server error',
        message: 'Failed to initiate authentication'
      });
    }
  };

  handleCallback = async (req: Request, res: Response): Promise<void> => {
    try {
      const { code, state } = req.query;

      if (!code || typeof code !== 'string') {
        res.status(400).json({
          error: 'Bad request',
          message: 'Authorization code is required'
        });
        return;
      }

      // Generate zero trust context for callback
      const context = await this.zeroTrustEngine.generateZeroTrustContext({
        userId: req.headers['x-user-id'] as string || 'anonymous',
        deviceId: req.headers['x-device-id'] as string || 'unknown',
        ipAddress: req.ip || req.connection.remoteAddress || 'unknown',
        userAgent: req.headers['user-agent'] || 'unknown',
        resource: '/auth/callback',
        action: 'complete_authentication',
        timestamp: new Date()
      });

      const accessDecision = await this.zeroTrustEngine.enforceConditionalAccess(context);

      if (!accessDecision.allowed) {
        this.logger.security('Authentication callback blocked', {
          reason: accessDecision.auditInfo.reason,
          riskScore: context.riskScore
        });

        res.status(403).json({
          error: 'Access denied',
          message: 'Authentication completion blocked due to security policy'
        });
        return;
      }

      // Handle OAuth callback
      const tokens = await this.oauthService.handleCallback(code, state as string);

      this.logger.audit('Authentication completed', context.userIdentity.userId, '/auth/callback', {
        riskScore: context.riskScore,
        tokenExpiresIn: tokens.expiresIn
      });

      // In production, you might want to return a session token instead of raw OAuth tokens
      res.json({
        message: 'Authentication successful',
        expiresIn: tokens.expiresIn,
        tokenType: tokens.tokenType,
        restrictions: accessDecision.restrictions
      });
    } catch (error) {
      this.logger.error('Failed to handle authentication callback', error);
      res.status(500).json({
        error: 'Internal server error',
        message: 'Failed to complete authentication'
      });
    }
  };

  validateToken = async (req: Request, res: Response): Promise<void> => {
    try {
      const authHeader = req.headers.authorization;
      
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        res.status(401).json({
          error: 'Unauthorized',
          message: 'Bearer token is required'
        });
        return;
      }

      const token = authHeader.substring(7);
      const isValid = await this.oauthService.validateToken(token);

      if (!isValid) {
        this.logger.security('Token validation failed', {
          ipAddress: req.ip,
          userAgent: req.headers['user-agent']
        });

        res.status(401).json({
          error: 'Unauthorized',
          message: 'Invalid or expired token'
        });
        return;
      }

      res.json({
        valid: true,
        message: 'Token is valid'
      });
    } catch (error) {
      this.logger.error('Token validation error', error);
      res.status(500).json({
        error: 'Internal server error',
        message: 'Failed to validate token'
      });
    }
  };

  refreshToken = async (req: Request, res: Response): Promise<void> => {
    try {
      const { refreshToken } = req.body;

      if (!refreshToken) {
        res.status(400).json({
          error: 'Bad request',
          message: 'Refresh token is required'
        });
        return;
      }

      // Generate zero trust context for token refresh
      const context = await this.zeroTrustEngine.generateZeroTrustContext({
        userId: req.headers['x-user-id'] as string || 'anonymous',
        deviceId: req.headers['x-device-id'] as string || 'unknown',
        ipAddress: req.ip || req.connection.remoteAddress || 'unknown',
        userAgent: req.headers['user-agent'] || 'unknown',
        resource: '/auth/refresh',
        action: 'refresh_token',
        timestamp: new Date()
      });

      const accessDecision = await this.zeroTrustEngine.enforceConditionalAccess(context);

      if (!accessDecision.allowed) {
        res.status(403).json({
          error: 'Access denied',
          message: 'Token refresh blocked due to security policy'
        });
        return;
      }

      const newTokens = await this.oauthService.refreshToken(refreshToken);

      this.logger.audit('Token refreshed', context.userIdentity.userId, '/auth/refresh', {
        riskScore: context.riskScore
      });

      res.json({
        message: 'Token refreshed successfully',
        expiresIn: newTokens.expiresIn,
        tokenType: newTokens.tokenType
      });
    } catch (error) {
      this.logger.error('Failed to refresh token', error);
      res.status(500).json({
        error: 'Internal server error',
        message: 'Failed to refresh token'
      });
    }
  };

  logout = async (req: Request, res: Response): Promise<void> => {
    try {
      // In a full implementation, you would invalidate the tokens here
      this.logger.audit('User logged out', req.headers['x-user-id'] as string || 'anonymous', '/auth/logout');

      res.json({
        message: 'Logged out successfully'
      });
    } catch (error) {
      this.logger.error('Logout error', error);
      res.status(500).json({
        error: 'Internal server error',
        message: 'Failed to logout'
      });
    }
  };
}