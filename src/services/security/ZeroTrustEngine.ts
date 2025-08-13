import { 
  ZeroTrustContext, 
  AccessDecision, 
  UserIdentity, 
  DeviceTrustLevel, 
  NetworkLocation,
  AccessRestriction,
  AuditInfo 
} from '../../types';
import { Logger } from '../../utils/Logger';
import { SecretManagerServiceClient } from '@google-cloud/secret-manager';

interface AccessRequest {
  userId: string;
  deviceId: string;
  ipAddress: string;
  userAgent: string;
  resource: string;
  action: string;
  timestamp: Date;
}

export class ZeroTrustEngine {
  private logger: Logger;
  private secretClient: SecretManagerServiceClient;
  private trustThresholds: TrustThresholds;

  constructor() {
    this.logger = new Logger('ZeroTrustEngine');
    this.secretClient = new SecretManagerServiceClient();
    this.trustThresholds = {
      lowRisk: 80,
      mediumRisk: 60,
      highRisk: 40,
      criticalRisk: 20
    };
  }

  async generateZeroTrustContext(request: AccessRequest): Promise<ZeroTrustContext> {
    try {
      const [userIdentity, deviceTrust, networkLocation] = await Promise.all([
        this.evaluateUserIdentity(request.userId),
        this.evaluateDeviceTrust(request.deviceId, request.userAgent),
        this.evaluateNetworkLocation(request.ipAddress)
      ]);

      const riskScore = this.calculateRiskScore(userIdentity, deviceTrust, networkLocation, request);

      const context: ZeroTrustContext = {
        userIdentity,
        deviceTrust,
        networkLocation,
        riskScore,
        timestamp: request.timestamp
      };

      this.logger.security('Zero trust context generated', {
        userId: request.userId,
        riskScore,
        resource: request.resource
      });

      return context;
    } catch (error) {
      this.logger.error('Failed to generate zero trust context', error);
      throw error;
    }
  }

  async enforceConditionalAccess(context: ZeroTrustContext): Promise<AccessDecision> {
    try {
      const decision = this.makeAccessDecision(context);
      
      // Log the access decision for audit
      this.logger.audit('Access decision made', context.userIdentity.userId, 'conditional_access', {
        riskScore: context.riskScore,
        decision: decision.allowed ? 'allow' : 'deny',
        requiresMfa: decision.requiresMfa,
        restrictions: decision.restrictions
      });

      return decision;
    } catch (error) {
      this.logger.error('Failed to enforce conditional access', error);
      throw error;
    }
  }

  async validateServiceIdentity(serviceAccount: string): Promise<boolean> {
    try {
      // Validate service account exists and is properly configured
      const projectId = process.env.GOOGLE_CLOUD_PROJECT;
      
      // Check if service account has required roles
      const requiredRoles = await this.getRequiredRolesForService(serviceAccount);
      const actualRoles = await this.getServiceAccountRoles(serviceAccount);
      
      const hasRequiredRoles = requiredRoles.every(role => actualRoles.includes(role));
      
      if (!hasRequiredRoles) {
        this.logger.security('Service identity validation failed', {
          serviceAccount,
          reason: 'insufficient_roles',
          requiredRoles,
          actualRoles
        });
        return false;
      }

      this.logger.audit('Service identity validated', serviceAccount, 'service_identity');
      return true;
    } catch (error) {
      this.logger.error('Service identity validation error', error);
      return false;
    }
  }

  async checkServiceAuthorization(service: string, resource: string): Promise<boolean> {
    try {
      // Check service-specific authorization rules
      const authorizationMatrix = await this.getAuthorizationMatrix();
      const serviceRules = authorizationMatrix[service];
      
      if (!serviceRules) {
        this.logger.security('Service authorization failed', {
          service,
          resource,
          reason: 'no_authorization_rules'
        });
        return false;
      }

      const isAuthorized = serviceRules.allowedResources.includes(resource) ||
                          serviceRules.allowedResourcePatterns.some((pattern: string) => 
                            new RegExp(pattern).test(resource)
                          );

      this.logger.audit('Service authorization checked', service, resource, {
        authorized: isAuthorized
      });

      return isAuthorized;
    } catch (error) {
      this.logger.error('Service authorization check failed', error);
      return false;
    }
  }

  private async evaluateUserIdentity(userId: string): Promise<UserIdentity> {
    // In a real implementation, this would query user database/directory
    // For now, we'll return a mock user identity
    return {
      userId,
      email: `${userId}@company.com`,
      roles: ['assessment_analyst'],
      lastLoginAt: new Date()
    };
  }

  private async evaluateDeviceTrust(deviceId: string, userAgent: string): Promise<DeviceTrustLevel> {
    // Device trust evaluation based on device management status
    const deviceInfo = await this.getDeviceInfo(deviceId);
    
    let complianceScore = 50; // Base score
    
    // Increase score for managed devices
    if (deviceInfo.isManaged) {
      complianceScore += 30;
    }
    
    // Check for known secure browsers/environments
    if (this.isSecureUserAgent(userAgent)) {
      complianceScore += 20;
    }

    return {
      deviceId,
      isManaged: deviceInfo.isManaged,
      complianceScore,
      lastVerifiedAt: new Date()
    };
  }

  private async evaluateNetworkLocation(ipAddress: string): Promise<NetworkLocation> {
    // Network location evaluation
    const locationInfo = await this.getLocationInfo(ipAddress);
    const trustedNetworks = await this.getTrustedNetworks();
    
    const isTrustedNetwork = trustedNetworks.some(network => 
      this.isIpInNetwork(ipAddress, network)
    );

    return {
      ipAddress,
      country: locationInfo.country,
      isVpn: locationInfo.isVpn,
      isTrustedNetwork
    };
  }

