# Application URLs and endpoints
output "application_url" {
  description = "The URL of the deployed application"
  value       = google_cloud_run_service.kairo_api.status[0].url
}

output "api_endpoint" {
  description = "API endpoint URL"
  value       = "${google_cloud_run_service.kairo_api.status[0].url}/api/v1"
}

# Service Account information
output "runner_service_account" {
  description = "Email of the runner service account"
  value       = google_service_account.kairo_runner.email
}

output "processor_service_account" {
  description = "Email of the processor service account"
  value       = google_service_account.kairo_processor.email
}

# Network information
output "vpc_network_name" {
  description = "Name of the VPC network"
  value       = google_compute_network.kairo_vpc.name
}

output "vpc_network_id" {
  description = "ID of the VPC network"
  value       = google_compute_network.kairo_vpc.id
}

output "subnet_name" {
  description = "Name of the subnet"
  value       = google_compute_subnetwork.kairo_subnet.name
}

output "vpc_connector_name" {
  description = "Name of the VPC connector"
  value       = google_vpc_access_connector.kairo_connector.name
}

# Storage information
output "storage_bucket_name" {
  description = "Name of the storage bucket"
  value       = google_storage_bucket.kairo_temp.name
}

output "storage_bucket_url" {
  description = "URL of the storage bucket"
  value       = google_storage_bucket.kairo_temp.url
}

# BigQuery information
output "bigquery_dataset_id" {
  description = "BigQuery dataset ID"
  value       = google_bigquery_dataset.eloqua_assessment.dataset_id
}

output "bigquery_tables" {
  description = "List of BigQuery tables"
  value = {
    assets          = google_bigquery_table.assets.table_id
    data_structures = google_bigquery_table.data_structures.table_id
    assessment_jobs = google_bigquery_table.assessment_jobs.table_id
    audit_logs      = google_bigquery_table.audit_logs.table_id
  }
}

# Security information
output "kms_keyring_name" {
  description = "Name of the KMS keyring"
  value       = google_kms_key_ring.kairo_keyring.name
}

output "kms_crypto_key_id" {
  description = "ID of the KMS crypto key"
  value       = google_kms_crypto_key.bigquery_key.id
}

# Secret Manager information
output "secret_names" {
  description = "Names of created secrets"
  value = {
    eloqua_client_id     = google_secret_manager_secret.eloqua_client_id.secret_id
    eloqua_client_secret = google_secret_manager_secret.eloqua_client_secret.secret_id
    eloqua_access_token  = google_secret_manager_secret.eloqua_access_token.secret_id
    eloqua_refresh_token = google_secret_manager_secret.eloqua_refresh_token.secret_id
    eloqua_config        = google_secret_manager_secret.eloqua_config.secret_id
    oauth_config         = google_secret_manager_secret.oauth_config.secret_id
  }
}

# Policy tags for data classification
output "policy_tags" {
  description = "Data classification policy tags"
  value = {
    public       = google_data_catalog_policy_tag.public.name
    internal     = google_data_catalog_policy_tag.internal.name
    confidential = google_data_catalog_policy_tag.confidential.name
    restricted   = google_data_catalog_policy_tag.restricted.name
    pii          = google_data_catalog_policy_tag.pii.name
  }
}

# Cloud Armor security policy
output "security_policy_name" {
  description = "Name of the Cloud Armor security policy"
  value       = google_compute_security_policy.kairo_security_policy.name
}

# Deployment information
output "deployment_info" {
  description = "Deployment configuration summary"
  value = {
    project_id   = var.project_id
    region       = var.region
    environment  = var.environment
    docker_image = "${var.docker_registry}/${var.project_id}/${var.app_name}:${var.docker_image_tag}"
  }
}