# Monitoring and alerting configuration

# Create notification channel for alerts
resource "google_monitoring_notification_channel" "email" {
  count        = var.enable_monitoring && var.alert_email != "" ? 1 : 0
  display_name = "Email Notification Channel"
  type         = "email"
  
  labels = {
    email_address = var.alert_email
  }
}

# Uptime check for Cloud Run service
resource "google_monitoring_uptime_check_config" "api_health" {
  count        = var.enable_monitoring ? 1 : 0
  display_name = "${var.app_name} API Health Check"
  timeout      = "10s"
  period       = "60s"

  http_check {
    path         = "/health"
    port         = "443"
    use_ssl      = true
    validate_ssl = true
  }

  monitored_resource {
    type = "uptime_url"
    labels = {
      host       = replace(google_cloud_run_service.kairo_api.status[0].url, "https://", "")
      project_id = var.project_id
    }
  }
}

# Alert policy for high error rate
resource "google_monitoring_alert_policy" "error_rate" {
  count        = var.enable_monitoring ? 1 : 0
  display_name = "${var.app_name} High Error Rate"
  combiner     = "OR"

  conditions {
    display_name = "Error rate exceeds 5%"
    
    condition_threshold {
      filter          = "resource.type=\"cloud_run_revision\" AND metric.type=\"run.googleapis.com/request_count\" AND resource.labels.service_name=\"${google_cloud_run_service.kairo_api.name}\""
      duration        = "300s"
      comparison      = "COMPARISON_GT"
      threshold_value = 0.05

      aggregations {
        alignment_period     = "60s"
        per_series_aligner   = "ALIGN_RATE"
        cross_series_reducer = "REDUCE_SUM"
        group_by_fields      = ["resource.label.service_name"]
      }
    }
  }

  notification_channels = var.enable_monitoring && var.alert_email != "" ? [
    google_monitoring_notification_channel.email[0].id
  ] : []

  alert_strategy {
    auto_close = "1800s"
  }
}

# Alert policy for high latency
resource "google_monitoring_alert_policy" "latency" {
  count        = var.enable_monitoring ? 1 : 0
  display_name = "${var.app_name} High Latency"
  combiner     = "OR"

  conditions {
    display_name = "Request latency exceeds 5 seconds"
    
    condition_threshold {
      filter          = "resource.type=\"cloud_run_revision\" AND metric.type=\"run.googleapis.com/request_latencies\" AND resource.labels.service_name=\"${google_cloud_run_service.kairo_api.name}\""
      duration        = "300s"
      comparison      = "COMPARISON_GT"
      threshold_value = 5000 # milliseconds

      aggregations {
        alignment_period     = "60s"
        per_series_aligner   = "ALIGN_PERCENTILE_95"
        cross_series_reducer = "REDUCE_MAX"
        group_by_fields      = ["resource.label.service_name"]
      }
    }
  }

  notification_channels = var.enable_monitoring && var.alert_email != "" ? [
    google_monitoring_notification_channel.email[0].id
  ] : []
}

# Alert policy for high memory usage
resource "google_monitoring_alert_policy" "memory_usage" {
  count        = var.enable_monitoring ? 1 : 0
  display_name = "${var.app_name} High Memory Usage"
  combiner     = "OR"

  conditions {
    display_name = "Memory usage exceeds 90%"
    
    condition_threshold {
      filter          = "resource.type=\"cloud_run_revision\" AND metric.type=\"run.googleapis.com/container/memory/utilizations\" AND resource.labels.service_name=\"${google_cloud_run_service.kairo_api.name}\""
      duration        = "300s"
      comparison      = "COMPARISON_GT"
      threshold_value = 0.9

      aggregations {
        alignment_period     = "60s"
        per_series_aligner   = "ALIGN_MAX"
        cross_series_reducer = "REDUCE_MAX"
        group_by_fields      = ["resource.label.service_name"]
      }
    }
  }

  notification_channels = var.enable_monitoring && var.alert_email != "" ? [
    google_monitoring_notification_channel.email[0].id
  ] : []
}

# Alert policy for BigQuery errors
resource "google_monitoring_alert_policy" "bigquery_errors" {
  count        = var.enable_monitoring ? 1 : 0
  display_name = "${var.app_name} BigQuery Errors"
  combiner     = "OR"

  conditions {
    display_name = "BigQuery job failures"
    
    condition_threshold {
      filter          = "resource.type=\"bigquery_project\" AND metric.type=\"bigquery.googleapis.com/job/num_failed_jobs\""
      duration        = "60s"
      comparison      = "COMPARISON_GT"
      threshold_value = 5

      aggregations {
        alignment_period   = "60s"
        per_series_aligner = "ALIGN_RATE"
      }
    }
  }

  notification_channels = var.enable_monitoring && var.alert_email != "" ? [
    google_monitoring_notification_channel.email[0].id
  ] : []
}

