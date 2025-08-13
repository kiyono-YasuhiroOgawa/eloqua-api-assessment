# Terraform Deployment Guide

## Overview

This Terraform configuration deploys the Kairo Eloqua Assessment System on Google Cloud Platform with enterprise-grade security, monitoring, and CI/CD capabilities.

## Architecture Components

- **Cloud Run**: Containerized API service with auto-scaling
- **BigQuery**: Data warehouse for assessment data with column-level security
- **Secret Manager**: Secure storage for OAuth credentials and API keys
- **Cloud KMS**: Encryption key management
- **VPC & Cloud Armor**: Network security and DDoS protection
- **Cloud Build**: CI/CD pipeline with automated deployments
- **Cloud Monitoring**: Comprehensive monitoring and alerting

## Prerequisites

### Required Tools

1. **Terraform** >= 1.0
   ```bash
   brew install terraform  # macOS
   # or download from https://www.terraform.io/downloads
   ```

2. **Google Cloud SDK**
   ```bash
   brew install google-cloud-sdk  # macOS
   # or follow https://cloud.google.com/sdk/docs/install
   ```

3. **Docker** (for local builds)
   ```bash
   brew install docker  # macOS
   # or download from https://www.docker.com/
   ```

### GCP Setup

1. **Create a GCP Project**
   ```bash
   gcloud projects create YOUR_PROJECT_ID --name="Kairo Eloqua Assessment"
   gcloud config set project YOUR_PROJECT_ID
   ```

2. **Enable Billing**
   ```bash
   # Link billing account via Console or:
   gcloud beta billing projects link YOUR_PROJECT_ID --billing-account=BILLING_ACCOUNT_ID
   ```

3. **Enable Required APIs** (Terraform will also handle this)
   ```bash
   gcloud services enable \
     cloudbuild.googleapis.com \
     run.googleapis.com \
     bigquery.googleapis.com \
     secretmanager.googleapis.com \
     cloudkms.googleapis.com \
     artifactregistry.googleapis.com
   ```

4. **Set up Authentication**
   ```bash
   gcloud auth application-default login
   ```

## Deployment Steps

### 1. Configure Variables

1. Copy the example variables file:
   ```bash
   cd terraform
   cp terraform.tfvars.example terraform.tfvars
   ```

2. Edit `terraform.tfvars` with your values:
   ```hcl
   project_id           = "your-gcp-project-id"
   eloqua_client_id     = "your-eloqua-client-id"
   eloqua_client_secret = "your-eloqua-client-secret"
   domain_name          = "your-domain.com"
   alert_email          = "your-email@example.com"
   github_owner         = "your-github-org"
   github_repo          = "eloqua-api-assessment"
   ```

### 2. Initialize Terraform

```bash
# Initialize Terraform and download providers
terraform init

# Optional: Configure remote state backend
terraform init -backend-config="bucket=your-terraform-state-bucket" \
               -backend-config="prefix=terraform/state"
```

### 3. Build and Push Docker Image

```bash
# Build Docker image locally
cd ..
docker build -t gcr.io/YOUR_PROJECT_ID/kairo-eloqua-assessment:latest .

# Configure Docker for GCR
gcloud auth configure-docker

# Push image to Google Container Registry
docker push gcr.io/YOUR_PROJECT_ID/kairo-eloqua-assessment:latest
```

### 4. Plan Deployment

```bash
cd terraform

# Review the deployment plan
terraform plan

# Save plan for approval (optional)
terraform plan -out=tfplan
```

### 5. Deploy Infrastructure

```bash
# Apply the configuration
terraform apply

# Or use saved plan
terraform apply tfplan
```

### 6. Verify Deployment

```bash
# Get deployment outputs
terraform output

# Test the API endpoint
curl $(terraform output -raw application_url)/health

# View monitoring dashboard
echo "Dashboard: $(terraform output -raw monitoring_dashboard_url)"
```

## Post-Deployment Setup

### 1. Configure DNS

Point your domain to the Cloud Run service:

```bash
# Get the Cloud Run URL
terraform output application_url

# Add CNAME record in your DNS provider:
# your-domain.com -> CLOUD_RUN_URL
```

### 2. Set up GitHub Integration (for CI/CD)

1. Connect GitHub repository to Cloud Build:
   ```bash
   # Follow the prompts to authorize GitHub access
   gcloud builds connect create github \
     --repo-owner=YOUR_GITHUB_ORG \
     --repo-name=eloqua-api-assessment
   ```

2. Cloud Build triggers are automatically created by Terraform

### 3. Configure Eloqua OAuth

1. Update OAuth redirect URI in Eloqua:
   - Redirect URI: `https://your-domain.com/auth/callback`

2. Test OAuth flow:
   ```bash
   curl https://your-domain.com/api/v1/auth/initiate
   ```

### 4. Initial Data Setup

Run initial BigQuery setup if needed:

```bash
# Create initial data or run migrations
bq query --use_legacy_sql=false < initial_data.sql
```

## Managing Secrets

### Update Eloqua Credentials

```bash
# Update client ID
echo -n "new-client-id" | gcloud secrets versions add eloqua-client-id --data-file=-

# Update client secret
echo -n "new-client-secret" | gcloud secrets versions add eloqua-client-secret --data-file=-
```

