# 要件定義書

## 概要

本プロジェクトは、KIYONOクライアントのEloqua環境に対して、Eloqua APIを使用してGCP上で完全に自動化されたアセスメントシステムを構築することを目的とします。システムは読み取り専用権限でEloqua環境内のすべての実装アセットの包括的な棚卸しを実行し、マーケティングコミュニケーションアセスメント用の完全な構造分析を提供します。

**重要:** 
- すべてのインフラストラクチャのデプロイメントはTerraformを使用してInfrastructure as Code (IaC)として実装されます
- システムは完全にGCP上で実行され、ローカル環境でのAPIキーやシークレットの取り扱いは一切行いません
- すべての操作はGCPコンソール、Cloud Shell、またはWebインターフェース経由で実行されます

## 要件

### 要件1 - GCPネイティブ認証とシークレット管理

**ユーザーストーリー:** システム管理者として、すべての認証情報とAPIキーをGCP Secret Managerで管理し、ローカル環境に一切露出させることなく、安全にEloqua APIと連携したい。

#### 受入基準

1. Eloqua OAuth認証情報は、GCPコンソールまたはCloud Shell経由でSecret Managerに直接保存されること
2. APIキーやシークレットは、Terraformデプロイ時にSecret Manager参照として設定されること
3. Cloud RunサービスはWorkload Identityを使用してSecret Managerから認証情報を取得すること
4. ローカル環境では一切のシークレットを保持・参照しないこと
5. シークレットの初期設定は、GCPコンソールのSecret Manager UIまたはCloud Shellで実行されること

#### 実装方法

```bash
# Cloud Shell での初期設定（ローカル不要）
gcloud secrets create eloqua-client-id --data-file=- <<< "YOUR_CLIENT_ID"
gcloud secrets create eloqua-client-secret --data-file=- <<< "YOUR_CLIENT_SECRET"

# Terraformはシークレット参照のみ
data "google_secret_manager_secret_version" "eloqua_client_id" {
  secret = "eloqua-client-id"
}
```

### 要件2 - Webベース管理インターフェース

**ユーザーストーリー:** マーケティングアセスメント分析者として、ブラウザベースのUIを通じてアセスメントを実行・監視し、ローカル環境のセットアップなしにシステムを利用したい。

#### 受入基準

1. Cloud Run上にホストされたWebアプリケーションが提供されること
2. WebUIはIdentity-Aware Proxy (IAP)で保護され、認証されたユーザーのみアクセス可能であること
3. アセスメントの開始、進捗確認、結果ダウンロードがすべてWebUI経由で実行可能であること
4. OAuth認証フローがWebUI内で完結し、ユーザーが直接Eloquaと認証できること
5. エクスポートされたデータはCloud Storageに保存され、署名付きURLでダウンロード可能であること

#### Terraform実装

```hcl
# Identity-Aware Proxy設定
resource "google_iap_web_iam_member" "member" {
  project = var.project_id
  role    = "roles/iap.httpsResourceAccessor"
  member  = "user:analyst@company.com"
}

# Web UIサービス
resource "google_cloud_run_service" "web_ui" {
  name     = "kairo-web-ui"
  location = var.region
  
  template {
    spec {
      containers {
        image = "gcr.io/${var.project_id}/kairo-web-ui:latest"
        
        env {
          name = "API_ENDPOINT"
          value = google_cloud_run_service.kairo_api.status[0].url
        }
      }
    }
  }
}
```

### 要件3 - Cloud Schedulerによる自動実行

**ユーザーストーリー:** システム管理者として、定期的なアセスメント実行をCloud Schedulerで自動化し、手動介入なしに最新のデータを取得したい。

#### 受入基準

1. Cloud Schedulerジョブが毎週/毎月の定期実行をトリガーすること
2. スケジューラーはCloud Pub/Sub経由でCloud Functionsを起動すること
3. 実行結果はBigQueryに自動保存され、履歴管理されること
4. 実行ステータスと結果はCloud Monitoringダッシュボードで確認可能であること
5. エラー時は自動リトライとアラート通知が実行されること

#### Terraform実装

