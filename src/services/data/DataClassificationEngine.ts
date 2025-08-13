import { DLP } from '@google-cloud/dlp';
import { 
  ClassifiedData, 
  DataClassification, 
  PrivacyTag, 
  PrivacyType, 
  RetentionPolicy 
} from '../../types';
import { Logger } from '../../utils/Logger';

interface ClassificationRule {
  pattern: RegExp;
  classification: DataClassification;
  privacyType?: PrivacyType;
  confidence: number;
}

interface MaskingRule {
  type: PrivacyType;
  strategy: MaskingStrategy;
  preserveLength?: boolean;
  preserveFormat?: boolean;
}

enum MaskingStrategy {
  REDACT = 'redact',
  HASH = 'hash',
  TOKENIZE = 'tokenize',
  PARTIAL_MASK = 'partial_mask',
  ANONYMIZE = 'anonymize'
}

export class DataClassificationEngine {
  private dlpClient: DLP;
  private logger: Logger;
  private classificationRules: ClassificationRule[];
  private maskingRules: Map<PrivacyType, MaskingRule>;
  private projectId: string;

  constructor() {
    this.dlpClient = new DLP();
    this.logger = new Logger('DataClassificationEngine');
    this.projectId = process.env.GOOGLE_CLOUD_PROJECT || '';
    this.initializeRules();
  }

  async classifyData(data: any[]): Promise<ClassifiedData[]> {
    try {
      const classifiedData: ClassifiedData[] = [];

      for (const item of data) {
        const classification = await this.classifyItem(item);
        classifiedData.push(classification);
      }

      this.logger.info('Data classification completed', {
        totalItems: data.length,
        classifiedItems: classifiedData.length
      });

      return classifiedData;
    } catch (error) {
      this.logger.error('Data classification failed', error);
      throw error;
    }
  }

  async applyPrivacyTags(data: any[]): Promise<ClassifiedData[]> {
    try {
      const taggedData: ClassifiedData[] = [];

      for (const item of data) {
        const privacyTags = await this.detectPrivacyTags(item);
        const classification = this.determineClassificationFromTags(privacyTags);
        
        taggedData.push({
          originalData: item,
          classification,
          privacyTags,
          retentionPolicy: this.getRetentionPolicy(classification, privacyTags)
        });
      }

      this.logger.info('Privacy tagging completed', {
        totalItems: data.length,
        taggedItems: taggedData.length
      });

      return taggedData;
    } catch (error) {
      this.logger.error('Privacy tagging failed', error);
      throw error;
    }
  }

  async enforceRetentionPolicy(data: ClassifiedData[]): Promise<ClassifiedData[]> {
    try {
      const processedData: ClassifiedData[] = [];

      for (const item of data) {
        const now = new Date();
        const policy = item.retentionPolicy;
        
        // Check if data should be deleted
        if (this.shouldDeleteData(item, now)) {
          this.logger.audit('Data deleted due to retention policy', 'system', 'retention_policy', {
            dataId: this.generateDataId(item.originalData),
            classification: item.classification,
            retentionDays: policy.retentionDays
          });
          continue; // Skip deleted data
        }

        // Check if data should be archived
        if (this.shouldArchiveData(item, now)) {
          const archivedData = await this.archiveData(item);
          processedData.push(archivedData);
        } else {
          processedData.push(item);
        }
      }

      this.logger.info('Retention policy enforcement completed', {
        originalCount: data.length,
        retainedCount: processedData.length,
        deletedCount: data.length - processedData.length
      });

      return processedData;
    } catch (error) {
      this.logger.error('Retention policy enforcement failed', error);
      throw error;
    }
  }

  async maskSensitiveFields(data: any[], level: DataClassification): Promise<any[]> {
    try {
      const maskedData: any[] = [];

      for (const item of data) {
        const maskedItem = await this.maskItem(item, level);
        maskedData.push(maskedItem);
      }

      this.logger.info('Data masking completed', {
        totalItems: data.length,
        maskingLevel: level
      });

      return maskedData;
    } catch (error) {
      this.logger.error('Data masking failed', error);
      throw error;
    }
  }

