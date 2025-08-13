# GCP Native Architecture Design

## 概要

Eloqua APIアセスメントシステムを完全にGCPネイティブなサーバーレスアーキテクチャで構築し、ローカル環境への依存を完全に排除します。すべての操作はGCPコンソール、Cloud Shell、またはWebブラウザから実行可能です。

## アーキテクチャ原則

1. **Zero Local Dependency**: ローカル環境でのツール・SDK不要
2. **Serverless First**: すべてのコンピュートはサーバーレス
3. **Cloud Native Security**: シークレットはGCP内で完結
4. **Browser-Based Operations**: WebUIですべての操作が可能
5. **Infrastructure as Code**: Terraform による完全自動化

## システムアーキテクチャ

### 全体構成図

```mermaid
graph TB
    subgraph "User Access Layer"
        Browser[Web Browser]
        CloudShell[Cloud Shell]
        Console[GCP Console]
    end
    
    subgraph "Security Layer"
        IAP[Identity-Aware Proxy]
        SecretMgr[Secret Manager]
        KMS[Cloud KMS]
    end
    
    subgraph "Application Layer"
        WebUI[Web UI<br/>Cloud Run]
        API[API Service<br/>Cloud Run]
        Functions[Event Handlers<br/>Cloud Functions]
        Workflows[Orchestration<br/>Cloud Workflows]
    end
    
    subgraph "Integration Layer"
        PubSub[Cloud Pub/Sub]
        Scheduler[Cloud Scheduler]
        Tasks[Cloud Tasks]
        Eventarc[Eventarc]
    end
    
    subgraph "Data Layer"
        BigQuery[BigQuery<br/>Data Warehouse]
        Storage[Cloud Storage<br/>Object Store]
        Firestore[Firestore<br/>NoSQL DB]
    end
    
    subgraph "External"
        Eloqua[Eloqua API]
    end
    
    Browser --> IAP
    CloudShell --> Console
    IAP --> WebUI
    WebUI --> API
    API --> SecretMgr
    API --> Eloqua
    Scheduler --> PubSub
    PubSub --> Functions
    Functions --> Workflows
    Workflows --> BigQuery
    Functions --> Storage
    API --> Firestore
    Eventarc --> Functions
```

### データフロー

```mermaid
sequenceDiagram
    participant User
    participant IAP
    participant WebUI
    participant API
    participant SecretManager
    participant Workflows
    participant Eloqua
    participant BigQuery
    
    User->>IAP: Access Web UI
    IAP->>IAP: Authenticate with Google
    IAP->>WebUI: Authorized Access
    User->>WebUI: Start Assessment
    WebUI->>API: Trigger Assessment
    API->>SecretManager: Get Eloqua Credentials
    SecretManager-->>API: Encrypted Credentials
    API->>Workflows: Start Workflow
    Workflows->>Eloqua: Fetch Assets
    Eloqua-->>Workflows: Asset Data
    Workflows->>BigQuery: Store Results
    BigQuery-->>WebUI: Display Results
```

## コンポーネント設計

### 1. Web UI (Cloud Run)

**責任:**
- ユーザーインターフェースの提供
- Eloqua OAuth認証フローの管理
- アセスメント実行と監視
- 結果の表示とダウンロード

**技術スタック:**
- Next.js / React
- Material-UI
- TypeScript
- Server-Side Rendering

**Terraform定義:**
```hcl
resource "google_cloud_run_service" "web_ui" {
  name     = "kairo-web-ui"
  location = var.region
  
  template {
    metadata {
      annotations = {
        "autoscaling.knative.dev/minScale" = "0"
        "autoscaling.knative.dev/maxScale" = "100"
      }
    }
    
    spec {
      service_account_name = google_service_account.web_ui.email
      
      containers {
        image = "gcr.io/${var.project_id}/kairo-web-ui:latest"
        
        env {
          name = "NEXT_PUBLIC_API_URL"
          value = google_cloud_run_service.api.status[0].url
        }
        
        env {
          name = "OAUTH_REDIRECT_URI"
          value = "https://${google_cloud_run_service.web_ui.status[0].url}/auth/callback"
        }
      }
    }
  }
}

# IAP設定
resource "google_iap_web_backend_service_iam_binding" "web_ui" {
  web_backend_service = google_compute_backend_service.web_ui.name
  role                = "roles/iap.httpsResourceAccessor"
  members = [
    "domain:${var.allowed_domain}",
  ]
}
```

