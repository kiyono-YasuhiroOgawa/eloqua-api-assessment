# Terraform Infrastructure Architecture Design

## 概要

Eloqua APIアセスメントシステムのインフラストラクチャをTerraformで完全にコード化し、Infrastructure as Code (IaC) による再現可能でスケーラブルなデプロイメントを実現します。

## Terraformアーキテクチャ

### インフラストラクチャレイヤー構成

```mermaid
graph TB
    subgraph "Terraform Infrastructure Stack"
        subgraph "Core Infrastructure"
            VPC[VPC Network<br/>terraform/main.tf]
            KMS[Cloud KMS<br/>terraform/main.tf]
            SA[Service Accounts<br/>terraform/main.tf]
        end
        
        subgraph "Compute & Container"
            CR[Cloud Run Services<br/>terraform/cloud-run.tf]
            CB[Cloud Build CI/CD<br/>terraform/cloud-build.tf]
            AR[Artifact Registry<br/>terraform/cloud-build.tf]
        end
        
        subgraph "Data & Analytics"
            BQ[BigQuery Dataset<br/>terraform/bigquery.tf]
            DC[Data Catalog<br/>terraform/bigquery.tf]
            CS[Cloud Storage<br/>terraform/main.tf]
        end
        
        subgraph "Security & Compliance"
            SM[Secret Manager<br/>terraform/cloud-run.tf]
            CA[Cloud Armor<br/>terraform/cloud-run.tf]
            IAM[IAM Policies<br/>terraform/main.tf]
        end
        
        subgraph "Monitoring & Operations"
            MON[Cloud Monitoring<br/>terraform/monitoring.tf]
            LOG[Cloud Logging<br/>terraform/monitoring.tf]
            ALERT[Alert Policies<br/>terraform/monitoring.tf]
        end
    end
    
    VPC --> CR
    KMS --> BQ
    KMS --> SM
    SA --> CR
    SA --> CB
    CR --> SM
    CB --> AR
    AR --> CR
    BQ --> DC
    CA --> CR
    IAM --> SA
    MON --> CR
    MON --> BQ
    LOG --> ALERT
```

### Terraform Module Structure

```
terraform/
├── versions.tf          # Provider versions and backend config
├── variables.tf         # Input variables definition
├── outputs.tf          # Output values
├── main.tf             # Core infrastructure (VPC, KMS, IAM)
├── cloud-run.tf        # Cloud Run services and configuration
├── cloud-build.tf      # CI/CD pipeline configuration
├── bigquery.tf         # Data warehouse and governance
├── monitoring.tf       # Monitoring and alerting
└── terraform.tfvars.example  # Configuration template
```

## Infrastructure Components

### 1. Network Architecture

```hcl
# VPC Network Configuration
resource "google_compute_network" "kairo_vpc" {
  name                    = "kairo-vpc"
  auto_create_subnetworks = false
}

resource "google_compute_subnetwork" "kairo_subnet" {
  name          = "kairo-subnet"
  ip_cidr_range = "10.0.0.0/24"
  network       = google_compute_network.kairo_vpc.id
  private_ip_google_access = true
}

# VPC Connector for Cloud Run
resource "google_vpc_access_connector" "kairo_connector" {
  name          = "kairo-connector"
  ip_cidr_range = "10.8.0.0/28"
  network       = google_compute_network.kairo_vpc.name
}
```

### 2. Security & Encryption

```hcl
# KMS Key Ring and Keys
resource "google_kms_key_ring" "kairo_keyring" {
  name     = "kairo-keyring"
  location = var.region
}

resource "google_kms_crypto_key" "bigquery_key" {
  name     = "bigquery-key"
  key_ring = google_kms_key_ring.kairo_keyring.id
  
  lifecycle {
    prevent_destroy = true
  }
}

# Secret Manager Secrets
resource "google_secret_manager_secret" "eloqua_client_id" {
  secret_id = "eloqua-client-id"
  
  replication {
    automatic = true
  }
}

# Cloud Armor Security Policy
resource "google_compute_security_policy" "kairo_security_policy" {
  name = "kairo-security-policy"
  
  rule {
    action   = "rate_based_ban"
    priority = "2001"
    
    rate_limit_options {
      conform_action = "allow"
      exceed_action  = "deny(429)"
      enforce_on_key = "IP"
      
      rate_limit_threshold {
        count        = 100
        interval_sec = 60
      }
      ban_duration_sec = 600
    }
  }
}
```

