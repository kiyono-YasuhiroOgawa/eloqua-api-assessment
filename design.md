# 設計書

## 概要

Eloqua APIアセスメントシステムは、KIYONOクライアントのEloqua環境から包括的なアセット棚卸しを実行するGCPベースのクラウドネイティブソリューションです。システムはマイクロサービスアーキテクチャを採用し、セキュリティファーストの設計原則に基づいて構築されます。

## アーキテクチャ

### システム全体アーキテクチャ

```mermaid
graph TB
    subgraph "External"
        E[Eloqua API]
        U[ユーザー]
    end
    
    subgraph "GCP Cloud Services"
        subgraph "Frontend Layer"
            WEB[Web UI<br/>Cloud Run]
        end
        
        subgraph "API Layer"
            AUTH[認証サービス<br/>Cloud Run]
            ASSESS[アセスメントAPI<br/>Cloud Run]
        end
        
        subgraph "Processing Layer"
            PROC[データ処理<br/>Cloud Functions]
            SCHED[スケジューラー<br/>Cloud Scheduler]
        end
        
        subgraph "Data Layer"
            BQ[BigQuery<br/>データウェアハウス]
            CS[Cloud Storage<br/>一時保存]
            SM[Secret Manager<br/>認証情報]
        end
        
        subgraph "Security Layer"
            DLP[Cloud DLP<br/>データ保護]
        end
    end
    
    U --> WEB
    WEB --> AUTH
    WEB --> ASSESS
    AUTH --> E
    ASSESS --> PROC
    PROC --> E
    PROC --> BQ
    PROC --> CS
    AUTH --> SM
    PROC --> SM
    DLP --> BQ
```

### セキュリティアーキテクチャ

```mermaid
graph TB
    subgraph "ゼロトラストセキュリティ境界"
        subgraph "アプリケーションセキュリティ"
            RATE[Application Rate Limiting]
            TLS[TLS 1.3 Termination]
            AUTH_LAYER[Authentication Layer]
        end
        
        subgraph "アイデンティティ・アクセス制御"
            ZT[Zero Trust Engine]
            IAM[IAM + RBAC]
            SA[Service Accounts]
            MFA[Multi-Factor Auth]
        end
        
        subgraph "シークレット管理"
            SM[Secret Manager]
            ROT[Auto Rotation Service]
            KMS[Cloud KMS + CMEK]
        end
        
        subgraph "データ保護・分類"
            DLP[Cloud DLP + Classification]
            CMEK[Customer Managed Keys]
            COL[Column-Level Security]
            MASK[Data Masking Engine]
        end
        
        subgraph "監視・インシデント対応"
            SIEM[Security Information Event Management]
            SOC[SOC Automation]
            AUDIT[Cloud Audit Logs]
            FORENSIC[Forensic Snapshot Service]
        end
    end
    
    AUTH_LAYER --> ZT
    ZT --> IAM
    IAM --> SA
    SA --> SM
    SM --> ROT
    ROT --> KMS
    KMS --> DLP
    DLP --> COL
    COL --> MASK
    MASK --> SIEM
    SIEM --> SOC
    SOC --> AUDIT
    AUDIT --> FORENSIC
```

## コンポーネントと インターフェース

### 1. 認証サービス (OAuth Service)

**責任範囲:**
- Eloqua OAuth 2.0フローの管理
- アクセストークンの取得・更新・保存
- 認証状態の管理

**主要インターフェース:**
```typescript
interface OAuthService {
  initiateAuth(): Promise<string>; // 認証URL生成
  handleCallback(code: string): Promise<TokenResponse>;
  refreshToken(refreshToken: string): Promise<TokenResponse>;
  validateToken(token: string): Promise<boolean>;
}

interface TokenResponse {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  tokenType: string;
}
```

### 2. アセスメントオーケストレーター (Assessment Orchestrator)

**責任範囲:**
- アセスメント処理の全体制御
- 進捗管理とステータス追跡
- エラーハンドリングと再試行制御