### 2. API Service (Cloud Run)

**責任:**
- Eloqua API との通信
- データ処理とバリデーション
- ワークフロー管理
- セキュリティ制御

**エンドポイント:**
```typescript
// API Routes
POST   /api/auth/initiate        // OAuth認証開始
GET    /api/auth/callback        // OAuth コールバック
POST   /api/assessment/start     // アセスメント開始
GET    /api/assessment/{id}      // ステータス取得
GET    /api/assessment/{id}/results  // 結果取得
POST   /api/export/{format}      // データエクスポート
```

### 3. Cloud Functions (Event Handlers)

**関数一覧:**

```typescript
// handleEloquaFetch - Eloquaデータ取得
export const handleEloquaFetch = async (
  message: PubsubMessage,
  context: EventContext
) => {
  const { assetType, pageSize, offset } = message.json;
  
  // Secret Managerから認証情報取得
  const token = await secretManager.getLatestVersion('eloqua-token');
  
  // Eloqua APIコール
  const assets = await eloquaClient.getAssets(assetType, {
    token,
    pageSize,
    offset
  });
  
  // BigQueryへストリーミング挿入
  await bigquery
    .dataset('eloqua_assessment')
    .table('assets')
    .insert(assets);
};

// processDataClassification - データ分類
export const processDataClassification = async (
  event: StorageEvent,
  context: EventContext
) => {
  const file = storage.bucket(event.bucket).file(event.name);
  
  // Cloud DLP でスキャン
  const [dlpResult] = await dlp.inspectContent({
    item: { value: await file.download() },
    inspectConfig: DLP_CONFIG
  });
  
  // 分類結果をFirestoreに保存
  await firestore.collection('classifications').add({
    fileId: event.name,
    findings: dlpResult.findings,
    timestamp: new Date()
  });
};
```

### 4. Cloud Workflows

**ワークフロー定義:**

```yaml
# assessment-workflow.yaml
main:
  params: [input]
  steps:
    - init:
        assign:
          - project_id: ${sys.get_env("GOOGLE_CLOUD_PROJECT_ID")}
          - assessment_id: ${input.assessment_id}
          - asset_types: ${input.asset_types}
    
    - authenticate:
        try:
          call: http.post
          args:
            url: https://secretmanager.googleapis.com/v1/projects/${project_id}/secrets/eloqua-token/versions/latest:access
            auth:
              type: OAuth2
          result: token_response
        except:
          as: e
          steps:
            - log_error:
                call: sys.log
                args:
                  text: ${"Authentication failed: " + str(e)}
            - fail:
                raise: ${e}
    
    - parallel_fetch:
        parallel:
          for:
            value: asset_type
            in: ${asset_types}
            steps:
              - publish_fetch_task:
                  call: googleapis.pubsub.v1.projects.topics.publish
                  args:
                    topic: projects/${project_id}/topics/eloqua-fetch
                    body:
                      messages:
                        - data: ${base64.encode(json.encode({"asset_type": asset_type, "assessment_id": assessment_id}))}
    
    - wait_for_completion:
        call: sys.sleep
        args:
          seconds: 60
    
    - generate_report:
        call: googleapis.cloudfunctions.v2.projects.locations.functions.call
        args:
          name: projects/${project_id}/locations/us-central1/functions/generate-report
          body:
            assessment_id: ${assessment_id}
        result: report_url
    
    - return_result:
        return:
          assessment_id: ${assessment_id}
          status: "completed"
          report_url: ${report_url}
```

### 5. Cloud Scheduler Jobs

