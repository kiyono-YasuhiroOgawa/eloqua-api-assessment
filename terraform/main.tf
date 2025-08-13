# Terraform configuration for Kairo Eloqua Assessment System
terraform {
  required_version = ">= 1.0"
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 5.0"
    }
  }
}

# Configure the Google Cloud Provider
provider "google" {
  project = var.project_id
  region  = var.region
}

# Enable required APIs
resource "google_project_service" "apis" {
  for_each = toset([
    "cloudbuild.googleapis.com",
    "run.googleapis.com",
    "cloudfunctions.googleapis.com",
    "bigquery.googleapis.com",
    "storage.googleapis.com",
    "secretmanager.googleapis.com",
    "cloudkms.googleapis.com",
    "dlp.googleapis.com",
    "logging.googleapis.com",
    "monitoring.googleapis.com",
    "cloudscheduler.googleapis.com",
    "iam.googleapis.com"
  ])

  service = each.value
  disable_dependent_services = false
}

# VPC Network for secure communication
resource "google_compute_network" "kairo_vpc" {
  name                    = "kairo-vpc"
  auto_create_subnetworks = false
  depends_on             = [google_project_service.apis]
}

# Subnet for Cloud Run and other services
resource "google_compute_subnetwork" "kairo_subnet" {
  name          = "kairo-subnet"
  ip_cidr_range = "10.0.0.0/24"
  region        = var.region
  network       = google_compute_network.kairo_vpc.id

  private_ip_google_access = true
}

# Cloud KMS key ring for encryption
resource "google_kms_key_ring" "kairo_keyring" {
  name       = "kairo-keyring"
  location   = var.region
  depends_on = [google_project_service.apis]
}

# KMS key for BigQuery encryption
resource "google_kms_crypto_key" "bigquery_key" {
  name     = "bigquery-key"
  key_ring = google_kms_key_ring.kairo_keyring.id

  lifecycle {
    prevent_destroy = true
  }
}

# Service Account for Cloud Run services
resource "google_service_account" "kairo_runner" {
  account_id   = "kairo-runner"
  display_name = "Kairo Service Runner"
  description  = "Service account for Kairo assessment services"
}

# Service Account for data processing
resource "google_service_account" "kairo_processor" {
  account_id   = "kairo-processor"
  display_name = "Kairo Data Processor"
  description  = "Service account for data processing and BigQuery operations"
}

# IAM roles for runner service account
resource "google_project_iam_member" "runner_roles" {
  for_each = toset([
    "roles/secretmanager.secretAccessor",
    "roles/storage.objectViewer",
    "roles/logging.logWriter",
    "roles/monitoring.metricWriter"
  ])

  role    = each.value
  member  = "serviceAccount:${google_service_account.kairo_runner.email}"
  project = var.project_id
}

# IAM roles for processor service account
resource "google_project_iam_member" "processor_roles" {
  for_each = toset([
    "roles/bigquery.dataEditor",
    "roles/bigquery.jobUser",
    "roles/storage.objectAdmin",
    "roles/dlp.reader",
    "roles/secretmanager.secretAccessor",
    "roles/logging.logWriter"
  ])

  role    = each.value
  member  = "serviceAccount:${google_service_account.kairo_processor.email}"
  project = var.project_id
}

# Cloud Storage bucket for temporary data
resource "google_storage_bucket" "kairo_temp" {
  name     = "${var.project_id}-kairo-temp"
  location = var.region

  versioning {
    enabled = true
  }

  lifecycle_rule {
    condition {
      age = 7
    }
    action {
      type = "Delete"
    }
  }

  encryption {
    default_kms_key_name = google_kms_crypto_key.bigquery_key.id
  }

  depends_on = [google_project_service.apis]
}

# BigQuery dataset for assessment data
resource "google_bigquery_dataset" "eloqua_assessment" {
  dataset_id                 = "eloqua_assessment"
  friendly_name             = "Eloqua Assessment Data"
  description               = "Dataset for storing Eloqua assessment results"
  location                  = var.region
  delete_contents_on_destroy = false

  default_encryption_configuration {
    kms_key_name = google_kms_crypto_key.bigquery_key.id
  }

  depends_on = [google_project_service.apis]
}

# Variables
variable "project_id" {
  description = "The GCP project ID"
  type        = string
}

variable "region" {
  description = "The GCP region"
  type        = string
  default     = "us-central1"
}

# Outputs
output "vpc_network" {
  value = google_compute_network.kairo_vpc.name
}

output "subnet" {
  value = google_compute_subnetwork.kairo_subnet.name
}

output "bigquery_dataset" {
  value = google_bigquery_dataset.eloqua_assessment.dataset_id
}

output "storage_bucket" {
  value = google_storage_bucket.kairo_temp.name
}

output "kms_key" {
  value = google_kms_crypto_key.bigquery_key.id
}