**主要インターフェース:**
```typescript
interface AssessmentOrchestrator {
  startAssessment(config: AssessmentConfig): Promise<string>; // Job ID返却
  getProgress(jobId: string): Promise<ProgressStatus>;
  pauseAssessment(jobId: string): Promise<void>;
  resumeAssessment(jobId: string): Promise<void>;
  cancelAssessment(jobId: string): Promise<void>;
}

interface AssessmentConfig {
  clientId: string;
  assetTypes: AssetType[];
  exportFormats: ExportFormat[];
  securityLevel: SecurityLevel;
}
```

### 3. Eloqua APIクライント (Eloqua API Client)

**責任範囲:**
- Eloqua REST APIとの通信
- レート制限の管理
- ページネーション処理

**主要インターフェース:**
```typescript
interface EloquaApiClient {
  getAssets(type: AssetType, options: QueryOptions): Promise<AssetCollection>;
  getFolders(type: AssetType): Promise<FolderStructure>;
  getDataStructure(type: DataType): Promise<SchemaDefinition>;
  getSystemInfo(): Promise<SystemInfo>;
}

interface QueryOptions {
  page?: number;
  count?: number;
  search?: string;
  orderBy?: string;
}
```

### 4. データ処理エンジン (Data Processing Engine)

**責任範囲:**
- 取得データの変換・正規化
- PII検出と匿名化
- データ品質チェック

**主要インターフェース:**
```typescript
interface DataProcessor {
  processAssets(assets: RawAsset[]): Promise<ProcessedAsset[]>;
  anonymizeData(data: any[], config: AnonymizationConfig): Promise<any[]>;
  validateDataQuality(data: any[]): Promise<QualityReport>;
  transformForExport(data: any[], format: ExportFormat): Promise<ExportData>;
}
```

### 5. エクスポートサービス (Export Service)

**責任範囲:**
- 複数形式でのデータエクスポート
- BigQueryへのデータロード
- ファイル生成とダウンロード提供

**主要インターフェース:**
```typescript
interface ExportService {
  exportToCsv(data: any[], schema: Schema): Promise<string>; // File URL
  exportToJson(data: any[]): Promise<string>; // File URL
  loadToBigQuery(data: any[], tableId: string): Promise<JobResult>;
  generateReport(jobId: string): Promise<AssessmentReport>;
}
```

### 6. ゼロトラストエンジン (Zero Trust Engine)

**責任範囲:**
- コンテキスト情報に基づくリスク評価
- 条件付きアクセス制御の実行
- 動的認証・認可の管理

**主要インターフェース:**
```typescript
interface ZeroTrustEngine {
  generateZeroTrustContext(request: AccessRequest): Promise<ZeroTrustContext>;
  enforceConditionalAccess(context: ZeroTrustContext): Promise<AccessDecision>;
  validateServiceIdentity(serviceAccount: string): Promise<boolean>;
  checkServiceAuthorization(service: string, resource: string): Promise<boolean>;
}

interface ZeroTrustContext {
  userIdentity: UserIdentity;
  deviceTrust: DeviceTrustLevel;
  networkLocation: NetworkLocation;
  riskScore: number;
  timestamp: Date;
}

interface AccessDecision {
  allowed: boolean;
  requiresMfa: boolean;
  restrictions: AccessRestriction[];
  auditInfo: AuditInfo;
}
```

### 7. シークレットローテーションサービス (Secret Rotation Service)

**責任範囲:**
- 認証情報の定期的な自動ローテーション
- ダウンタイムなしでの認証情報更新
- ローテーション履歴の管理