### 3. Container Deployment

```hcl
# Cloud Run Service
resource "google_cloud_run_service" "kairo_api" {
  name     = "kairo-assessment-api"
  location = var.region
  
  template {
    metadata {
      annotations = {
        "autoscaling.knative.dev/minScale" = "1"
        "autoscaling.knative.dev/maxScale" = "100"
        "run.googleapis.com/vpc-access-connector" = google_vpc_access_connector.kairo_connector.name
      }
    }
    
    spec {
      service_account_name = google_service_account.kairo_runner.email
      
      containers {
        image = "gcr.io/${var.project_id}/kairo-assessment:latest"
        
        resources {
          limits = {
            cpu    = "2"
            memory = "4Gi"
          }
        }
        
        env {
          name = "GOOGLE_CLOUD_PROJECT"
          value = var.project_id
        }
      }
    }
  }
}
```

### 4. Data Warehouse & Governance

```hcl
# BigQuery Dataset with Encryption
resource "google_bigquery_dataset" "eloqua_assessment" {
  dataset_id = "eloqua_assessment"
  location   = var.region
  
  default_encryption_configuration {
    kms_key_name = google_kms_crypto_key.bigquery_key.id
  }
}

# Table with Column-Level Security
resource "google_bigquery_table" "assets" {
  dataset_id = google_bigquery_dataset.eloqua_assessment.dataset_id
  table_id   = "assets"
  
  time_partitioning {
    type  = "DAY"
    field = "extracted_at"
  }
  
  clustering = ["asset_type", "folder_path"]
  
  schema = jsonencode([
    {
      name = "asset_id"
      type = "STRING"
      mode = "REQUIRED"
    },
    {
      name = "created_by"
      type = "STRING"
      mode = "NULLABLE"
      policyTags = [google_data_catalog_policy_tag.pii.name]
    }
  ])
}

# Data Catalog Taxonomy
resource "google_data_catalog_taxonomy" "kairo_data_classification" {
  region       = var.region
  display_name = "Kairo Data Classification"
  activated_policy_types = ["FINE_GRAINED_ACCESS_CONTROL"]
}

# Policy Tags for Data Classification
resource "google_data_catalog_policy_tag" "pii" {
  taxonomy     = google_data_catalog_taxonomy.kairo_data_classification.id
  display_name = "PII"
  description  = "Personally Identifiable Information"
  parent_policy_tag = google_data_catalog_policy_tag.restricted.id
}
```

### 5. CI/CD Pipeline

```hcl
# Cloud Build Trigger for Continuous Deployment
resource "google_cloudbuild_trigger" "deploy_main" {
  name = "deploy-kairo-main"
  
  github {
    owner = var.github_owner
    name  = var.github_repo
    push {
      branch = "^main$"
    }
  }
  
  build {
    # Build Docker Image
    step {
      name = "gcr.io/cloud-builders/docker"
      args = ["build", "-t", "gcr.io/$PROJECT_ID/kairo-assessment:$SHORT_SHA", "."]
    }
    
    # Push to Registry
    step {
      name = "gcr.io/cloud-builders/docker"
      args = ["push", "gcr.io/$PROJECT_ID/kairo-assessment:$SHORT_SHA"]
    }
    
    # Deploy to Cloud Run
    step {
      name = "gcr.io/google.com/cloudsdktool/cloud-sdk"
      args = [
        "run", "deploy", "kairo-assessment-api",
        "--image", "gcr.io/$PROJECT_ID/kairo-assessment:$SHORT_SHA",
        "--region", var.region
      ]
    }
    
    # Gradual Traffic Migration
    step {
      name = "gcr.io/google.com/cloudsdktool/cloud-sdk"
      entrypoint = "bash"
      args = ["-c", "scripts/gradual-rollout.sh"]
    }
  }
}
```

