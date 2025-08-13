import { SecretManagerServiceClient } from '@google-cloud/secret-manager';
import axios, { AxiosError } from 'axios';
import * as crypto from 'crypto';
import { TokenResponse, OAuthService as IOAuthService } from '../../types';
import { Logger } from '../../utils/Logger';

export class OAuthService implements IOAuthService {
  private secretClient: SecretManagerServiceClient;
  private logger: Logger;
  private eloquaBaseUrl: string;
  private clientId: string;
  private clientSecret: string;
  private redirectUri: string;

  constructor() {
    this.secretClient = new SecretManagerServiceClient();
    this.logger = new Logger('OAuthService');
    this.eloquaBaseUrl = process.env.ELOQUA_BASE_URL || 'https://login.eloqua.com';
    this.clientId = '';
    this.clientSecret = '';
    this.redirectUri = process.env.OAUTH_REDIRECT_URI || '';
  }

  async initialize(): Promise<void> {
    await this.loadCredentials();
  }

  private async loadCredentials(): Promise<void> {
    try {
      const projectId = process.env.GOOGLE_CLOUD_PROJECT;
      
      if (!projectId) {
        throw new Error('GOOGLE_CLOUD_PROJECT environment variable is required');
      }

      if (!this.redirectUri) {
        throw new Error('OAUTH_REDIRECT_URI environment variable is required');
      }
      
      // Load OAuth credentials from Secret Manager
      const [clientIdResponse] = await this.secretClient.accessSecretVersion({
        name: `projects/${projectId}/secrets/eloqua-client-id/versions/latest`
      });
      
      const [clientSecretResponse] = await this.secretClient.accessSecretVersion({
        name: `projects/${projectId}/secrets/eloqua-client-secret/versions/latest`
      });

      if (!clientIdResponse.payload?.data || !clientSecretResponse.payload?.data) {
        throw new Error('Failed to load OAuth credentials from Secret Manager');
      }

      this.clientId = clientIdResponse.payload.data.toString();
      this.clientSecret = clientSecretResponse.payload.data.toString();

      if (!this.clientId || !this.clientSecret) {
        throw new Error('OAuth credentials are empty in Secret Manager');
      }

      this.logger.info('OAuth credentials loaded successfully');
    } catch (error: any) {
      if (error.code === 5) { // NOT_FOUND
        this.logger.error('OAuth secrets not found. Please ensure Terraform has created the required secrets and they contain valid values.');
      } else {
        this.logger.error('Failed to load OAuth credentials', error);
      }
      throw error;
    }
  }

  async initiateAuth(): Promise<string> {
    try {
      const state = this.generateState();
      const scope = 'full';
      
      const authUrl = new URL(`${this.eloquaBaseUrl}/auth/oauth2/authorize`);
      authUrl.searchParams.set('response_type', 'code');
      authUrl.searchParams.set('client_id', this.clientId);
      authUrl.searchParams.set('redirect_uri', this.redirectUri);
      authUrl.searchParams.set('scope', scope);
      authUrl.searchParams.set('state', state);

      // Store state for validation (in production, use Redis or database)
      await this.storeState(state);

      this.logger.info('OAuth authorization initiated', { state });
      return authUrl.toString();
    } catch (error) {
      this.logger.error('Failed to initiate OAuth authorization', error);
      throw error;
    }
  }

  async handleCallback(code: string, state?: string): Promise<TokenResponse> {
    try {
      if (state) {
        const isValidState = await this.validateState(state);
        if (!isValidState) {
          throw new Error('Invalid OAuth state parameter');
        }
      }

      const tokenUrl = `${this.eloquaBaseUrl}/auth/oauth2/token`;
      const credentials = Buffer.from(`${this.clientId}:${this.clientSecret}`).toString('base64');

      const response = await axios.post(tokenUrl, 
        new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: this.redirectUri
        }), {
          headers: {
            'Authorization': `Basic ${credentials}`,
            'Content-Type': 'application/x-www-form-urlencoded'
          }
        }
      );

      const tokenData = response.data;
      const tokenResponse: TokenResponse = {
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token,
        expiresIn: tokenData.expires_in,
        tokenType: tokenData.token_type
      };

      // Store tokens securely
      await this.storeTokens(tokenResponse);