# Custom dashboard
resource "google_monitoring_dashboard" "main" {
  count          = var.enable_monitoring ? 1 : 0
  dashboard_json = jsonencode({
    displayName = "${var.app_name} Dashboard"
    mosaicLayout = {
      columns = 12
      tiles = [
        {
          width  = 6
          height = 4
          widget = {
            title = "Request Rate"
            xyChart = {
              dataSets = [{
                timeSeriesQuery = {
                  timeSeriesFilter = {
                    filter = "resource.type=\"cloud_run_revision\" AND metric.type=\"run.googleapis.com/request_count\" AND resource.labels.service_name=\"${google_cloud_run_service.kairo_api.name}\""
                  }
                }
                plotType = "LINE"
              }]
            }
          }
        },
        {
          xPos   = 6
          width  = 6
          height = 4
          widget = {
            title = "Request Latency (95th percentile)"
            xyChart = {
              dataSets = [{
                timeSeriesQuery = {
                  timeSeriesFilter = {
                    filter = "resource.type=\"cloud_run_revision\" AND metric.type=\"run.googleapis.com/request_latencies\" AND resource.labels.service_name=\"${google_cloud_run_service.kairo_api.name}\""
                    aggregation = {
                      alignmentPeriod  = "60s"
                      perSeriesAligner = "ALIGN_PERCENTILE_95"
                    }
                  }
                }
                plotType = "LINE"
              }]
            }
          }
        },
        {
          yPos   = 4
          width  = 6
          height = 4
          widget = {
            title = "Memory Usage"
            xyChart = {
              dataSets = [{
                timeSeriesQuery = {
                  timeSeriesFilter = {
                    filter = "resource.type=\"cloud_run_revision\" AND metric.type=\"run.googleapis.com/container/memory/utilizations\" AND resource.labels.service_name=\"${google_cloud_run_service.kairo_api.name}\""
                  }
                }
                plotType = "LINE"
              }]
            }
          }
        },
        {
          xPos   = 6
          yPos   = 4
          width  = 6
          height = 4
          widget = {
            title = "CPU Usage"
            xyChart = {
              dataSets = [{
                timeSeriesQuery = {
                  timeSeriesFilter = {
                    filter = "resource.type=\"cloud_run_revision\" AND metric.type=\"run.googleapis.com/container/cpu/utilizations\" AND resource.labels.service_name=\"${google_cloud_run_service.kairo_api.name}\""
                  }
                }
                plotType = "LINE"
              }]
            }
          }
        },
        {
          yPos   = 8
          width  = 12
          height = 4
          widget = {
            title = "Error Logs"
            logsPanel = {
              filter = "resource.type=\"cloud_run_revision\" AND resource.labels.service_name=\"${google_cloud_run_service.kairo_api.name}\" AND severity>=ERROR"
            }
          }
        }
      ]
    }
  })
}

# Log-based metrics
resource "google_logging_metric" "api_errors" {
  count       = var.enable_monitoring ? 1 : 0
  name        = "${var.app_name}_api_errors"
  description = "Count of API errors"
  filter      = "resource.type=\"cloud_run_revision\" AND resource.labels.service_name=\"${google_cloud_run_service.kairo_api.name}\" AND severity>=ERROR"

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
    labels {
      key         = "error_type"
      value_type  = "STRING"
      description = "Type of error"
    }
  }

  label_extractors = {
    "error_type" = "EXTRACT(jsonPayload.error_type)"
  }
}

# Export monitoring configuration
output "monitoring_dashboard_url" {
  description = "URL to the monitoring dashboard"
  value       = var.enable_monitoring ? "https://console.cloud.google.com/monitoring/dashboards/custom/${google_monitoring_dashboard.main[0].id}?project=${var.project_id}" : "Monitoring disabled"
}

output "alert_policies" {
  description = "List of configured alert policies"
  value = var.enable_monitoring ? {
    error_rate    = try(google_monitoring_alert_policy.error_rate[0].name, "")
    latency       = try(google_monitoring_alert_policy.latency[0].name, "")
    memory_usage  = try(google_monitoring_alert_policy.memory_usage[0].name, "")
    bigquery_errors = try(google_monitoring_alert_policy.bigquery_errors[0].name, "")
  } : {}
}