### 6. Monitoring & Alerting

```hcl
# Uptime Check
resource "google_monitoring_uptime_check_config" "api_health" {
  display_name = "Kairo API Health Check"
  timeout      = "10s"
  period       = "60s"
  
  http_check {
    path = "/health"
    port = "443"
    use_ssl = true
  }
}

# Alert Policy for High Error Rate
resource "google_monitoring_alert_policy" "error_rate" {
  display_name = "Kairo High Error Rate"
  
  conditions {
    display_name = "Error rate exceeds 5%"
    
    condition_threshold {
      filter = "resource.type=\"cloud_run_revision\" AND metric.type=\"run.googleapis.com/request_count\""
      duration = "300s"
      comparison = "COMPARISON_GT"
      threshold_value = 0.05
    }
  }
  
  notification_channels = [google_monitoring_notification_channel.email.id]
}

# Custom Dashboard
resource "google_monitoring_dashboard" "main" {
  dashboard_json = jsonencode({
    displayName = "Kairo Assessment Dashboard"
    mosaicLayout = {
      tiles = [
        {
          widget = {
            title = "Request Rate"
            xyChart = {
              dataSets = [{
                timeSeriesQuery = {
                  timeSeriesFilter = {
                    filter = "resource.type=\"cloud_run_revision\""
                  }
                }
              }]
            }
          }
        }
      ]
    }
  })
}
```

## Deployment Workflow

### 1. Environment Setup

```bash
# Initialize Terraform
terraform init

# Create workspace for environment
terraform workspace new production
terraform workspace select production
```

### 2. Configuration Management

```hcl
# terraform.tfvars
project_id           = "kairo-eloqua-prod"
region              = "us-central1"
environment         = "production"
eloqua_client_id    = "ENCRYPTED_VALUE"
eloqua_client_secret = "ENCRYPTED_VALUE"

# Security settings
enable_cloud_armor  = true
allowed_origins     = ["https://app.kairo.com"]

# Scaling configuration
cloud_run_min_instances = 2
cloud_run_max_instances = 100

# Monitoring
enable_monitoring = true
alert_email      = "ops@kairo.com"
```

### 3. Deployment Execution

```bash
# Plan deployment
terraform plan -out=tfplan

# Apply infrastructure
terraform apply tfplan

# Verify deployment
terraform output
```

## State Management

### Remote State Configuration

```hcl
terraform {
  backend "gcs" {
    bucket = "kairo-terraform-state"
    prefix = "terraform/state"
  }
}
```

### State Locking

```hcl
# Enable state locking with Cloud Storage
terraform {
  backend "gcs" {
    bucket = "kairo-terraform-state"
    prefix = "terraform/state"
    
    # State locking
    enable_bucket_policy_only = true
  }
}
```

## Security Best Practices

### 1. Secret Management

- All sensitive values stored in Secret Manager
- Secrets referenced via data sources
- Automatic rotation enabled
- Access audit logging

### 2. IAM Configuration

```hcl
# Least privilege service accounts
resource "google_service_account" "kairo_runner" {
  account_id = "kairo-runner"
  display_name = "Kairo Service Runner"
}

resource "google_project_iam_member" "runner_roles" {
  for_each = toset([
    "roles/secretmanager.secretAccessor",
    "roles/logging.logWriter"
  ])
  
  role   = each.value
  member = "serviceAccount:${google_service_account.kairo_runner.email}"
}
```

### 3. Network Security

- Private VPC with no external IPs
- VPC Service Controls for API access
- Cloud Armor DDoS protection
- SSL/TLS enforcement

## Cost Optimization

### 1. Resource Tagging

```hcl
# Consistent labeling for cost tracking
locals {
  common_labels = {
    environment = var.environment
    project     = "kairo-eloqua"
    managed_by  = "terraform"
    cost_center = "engineering"
  }
}
```

### 2. Auto-scaling Configuration

```hcl
# Optimize Cloud Run scaling
annotations = {
  "autoscaling.knative.dev/minScale" = var.environment == "prod" ? "2" : "0"
  "autoscaling.knative.dev/maxScale" = var.environment == "prod" ? "100" : "10"
  "run.googleapis.com/cpu-throttling" = "false"
}
```