  private async classifyItem(item: any): Promise<ClassifiedData> {
    // Use Google Cloud DLP for automated classification
    const dlpClassification = await this.classifyWithDLP(item);
    
    // Apply rule-based classification
    const ruleBasedClassification = this.classifyWithRules(item);
    
    // Combine results and determine final classification
    const finalClassification = this.combineClassifications(dlpClassification, ruleBasedClassification);
    
    const privacyTags = await this.detectPrivacyTags(item);
    
    return {
      originalData: item,
      classification: finalClassification,
      privacyTags,
      retentionPolicy: this.getRetentionPolicy(finalClassification, privacyTags)
    };
  }

  private async classifyWithDLP(item: any): Promise<DataClassification> {
    try {
      const request = {
        parent: `projects/${this.projectId}/locations/global`,
        inspectConfig: {
          infoTypes: [
            { name: 'EMAIL_ADDRESS' },
            { name: 'PHONE_NUMBER' },
            { name: 'CREDIT_CARD_NUMBER' },
            { name: 'US_SOCIAL_SECURITY_NUMBER' },
            { name: 'PERSON_NAME' },
            { name: 'MEDICAL_RECORD_NUMBER' }
          ],
          minLikelihood: 'LIKELY',
          includeQuote: false
        },
        item: {
          value: JSON.stringify(item)
        }
      };

      const [response] = await this.dlpClient.inspectContent(request);
      const findings = response.result?.findings || [];

      if (findings.length === 0) {
        return DataClassification.PUBLIC;
      }

      // Determine classification based on findings
      const hasHighSensitiveData = findings.some(finding => 
        ['CREDIT_CARD_NUMBER', 'US_SOCIAL_SECURITY_NUMBER', 'MEDICAL_RECORD_NUMBER'].includes(finding.infoType?.name || '')
      );

      const hasModerateSensitiveData = findings.some(finding =>
        ['EMAIL_ADDRESS', 'PHONE_NUMBER', 'PERSON_NAME'].includes(finding.infoType?.name || '')
      );

      if (hasHighSensitiveData) {
        return DataClassification.RESTRICTED;
      } else if (hasModerateSensitiveData) {
        return DataClassification.CONFIDENTIAL;
      } else {
        return DataClassification.INTERNAL;
      }
    } catch (error) {
      this.logger.warn('DLP classification failed, using rule-based fallback', error);
      return DataClassification.INTERNAL;
    }
  }

  private classifyWithRules(item: any): DataClassification {
    const content = JSON.stringify(item).toLowerCase();

    for (const rule of this.classificationRules) {
      if (rule.pattern.test(content)) {
        return rule.classification;
      }
    }

    return DataClassification.PUBLIC;
  }

  private combineClassifications(dlpResult: DataClassification, ruleResult: DataClassification): DataClassification {
    const classificationLevels = {
      [DataClassification.PUBLIC]: 0,
      [DataClassification.INTERNAL]: 1,
      [DataClassification.CONFIDENTIAL]: 2,
      [DataClassification.RESTRICTED]: 3
    };

    // Use the highest (most restrictive) classification
    return classificationLevels[dlpResult] > classificationLevels[ruleResult] ? dlpResult : ruleResult;
  }

  private async detectPrivacyTags(item: any): Promise<PrivacyTag[]> {
    const tags: PrivacyTag[] = [];
    const content = JSON.stringify(item);

    // Email detection
    const emailRegex = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g;
    if (emailRegex.test(content)) {
      tags.push({
        type: PrivacyType.PII,
        confidence: 0.9,
        field: 'email'
      });
    }

    // Phone number detection
    const phoneRegex = /(\+?1[-.\s]?)?\(?([0-9]{3})\)?[-.\s]?([0-9]{3})[-.\s]?([0-9]{4})/g;
    if (phoneRegex.test(content)) {
      tags.push({
        type: PrivacyType.PII,
        confidence: 0.8,
        field: 'phone'
      });
    }

    // Financial data detection
    const creditCardRegex = /\b(?:4[0-9]{12}(?:[0-9]{3})?|5[1-5][0-9]{14}|3[47][0-9]{13}|3[0-9]{13}|6(?:011|5[0-9]{2})[0-9]{12})\b/g;
    if (creditCardRegex.test(content)) {
      tags.push({
        type: PrivacyType.FINANCIAL,
        confidence: 0.95,
        field: 'credit_card'
      });
    }

    // Health data detection
    const healthKeywords = ['medical', 'health', 'diagnosis', 'prescription', 'patient'];
    const hasHealthData = healthKeywords.some(keyword => content.toLowerCase().includes(keyword));
    if (hasHealthData) {
      tags.push({
        type: PrivacyType.HEALTH,
        confidence: 0.7,
        field: 'health_data'
      });
    }

    return tags;
  }

