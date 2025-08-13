# 実装計画 - GCPネイティブアーキテクチャ

## フェーズ 1: 基盤インフラストラクチャ設定 [Terraform]

### 1.1 GCPプロジェクト初期設定
- [ ] **TASK-001**: GCPプロジェクトとAPIの有効化
  - Cloud Run, Cloud Functions, Workflows, Pub/Sub, BigQuery APIを有効化
  - Terraform状態管理用GCSバケット作成
  - Cloud Shellセットアップスクリプト作成
  - _工数: 2時間_
  - _実装ファイル: scripts/setup-project.sh_

- [ ] **TASK-002**: IAMとサービスアカウント設定
  - Workload Identity用サービスアカウント作成
  - 最小権限の原則に基づくIAMロール定義
  - サービスアカウント間の権限設定
  - _工数: 3時間_
  - _実装ファイル: terraform/iam.tf_

- [ ] **TASK-003**: ネットワークとセキュリティ設定
  - VPCネットワーク構成（Private Google Access有効化）
  - Cloud Armorセキュリティポリシー定義
  - Identity-Aware Proxy (IAP) 設定
  - _工数: 4時間_
  - _実装ファイル: terraform/network.tf, terraform/security.tf_

### 1.2 シークレット管理基盤
- [ ] **TASK-004**: Secret Manager設定
  - Eloqua OAuth認証情報用シークレット作成
  - シークレットバージョン管理設定
  - IAMバインディング（サービスアカウントアクセス）
  - _工数: 2時間_
  - _実装ファイル: terraform/secrets.tf_

- [ ] **TASK-005**: Cloud KMS暗号化設定
  - KMSキーリングとキー作成
  - BigQuery/Storage暗号化設定（CMEK）
  - キーローテーションポリシー設定
  - _工数: 2時間_
  - _実装ファイル: terraform/kms.tf_

- [ ] **TASK-006**: Cloud Shellセットアップスクリプト
  - シークレット初期設定スクリプト作成
  - gcloudコマンドによる自動設定
  - ローカル環境不要の確認
  - _工数: 3時間_
  - _実装ファイル: scripts/setup-secrets.sh_

## フェーズ 2: データ基盤構築 [Terraform + BigQuery]

### 2.1 BigQueryデータウェアハウス
- [ ] **TASK-007**: BigQueryデータセット作成
  - eloqua_assessmentデータセット定義
  - リージョン設定とCMEK暗号化
  - アクセス制御設定
  - _工数: 2時間_
  - _実装ファイル: terraform/bigquery.tf_

- [ ] **TASK-008**: テーブルスキーマ定義
  - assetsテーブル（パーティション・クラスタリング付き）
  - assessment_jobsテーブル
  - audit_logsテーブル（90日自動削除）
  - _工数: 4時間_
  - _実装ファイル: terraform/bigquery_tables.tf_

- [ ] **TASK-009**: データガバナンス実装
  - Data Catalogタクソノミー作成
  - ポリシータグ（PII、CONFIDENTIAL等）定義
  - カラムレベルセキュリティ実装
  - _工数: 4時間_
  - _実装ファイル: terraform/data_governance.tf_

### 2.2 Cloud Storage設定
- [ ] **TASK-010**: オブジェクトストレージ設定
  - 一時データ保存用バケット作成
  - ライフサイクルルール（7日で自動削除）
  - 署名付きURL生成設定
  - _工数: 2時間_
  - _実装ファイル: terraform/storage.tf_

## フェーズ 3: サーバーレスアプリケーション層 [Terraform + Cloud Run]

