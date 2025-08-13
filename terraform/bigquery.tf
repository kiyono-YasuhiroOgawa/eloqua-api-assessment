# BigQuery dataset and tables with column-level security

# BigQuery tables for assessment data
resource "google_bigquery_table" "assets" {
  dataset_id = google_bigquery_dataset.eloqua_assessment.dataset_id
  table_id   = "assets"

  time_partitioning {
    type  = "DAY"
    field = "extracted_at"
  }

  clustering = ["asset_type", "folder_path"]

  encryption_configuration {
    kms_key_name = google_kms_crypto_key.bigquery_key.id
  }

  schema = jsonencode([
    {
      name = "assessment_job_id"
      type = "STRING"
      mode = "REQUIRED"
    },
    {
      name = "asset_id"
      type = "STRING"
      mode = "REQUIRED"
    },
    {
      name = "asset_name"
      type = "STRING"
      mode = "NULLABLE"
    },
    {
      name = "asset_type"
      type = "STRING"
      mode = "REQUIRED"
    },
    {
      name = "folder_id"
      type = "STRING"
      mode = "NULLABLE"
    },
    {
      name = "folder_path"
      type = "STRING"
      mode = "NULLABLE"
    },
    {
      name = "created_at"
      type = "TIMESTAMP"
      mode = "NULLABLE"
    },
    {
      name = "updated_at"
      type = "TIMESTAMP"
      mode = "NULLABLE"
    },
    {
      name = "created_by"
      type = "STRING"
      mode = "NULLABLE"
      policyTags = [google_data_catalog_policy_tag.pii.name]
    },
    {
      name = "status"
      type = "STRING"
      mode = "NULLABLE"
    },
    {
      name = "metadata"
      type = "JSON"
      mode = "NULLABLE"
    },
    {
      name = "dependencies"
      type = "STRING"
      mode = "REPEATED"
    },
    {
      name = "data_classification"
      type = "STRING"
      mode = "NULLABLE"
    },
    {
      name = "privacy_tags"
      type = "STRING"
      mode = "REPEATED"
    },
    {
      name = "extracted_at"
      type = "TIMESTAMP"
      mode = "REQUIRED"
    }
  ])

  depends_on = [
    google_bigquery_dataset.eloqua_assessment,
    google_data_catalog_policy_tag.pii
  ]
}

resource "google_bigquery_table" "data_structures" {
  dataset_id = google_bigquery_dataset.eloqua_assessment.dataset_id
  table_id   = "data_structures"

  time_partitioning {
    type  = "DAY"
    field = "extracted_at"
  }

  encryption_configuration {
    kms_key_name = google_kms_crypto_key.bigquery_key.id
  }

  schema = jsonencode([
    {
      name = "assessment_job_id"
      type = "STRING"
      mode = "REQUIRED"
    },
    {
      name = "structure_id"
      type = "STRING"
      mode = "REQUIRED"
    },
    {
      name = "structure_type"
      type = "STRING"
      mode = "REQUIRED"
    },
    {
      name = "field_definitions"
      type = "JSON"
      mode = "NULLABLE"
    },
    {
      name = "relationships"
      type = "JSON"
      mode = "NULLABLE"
    },
    {
      name = "custom_objects"
      type = "JSON"
      mode = "NULLABLE"
    },
    {
      name = "data_classification"
      type = "STRING"
      mode = "NULLABLE"
    },
    {
      name = "extracted_at"
      type = "TIMESTAMP"
      mode = "REQUIRED"
    }
  ])
}

resource "google_bigquery_table" "assessment_jobs" {
  dataset_id = google_bigquery_dataset.eloqua_assessment.dataset_id
  table_id   = "assessment_jobs"

  encryption_configuration {
    kms_key_name = google_kms_crypto_key.bigquery_key.id
  }

  schema = jsonencode([
    {
      name = "job_id"
      type = "STRING"
      mode = "REQUIRED"
    },
    {
      name = "client_id"
      type = "STRING"
      mode = "REQUIRED"
      policyTags = [google_data_catalog_policy_tag.confidential.name]
    },
    {
      name = "status"
      type = "STRING"
      mode = "REQUIRED"
    },
    {
      name = "progress"
      type = "FLOAT"
      mode = "NULLABLE"
    },
    {
      name = "started_at"
      type = "TIMESTAMP"
      mode = "REQUIRED"
    },
    {
      name = "completed_at"
      type = "TIMESTAMP"
      mode = "NULLABLE"
    },
    {
      name = "asset_types"
      type = "STRING"
      mode = "REPEATED"
    },
    {
      name = "total_assets"
      type = "INTEGER"
      mode = "NULLABLE"
    },
    {
      name = "assets_processed"
      type = "INTEGER"
      mode = "NULLABLE"
    },
    {
      name = "errors"
      type = "JSON"
      mode = "NULLABLE"
    },
    {
      name = "configuration"
      type = "JSON"
      mode = "NULLABLE"
    },
    {
      name = "initiated_by"
      type = "STRING"
      mode = "NULLABLE"
      policyTags = [google_data_catalog_policy_tag.pii.name]
    }
  ])
}