**主要インターフェース:**
```typescript
interface SecretRotationService {
  rotateApiKeys(keyType: KeyType): Promise<RotationResult>;
  rotateServiceAccountKeys(accountId: string): Promise<RotationResult>;
  updateEloquaCredentials(): Promise<RotationResult>;
  getRotationSchedule(): Promise<RotationSchedule>;
  validateRotationPolicy(policy: RotationPolicy): Promise<boolean>;
}

interface RotationResult {
  success: boolean;
  oldKeyId: string;
  newKeyId: string;
  rotatedAt: Date;
  nextRotation: Date;
}
```

### 8. データ分類・マスキングエンジン (Data Classification & Masking Engine)

**責任範囲:**
- データの自動分類とタグ付け
- プライバシーレベルに応じたマスキング
- 保持ポリシーの適用

**主要インターフェース:**
```typescript
interface DataClassificationEngine {
  classifyData(data: any[]): Promise<ClassifiedData[]>;
  applyPrivacyTags(data: any[]): Promise<TaggedData[]>;
  enforceRetentionPolicy(data: any[]): Promise<PolicyResult>;
  maskSensitiveFields(data: any[], level: MaskingLevel): Promise<any[]>;
}

interface ClassifiedData {
  originalData: any;
  classification: DataClassification;
  privacyTags: PrivacyTag[];
  retentionPolicy: RetentionPolicy;
}

enum DataClassification {
  PUBLIC = 'PUBLIC',
  INTERNAL = 'INTERNAL',
  CONFIDENTIAL = 'CONFIDENTIAL',
  RESTRICTED = 'RESTRICTED'
}
```

### 9. SOC自動化サービス (SOC Automation Service)

**責任範囲:**
- 異常検知とインシデント対応の自動化
- 被疑リソースの隔離
- フォレンジック証跡の保全

**主要インターフェース:**
```typescript
interface SocAutomationService {
  detectAnomaly(logs: SecurityLog[]): Promise<AnomalyDetection[]>;
  automateResponse(incident: SecurityIncident): Promise<ResponseAction[]>;
  isolateCompromisedResource(resourceId: string): Promise<IsolationResult>;
  generateForensicSnapshot(incidentId: string): Promise<ForensicSnapshot>;
  notifySocTeam(incident: SecurityIncident): Promise<NotificationResult>;
}

interface SecurityIncident {
  id: string;
  severity: IncidentSeverity;
  type: IncidentType;
  affectedResources: string[];
  detectedAt: Date;
  evidence: Evidence[];
}
```

### 10. アプリケーションレベルセキュリティ (Application Level Security)

**責任範囲:**
- アプリケーションレベルでのレート制限
- リクエスト検証と異常パターン検出
- APIバージョン管理

**主要インターフェース:**
```typescript
interface ApplicationSecurity {
  rateLimiting(request: ApiRequest): Promise<RateLimitResult>;
  validateRequest(request: ApiRequest): Promise<ValidationResult>;
  detectAnomalousPattern(requests: ApiRequest[]): Promise<AnomalyPattern[]>;
  enforceVersionPolicy(request: ApiRequest): Promise<VersionPolicyResult>;
}

interface ApiRequest {
  endpoint: string;
  method: string;
  headers: Record<string, string>;
  body: any;
  clientInfo: ClientInfo;
  timestamp: Date;
}

interface RateLimitResult {
  allowed: boolean;
  remainingRequests: number;
  resetTime: Date;
  limitType: LimitType;
}
```

## データモデル

### 1. アセットデータモデル

```typescript
interface Asset {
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
  dependencies: string[]; // 依存関係のあるアセットID
}

enum AssetType {
  EMAIL = 'email',
  LANDING_PAGE = 'landingPage',
  FORM = 'form',
  IMAGE = 'image',
  CAMPAIGN = 'campaign',
  PROGRAM = 'program',
  SEGMENT = 'segment',
  CONTACT_LIST = 'contactList'
}
```

### 2. データ構造モデル

```typescript
interface DataStructure {
  type: DataStructureType;
  fields: FieldDefinition[];
  relationships: Relationship[];
  customObjects: CustomObject[];
}

interface FieldDefinition {
  id: string;
  name: string;
  displayName: string;
  dataType: DataType;
  isRequired: boolean;
  isPii: boolean;
  validationRules: ValidationRule[];
  optionList?: OptionList;
}
```

