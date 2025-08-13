# Cloud Build configuration for CI/CD

# Cloud Build trigger for main branch
resource "google_cloudbuild_trigger" "deploy_main" {
  name        = "deploy-${var.app_name}-main"
  description = "Deploy to production on push to main branch"

  github {
    owner = var.github_owner
    name  = var.github_repo
    push {
      branch = "^main$"
    }
  }

  build {
    # Step 1: Build Docker image
    step {
      name = "gcr.io/cloud-builders/docker"
      args = [
        "build",
        "-t", "${var.docker_registry}/${var.project_id}/${var.app_name}:$SHORT_SHA",
        "-t", "${var.docker_registry}/${var.project_id}/${var.app_name}:latest",
        "-f", "Dockerfile",
        "."
      ]
    }

    # Step 2: Push Docker image to registry
    step {
      name = "gcr.io/cloud-builders/docker"
      args = [
        "push",
        "--all-tags",
        "${var.docker_registry}/${var.project_id}/${var.app_name}"
      ]
    }

    # Step 3: Run security scan on image
    step {
      name = "gcr.io/cloud-builders/gcloud"
      args = [
        "container",
        "images",
        "scan",
        "${var.docker_registry}/${var.project_id}/${var.app_name}:$SHORT_SHA"
      ]
    }

    # Step 4: Deploy to Cloud Run
    step {
      name = "gcr.io/google.com/cloudsdktool/cloud-sdk"
      entrypoint = "gcloud"
      args = [
        "run",
        "deploy",
        google_cloud_run_service.kairo_api.name,
        "--image", "${var.docker_registry}/${var.project_id}/${var.app_name}:$SHORT_SHA",
        "--region", var.region,
        "--platform", "managed",
        "--no-traffic"
      ]
    }

    # Step 5: Run smoke tests
    step {
      name = "gcr.io/cloud-builders/npm"
      entrypoint = "bash"
      args = [
        "-c",
        "npm install && npm run test:smoke"
      ]
      env = [
        "API_URL=${google_cloud_run_service.kairo_api.status[0].url}"
      ]
    }

    # Step 6: Gradual traffic migration
    step {
      name = "gcr.io/google.com/cloudsdktool/cloud-sdk"
      entrypoint = "bash"
      args = [
        "-c",
        <<-EOF
        # Migrate traffic gradually
        for PERCENT in 10 25 50 75 100; do
          gcloud run services update-traffic ${google_cloud_run_service.kairo_api.name} \
            --to-revisions=LATEST=$${PERCENT} \
            --region=${var.region}
          
          # Wait and monitor for errors
          sleep 60
          
          # Check error rate (simplified - implement actual monitoring)
          ERROR_RATE=$$(gcloud logging read "resource.type=cloud_run_revision AND severity>=ERROR" \
            --limit=10 --format="value(timestamp)" | wc -l)
          
          if [ $${ERROR_RATE} -gt 5 ]; then
            echo "High error rate detected, rolling back..."
            gcloud run services update-traffic ${google_cloud_run_service.kairo_api.name} \
              --to-revisions=LATEST=0 \
              --region=${var.region}
            exit 1
          fi
        done
        EOF
      ]
    }

    # Build configuration
    options {
      logging         = "CLOUD_LOGGING_ONLY"
      machine_type    = "E2_HIGHCPU_8"
      disk_size_gb    = 100
      substitution_option = "ALLOW_LOOSE"
    }

    timeout = "1200s"

    # Tags for filtering builds
    tags = ["production", "main-branch", var.app_name]
  }

  # Include/exclude files
  included_files = [
    "src/**",
    "package*.json",
    "Dockerfile",
    "tsconfig.json"
  ]

  ignored_files = [
    "**/*.md",
    "**/*.test.ts",
    "**/*.spec.ts",
    "docs/**"
  ]
}

# Cloud Build trigger for develop branch
resource "google_cloudbuild_trigger" "deploy_develop" {
  name        = "deploy-${var.app_name}-develop"
  description = "Deploy to staging on push to develop branch"

  github {
    owner = var.github_owner
    name  = var.github_repo
    push {
      branch = "^develop$"
    }
  }

  build {
    # Similar steps but deploy to staging environment
    step {
      name = "gcr.io/cloud-builders/docker"
      args = [
        "build",
        "-t", "${var.docker_registry}/${var.project_id}/${var.app_name}-staging:$SHORT_SHA",
        "-t", "${var.docker_registry}/${var.project_id}/${var.app_name}-staging:latest",
        "-f", "Dockerfile",
        "."
      ]
    }

    step {
      name = "gcr.io/cloud-builders/docker"
      args = [
        "push",
        "--all-tags",
        "${var.docker_registry}/${var.project_id}/${var.app_name}-staging"
      ]
    }

    options {
      logging      = "CLOUD_LOGGING_ONLY"
      machine_type = "E2_HIGHCPU_8"
    }

    timeout = "900s"
    tags    = ["staging", "develop-branch", var.app_name]
  }
}

# Cloud Build service account permissions
resource "google_project_iam_member" "cloudbuild_run_admin" {
  project = var.project_id
  role    = "roles/run.admin"
  member  = "serviceAccount:${data.google_project.project.number}@cloudbuild.gserviceaccount.com"
}

resource "google_project_iam_member" "cloudbuild_sa_user" {
  project = var.project_id
  role    = "roles/iam.serviceAccountUser"
  member  = "serviceAccount:${data.google_project.project.number}@cloudbuild.gserviceaccount.com"
}

# Artifact Registry for Docker images
resource "google_artifact_registry_repository" "docker_repo" {
  location      = var.region
  repository_id = "${var.app_name}-docker"
  description   = "Docker repository for ${var.app_name}"
  format        = "DOCKER"

  cleanup_policies {
    id     = "keep-recent-versions"
    action = "KEEP"
    
    most_recent_versions {
      keep_count = 10
    }
  }

  cleanup_policies {
    id     = "delete-old-versions"
    action = "DELETE"
    
    condition {
      older_than = "2592000s" # 30 days
    }
  }
}

# Data source for project information
data "google_project" "project" {
  project_id = var.project_id
}

# Variables for Cloud Build
variable "github_owner" {
  description = "GitHub repository owner"
  type        = string
  default     = "your-github-org"
}

variable "github_repo" {
  description = "GitHub repository name"
  type        = string
  default     = "eloqua-api-assessment"
}