```hcl
resource "google_cloud_scheduler_job" "assessment_job" {
  name        = "weekly-eloqua-assessment"
  schedule    = "0 2 * * 1"  # 毎週月曜日 AM 2:00
  time_zone   = "Asia/Tokyo"
  
  pubsub_target {
    topic_name = google_pubsub_topic.assessment_trigger.id
    data = base64encode(jsonencode({
      action = "start_assessment"
      auto_export = true
    }))
  }
  
  retry_config {
    retry_count = 3
  }
}

resource "google_cloudfunctions2_function" "assessment_handler" {
  name     = "assessment-handler"
  location = var.region
  
  build_config {
    runtime     = "nodejs18"
    entry_point = "handleAssessment"
    source {
      storage_source {
        bucket = google_storage_bucket.functions_source.name
        object = google_storage_bucket_object.function_source.name
      }
    }
  }
  
  service_config {
    max_instance_count = 10
    timeout_seconds    = 540
    
    environment_variables = {
      PROJECT_ID = var.project_id
    }
    
    service_account_email = google_service_account.assessment_runner.email
  }
  
  event_trigger {
    trigger_region = var.region
    event_type     = "google.cloud.pubsub.topic.v1.messagePublished"
    pubsub_topic   = google_pubsub_topic.assessment_trigger.id
  }
}
```

### 要件4 - サーバーレスアーキテクチャ

**ユーザーストーリー:** システム管理者として、完全サーバーレスアーキテクチャで運用し、インフラ管理の負担を最小化しつつ、自動スケーリングを実現したい。

#### 受入基準

1. すべてのコンピュートリソースがCloud Run、Cloud Functions、またはCloud Workflows上で実行されること
2. データ処理はCloud Dataflowまたは BigQuery scheduled queriesで実行されること
3. 永続的なVMインスタンスは使用せず、すべてがオンデマンドで起動すること
4. コストは使用量ベースで、アイドル時のコストが最小限であること
5. 自動スケーリングにより、負荷に応じてリソースが動的に調整されること

### 要件5 - Terraformによる完全自動デプロイ

**ユーザーストーリー:** DevOpsエンジニアとして、Cloud Shellから単一のTerraformコマンドで全環境を構築し、一切の手動設定なしにシステムを稼働させたい。

#### 受入基準

1. `terraform apply`のみで全インフラストラクチャがデプロイされること
2. 初期シークレット設定用のセットアップスクリプトが提供されること
3. Cloud BuildトリガーがGitHub連携を自動設定すること
4. IAM権限、ネットワーク、セキュリティポリシーがすべて自動構成されること
5. デプロイ完了後、WebUIのURLと初期アクセス手順が出力されること

#### デプロイフロー

```bash
# Cloud Shell での実行
git clone https://github.com/your-org/eloqua-assessment
cd eloqua-assessment

# 初期設定（1回のみ）
./scripts/setup-secrets.sh

# Terraformデプロイ
cd terraform
terraform init
terraform apply -auto-approve

# 出力
# web_ui_url = "https://kairo-web-ui-xxxxx.run.app"
# setup_instructions = "Visit the URL and login with your Google account"
```

### 要件6 - BigQuery中心のデータ処理

**ユーザーストーリー:** データアナリストとして、すべてのアセスメントデータをBigQueryで分析し、SQLクエリやData Studioでレポートを作成したい。

#### 受入基準

1. アセスメントデータは直接BigQueryにストリーミング挿入されること
2. データ変換とクレンジングはBigQuery内のSQLで実行されること
3. スケジュールクエリで定期的なレポートが自動生成されること
4. Data Studio（Looker Studio）テンプレートが提供されること
5. カラムレベルセキュリティとデータマスキングがSQL関数で実装されること

### 要件7 - Cloud Workflowsによるオーケストレーション

**ユーザーストーリー:** システム管理者として、複雑なアセスメントワークフローをCloud Workflowsで管理し、ステップごとの実行制御と監視を行いたい。

#### 受入基準

1. アセスメントプロセスがCloud Workflowsで定義されること
2. 各ステップ（認証、データ取得、変換、保存）が独立して実行・再試行可能であること
3. 条件分岐とエラーハンドリングがワークフロー内で定義されること
4. 実行状態がCloud Loggingで追跡可能であること
5. 長時間実行ジョブは適切にチェックポイント化されること

