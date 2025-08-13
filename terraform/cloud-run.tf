# Cloud Run service for Kairo Assessment API
resource "google_cloud_run_service" "kairo_api" {
  name     = "kairo-assessment-api"
  location = var.region

  template {
    metadata {
      annotations = {
        "autoscaling.knative.dev/maxScale"         = "100"
        "autoscaling.knative.dev/minScale"         = "1"
        "run.googleapis.com/vpc-access-connector"  = google_vpc_access_connector.kairo_connector.name
        "run.googleapis.com/execution-environment" = "gen2"
        "run.googleapis.com/cpu-throttling"        = "false"
      }
    }

    spec {
      service_account_name = google_service_account.kairo_runner.email
      
      containers {
        image = "gcr.io/${var.project_id}/kairo-assessment:latest"
        
        ports {
          container_port = 8080
          name          = "http1"
        }

        resources {
          limits = {
            cpu    = "2"
            memory = "4Gi"
          }
          requests = {
            cpu    = "1"
            memory = "2Gi"
          }
        }

        env {
          name  = "NODE_ENV"
          value = "production"
        }

        env {
          name  = "GOOGLE_CLOUD_PROJECT"
          value = var.project_id
        }

        env {
          name  = "LOG_LEVEL"
          value = "info"
        }

        env {
          name = "ELOQUA_BASE_URL"
          value_from {
            secret_key_ref {
              name = google_secret_manager_secret.eloqua_config.secret_id
              key  = "base_url"
            }
          }
        }

        env {
          name = "OAUTH_REDIRECT_URI"
          value_from {
            secret_key_ref {
              name = google_secret_manager_secret.oauth_config.secret_id
              key  = "redirect_uri"
            }
          }
        }

        # Security environment variables
        env {
          name  = "ALLOWED_ORIGINS"
          value = "https://${var.domain_name}"
        }

        startup_probe {
          http_get {
            path = "/health"
            port = 8080
          }
          initial_delay_seconds = 10
          timeout_seconds       = 5
          period_seconds        = 10
          failure_threshold     = 3
        }

        liveness_probe {
          http_get {
            path = "/health"
            port = 8080
          }
          initial_delay_seconds = 30
          timeout_seconds       = 5
          period_seconds        = 30
          failure_threshold     = 3
        }
      }

      timeout_seconds = 300
    }
  }

  traffic {
    percent         = 100
    latest_revision = true
  }

  depends_on = [
    google_project_service.apis,
    google_secret_manager_secret_version.eloqua_client_id,
    google_secret_manager_secret_version.eloqua_client_secret
  ]
}

# VPC Access Connector for secure networking
resource "google_vpc_access_connector" "kairo_connector" {
  name          = "kairo-connector"
  region        = var.region
  ip_cidr_range = "10.8.0.0/28"
  network       = google_compute_network.kairo_vpc.name
  
  depends_on = [google_project_service.apis]
}

# Secret Manager secrets for configuration
resource "google_secret_manager_secret" "eloqua_client_id" {
  secret_id = "eloqua-client-id"
  
  replication {
    automatic = true
  }

  depends_on = [google_project_service.apis]
}

resource "google_secret_manager_secret" "eloqua_client_secret" {
  secret_id = "eloqua-client-secret"
  
  replication {
    automatic = true
  }

  depends_on = [google_project_service.apis]
}

resource "google_secret_manager_secret" "eloqua_access_token" {
  secret_id = "eloqua-access-token"
  
  replication {
    automatic = true
  }

  depends_on = [google_project_service.apis]
}

resource "google_secret_manager_secret" "eloqua_refresh_token" {
  secret_id = "eloqua-refresh-token"
  
  replication {
    automatic = true
  }

  depends_on = [google_project_service.apis]
}

resource "google_secret_manager_secret" "eloqua_config" {
  secret_id = "eloqua-config"
  
  replication {
    automatic = true
  }

  depends_on = [google_project_service.apis]
}

resource "google_secret_manager_secret" "oauth_config" {
  secret_id = "oauth-config"
  
  replication {
    automatic = true
  }

  depends_on = [google_project_service.apis]
}

# Secret versions (to be updated manually or via CI/CD)
resource "google_secret_manager_secret_version" "eloqua_client_id" {
  secret      = google_secret_manager_secret.eloqua_client_id.id
  secret_data = var.eloqua_client_id
}

resource "google_secret_manager_secret_version" "eloqua_client_secret" {
  secret      = google_secret_manager_secret.eloqua_client_secret.id
  secret_data = var.eloqua_client_secret
}

resource "google_secret_manager_secret_version" "eloqua_config" {
  secret = google_secret_manager_secret.eloqua_config.id
  secret_data = jsonencode({
    base_url     = "https://login.eloqua.com"
    api_base_url = "https://secure.p01.eloqua.com/api/REST/2.0"
  })
}

resource "google_secret_manager_secret_version" "oauth_config" {
  secret = google_secret_manager_secret.oauth_config.id
  secret_data = jsonencode({
    redirect_uri = "https://${var.domain_name}/auth/callback"
  })
}

# Cloud Run IAM for public access (with appropriate security measures)
resource "google_cloud_run_service_iam_binding" "kairo_api_public" {
  location = google_cloud_run_service.kairo_api.location
  project  = google_cloud_run_service.kairo_api.project
  service  = google_cloud_run_service.kairo_api.name
  role     = "roles/run.invoker"
  
  members = [
    "allUsers"
  ]
}

# Cloud Armor security policy
resource "google_compute_security_policy" "kairo_security_policy" {
  name = "kairo-security-policy"

  rule {
    action   = "allow"
    priority = "1000"
    match {
      versioned_expr = "SRC_IPS_V1"
      config {
        src_ip_ranges = ["*"]
      }
    }
    description = "Default allow rule"
  }

  rule {
    action   = "deny(403)"
    priority = "2000"
    match {
      expr {
        expression = "origin.region_code != 'US' && origin.region_code != 'CA'"
      }
    }
    description = "Deny access from outside US/Canada"
  }

  rule {
    action   = "rate_based_ban"
    priority = "2001"
    match {
      versioned_expr = "SRC_IPS_V1"
      config {
        src_ip_ranges = ["*"]
      }
    }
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
    description = "Rate limiting rule"
  }
}

# Variables for Cloud Run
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

variable "domain_name" {
  description = "Domain name for the application"
  type        = string
  default     = "kairo-assessment.example.com"
}

# Outputs
output "cloud_run_url" {
  value = google_cloud_run_service.kairo_api.status[0].url
}

output "vpc_connector" {
  value = google_vpc_access_connector.kairo_connector.name
}