### 3. Data Lifecycle Management

```hcl
# BigQuery partition expiration
resource "google_bigquery_table" "audit_logs" {
  time_partitioning {
    type = "DAY"
    expiration_ms = 7776000000  # 90 days
  }
}
```

## Disaster Recovery

### 1. Backup Strategy

```hcl
# Automated BigQuery exports
resource "google_bigquery_data_transfer_config" "backup" {
  display_name = "Daily BigQuery Backup"
  data_source_id = "scheduled_query"
  schedule = "every day 02:00"
  
  params = {
    query = "EXPORT DATA OPTIONS(...) AS SELECT * FROM eloqua_assessment.assets"
  }
}
```

### 2. Multi-region Configuration

```hcl
# Multi-region failover support
variable "regions" {
  default = {
    primary   = "us-central1"
    secondary = "us-east1"
  }
}
```

## Monitoring & Observability

### 1. Metrics Collection

- Request latency (p50, p95, p99)
- Error rates by endpoint
- Resource utilization
- Business metrics (assessments/hour)

### 2. Log Aggregation

```hcl
# Structured logging configuration
resource "google_logging_metric" "api_errors" {
  name   = "api_errors"
  filter = "severity>=ERROR"
  
  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
  }
}
```

### 3. Distributed Tracing

- Cloud Trace integration
- Request correlation IDs
- Cross-service tracing
- Performance bottleneck identification

## Compliance & Governance

### 1. Data Residency

```hcl
# Enforce data residency requirements
resource "google_bigquery_dataset" "eloqua_assessment" {
  location = "US"  # Data remains in US
  
  default_encryption_configuration {
    kms_key_name = google_kms_crypto_key.bigquery_key.id
  }
}
```

### 2. Audit Logging

```hcl
# Comprehensive audit logging
resource "google_project_iam_audit_config" "audit" {
  project = var.project_id
  service = "allServices"
  
  audit_log_config {
    log_type = "ADMIN_READ"
  }
  
  audit_log_config {
    log_type = "DATA_READ"
  }
  
  audit_log_config {
    log_type = "DATA_WRITE"
  }
}
```

## Terraform Best Practices

### 1. Module Organization

```
modules/
├── networking/
│   ├── main.tf
│   ├── variables.tf
│   └── outputs.tf
├── security/
│   ├── main.tf
│   ├── variables.tf
│   └── outputs.tf
└── monitoring/
    ├── main.tf
    ├── variables.tf
    └── outputs.tf
```

### 2. Variable Validation

```hcl
variable "environment" {
  type = string
  validation {
    condition = contains(["dev", "staging", "prod"], var.environment)
    error_message = "Environment must be dev, staging, or prod."
  }
}
```

### 3. Resource Dependencies

```hcl
# Explicit dependencies
resource "google_cloud_run_service" "api" {
  depends_on = [
    google_project_service.apis,
    google_secret_manager_secret_version.eloqua_client_id
  ]
}
```

## Deployment Automation

### GitHub Actions Integration

```yaml
name: Terraform Deploy
on:
  push:
    branches: [main]

jobs:
  terraform:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v2
      - uses: hashicorp/setup-terraform@v1
      
      - name: Terraform Init
        run: terraform init
        
      - name: Terraform Plan
        run: terraform plan -out=tfplan
        
      - name: Terraform Apply
        if: github.ref == 'refs/heads/main'
        run: terraform apply tfplan
```

## Conclusion

This Terraform infrastructure design provides:

1. **Complete IaC Coverage**: All infrastructure components defined in code
2. **Security by Default**: Encryption, IAM, and network security built-in
3. **Scalability**: Auto-scaling and performance optimization
4. **Observability**: Comprehensive monitoring and alerting
5. **Compliance**: Data governance and audit logging
6. **Automation**: CI/CD pipeline and deployment automation
7. **Cost Optimization**: Resource tagging and lifecycle management
8. **Disaster Recovery**: Backup and multi-region support