# Audit log table
resource "google_bigquery_table" "audit_logs" {
  dataset_id = google_bigquery_dataset.eloqua_assessment.dataset_id
  table_id   = "audit_logs"

  time_partitioning {
    type              = "DAY"
    field             = "timestamp"
    expiration_ms     = 7776000000 # 90 days in milliseconds
  }

  encryption_configuration {
    kms_key_name = google_kms_crypto_key.bigquery_key.id
  }

  schema = jsonencode([
    {
      name = "log_id"
      type = "STRING"
      mode = "REQUIRED"
    },
    {
      name = "timestamp"
      type = "TIMESTAMP"
      mode = "REQUIRED"
    },
    {
      name = "user_id"
      type = "STRING"
      mode = "NULLABLE"
      policyTags = [google_data_catalog_policy_tag.pii.name]
    },
    {
      name = "action"
      type = "STRING"
      mode = "REQUIRED"
    },
    {
      name = "resource"
      type = "STRING"
      mode = "REQUIRED"
    },
    {
      name = "result"
      type = "STRING"
      mode = "REQUIRED"
    },
    {
      name = "ip_address"
      type = "STRING"
      mode = "NULLABLE"
      policyTags = [google_data_catalog_policy_tag.pii.name]
    },
    {
      name = "user_agent"
      type = "STRING"
      mode = "NULLABLE"
    },
    {
      name = "risk_score"
      type = "FLOAT"
      mode = "NULLABLE"
    },
    {
      name = "details"
      type = "JSON"
      mode = "NULLABLE"
    }
  ])
}

# Data Catalog taxonomy for policy tags
resource "google_data_catalog_taxonomy" "kairo_data_classification" {
  region               = var.region
  display_name         = "Kairo Data Classification"
  description          = "Data classification taxonomy for Kairo assessment system"
  activated_policy_types = ["FINE_GRAINED_ACCESS_CONTROL"]
}

# Policy tags for different classification levels
resource "google_data_catalog_policy_tag" "public" {
  taxonomy     = google_data_catalog_taxonomy.kairo_data_classification.id
  display_name = "Public"
  description  = "Data that can be publicly accessible"
}

resource "google_data_catalog_policy_tag" "internal" {
  taxonomy     = google_data_catalog_taxonomy.kairo_data_classification.id
  display_name = "Internal"
  description  = "Data for internal use only"
}

resource "google_data_catalog_policy_tag" "confidential" {
  taxonomy     = google_data_catalog_taxonomy.kairo_data_classification.id
  display_name = "Confidential"
  description  = "Confidential data with restricted access"
}

resource "google_data_catalog_policy_tag" "restricted" {
  taxonomy     = google_data_catalog_taxonomy.kairo_data_classification.id
  display_name = "Restricted"
  description  = "Highly restricted data"
}

resource "google_data_catalog_policy_tag" "pii" {
  taxonomy     = google_data_catalog_taxonomy.kairo_data_classification.id
  display_name = "PII"
  description  = "Personally Identifiable Information"
  parent_policy_tag = google_data_catalog_policy_tag.restricted.id
}

# IAM policies for column-level access control
resource "google_data_catalog_policy_tag_iam_binding" "pii_access" {
  policy_tag = google_data_catalog_policy_tag.pii.name
  role       = "roles/datacatalog.categoryFineGrainedReader"

  members = [
    "serviceAccount:${google_service_account.kairo_processor.email}",
    "group:kairo-data-analysts@${var.organization_domain}"
  ]
}