  private determineClassificationFromTags(tags: PrivacyTag[]): DataClassification {
    if (tags.length === 0) {
      return DataClassification.PUBLIC;
    }

    const hasHighSensitive = tags.some(tag => 
      tag.type === PrivacyType.FINANCIAL || tag.type === PrivacyType.HEALTH
    );

    if (hasHighSensitive) {
      return DataClassification.RESTRICTED;
    }

    const hasPII = tags.some(tag => tag.type === PrivacyType.PII);
    if (hasPII) {
      return DataClassification.CONFIDENTIAL;
    }

    return DataClassification.INTERNAL;
  }

  private getRetentionPolicy(classification: DataClassification, tags: PrivacyTag[]): RetentionPolicy {
    const basePolicies: Record<DataClassification, RetentionPolicy> = {
      [DataClassification.PUBLIC]: {
        retentionDays: 365 * 7, // 7 years
        autoDelete: false
      },
      [DataClassification.INTERNAL]: {
        retentionDays: 365 * 5, // 5 years
        autoDelete: true,
        archiveAfterDays: 365 * 2
      },
      [DataClassification.CONFIDENTIAL]: {
        retentionDays: 365 * 3, // 3 years
        autoDelete: true,
        archiveAfterDays: 365
      },
      [DataClassification.RESTRICTED]: {
        retentionDays: 365 * 2, // 2 years
        autoDelete: true,
        archiveAfterDays: 180
      }
    };

    let policy = basePolicies[classification];

    // Adjust based on privacy tags
    const hasFinancialData = tags.some(tag => tag.type === PrivacyType.FINANCIAL);
    if (hasFinancialData) {
      policy = {
        ...policy,
        retentionDays: Math.min(policy.retentionDays, 365 * 7) // Financial data: 7 years max
      };
    }

    const hasHealthData = tags.some(tag => tag.type === PrivacyType.HEALTH);
    if (hasHealthData) {
      policy = {
        ...policy,
        retentionDays: Math.min(policy.retentionDays, 365 * 6) // Health data: 6 years max
      };
    }

    return policy;
  }

  private shouldDeleteData(item: ClassifiedData, now: Date): boolean {
    if (!item.retentionPolicy.autoDelete) {
      return false;
    }

    // For demo purposes, we'll use a mock creation date
    // In production, this would come from the actual data timestamp
    const creationDate = new Date(now.getTime() - (Math.random() * 365 * 24 * 60 * 60 * 1000));
    const ageInDays = (now.getTime() - creationDate.getTime()) / (24 * 60 * 60 * 1000);

    return ageInDays > item.retentionPolicy.retentionDays;
  }

  private shouldArchiveData(item: ClassifiedData, now: Date): boolean {
    if (!item.retentionPolicy.archiveAfterDays) {
      return false;
    }

    const creationDate = new Date(now.getTime() - (Math.random() * 365 * 24 * 60 * 60 * 1000));
    const ageInDays = (now.getTime() - creationDate.getTime()) / (24 * 60 * 60 * 1000);

    return ageInDays > item.retentionPolicy.archiveAfterDays;
  }

  private async archiveData(item: ClassifiedData): Promise<ClassifiedData> {
    // In production, this would move data to cold storage
    this.logger.info('Data archived', {
      dataId: this.generateDataId(item.originalData),
      classification: item.classification
    });

    return {
      ...item,
      originalData: { ...item.originalData, archived: true }
    };
  }

  private async maskItem(item: any, level: DataClassification): Promise<any> {
    const maskedItem = { ...item };

    // Don't mask public data
    if (level === DataClassification.PUBLIC) {
      return maskedItem;
    }

    for (const [key, value] of Object.entries(maskedItem)) {
      if (typeof value === 'string') {
        maskedItem[key] = this.maskValue(value, key, level);
      } else if (typeof value === 'object' && value !== null) {
        maskedItem[key] = await this.maskItem(value, level);
      }
    }

    return maskedItem;
  }

