# Core project variables
variable "project_id" {
  description = "The GCP project ID"
  type        = string
}

variable "region" {
  description = "The GCP region for resources"
  type        = string
  default     = "us-central1"
}

variable "zone" {
  description = "The GCP zone for zonal resources"
  type        = string
  default     = "us-central1-a"
}

variable "environment" {
  description = "Environment name (dev, staging, prod)"
  type        = string
  default     = "prod"
}

# Application configuration
variable "app_name" {
  description = "Application name"
  type        = string
  default     = "kairo-eloqua-assessment"
}

variable "domain_name" {
  description = "Domain name for the application"
  type        = string
  default     = "kairo-assessment.example.com"
}

# Docker image configuration
variable "docker_image_tag" {
  description = "Docker image tag to deploy"
  type        = string
  default     = "latest"
}

variable "docker_registry" {
  description = "Docker registry URL"
  type        = string
  default     = "gcr.io"
}

# Eloqua OAuth configuration
variable "eloqua_client_id" {
  description = "Eloqua OAuth Client ID"
  type        = string
  sensitive   = true
}

variable "eloqua_client_secret" {
  description = "Eloqua OAuth Client Secret"
  type        = string
  sensitive   = true
}

variable "eloqua_base_url" {
  description = "Eloqua base URL"
  type        = string
  default     = "https://login.eloqua.com"
}

variable "eloqua_api_base_url" {
  description = "Eloqua API base URL"
  type        = string
  default     = "https://secure.p01.eloqua.com"
}

# Cloud Run configuration
variable "cloud_run_min_instances" {
  description = "Minimum number of Cloud Run instances"
  type        = number
  default     = 1
}

variable "cloud_run_max_instances" {
  description = "Maximum number of Cloud Run instances"
  type        = number
  default     = 100
}

variable "cloud_run_cpu" {
  description = "CPU allocation for Cloud Run"
  type        = string
  default     = "2"
}

variable "cloud_run_memory" {
  description = "Memory allocation for Cloud Run"
  type        = string
  default     = "4Gi"
}

variable "cloud_run_timeout" {
  description = "Cloud Run request timeout in seconds"
  type        = number
  default     = 300
}

# Security configuration
variable "allowed_origins" {
  description = "Allowed CORS origins"
  type        = list(string)
  default     = ["https://kairo-assessment.example.com"]
}

variable "allowed_ip_ranges" {
  description = "Allowed IP ranges for access"
  type        = list(string)
  default     = ["0.0.0.0/0"]
}

variable "enable_cloud_armor" {
  description = "Enable Cloud Armor DDoS protection"
  type        = bool
  default     = true
}

# BigQuery configuration
variable "bigquery_dataset_location" {
  description = "BigQuery dataset location"
  type        = string
  default     = "US"
}

variable "bigquery_retention_days" {
  description = "Data retention period in days"
  type        = number
  default     = 90
}

# Monitoring configuration
variable "enable_monitoring" {
  description = "Enable monitoring and alerting"
  type        = bool
  default     = true
}

variable "alert_email" {
  description = "Email address for alerts"
  type        = string
  default     = ""
}

# Backup configuration
variable "enable_backup" {
  description = "Enable automated backups"
  type        = bool
  default     = true
}

variable "backup_schedule" {
  description = "Backup schedule in cron format"
  type        = string
  default     = "0 2 * * *" # Daily at 2 AM
}

# Organization configuration
variable "organization_domain" {
  description = "Organization domain for IAM groups"
  type        = string
  default     = "example.com"
}

# Labels for resource organization
variable "labels" {
  description = "Labels to apply to all resources"
  type        = map(string)
  default = {
    app         = "kairo-eloqua-assessment"
    environment = "production"
    managed_by  = "terraform"
  }
}