resource "google_data_catalog_policy_tag_iam_binding" "confidential_access" {
  policy_tag = google_data_catalog_policy_tag.confidential.name
  role       = "roles/datacatalog.categoryFineGrainedReader"

  members = [
    "serviceAccount:${google_service_account.kairo_processor.email}",
    "group:kairo-data-analysts@${var.organization_domain}",
    "group:kairo-business-users@${var.organization_domain}"
  ]
}

# Row-level security with BigQuery views
resource "google_bigquery_table" "assets_view_restricted" {
  dataset_id = google_bigquery_dataset.eloqua_assessment.dataset_id
  table_id   = "assets_view_restricted"

  view {
    query = <<EOF
SELECT
  assessment_job_id,
  asset_id,
  asset_name,
  asset_type,
  folder_path,
  created_at,
  updated_at,
  status,
  metadata,
  data_classification,
  extracted_at
FROM `${var.project_id}.${google_bigquery_dataset.eloqua_assessment.dataset_id}.assets`
WHERE data_classification IN ('PUBLIC', 'INTERNAL')
EOF
    use_legacy_sql = false
  }

  depends_on = [google_bigquery_table.assets]
}

resource "google_bigquery_table" "assets_view_full" {
  dataset_id = google_bigquery_dataset.eloqua_assessment.dataset_id
  table_id   = "assets_view_full"

  view {
    query = <<EOF
SELECT *
FROM `${var.project_id}.${google_bigquery_dataset.eloqua_assessment.dataset_id}.assets`
EOF
    use_legacy_sql = false
  }

  depends_on = [google_bigquery_table.assets]
}

# BigQuery routines for data masking
resource "google_bigquery_routine" "mask_email" {
  dataset_id      = google_bigquery_dataset.eloqua_assessment.dataset_id
  routine_id      = "mask_email"
  routine_type    = "SCALAR_FUNCTION"
  language        = "SQL"
  return_type     = "STRING"

  definition_body = <<EOF
CASE 
  WHEN email IS NULL THEN NULL
  WHEN email = '' THEN ''
  ELSE CONCAT(
    SUBSTR(email, 1, 2),
    '***@',
    REGEXP_EXTRACT(email, r'@(.+)')
  )
END
EOF

  arguments {
    name          = "email"
    argument_kind = "FIXED_TYPE"
    data_type     = jsonencode({"typeKind": "STRING"})
  }
}

resource "google_bigquery_routine" "mask_phone" {
  dataset_id      = google_bigquery_dataset.eloqua_assessment.dataset_id
  routine_id      = "mask_phone"
  routine_type    = "SCALAR_FUNCTION"
  language        = "SQL"
  return_type     = "STRING"

  definition_body = <<EOF
CASE 
  WHEN phone IS NULL THEN NULL
  WHEN phone = '' THEN ''
  ELSE CONCAT(
    '***-***-',
    SUBSTR(phone, -4)
  )
END
EOF

  arguments {
    name          = "phone"
    argument_kind = "FIXED_TYPE"
    data_type     = jsonencode({"typeKind": "STRING"})
  }
}

# Dataset-level IAM
resource "google_bigquery_dataset_iam_binding" "dataset_viewers" {
  dataset_id = google_bigquery_dataset.eloqua_assessment.dataset_id
  role       = "roles/bigquery.dataViewer"

  members = [
    "serviceAccount:${google_service_account.kairo_processor.email}",
    "group:kairo-analysts@${var.organization_domain}"
  ]
}

resource "google_bigquery_dataset_iam_binding" "dataset_editors" {
  dataset_id = google_bigquery_dataset.eloqua_assessment.dataset_id
  role       = "roles/bigquery.dataEditor"

  members = [
    "serviceAccount:${google_service_account.kairo_processor.email}"
  ]
}

# Variables
variable "organization_domain" {
  description = "Organization domain for IAM groups"
  type        = string
  default     = "example.com"
}

# Outputs
output "bigquery_tables" {
  value = {
    assets          = google_bigquery_table.assets.table_id
    data_structures = google_bigquery_table.data_structures.table_id
    assessment_jobs = google_bigquery_table.assessment_jobs.table_id
    audit_logs      = google_bigquery_table.audit_logs.table_id
  }
}

output "policy_tags" {
  value = {
    public       = google_data_catalog_policy_tag.public.name
    internal     = google_data_catalog_policy_tag.internal.name
    confidential = google_data_catalog_policy_tag.confidential.name
    restricted   = google_data_catalog_policy_tag.restricted.name
    pii          = google_data_catalog_policy_tag.pii.name
  }
}