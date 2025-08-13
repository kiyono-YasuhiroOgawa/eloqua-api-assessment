// Core types for Kairo Eloqua Assessment System

export enum AssetType {
  EMAIL = 'email',
  LANDING_PAGE = 'landingPage',
  FORM = 'form',
  IMAGE = 'image',
  CAMPAIGN = 'campaign',
  PROGRAM = 'program',
  SEGMENT = 'segment',
  CONTACT_LIST = 'contactList'
}

export enum DataClassification {
  PUBLIC = 'PUBLIC',
  INTERNAL = 'INTERNAL', 
  CONFIDENTIAL = 'CONFIDENTIAL',
  RESTRICTED = 'RESTRICTED'
}

export enum IncidentSeverity {
  LOW = 'LOW',
  MEDIUM = 'MEDIUM',
  HIGH = 'HIGH',
  CRITICAL = 'CRITICAL'
}

// OAuth and Authentication
export interface TokenResponse {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  tokenType: string;
}

export interface OAuthService {
  initiateAuth(): Promise<string>;
  handleCallback(code: string): Promise<TokenResponse>;
  refreshToken(refreshToken: string): Promise<TokenResponse>;
  validateToken(token: string): Promise<boolean>;
}

// Zero Trust and Security
export interface ZeroTrustContext {
  userIdentity: UserIdentity;
  deviceTrust: DeviceTrustLevel;
  networkLocation: NetworkLocation;
  riskScore: number;
  timestamp: Date;
}

export interface UserIdentity {
  userId: string;
  email: string;
  roles: string[];
  lastLoginAt: Date;
}

export interface DeviceTrustLevel {
  deviceId: string;
  isManaged: boolean;
  complianceScore: number;
  lastVerifiedAt: Date;
}

export interface NetworkLocation {
  ipAddress: string;
  country: string;
  isVpn: boolean;
  isTrustedNetwork: boolean;
}

export interface AccessDecision {
  allowed: boolean;
  requiresMfa: boolean;
  restrictions: AccessRestriction[];
  auditInfo: AuditInfo;
}

export interface AccessRestriction {
  type: string;
  scope: string;
  duration?: number;
}

export interface AuditInfo {
  requestId: string;
  timestamp: Date;
  decision: string;
  reason: string;
}

// Asset and Data Models
export interface Asset {
  id: string;
  name: string;
  type: AssetType;
  folderId?: string;
  folderPath: string;
  createdAt: Date;
  updatedAt: Date;
  createdBy: string;
  status: AssetStatus;
  metadata: Record<string, any>;
  dependencies: string[];
}

export enum AssetStatus {
  ACTIVE = 'active',
  DRAFT = 'draft',
  ARCHIVED = 'archived'
}

export interface DataStructure {
  type: DataStructureType;
  fields: FieldDefinition[];
  relationships: Relationship[];
  customObjects: CustomObject[];
}

export enum DataStructureType {
  CONTACT = 'contact',
  ACCOUNT = 'account',
  CUSTOM_OBJECT = 'customObject'
}

export interface FieldDefinition {
  id: string;
  name: string;
  displayName: string;
  dataType: DataType;
  isRequired: boolean;
  isPii: boolean;
  validationRules: ValidationRule[];
  optionList?: OptionList;
}

export enum DataType {
  STRING = 'string',
  NUMBER = 'number',
  DATE = 'date',
  BOOLEAN = 'boolean',
  EMAIL = 'email',
  PHONE = 'phone'
}

export interface ValidationRule {
  type: string;
  value: any;
  message: string;
}

export interface OptionList {
  id: string;
  name: string;
  options: OptionValue[];
}

export interface OptionValue {
  value: string;
  displayName: string;
}

export interface Relationship {
  from: string;
  to: string;
  type: RelationshipType;
}

export enum RelationshipType {
  ONE_TO_ONE = 'oneToOne',
  ONE_TO_MANY = 'oneToMany',
  MANY_TO_MANY = 'manyToMany'
}

export interface CustomObject {
  id: string;
  name: string;
  fields: FieldDefinition[];
}

// Assessment and Processing
export interface AssessmentConfig {
  clientId: string;
  assetTypes: AssetType[];
  exportFormats: ExportFormat[];
  securityLevel: SecurityLevel;
}

export enum ExportFormat {
  CSV = 'csv',
  JSON = 'json',
  BIGQUERY = 'bigquery'
}

export enum SecurityLevel {
  BASIC = 'basic',
  ENHANCED = 'enhanced',
  MAXIMUM = 'maximum'
}

export interface ProgressStatus {
  jobId: string;
  status: JobStatus;
  progress: number;
  startedAt: Date;
  estimatedCompletion?: Date;
  assetsProcessed: number;
  totalAssets: number;
  errors: ErrorSummary[];
}

export enum JobStatus {
  PENDING = 'pending',
  RUNNING = 'running',
  PAUSED = 'paused',
  COMPLETED = 'completed',
  FAILED = 'failed',
  CANCELLED = 'cancelled'
}

export interface ErrorSummary {
  type: string;
  count: number;
  lastOccurrence: Date;
}

// Data Classification and Privacy
export interface ClassifiedData {
  originalData: any;
  classification: DataClassification;
  privacyTags: PrivacyTag[];
  retentionPolicy: RetentionPolicy;
}

export interface PrivacyTag {
  type: PrivacyType;
  confidence: number;
  field: string;
}

export enum PrivacyType {
  PII = 'PII',
  FINANCIAL = 'FINANCIAL',
  HEALTH = 'HEALTH',
  SENSITIVE = 'SENSITIVE'
}

export interface RetentionPolicy {
  retentionDays: number;
  autoDelete: boolean;
  archiveAfterDays?: number;
}

// Security Incidents and SOC
export interface SecurityIncident {
  id: string;
  severity: IncidentSeverity;
  type: IncidentType;
  affectedResources: string[];
  detectedAt: Date;
  evidence: Evidence[];
}

export enum IncidentType {
  UNAUTHORIZED_ACCESS = 'unauthorized_access',
  DATA_BREACH = 'data_breach',
  SUSPICIOUS_ACTIVITY = 'suspicious_activity',
  POLICY_VIOLATION = 'policy_violation'
}

export interface Evidence {
  type: string;
  data: any;
  timestamp: Date;
}

// API Rate Limiting
export interface RateLimitResult {
  allowed: boolean;
  remainingRequests: number;
  resetTime: Date;
  limitType: LimitType;
}

export enum LimitType {
  USER = 'user',
  IP = 'ip',
  GLOBAL = 'global'
}

// Secret Rotation
export interface RotationResult {
  success: boolean;
  oldKeyId: string;
  newKeyId: string;
  rotatedAt: Date;
  nextRotation: Date;
}