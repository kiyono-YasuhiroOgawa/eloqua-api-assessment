import { SecretManagerServiceClient } from '@google-cloud/secret-manager';
import { CloudSchedulerClient } from '@google-cloud/scheduler';
import { RotationResult } from '../../types';
import { Logger } from '../../utils/Logger';
import { OAuthService } from '../auth/OAuthService';

enum KeyType {
  API_KEY = 'api_key',
  SERVICE_ACCOUNT_KEY = 'service_account_key',
  ELOQUA_CREDENTIALS = 'eloqua_credentials'
}

interface RotationPolicy {
  keyType: KeyType;
  rotationIntervalDays: number;
  gracePeriodDays: number;
  autoRotate: boolean;
}

interface RotationSchedule {
  nextRotation: Date;
  lastRotation: Date;
  policy: RotationPolicy;
}

export class SecretRotationService {
  private secretClient: SecretManagerServiceClient;
  private schedulerClient: CloudSchedulerClient;
  private logger: Logger;
  private oauthService: OAuthService;
  private projectId: string;

  constructor() {
    this.secretClient = new SecretManagerServiceClient();
    this.schedulerClient = new CloudSchedulerClient();
    this.logger = new Logger('SecretRotationService');
    this.oauthService = new OAuthService();
    this.projectId = process.env.GOOGLE_CLOUD_PROJECT || '';
  }

  async initialize(): Promise<void> {
    await this.oauthService.initialize();
    await this.setupRotationSchedules();
  }

  async rotateApiKeys(keyType: KeyType): Promise<RotationResult> {
    try {
      this.logger.info(`Starting API key rotation for type: ${keyType}`);

      const oldKeyId = await this.getCurrentKeyId(keyType);
      const newKeyId = await this.generateNewApiKey(keyType);
      
      // Store new key in Secret Manager
      const secretName = this.getSecretName(keyType);
      await this.storeSecret(secretName, newKeyId);

      // Update all services to use new key
      await this.updateServicesWithNewKey(keyType, newKeyId);

      // Wait for grace period before deactivating old key
      const policy = await this.getRotationPolicy(keyType);
      if (policy.gracePeriodDays > 0) {
        await this.scheduleKeyDeactivation(oldKeyId, policy.gracePeriodDays);
      } else {
        await this.deactivateKey(oldKeyId);
      }

      const result: RotationResult = {
        success: true,
        oldKeyId,
        newKeyId,
        rotatedAt: new Date(),
        nextRotation: this.calculateNextRotation(policy)
      };

      this.logger.security('API key rotated successfully', {
        keyType,
        oldKeyId,
        newKeyId,
        nextRotation: result.nextRotation
      });

      return result;
    } catch (error) {
      this.logger.error(`Failed to rotate API key for type: ${keyType}`, error);
      throw error;
    }
  }

  async rotateServiceAccountKeys(accountId: string): Promise<RotationResult> {
    try {
      this.logger.info(`Starting service account key rotation for: ${accountId}`);

      const oldKeyId = await this.getCurrentServiceAccountKeyId(accountId);
      
      // Create new service account key
      const newKey = await this.createServiceAccountKey(accountId);
      
      // Store new key in Secret Manager
      const secretName = `service-account-key-${accountId}`;
      await this.storeSecret(secretName, JSON.stringify(newKey));

      // Update all services using this service account
      await this.updateServicesWithNewServiceAccountKey(accountId, newKey);

      // Schedule old key deletion after grace period
      const policy = await this.getRotationPolicy(KeyType.SERVICE_ACCOUNT_KEY);
      await this.scheduleServiceAccountKeyDeletion(oldKeyId, policy.gracePeriodDays);

      const result: RotationResult = {
        success: true,
        oldKeyId,
        newKeyId: newKey.name || newKey.privateKeyId,
        rotatedAt: new Date(),
        nextRotation: this.calculateNextRotation(policy)
      };

      this.logger.security('Service account key rotated successfully', {
        accountId,
        oldKeyId,
        newKeyId: result.newKeyId
      });

      return result;
    } catch (error) {
      this.logger.error(`Failed to rotate service account key for: ${accountId}`, error);
      throw error;
    }
  }