```hcl
# 定期アセスメント実行
resource "google_cloud_scheduler_job" "daily_assessment" {
  name        = "daily-eloqua-assessment"
  description = "Daily Eloqua assessment job"
  schedule    = "0 2 * * *"
  time_zone   = "Asia/Tokyo"
  
  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_service.api.status[0].url}/api/assessment/start"
    
    body = base64encode(jsonencode({
      auto_run = true
      asset_types = ["emails", "forms", "landingPages"]
    }))
    
    oidc_token {
      service_account_email = google_service_account.scheduler.email
    }
  }
}

# シークレットローテーション
resource "google_cloud_scheduler_job" "rotate_secrets" {
  name        = "rotate-eloqua-secrets"
  schedule    = "0 0 * * 0"  # 毎週日曜日
  
  pubsub_target {
    topic_name = google_pubsub_topic.secret_rotation.id
    data = base64encode(jsonencode({
      action = "rotate_all"
    }))
  }
}
```

### 6. BigQuery Schema

```sql
-- アセスメント結果テーブル
CREATE TABLE IF NOT EXISTS `eloqua_assessment.assets` (
  assessment_id STRING NOT NULL,
  asset_id STRING NOT NULL,
  asset_type STRING NOT NULL,
  asset_name STRING,
  folder_path STRING,
  created_at TIMESTAMP,
  updated_at TIMESTAMP,
  created_by STRING OPTIONS(description="PII", policy_tags=["projects/${project_id}/locations/us/taxonomies/${taxonomy_id}/policyTags/${pii_tag_id}"]),
  metadata JSON,
  data_classification STRING,
  extracted_at TIMESTAMP NOT NULL,
  _ingestion_time TIMESTAMP OPTIONS(description="Auto-populated by BigQuery")
)
PARTITION BY DATE(extracted_at)
CLUSTER BY asset_type, folder_path
OPTIONS(
  encryption_configuration = {
    kms_key_name = "projects/${project_id}/locations/us/keyRings/eloqua-kr/cryptoKeys/eloqua-key"
  }
);

-- ビュー定義（マスキング付き）
CREATE OR REPLACE VIEW `eloqua_assessment.assets_public` AS
SELECT
  assessment_id,
  asset_id,
  asset_type,
  asset_name,
  folder_path,
  created_at,
  updated_at,
  CASE 
    WHEN created_by IS NOT NULL THEN 'REDACTED'
    ELSE NULL
  END as created_by,
  metadata,
  data_classification,
  extracted_at
FROM `eloqua_assessment.assets`
WHERE data_classification != 'RESTRICTED';
```

## セキュリティ設計

### 1. シークレット管理フロー

```mermaid
graph LR
    A[Cloud Console] --> B[Secret Manager UI]
    B --> C[Create Secret]
    C --> D[Version Management]
    D --> E[IAM Binding]
    E --> F[Service Account Access]
    F --> G[Runtime Access]
```

### 2. ゼロトラストアクセス

```hcl
# IAP設定
resource "google_iap_web_type_app_engine_iam_policy" "policy" {
  project = var.project_id
  
  policy_data = jsonencode({
    bindings = [
      {
        role = "roles/iap.httpsResourceAccessor"
        members = [
          "domain:${var.company_domain}",
          "group:eloqua-analysts@${var.company_domain}"
        ]
        condition = {
          title = "Access from corporate network"
          description = "Allow access only from corporate IP ranges"
          expression = "request.path.startsWith('/admin') && origin.ip in ['203.0.113.0/24']"
        }
      }
    ]
  })
}

# Context-Aware Access
resource "google_access_context_manager_access_level" "eloqua_access" {
  parent = "accessPolicies/${google_access_context_manager_access_policy.policy.name}"
  name   = "eloqua_assessment_access"
  title  = "Eloqua Assessment Access"
  
  basic {
    conditions {
      device_policy {
        require_screen_lock = true
        require_admin_approval = true
      }
      
      regions = ["US", "JP"]
      
      ip_subnetworks = var.allowed_ip_ranges
    }
  }
}
```

### 3. Workload Identity

```hcl
# Workload Identity設定
resource "google_service_account" "workload_identity" {
  account_id   = "eloqua-workload-identity"
  display_name = "Eloqua Workload Identity"
}

resource "google_service_account_iam_binding" "workload_identity_binding" {
  service_account_id = google_service_account.workload_identity.name
  role               = "roles/iam.workloadIdentityUser"
  
  members = [
    "serviceAccount:${var.project_id}.svc.id.goog[default/eloqua-sa]"
  ]
}
```

## デプロイメント手順

### Cloud Shell でのワンステップデプロイ