### Rotate Service Account Keys

```bash
# Trigger secret rotation via API
curl -X POST https://your-domain.com/api/v1/secrets/rotate \
  -H "Content-Type: application/json" \
  -d '{"keyType": "service_account_key", "accountId": "kairo-runner"}'
```

## Monitoring & Maintenance

### View Logs

```bash
# View Cloud Run logs
gcloud logging read "resource.type=cloud_run_revision AND resource.labels.service_name=kairo-assessment-api" \
  --limit=50 --format=json

# Stream logs in real-time
gcloud alpha logging tail "resource.type=cloud_run_revision"
```

### Check Metrics

```bash
# View current metrics
gcloud monitoring metrics-descriptors list --filter="metric.type:run.googleapis.com"

# Export metrics to CSV
gcloud monitoring time-series list \
  --filter='metric.type="run.googleapis.com/request_count"' \
  --format=csv
```

### Update Application

```bash
# Build and push new image
docker build -t gcr.io/YOUR_PROJECT_ID/kairo-eloqua-assessment:v2.0.0 .
docker push gcr.io/YOUR_PROJECT_ID/kairo-eloqua-assessment:v2.0.0

# Update Cloud Run with new image
gcloud run deploy kairo-assessment-api \
  --image gcr.io/YOUR_PROJECT_ID/kairo-eloqua-assessment:v2.0.0 \
  --region us-central1
```

## Scaling Configuration

### Manual Scaling

```bash
# Update minimum instances
gcloud run services update kairo-assessment-api \
  --min-instances=2 \
  --region us-central1

# Update maximum instances
gcloud run services update kairo-assessment-api \
  --max-instances=200 \
  --region us-central1
```

### Update via Terraform

```hcl
# Edit terraform.tfvars
cloud_run_min_instances = 2
cloud_run_max_instances = 200

# Apply changes
terraform apply
```

## Disaster Recovery

### Backup BigQuery Data

```bash
# Export dataset to Cloud Storage
bq extract --destination_format=AVRO \
  eloqua_assessment.assets \
  gs://YOUR_BACKUP_BUCKET/backup/assets*.avro

# Schedule automated backups
gcloud scheduler jobs create bigquery-transfer \
  backup-eloqua-assessment \
  --schedule="0 2 * * *" \
  --location=us-central1
```

### Restore from Backup

```bash
# Restore BigQuery table
bq load --source_format=AVRO \
  eloqua_assessment.assets_restored \
  gs://YOUR_BACKUP_BUCKET/backup/assets*.avro
```

## Destroy Infrastructure

**WARNING**: This will delete all resources and data!

```bash
# Preview what will be destroyed
terraform plan -destroy

# Destroy all resources
terraform destroy

# Force destroy (skip confirmation)
terraform destroy -auto-approve
```

## Troubleshooting

### Common Issues

1. **Authentication Error**
   ```bash
   gcloud auth application-default login
   gcloud config set project YOUR_PROJECT_ID
   ```

2. **API Not Enabled**
   ```bash
   gcloud services enable SERVICE_NAME.googleapis.com
   ```

3. **Insufficient Permissions**
   ```bash
   gcloud projects add-iam-policy-binding YOUR_PROJECT_ID \
     --member="user:your-email@example.com" \
     --role="roles/owner"
   ```

4. **Docker Push Failed**
   ```bash
   gcloud auth configure-docker
   docker tag IMAGE_ID gcr.io/YOUR_PROJECT_ID/IMAGE_NAME:TAG
   ```

### Debug Terraform

```bash
# Enable detailed logging
export TF_LOG=DEBUG
terraform apply

# Validate configuration
terraform validate

# Format code
terraform fmt -recursive
```

## Cost Optimization

### Estimate Costs

```bash
# Use Google Cloud Pricing Calculator
# https://cloud.google.com/products/calculator

# Typical monthly costs:
# - Cloud Run: $50-200 (depends on traffic)
# - BigQuery: $20-100 (storage + queries)
# - Cloud Build: $10-50 (build minutes)
# - Monitoring: $10-30
# - Total: ~$100-400/month
```

### Cost Reduction Tips

1. **Reduce minimum instances** during low traffic
2. **Set BigQuery partition expiration** for old data
3. **Use committed use discounts** for predictable workloads
4. **Enable budget alerts** in GCP Console

## Security Best Practices

1. **Enable VPC Service Controls**
2. **Use Workload Identity** for service accounts
3. **Implement Binary Authorization** for containers
4. **Enable Cloud Security Command Center**
5. **Regular security scanning** with Cloud Security Scanner
6. **Audit logs** retention and monitoring

## Support

For issues or questions:
1. Check logs in Cloud Console
2. Review Terraform state: `terraform show`
3. Contact support with output from: `terraform output`

## Additional Resources

- [Cloud Run Documentation](https://cloud.google.com/run/docs)
- [Terraform GCP Provider](https://registry.terraform.io/providers/hashicorp/google/latest/docs)
- [BigQuery Best Practices](https://cloud.google.com/bigquery/docs/best-practices)
- [GCP Security Best Practices](https://cloud.google.com/security/best-practices)