  private maskValue(value: string, fieldName: string, level: DataClassification): string {
    const lowerFieldName = fieldName.toLowerCase();
    const lowerValue = value.toLowerCase();

    // Email masking
    if (lowerFieldName.includes('email') || /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/.test(value)) {
      return this.maskEmail(value, level);
    }

    // Phone masking
    if (lowerFieldName.includes('phone') || /(\+?1[-.\s]?)?\(?([0-9]{3})\)?[-.\s]?([0-9]{3})[-.\s]?([0-9]{4})/.test(value)) {
      return this.maskPhone(value, level);
    }

    // Name masking
    if (lowerFieldName.includes('name') || lowerFieldName.includes('first') || lowerFieldName.includes('last')) {
      return this.maskName(value, level);
    }

    // Address masking
    if (lowerFieldName.includes('address') || lowerFieldName.includes('street')) {
      return this.maskAddress(value, level);
    }

    return value;
  }

  private maskEmail(email: string, level: DataClassification): string {
    if (level === DataClassification.INTERNAL) {
      return email; // Don't mask for internal data
    }

    const parts = email.split('@');
    if (parts.length !== 2) return email;

    const localPart = parts[0];
    const domain = parts[1];

    if (level === DataClassification.CONFIDENTIAL) {
      return `${localPart.substring(0, 2)}***@${domain}`;
    } else {
      return `***@${domain}`;
    }
  }

  private maskPhone(phone: string, level: DataClassification): string {
    if (level === DataClassification.INTERNAL) {
      return phone;
    }

    const digits = phone.replace(/\D/g, '');
    if (digits.length < 4) return phone;

    if (level === DataClassification.CONFIDENTIAL) {
      return `***-***-${digits.slice(-4)}`;
    } else {
      return '***-***-****';
    }
  }

  private maskName(name: string, level: DataClassification): string {
    if (level === DataClassification.INTERNAL) {
      return name;
    }

    if (level === DataClassification.CONFIDENTIAL) {
      return name.substring(0, 1) + '*'.repeat(name.length - 1);
    } else {
      return '*'.repeat(name.length);
    }
  }

  private maskAddress(address: string, level: DataClassification): string {
    if (level === DataClassification.INTERNAL) {
      return address;
    }

    return '*** [REDACTED ADDRESS] ***';
  }

  private generateDataId(data: any): string {
    return `data_${JSON.stringify(data).substring(0, 20).replace(/[^a-zA-Z0-9]/g, '')}_${Date.now()}`;
  }

  private initializeRules(): void {
    this.classificationRules = [
      {
        pattern: /credit[\s_-]?card|visa|mastercard|amex/i,
        classification: DataClassification.RESTRICTED,
        privacyType: PrivacyType.FINANCIAL,
        confidence: 0.9
      },
      {
        pattern: /social[\s_-]?security|ssn|sin/i,
        classification: DataClassification.RESTRICTED,
        privacyType: PrivacyType.PII,
        confidence: 0.95
      },
      {
        pattern: /password|secret|private[\s_-]?key|api[\s_-]?key/i,
        classification: DataClassification.RESTRICTED,
        confidence: 1.0
      },
      {
        pattern: /email|phone|address|name/i,
        classification: DataClassification.CONFIDENTIAL,
        privacyType: PrivacyType.PII,
        confidence: 0.8
      },
      {
        pattern: /internal|confidential|restricted/i,
        classification: DataClassification.CONFIDENTIAL,
        confidence: 0.7
      }
    ];

    this.maskingRules = new Map([
      [PrivacyType.PII, {
        type: PrivacyType.PII,
        strategy: MaskingStrategy.PARTIAL_MASK,
        preserveFormat: true
      }],
      [PrivacyType.FINANCIAL, {
        type: PrivacyType.FINANCIAL,
        strategy: MaskingStrategy.TOKENIZE,
        preserveFormat: false
      }],
      [PrivacyType.HEALTH, {
        type: PrivacyType.HEALTH,
        strategy: MaskingStrategy.HASH,
        preserveFormat: false
      }],
      [PrivacyType.SENSITIVE, {
        type: PrivacyType.SENSITIVE,
        strategy: MaskingStrategy.REDACT,
        preserveFormat: false
      }]
    ]);
  }
}