  private calculateRiskScore(
    userIdentity: UserIdentity, 
    deviceTrust: DeviceTrustLevel, 
    networkLocation: NetworkLocation,
    request: AccessRequest
  ): number {
    let score = 100; // Start with maximum trust

    // User risk factors
    const timeSinceLastLogin = Date.now() - userIdentity.lastLoginAt.getTime();
    if (timeSinceLastLogin > 24 * 60 * 60 * 1000) { // 24 hours
      score -= 10;
    }

    // Device risk factors
    if (!deviceTrust.isManaged) {
      score -= 20;
    }
    score = Math.min(score, deviceTrust.complianceScore);

    // Network risk factors
    if (!networkLocation.isTrustedNetwork) {
      score -= 15;
    }
    if (networkLocation.isVpn) {
      score -= 10;
    }

    // Time-based risk factors
    const hour = request.timestamp.getHours();
    if (hour < 6 || hour > 22) { // Outside business hours
      score -= 10;
    }

    return Math.max(0, Math.min(100, score));
  }

  private makeAccessDecision(context: ZeroTrustContext): AccessDecision {
    const { riskScore } = context;
    const restrictions: AccessRestriction[] = [];
    let allowed = true;
    let requiresMfa = false;

    // Critical risk - deny access
    if (riskScore < this.trustThresholds.criticalRisk) {
      allowed = false;
    }
    // High risk - require MFA and add restrictions
    else if (riskScore < this.trustThresholds.highRisk) {
      requiresMfa = true;
      restrictions.push({
        type: 'time_limited',
        scope: 'session',
        duration: 60 * 60 // 1 hour
      });
      restrictions.push({
        type: 'read_only',
        scope: 'data_access'
      });
    }
    // Medium risk - require MFA
    else if (riskScore < this.trustThresholds.mediumRisk) {
      requiresMfa = true;
    }
    // Low risk - add monitoring
    else if (riskScore < this.trustThresholds.lowRisk) {
      restrictions.push({
        type: 'enhanced_monitoring',
        scope: 'session'
      });
    }

    const auditInfo: AuditInfo = {
      requestId: this.generateRequestId(),
      timestamp: new Date(),
      decision: allowed ? 'allow' : 'deny',
      reason: this.getDecisionReason(riskScore)
    };

    return {
      allowed,
      requiresMfa,
      restrictions,
      auditInfo
    };
  }

  private async getDeviceInfo(deviceId: string): Promise<{ isManaged: boolean }> {
    // Mock implementation - in production, integrate with device management system
    return { isManaged: Math.random() > 0.5 };
  }

  private isSecureUserAgent(userAgent: string): boolean {
    const securePatterns = [
      /Chrome\/\d+/,
      /Firefox\/\d+/,
      /Safari\/\d+/
    ];
    return securePatterns.some(pattern => pattern.test(userAgent));
  }

  private async getLocationInfo(ipAddress: string): Promise<{ country: string; isVpn: boolean }> {
    // Mock implementation - in production, use IP geolocation service
    return {
      country: 'US',
      isVpn: Math.random() > 0.8
    };
  }

  private async getTrustedNetworks(): Promise<string[]> {
    return [
      '10.0.0.0/8',
      '172.16.0.0/12',
      '192.168.0.0/16'
    ];
  }

  private isIpInNetwork(ip: string, network: string): boolean {
    // Simple CIDR check - in production, use proper IP utilities
    return network.includes(ip.split('.').slice(0, 2).join('.'));
  }

  private async getRequiredRolesForService(serviceAccount: string): Promise<string[]> {
    const serviceRoleMap: Record<string, string[]> = {
      'kairo-runner': [
        'roles/secretmanager.secretAccessor',
        'roles/storage.objectViewer',
        'roles/logging.logWriter'
      ],
      'kairo-processor': [
        'roles/bigquery.dataEditor',
        'roles/bigquery.jobUser',
        'roles/storage.objectAdmin'
      ]
    };
    
    return serviceRoleMap[serviceAccount] || [];
  }

  private async getServiceAccountRoles(serviceAccount: string): Promise<string[]> {
    // Mock implementation - in production, query IAM API
    return [
      'roles/secretmanager.secretAccessor',
      'roles/storage.objectViewer',
      'roles/logging.logWriter'
    ];
  }

  private async getAuthorizationMatrix(): Promise<Record<string, any>> {
    return {
      'assessment-service': {
        allowedResources: [
          '/api/v1/assessment/*',
          '/api/v1/assets/*'
        ],
        allowedResourcePatterns: [
          '^/api/v1/export/.*'
        ]
      }
    };
  }

  private generateRequestId(): string {
    return `req_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  private getDecisionReason(riskScore: number): string {
    if (riskScore < this.trustThresholds.criticalRisk) {
      return 'Critical risk level detected';
    } else if (riskScore < this.trustThresholds.highRisk) {
      return 'High risk level requires additional verification';
    } else if (riskScore < this.trustThresholds.mediumRisk) {
      return 'Medium risk level requires MFA';
    } else if (riskScore < this.trustThresholds.lowRisk) {
      return 'Low risk level requires enhanced monitoring';
    }
    return 'Normal risk level';
  }
}

interface TrustThresholds {
  lowRisk: number;
  mediumRisk: number;
  highRisk: number;
  criticalRisk: number;
}