#### Terraform実装

```hcl
resource "google_workflows_workflow" "assessment_workflow" {
  name            = "eloqua-assessment-workflow"
  region          = var.region
  service_account = google_service_account.workflow_runner.email
  
  source_contents = file("${path.module}/workflows/assessment.yaml")
}

# workflows/assessment.yaml
main:
  params: [args]
  steps:
    - authenticate:
        call: http.post
        args:
          url: ${sys.get_env("API_URL")}/auth/initiate
          auth:
            type: OIDC
    
    - fetch_assets:
        call: googleapis.cloudfunctions.v2.projects.locations.functions.call
        args:
          name: ${"projects/" + sys.get_env("PROJECT_ID") + "/locations/" + sys.get_env("REGION") + "/functions/fetch-eloqua-assets"}
          body:
            token: ${authenticate.body.token}
    
    - store_results:
        call: googleapis.bigquery.v2.tabledata.insertAll
        args:
          projectId: ${sys.get_env("PROJECT_ID")}
          datasetId: eloqua_assessment
          tableId: assets
          body:
            rows: ${fetch_assets.body.assets}
```

### 要件8 - Identity-Aware Proxy (IAP) によるゼロトラストアクセス

**ユーザーストーリー:** セキュリティ責任者として、すべてのWebアクセスをIAPで保護し、VPNなしでも安全にシステムにアクセスできるようにしたい。

#### 受入基準

1. Cloud RunサービスへのアクセスがIAPで保護されること
2. Google Workspace認証と連携し、特定ドメインのユーザーのみアクセス可能であること
3. Context-Aware Accessポリシーでデバイス・場所ベースの制御が可能であること
4. アクセスログがCloud Auditログに記録されること
5. 外部ユーザー用の一時アクセス権限付与が可能であること

### 要件9 - Pub/Subによる非同期処理

**ユーザーストーリー:** システム設計者として、大量データ処理を非同期化し、システムの応答性と信頼性を向上させたい。

#### 受入基準

1. アセスメントジョブがPub/Subトピックに投入されること
2. 複数のワーカーが並列でメッセージを処理すること
3. Dead Letter Queueで失敗メッセージが管理されること
4. メッセージの重複処理に対して冪等性が保証されること
5. バックプレッシャーによる自動スケーリングが機能すること

### 要件10 - Artifact Registryによるコンテナ管理

**ユーザーストーリー:** DevOpsエンジニアとして、すべてのコンテナイメージをArtifact Registryで管理し、脆弱性スキャンとバージョン管理を自動化したい。

#### 受入基準

1. DockerイメージがArtifact Registryに自動プッシュされること
2. 脆弱性スキャンが自動実行され、Critical/High脆弱性でデプロイがブロックされること
3. イメージの保持ポリシーが設定され、古いバージョンが自動削除されること
4. Binary Authorizationで署名されたイメージのみデプロイ可能であること
5. イメージのSBOM（Software Bill of Materials）が生成されること

### 要件11 - Cloud Loggingによる集中ログ管理

**ユーザーストーリー:** 運用担当者として、すべてのログをCloud Loggingで一元管理し、効率的なトラブルシューティングを行いたい。

#### 受入基準

1. すべてのサービスログが構造化形式でCloud Loggingに出力されること
2. ログベースメトリクスで重要指標が自動集計されること
3. Error Reportingで例外が自動検出・グルーピングされること
4. ログシンクでBigQueryへの長期保存が設定されること
5. カスタムダッシュボードでログ分析が可視化されること

### 要件12 - Service Meshによるサービス間通信

**ユーザーストーリー:** アーキテクトとして、サービス間通信をService Mesh（Cloud Service Mesh/Istio）で管理し、セキュリティと可観測性を強化したい。

#### 受入基準

1. Cloud RunサービスがService Meshに統合されること
2. mTLSによる自動的なサービス間暗号化が有効であること
3. トラフィック管理（カナリアリリース、A/Bテスト）が可能であること
4. 分散トレーシングでリクエストフローが追跡可能であること
5. サーキットブレーカーとリトライが自動設定されること

### 要件13 - データ分類とDLPの自動化