### 3. BigQueryスキーマ

```sql
-- アセット情報テーブル
CREATE TABLE eloqua_assessment.assets (
  asset_id STRING NOT NULL,
  asset_name STRING,
  asset_type STRING,
  folder_path STRING,
  created_at TIMESTAMP,
  updated_at TIMESTAMP,
  created_by STRING,
  status STRING,
  metadata JSON,
  assessment_job_id STRING,
  extracted_at TIMESTAMP
) PARTITION BY DATE(extracted_at)
CLUSTER BY asset_type, folder_path;

-- データ構造テーブル
CREATE TABLE eloqua_assessment.data_structures (
  structure_id STRING NOT NULL,
  structure_type STRING,
  field_definitions JSON,
  relationships JSON,
  assessment_job_id STRING,
  extracted_at TIMESTAMP
) PARTITION BY DATE(extracted_at);
```

## エラーハンドリング

### エラー分類と対応戦略

1. **API関連エラー**
   - レート制限: 指数バックオフで再試行
   - 認証エラー: トークン更新後再試行
   - ネットワークエラー: 最大3回再試行

2. **データ処理エラー**
   - 形式エラー: ログ記録後スキップ
   - 容量制限: バッチサイズ調整
   - 変換エラー: デフォルト値設定

3. **システムエラー**
   - リソース不足: 自動スケーリング
   - 権限エラー: 管理者通知
   - 設定エラー: 処理停止

### エラー監視とアラート

```typescript
interface ErrorHandler {
  handleApiError(error: ApiError): Promise<RetryDecision>;
  handleProcessingError(error: ProcessingError): Promise<void>;
  handleSystemError(error: SystemError): Promise<void>;
  sendAlert(severity: AlertSeverity, message: string): Promise<void>;
}

enum RetryDecision {
  RETRY_IMMEDIATELY,
  RETRY_WITH_BACKOFF,
  SKIP_AND_CONTINUE,
  ABORT_JOB
}
```

## テスト戦略

### 1. 単体テスト
- 各サービスクラスの個別機能テスト
- モックを使用したAPI通信テスト
- データ変換ロジックのテスト

### 2. 統合テスト
- Eloqua API連携テスト
- GCPサービス間連携テスト
- エンドツーエンドワークフローテスト

### 3. セキュリティテスト
- 認証・認可機能のテスト
- データ暗号化の検証
- PII検出・匿名化機能のテスト

### 4. パフォーマンステスト
- 大量データ処理の負荷テスト
- API レート制限下での動作テスト
- 同時実行処理のテスト



## セキュリティ実装詳細

### 1. データ暗号化
- **保存時**: BigQuery自動暗号化 + CMEK
- **転送時**: TLS 1.3強制
- **アプリケーションレベル**: 機密フィールドの追加暗号化

### 2. アクセス制御
- **IAM**: 最小権限の原則
- **Service Account**: 機能別の専用アカウント
- **VPC**: プライベートネットワーク内での通信

### 3. 監査とコンプライアンス
- **Cloud Audit Logs**: 全操作の記録
- **Data Loss Prevention**: PII自動検出
- **Access Transparency**: Google管理者アクセスの可視化

## 運用・監視

### 監視メトリクス
- API呼び出し成功率・レスポンス時間
- データ処理スループット
- エラー発生率・種別
- リソース使用率（CPU、メモリ、ストレージ）

### アラート設定
- API エラー率 > 5%
- 処理時間 > 予想時間の150%
- データ品質スコア < 95%
- セキュリティインシデント検出

### ログ管理
- 構造化ログ（JSON形式）
- ログレベル: ERROR, WARN, INFO, DEBUG
- 保持期間: 90日（セキュリティ要件）
- 検索・分析: Cloud Logging + BigQuery