```bash
#!/bin/bash
# deploy-from-cloudshell.sh

set -e

# 環境変数設定
export PROJECT_ID=${GOOGLE_CLOUD_PROJECT}
export REGION=${REGION:-us-central1}

# APIの有効化
gcloud services enable \
  run.googleapis.com \
  cloudfunctions.googleapis.com \
  workflows.googleapis.com \
  pubsub.googleapis.com \
  secretmanager.googleapis.com \
  bigquery.googleapis.com \
  cloudscheduler.googleapis.com \
  iap.googleapis.com

# Terraformステートバケット作成
gsutil mb -p ${PROJECT_ID} -l ${REGION} gs://${PROJECT_ID}-terraform-state || true

# シークレット初期設定
echo "Setting up secrets..."
read -p "Enter Eloqua Client ID: " ELOQUA_CLIENT_ID
read -s -p "Enter Eloqua Client Secret: " ELOQUA_CLIENT_SECRET
echo

echo -n "${ELOQUA_CLIENT_ID}" | gcloud secrets create eloqua-client-id --data-file=- || true
echo -n "${ELOQUA_CLIENT_SECRET}" | gcloud secrets create eloqua-client-secret --data-file=- || true

# Terraformデプロイ
cd terraform
terraform init -backend-config="bucket=${PROJECT_ID}-terraform-state"
terraform apply -var="project_id=${PROJECT_ID}" -var="region=${REGION}" -auto-approve

# 完了メッセージ
echo "========================================="
echo "Deployment Complete!"
echo "========================================="
echo "Web UI URL: $(terraform output -raw web_ui_url)"
echo "Next Steps:"
echo "1. Access the Web UI using your browser"
echo "2. Login with your Google account"
echo "3. Configure Eloqua OAuth from the settings page"
echo "========================================="
```

## 運用管理

### 1. Cloud Console ダッシュボード

```hcl
resource "google_monitoring_dashboard" "eloqua_operations" {
  dashboard_json = jsonencode({
    displayName = "Eloqua Assessment Operations"
    gridLayout = {
      widgets = [
        {
          title = "Assessment Status"
          scorecard = {
            timeSeriesQuery = {
              timeSeriesFilter = {
                filter = "resource.type=\"cloud_run_revision\" AND metric.type=\"run.googleapis.com/request_count\""
              }
            }
          }
        },
        {
          title = "Data Processing Pipeline"
          xyChart = {
            dataSets = [{
              timeSeriesQuery = {
                timeSeriesFilter = {
                  filter = "resource.type=\"cloud_function\" AND metric.type=\"cloudfunctions.googleapis.com/function/execution_count\""
                }
              }
            }]
          }
        },
        {
          title = "BigQuery Storage"
          scorecard = {
            timeSeriesQuery = {
              timeSeriesFilter = {
                filter = "resource.type=\"bigquery_dataset\" AND metric.type=\"bigquery.googleapis.com/storage/table/uploaded_bytes\""
              }
            }
          }
        }
      ]
    }
  })
}
```

### 2. コスト最適化

```hcl
# 自動スケーリング設定
resource "google_cloud_run_service" "api" {
  template {
    metadata {
      annotations = {
        "autoscaling.knative.dev/minScale" = "0"  # ゼロスケール
        "autoscaling.knative.dev/maxScale" = "100"
        "run.googleapis.com/cpu-throttling" = "true"  # CPU throttling有効
      }
    }
    
    spec {
      container_concurrency = 1000  # 高並行性
      timeout_seconds = 300
    }
  }
}

# BigQueryコスト管理
resource "google_bigquery_table" "assets" {
  expiration_time = "${time_offset.expiration.rfc3339}"  # 自動削除
  
  time_partitioning {
    type = "DAY"
    expiration_ms = 7776000000  # 90日で削除
  }
}
```

## まとめ

このアーキテクチャにより：

1. **完全クラウドネイティブ**: ローカル依存ゼロ
2. **高セキュリティ**: IAP、Workload Identity、Secret Manager
3. **フルマネージド**: サーバーレス、自動スケーリング
4. **コスト効率**: 使用量ベース課金、ゼロスケール対応
5. **運用簡素化**: GCPコンソールで完結