**ユーザーストーリー:** コンプライアンス責任者として、Cloud DLPを活用してPIIを自動検出・保護し、規制要件を満たしたい。

#### 受入基準

1. BigQueryデータがCloud DLPで自動スキャンされること
2. PIIが検出された場合、自動的にマスキング処理が適用されること
3. データ分類結果がData Catalogに自動登録されること
4. DLP違反がSecurity Command Centerに報告されること
5. 定期的なコンプライアンスレポートが生成されること

### 要件14 - Cloud Composerによる高度なワークフロー

**ユーザーストーリー:** データエンジニアとして、複雑なETLパイプラインをCloud Composer（Airflow）で管理し、依存関係を含む処理を制御したい。

#### 受入基準

1. DAG（Directed Acyclic Graph）でワークフローが定義されること
2. 条件分岐、並列処理、動的タスク生成が可能であること
3. 外部システムとの連携オペレーターが利用可能であること
4. 実行履歴とメトリクスがAirflow UIで確認可能であること
5. SLAとアラート設定が可能であること

### 要件15 - セキュリティコマンドセンター統合

**ユーザーストーリー:** セキュリティ責任者として、Security Command Centerですべてのセキュリティ脅威を一元管理し、自動修復を実行したい。

#### 受入基準

1. すべてのGCPリソースがSecurity Command Centerで監視されること
2. 脆弱性、設定ミス、異常アクティビティが自動検出されること
3. 脅威検出時に自動修復アクションが実行されること
4. コンプライアンススコアが継続的に評価されること
5. セキュリティダッシュボードで全体のセキュリティ状態が可視化されること

## Terraform実装アーキテクチャ

### 完全GCPネイティブ構成

```
GCP Cloud-Native Architecture (100% Terraform Managed)
├── Access Layer
│   ├── Identity-Aware Proxy (IAP)
│   ├── Cloud Load Balancing
│   └── Cloud CDN
├── Application Layer
│   ├── Cloud Run (Web UI)
│   ├── Cloud Run (API Services)
│   ├── Cloud Functions (Event Handlers)
│   └── Cloud Workflows (Orchestration)
├── Integration Layer
│   ├── Cloud Pub/Sub (Messaging)
│   ├── Cloud Tasks (Queue)
│   └── Eventarc (Event Routing)
├── Data Layer
│   ├── BigQuery (Data Warehouse)
│   ├── Cloud Storage (Object Storage)
│   ├── Firestore (NoSQL Database)
│   └── Cloud SQL (Relational Database)
├── Security Layer
│   ├── Secret Manager (Secrets)
│   ├── Cloud KMS (Encryption)
│   ├── Cloud DLP (Data Protection)
│   ├── Binary Authorization (Container Security)
│   └── Security Command Center (Threat Detection)
└── Operations Layer
    ├── Cloud Monitoring (Metrics)
    ├── Cloud Logging (Logs)
    ├── Cloud Trace (Distributed Tracing)
    ├── Error Reporting (Exception Tracking)
    └── Cloud Profiler (Performance Analysis)
```

### デプロイメントコマンド（Cloud Shellのみ）

```bash
# Cloud Shell で実行（ローカル環境不要）
cloudshell_open --repo_url "https://github.com/your-org/eloqua-assessment"

# 自動セットアップスクリプト
./deploy-from-cloudshell.sh

# または手動実行
cd terraform
terraform init -backend-config="bucket=${PROJECT_ID}-terraform-state"
terraform apply -var="project_id=${PROJECT_ID}"
```

### ゼロタッチ運用

1. **初期設定**: Cloud Shell内で完結
2. **シークレット管理**: GCP Console UIで設定
3. **デプロイ**: Cloud Buildで自動化
4. **監視**: Cloud Monitoringダッシュボード
5. **アクセス**: IAPで保護されたWeb UI

## 成功基準

1. **完全クラウドネイティブ**: ローカル環境依存ゼロ
2. **セキュリティ**: APIキー・シークレットのローカル露出ゼロ
3. **自動化**: Terraform一発デプロイ
4. **スケーラビリティ**: 完全サーバーレス・自動スケーリング
5. **運用性**: GCPコンソールで完結する運用管理