      this.logger.info('OAuth callback handled successfully');
      return tokenResponse;
    } catch (error) {
      if (error instanceof AxiosError) {
        this.logger.error('OAuth callback failed with HTTP error', {
          status: error.response?.status,
          statusText: error.response?.statusText,
          data: error.response?.data
        });
      } else {
        this.logger.error('Failed to handle OAuth callback', error);
      }
      throw error;
    }
  }

  async refreshToken(refreshToken: string): Promise<TokenResponse> {
    try {
      const tokenUrl = `${this.eloquaBaseUrl}/auth/oauth2/token`;
      const credentials = Buffer.from(`${this.clientId}:${this.clientSecret}`).toString('base64');

      const response = await axios.post(tokenUrl,
        new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: refreshToken
        }), {
          headers: {
            'Authorization': `Basic ${credentials}`,
            'Content-Type': 'application/x-www-form-urlencoded'
          }
        }
      );

      const tokenData = response.data;
      const tokenResponse: TokenResponse = {
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token || refreshToken,
        expiresIn: tokenData.expires_in,
        tokenType: tokenData.token_type
      };

      // Update stored tokens
      await this.storeTokens(tokenResponse);

      this.logger.info('Token refreshed successfully');
      return tokenResponse;
    } catch (error) {
      if (error instanceof AxiosError) {
        this.logger.error('Token refresh failed with HTTP error', {
          status: error.response?.status,
          statusText: error.response?.statusText,
          data: error.response?.data
        });
      } else {
        this.logger.error('Failed to refresh token', error);
      }
      throw error;
    }
  }

  async validateToken(token: string): Promise<boolean> {
    try {
      // Make a simple API call to validate the token
      // Note: Eloqua API endpoint should be the instance-specific URL, not the login URL
      const apiBaseUrl = process.env.ELOQUA_API_BASE_URL || 'https://secure.p01.eloqua.com';
      const response = await axios.get(`${apiBaseUrl}/api/REST/1.0/system/user`, {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        }
      });

      return response.status === 200;
    } catch (error) {
      this.logger.warn('Token validation failed', error);
      return false;
    }
  }

  private generateState(): string {
    // Use crypto.randomBytes for better randomness
    return crypto.randomBytes(32).toString('base64url');
  }

  private async storeState(state: string): Promise<void> {
    // In production, store in Redis or database with expiration
    // For now, we'll use Secret Manager with a temporary secret
    const projectId = process.env.GOOGLE_CLOUD_PROJECT;
    const secretName = `oauth-state-${state}`;
    
    try {
      // Try to add version to existing secret first
      try {
        await this.secretClient.addSecretVersion({
          parent: `projects/${projectId}/secrets/${secretName}`,
          payload: {
            data: Buffer.from(Date.now().toString())
          }
        });
      } catch (versionError: any) {
        // If secret doesn't exist, create it first
        if (versionError.code === 5) { // NOT_FOUND
          await this.secretClient.createSecret({
            parent: `projects/${projectId}`,
            secretId: secretName,
            secret: {
              replication: {
                automatic: {}
              }
            }
          });

          await this.secretClient.addSecretVersion({
            parent: `projects/${projectId}/secrets/${secretName}`,
            payload: {
              data: Buffer.from(Date.now().toString())
            }
          });
        } else {
          throw versionError;
        }
      }
    } catch (error) {
      this.logger.error('Failed to store OAuth state', error);
      throw error;
    }
  }

  private async validateState(state: string): Promise<boolean> {
    const projectId = process.env.GOOGLE_CLOUD_PROJECT;
    const secretName = `oauth-state-${state}`;
    
    try {
      const [response] = await this.secretClient.accessSecretVersion({
        name: `projects/${projectId}/secrets/${secretName}/versions/latest`
      });

      if (!response.payload?.data) {
        return false;
      }

      const timestamp = parseInt(response.payload.data.toString());
      const now = Date.now();
      const maxAge = 10 * 60 * 1000; // 10 minutes

      return (now - timestamp) < maxAge;
    } catch (error) {
      this.logger.warn('State validation failed', error);
      return false;
    }
  }

  private async storeTokens(tokens: TokenResponse): Promise<void> {
    const projectId = process.env.GOOGLE_CLOUD_PROJECT;
    
    try {
      // Store access token with expiry metadata
      const expiryTime = Date.now() + (tokens.expiresIn * 1000);
      const tokenData = {
        access_token: tokens.accessToken,
        expires_at: expiryTime
      };

      await this.secretClient.addSecretVersion({
        parent: `projects/${projectId}/secrets/eloqua-access-token`,
        payload: {
          data: Buffer.from(JSON.stringify(tokenData))
        }
      });

      // Store refresh token
      await this.secretClient.addSecretVersion({
        parent: `projects/${projectId}/secrets/eloqua-refresh-token`,
        payload: {
          data: Buffer.from(tokens.refreshToken)
        }
      });

      this.logger.info('Tokens stored successfully', { expiresAt: new Date(expiryTime).toISOString() });
    } catch (error: any) {
      // If secrets don't exist, they should be created by Terraform
      if (error.code === 5) { // NOT_FOUND
        this.logger.error('Token secrets not found. Please ensure Terraform has created the required secrets.', error);
      } else {
        this.logger.error('Failed to store tokens', error);
      }
      throw error;
    }
  }

  async getStoredTokens(): Promise<TokenResponse | null> {
    const projectId = process.env.GOOGLE_CLOUD_PROJECT;
    
    try {
      const [accessTokenResponse] = await this.secretClient.accessSecretVersion({
        name: `projects/${projectId}/secrets/eloqua-access-token/versions/latest`
      });
      
      const [refreshTokenResponse] = await this.secretClient.accessSecretVersion({
        name: `projects/${projectId}/secrets/eloqua-refresh-token/versions/latest`
      });

      if (!accessTokenResponse.payload?.data || !refreshTokenResponse.payload?.data) {
        return null;
      }

      // Parse the stored token data
      let tokenData: any;
      try {
        tokenData = JSON.parse(accessTokenResponse.payload.data.toString());
      } catch {
        // Fallback for old format
        tokenData = {
          access_token: accessTokenResponse.payload.data.toString(),
          expires_at: Date.now() + 3600000 // 1 hour default
        };
      }

      // Check if token is expired
      if (tokenData.expires_at && Date.now() > tokenData.expires_at) {
        this.logger.info('Stored access token has expired');
        return null;
      }

      const expiresIn = tokenData.expires_at ? Math.floor((tokenData.expires_at - Date.now()) / 1000) : 3600;

      return {
        accessToken: tokenData.access_token,
        refreshToken: refreshTokenResponse.payload.data.toString(),
        expiresIn: Math.max(0, expiresIn),
        tokenType: 'Bearer'
      };
    } catch (error) {
      this.logger.warn('Failed to retrieve stored tokens', error);
      return null;
    }
  }
}