  async updateEloquaCredentials(): Promise<RotationResult> {
    try {
      this.logger.info('Starting Eloqua credentials update');

      // Get current tokens
      const currentTokens = await this.oauthService.getStoredTokens();
      if (!currentTokens) {
        throw new Error('No current Eloqua tokens found');
      }

      // Refresh tokens to get new credentials
      const newTokens = await this.oauthService.refreshToken(currentTokens.refreshToken);

      const result: RotationResult = {
        success: true,
        oldKeyId: 'eloqua-tokens-old',
        newKeyId: 'eloqua-tokens-new',
        rotatedAt: new Date(),
        nextRotation: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) // 7 days
      };

      this.logger.security('Eloqua credentials updated successfully', {
        expiresIn: newTokens.expiresIn,
        nextRotation: result.nextRotation
      });

      return result;
    } catch (error) {
      this.logger.error('Failed to update Eloqua credentials', error);
      throw error;
    }
  }

  async getRotationSchedule(): Promise<RotationSchedule[]> {
    try {
      const schedules: RotationSchedule[] = [];

      // Get schedules for all key types
      for (const keyType of Object.values(KeyType)) {
        const policy = await this.getRotationPolicy(keyType);
        const lastRotation = await this.getLastRotationDate(keyType);
        const nextRotation = this.calculateNextRotation(policy, lastRotation);

        schedules.push({
          nextRotation,
          lastRotation,
          policy
        });
      }

      return schedules;
    } catch (error) {
      this.logger.error('Failed to get rotation schedule', error);
      throw error;
    }
  }

  async validateRotationPolicy(policy: RotationPolicy): Promise<boolean> {
    try {
      // Validate rotation interval
      if (policy.rotationIntervalDays < 1 || policy.rotationIntervalDays > 365) {
        return false;
      }

      // Validate grace period
      if (policy.gracePeriodDays < 0 || policy.gracePeriodDays > 30) {
        return false;
      }

      // Key type specific validations
      switch (policy.keyType) {
        case KeyType.ELOQUA_CREDENTIALS:
          // Eloqua tokens should be rotated frequently
          if (policy.rotationIntervalDays > 7) {
            return false;
          }
          break;
        case KeyType.SERVICE_ACCOUNT_KEY:
          // Service account keys should be rotated regularly but not too frequently
          if (policy.rotationIntervalDays < 30 || policy.rotationIntervalDays > 90) {
            return false;
          }
          break;
        case KeyType.API_KEY:
          // API keys can have longer rotation periods
          if (policy.rotationIntervalDays > 180) {
            return false;
          }
          break;
      }

      return true;
    } catch (error) {
      this.logger.error('Error validating rotation policy', error);
      return false;
    }
  }

  private async setupRotationSchedules(): Promise<void> {
    try {
      const policies = await this.getAllRotationPolicies();

      for (const policy of policies) {
        if (policy.autoRotate) {
          await this.createRotationSchedule(policy);
        }
      }

      this.logger.info('Rotation schedules setup completed');
    } catch (error) {
      this.logger.error('Failed to setup rotation schedules', error);
      throw error;
    }
  }

  private async createRotationSchedule(policy: RotationPolicy): Promise<void> {
    const cronExpression = this.generateCronExpression(policy.rotationIntervalDays);
    const jobName = `rotate-${policy.keyType}`;

    const job = {
      name: `projects/${this.projectId}/locations/us-central1/jobs/${jobName}`,
      schedule: cronExpression,
      timeZone: 'UTC',
      httpTarget: {
        uri: `${process.env.SERVICE_URL}/api/v1/secrets/rotate`,
        httpMethod: 'POST' as const,
        body: Buffer.from(JSON.stringify({ keyType: policy.keyType })),
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${process.env.SCHEDULER_TOKEN}`
        }
      }
    };

    try {
      await this.schedulerClient.createJob({
        parent: `projects/${this.projectId}/locations/us-central1`,
        job
      });
    } catch (error) {
      // Job might already exist
      if (error.code !== 6) { // ALREADY_EXISTS
        throw error;
      }
    }
  }

  private generateCronExpression(intervalDays: number): string {
    // Generate cron expression for rotation every N days at 2 AM UTC
    return `0 2 */${intervalDays} * *`;
  }

  private async getRotationPolicy(keyType: KeyType): Promise<RotationPolicy> {
    const defaultPolicies: Record<KeyType, RotationPolicy> = {
      [KeyType.ELOQUA_CREDENTIALS]: {
        keyType: KeyType.ELOQUA_CREDENTIALS,
        rotationIntervalDays: 7,
        gracePeriodDays: 1,
        autoRotate: true
      },
      [KeyType.SERVICE_ACCOUNT_KEY]: {
        keyType: KeyType.SERVICE_ACCOUNT_KEY,
        rotationIntervalDays: 90,
        gracePeriodDays: 7,
        autoRotate: true
      },
      [KeyType.API_KEY]: {
        keyType: KeyType.API_KEY,
        rotationIntervalDays: 180,
        gracePeriodDays: 14,
        autoRotate: true
      }
    };

    return defaultPolicies[keyType];
  }

  private async getAllRotationPolicies(): Promise<RotationPolicy[]> {
    return Object.values(KeyType).map(keyType => ({
      keyType,
      rotationIntervalDays: keyType === KeyType.ELOQUA_CREDENTIALS ? 7 : 90,
      gracePeriodDays: 7,
      autoRotate: true
    }));
  }

  private calculateNextRotation(policy: RotationPolicy, lastRotation?: Date): Date {
    const baseDate = lastRotation || new Date();
    return new Date(baseDate.getTime() + policy.rotationIntervalDays * 24 * 60 * 60 * 1000);
  }

  private async getCurrentKeyId(keyType: KeyType): Promise<string> {
    // Mock implementation - in production, query the actual key ID
    return `${keyType}_current_key_${Date.now()}`;
  }

  private async generateNewApiKey(keyType: KeyType): Promise<string> {
    // Mock implementation - in production, generate actual API key
    return `${keyType}_new_key_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  private getSecretName(keyType: KeyType): string {
    const secretNames: Record<KeyType, string> = {
      [KeyType.API_KEY]: 'api-key',
      [KeyType.SERVICE_ACCOUNT_KEY]: 'service-account-key',
      [KeyType.ELOQUA_CREDENTIALS]: 'eloqua-credentials'
    };
    return secretNames[keyType];
  }

  private async storeSecret(secretName: string, secretValue: string): Promise<void> {
    try {
      await this.secretClient.addSecretVersion({
        parent: `projects/${this.projectId}/secrets/${secretName}`,
        payload: {
          data: Buffer.from(secretValue)
        }
      });
    } catch (error) {
      // Secret might not exist, create it first
      try {
        await this.secretClient.createSecret({
          parent: `projects/${this.projectId}`,
          secretId: secretName,
          secret: {
            replication: {
              automatic: {}
            }
          }
        });

        await this.secretClient.addSecretVersion({
          parent: `projects/${this.projectId}/secrets/${secretName}`,
          payload: {
            data: Buffer.from(secretValue)
          }
        });
      } catch (createError) {
        this.logger.error(`Failed to create/store secret: ${secretName}`, createError);
        throw createError;
      }
    }
  }

  private async updateServicesWithNewKey(keyType: KeyType, newKeyId: string): Promise<void> {
    // Mock implementation - in production, update all services using this key
    this.logger.info(`Updating services with new key for type: ${keyType}`);
  }

  private async scheduleKeyDeactivation(keyId: string, gracePeriodDays: number): Promise<void> {
    // Mock implementation - in production, schedule key deactivation
    this.logger.info(`Scheduling key deactivation for ${keyId} in ${gracePeriodDays} days`);
  }

  private async deactivateKey(keyId: string): Promise<void> {
    // Mock implementation - in production, deactivate the key
    this.logger.info(`Deactivating key: ${keyId}`);
  }

  private async getCurrentServiceAccountKeyId(accountId: string): Promise<string> {
    // Mock implementation
    return `sa_key_${accountId}_current`;
  }

  private async createServiceAccountKey(accountId: string): Promise<any> {
    // Mock implementation - in production, use IAM API to create new key
    return {
      name: `sa_key_${accountId}_${Date.now()}`,
      privateKeyId: `pk_${Math.random().toString(36).substr(2, 9)}`,
      privateKeyData: 'mock_private_key_data'
    };
  }

  private async updateServicesWithNewServiceAccountKey(accountId: string, newKey: any): Promise<void> {
    // Mock implementation
    this.logger.info(`Updating services with new service account key for: ${accountId}`);
  }

  private async scheduleServiceAccountKeyDeletion(keyId: string, gracePeriodDays: number): Promise<void> {
    // Mock implementation
    this.logger.info(`Scheduling service account key deletion for ${keyId} in ${gracePeriodDays} days`);
  }

  private async getLastRotationDate(keyType: KeyType): Promise<Date> {
    // Mock implementation - in production, query from database/audit logs
    return new Date(Date.now() - 30 * 24 * 60 * 60 * 1000); // 30 days ago
  }
}