### 3.1 Web UIアプリケーション
- [ ] **TASK-011**: Next.js Web UI開発
  - React/TypeScriptベースのUI実装
  - Material-UIコンポーネント統合
  - OAuth認証フロー実装
  - _工数: 16時間_
  - _実装ファイル: web-ui/*, Dockerfile.ui_

- [ ] **TASK-012**: Cloud Run Web UIデプロイ設定
  - コンテナイメージビルド設定
  - 自動スケーリング（0-100インスタンス）
  - 環境変数とシークレット参照
  - _工数: 3時間_
  - _実装ファイル: terraform/cloud_run_ui.tf_

- [ ] **TASK-013**: Identity-Aware Proxy統合
  - IAP有効化とバックエンドサービス設定
  - Google Workspace認証連携
  - Context-Aware Accessポリシー
  - _工数: 4時間_
  - _実装ファイル: terraform/iap.tf_

### 3.2 APIサービス
- [ ] **TASK-014**: Express.js APIサービス開発
  - RESTful APIエンドポイント実装
  - Eloqua API統合
  - エラーハンドリング
  - _工数: 12時間_
  - _実装ファイル: api/*, Dockerfile.api_

- [ ] **TASK-015**: Cloud Run APIデプロイ設定
  - APIサービスのCloud Run設定
  - サービス間認証（Service-to-Service）
  - レート制限とスロットリング
  - _工数: 3時間_
  - _実装ファイル: terraform/cloud_run_api.tf_

## フェーズ 4: イベント駆動処理 [Cloud Functions + Pub/Sub]

### 4.1 Cloud Functions実装
- [ ] **TASK-016**: Eloquaデータ取得関数
  - handleEloquaFetch関数実装
  - ページネーション処理
  - BigQueryストリーミング挿入
  - _工数: 8時間_
  - _実装ファイル: functions/eloqua-fetch/*_

- [ ] **TASK-017**: データ分類処理関数
  - processDataClassification関数実装
  - Cloud DLP統合
  - 分類結果のFirestore保存
  - _工数: 6時間_
  - _実装ファイル: functions/data-classification/*_

- [ ] **TASK-018**: レポート生成関数
  - generateReport関数実装
  - BigQueryクエリ実行
  - PDFレポート生成
  - _工数: 6時間_
  - _実装ファイル: functions/report-generator/*_

### 4.2 メッセージング基盤
- [ ] **TASK-019**: Cloud Pub/Sub設定
  - トピック作成（eloqua-fetch, data-process, report-gen）
  - サブスクリプション設定
  - Dead Letter Queue設定
  - _工数: 3時間_
  - _実装ファイル: terraform/pubsub.tf_

- [ ] **TASK-020**: Eventarc設定
  - Cloud Storageイベントトリガー
  - BigQueryイベントトリガー
  - Cloud Audit Logsトリガー
  - _工数: 3時間_
  - _実装ファイル: terraform/eventarc.tf_

## フェーズ 5: ワークフローオーケストレーション [Cloud Workflows]

### 5.1 ワークフロー定義
- [ ] **TASK-021**: アセスメントワークフロー作成
  - assessment-workflow.yaml定義
  - 認証、データ取得、変換、保存ステップ
  - エラーハンドリングとリトライ
  - _工数: 6時間_
  - _実装ファイル: workflows/assessment.yaml_

- [ ] **TASK-022**: データ処理ワークフロー
  - data-processing-workflow.yaml定義
  - 並列処理とファンアウト
  - 条件分岐ロジック
  - _工数: 4時間_
  - _実装ファイル: workflows/data-processing.yaml_

- [ ] **TASK-023**: Cloud Workflowsデプロイ設定
  - Terraform設定
  - サービスアカウント権限
  - 実行トリガー設定
  - _工数: 2時間_
  - _実装ファイル: terraform/workflows.tf_

### 5.2 スケジューリング
- [ ] **TASK-024**: Cloud Scheduler設定
  - 定期アセスメント実行ジョブ
  - シークレットローテーションジョブ
  - クリーンアップジョブ
  - _工数: 3時間_
  - _実装ファイル: terraform/scheduler.tf_

## フェーズ 6: CI/CDパイプライン [Cloud Build + Artifact Registry]

### 6.1 コンテナ管理
- [ ] **TASK-025**: Artifact Registry設定
  - Dockerリポジトリ作成
  - 脆弱性スキャン有効化
  - イメージ保持ポリシー
  - _工数: 2時間_
  - _実装ファイル: terraform/artifact_registry.tf_

- [ ] **TASK-026**: Binary Authorization設定
  - 署名ポリシー定義
  - Attestorの設定
  - デプロイメント制限
  - _工数: 3時間_
  - _実装ファイル: terraform/binary_authorization.tf_

### 6.2 自動デプロイメント
- [ ] **TASK-027**: Cloud Buildトリガー設定
  - GitHubリポジトリ連携
  - ブランチ別ビルド設定
  - 自動テストとデプロイ
  - _工数: 4時間_
  - _実装ファイル: terraform/cloud_build.tf_

- [ ] **TASK-028**: デプロイメントパイプライン
  - ビルド、テスト、スキャン、デプロイステップ
  - カナリアリリース設定
  - ロールバック機能
  - _工数: 6時間_
  - _実装ファイル: cloudbuild.yaml_

## フェーズ 7: 監視とオペレーション [Cloud Operations]

### 7.1 モニタリング設定
- [ ] **TASK-029**: Cloud Monitoring設定
  - カスタムメトリクス定義
  - アラートポリシー設定
  - SLI/SLO定義
  - _工数: 4時間_
  - _実装ファイル: terraform/monitoring.tf_

- [ ] **TASK-030**: ダッシュボード作成
  - 運用ダッシュボード定義
  - ビジネスメトリクス表示
  - コスト分析ダッシュボード
  - _工数: 4時間_
  - _実装ファイル: terraform/dashboards.tf_

### 7.2 ログ管理
- [ ] **TASK-031**: Cloud Logging設定
  - ログシンク設定（BigQuery転送）
  - ログベースメトリクス
  - Error Reporting統合
  - _工数: 3時間_
  - _実装ファイル: terraform/logging.tf_

- [ ] **TASK-032**: 分散トレーシング
  - Cloud Trace有効化
  - APM設定
  - パフォーマンスプロファイリング
  - _工数: 3時間_
  - _実装ファイル: terraform/tracing.tf_

## フェーズ 8: コンプライアンスとセキュリティ [Security & Compliance]

### 8.1 データ保護
- [ ] **TASK-033**: Cloud DLP設定
  - 検査テンプレート作成
  - 自動スキャンジョブ設定
  - マスキングルール定義
  - _工数: 4時間_
  - _実装ファイル: terraform/dlp.tf_

- [ ] **TASK-034**: データ保持ポリシー
  - BigQueryテーブル有効期限
  - Storage ライフサイクル
  - バックアップポリシー
  - _工数: 2時間_
  - _実装ファイル: terraform/retention.tf_

### 8.2 セキュリティ統合
- [ ] **TASK-035**: Security Command Center設定
  - 脆弱性スキャン有効化
  - 脅威検出設定
  - コンプライアンススコアリング
  - _工数: 3時間_
  - _実装ファイル: terraform/security_center.tf_

- [ ] **TASK-036**: 監査ログ設定
  - Cloud Audit Logs設定
  - アクセス透明性ログ
  - 監査ログのBigQuery転送
  - _工数: 2時間_
  - _実装ファイル: terraform/audit.tf_

## フェーズ 9: 高度な機能実装 [Advanced Features]

### 9.1 Service Mesh統合（オプション）
- [ ] **TASK-037**: Cloud Service Mesh設定
  - Istio/Anthos Service Mesh導入
  - mTLS設定
  - トラフィック管理
  - _工数: 8時間_
  - _実装ファイル: terraform/service_mesh.tf_

### 9.2 Cloud Composer統合（オプション）
- [ ] **TASK-038**: Apache Airflow環境構築
  - Cloud Composer環境作成
  - DAG定義
  - 外部連携設定
  - _工数: 8時間_
  - _実装ファイル: terraform/composer.tf_

## フェーズ 10: デプロイメントと検証

### 10.1 統合テスト
- [ ] **TASK-039**: E2Eテスト実装
  - Web UIテスト（Cypress）
  - API統合テスト
  - ワークフローテスト
  - _工数: 8時間_
  - _実装ファイル: tests/*_

- [ ] **TASK-040**: セキュリティテスト
  - ペネトレーションテスト
  - 脆弱性スキャン
  - コンプライアンス検証
  - _工数: 6時間_
  - _実装ファイル: security-tests/*_

### 10.2 本番デプロイ
- [ ] **TASK-041**: Cloud Shellデプロイスクリプト
  - deploy-from-cloudshell.sh完成
  - エラーハンドリング
  - ロールバック機能
  - _工数: 4時間_
  - _実装ファイル: scripts/deploy-from-cloudshell.sh_

- [ ] **TASK-042**: ドキュメント作成
  - デプロイ手順書
  - 運用マニュアル
  - トラブルシューティングガイド
  - _工数: 6時間_
  - _実装ファイル: docs/*_

## 実装サマリー

### 総タスク数: 42
### 総工数見積: 約200時間

### 優先度別分類

#### 優先度: 高（必須）
- フェーズ1: 基盤インフラ（TASK-001〜006）
- フェーズ2: データ基盤（TASK-007〜010）
- フェーズ3: Web UI/API（TASK-011〜015）
- フェーズ5: ワークフロー（TASK-021〜024）

#### 優先度: 中（推奨）
- フェーズ4: イベント処理（TASK-016〜020）
- フェーズ6: CI/CD（TASK-025〜028）
- フェーズ7: 監視（TASK-029〜032）

#### 優先度: 低（オプション）
- フェーズ8: コンプライアンス（TASK-033〜036）
- フェーズ9: 高度な機能（TASK-037〜038）

### 実装順序

1. **Week 1-2**: 基盤構築
   - Cloud Shellセットアップ
   - Terraform基本設定
   - Secret Manager設定

2. **Week 3-4**: データ層実装
   - BigQuery構築
   - データガバナンス設定

3. **Week 5-6**: アプリケーション開発
   - Web UI実装
   - API開発
   - IAP統合

4. **Week 7-8**: 自動化と運用
   - ワークフロー実装
   - CI/CD設定
   - 監視設定

5. **Week 9-10**: テストとデプロイ
   - 統合テスト
   - セキュリティ検証
   - 本番デプロイ

## 成功基準

1. **ゼロローカル依存**: すべての操作がCloud Shell/ブラウザで完結
2. **完全自動化**: Terraformによる一発デプロイ
3. **高セキュリティ**: IAP、Secret Manager、暗号化の完全実装
4. **スケーラビリティ**: サーバーレスによる自動スケーリング
5. **コスト最適化**: 使用量ベース課金、ゼロスケール対応