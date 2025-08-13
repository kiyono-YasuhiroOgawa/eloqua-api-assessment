# Kairo - Eloqua API Assessment System

A comprehensive, security-first assessment system for Eloqua environments built on Google Cloud Platform with zero-trust architecture.

## Overview

Kairo is an enterprise-grade solution designed to perform automated, comprehensive assessments of Eloqua marketing automation environments. The system implements defense-in-depth security principles, zero-trust architecture, and comprehensive data protection mechanisms.

## Key Features

### 🔐 Security-First Architecture
- **Zero Trust Engine**: Context-aware access control with risk-based authentication
- **Multi-Factor Authentication**: Dynamic MFA requirements based on risk assessment
- **Secret Management**: Automated rotation of credentials and API keys
- **Data Classification**: Automated PII detection and classification
- **Column-Level Security**: BigQuery implementation with fine-grained access control

### 🚀 Eloqua Integration
- **OAuth 2.0 Flow**: Secure authentication with Eloqua APIs
- **Rate Limiting**: Intelligent API throttling and retry mechanisms
- **Comprehensive Asset Extraction**: All asset types including emails, forms, campaigns
- **Data Structure Analysis**: Complete schema and relationship mapping

### 📊 Data Management
- **Automated Classification**: ML-powered data sensitivity detection
- **Privacy Protection**: Dynamic data masking and anonymization
- **Retention Policies**: Automated data lifecycle management
- **Audit Logging**: Complete activity tracking for compliance

### 🛡️ Enterprise Security
- **SOC Automation**: Automated incident detection and response
- **Forensic Capabilities**: Evidence preservation and investigation tools
- **Compliance Ready**: GDPR, CCPA, and enterprise audit requirements
- **Monitoring & Alerting**: Real-time security event detection

## Architecture

```
┌─────────────────┐    ┌─────────────────┐    ┌─────────────────┐
│   Frontend      │    │   API Gateway   │    │   Eloqua API    │
│   (Cloud Run)   │◄──►│   (Cloud Run)   │◄──►│   (External)    │
└─────────────────┘    └─────────────────┘    └─────────────────┘
         │                        │                        
         ▼                        ▼                        
┌─────────────────┐    ┌─────────────────┐    ┌─────────────────┐
│  Zero Trust     │    │  Data Processing│    │   BigQuery      │
│  Engine         │    │  (Cloud Fns)    │    │  (Data Warehouse)│
└─────────────────┘    └─────────────────┘    └─────────────────┘
         │                        │                        │
         ▼                        ▼                        ▼
┌─────────────────┐    ┌─────────────────┐    ┌─────────────────┐
│ Secret Manager  │    │  Cloud Storage  │    │  Cloud DLP      │
│ (Credentials)   │    │  (Temp Files)   │    │ (Data Protection)│
└─────────────────┘    └─────────────────┘    └─────────────────┘
```

## Technology Stack

- **Runtime**: Node.js 18+ with TypeScript
- **Cloud Platform**: Google Cloud Platform
- **Container**: Docker with security hardening
- **Infrastructure**: Terraform for IaC
- **Security**: Google Cloud Security Command Center integration
- **Monitoring**: Cloud Logging, Cloud Monitoring, Cloud Trace

## Quick Start

### Prerequisites

- Google Cloud Project with billing enabled
- Terraform 1.0+
- Node.js 18+
- Docker
- Eloqua instance with API access

### 1. Infrastructure Setup

```bash
# Configure Terraform variables
cd terraform
cp terraform.tfvars.example terraform.tfvars
# Edit terraform.tfvars with your values

# Deploy infrastructure
terraform init
terraform plan
terraform apply
```

### 2. Application Deployment

```bash
# Install dependencies
npm install

# Build the application
npm run build

# Build and deploy container
docker build -t gcr.io/$PROJECT_ID/kairo-assessment .
docker push gcr.io/$PROJECT_ID/kairo-assessment

# Deploy to Cloud Run
gcloud run deploy kairo-assessment-api \
  --image gcr.io/$PROJECT_ID/kairo-assessment \
  --platform managed \
  --region us-central1
```

### 3. Configuration

```bash
# Set up Eloqua OAuth credentials
gcloud secrets versions add eloqua-client-id --data-file=client_id.txt
gcloud secrets versions add eloqua-client-secret --data-file=client_secret.txt

# Configure domain and redirect URIs
gcloud secrets versions add oauth-config \
  --data='{"redirect_uri":"https://your-domain.com/auth/callback"}'
```

## Usage

### Authentication Flow

1. **Initiate Authentication**
   ```bash
   curl -X GET "https://your-api-url/api/v1/auth/initiate"
   ```

2. **Complete OAuth Flow**
   - User is redirected to Eloqua for authorization
   - System handles callback and stores tokens securely

3. **Access Protected Resources**
   ```bash
   curl -X GET "https://your-api-url/api/v1/assessment/start" \
     -H "Authorization: Bearer $TOKEN"
   ```

### Assessment Operations

```bash
# Start comprehensive assessment
curl -X POST "https://your-api-url/api/v1/assessment" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "clientId": "eloqua-client-123",
    "assetTypes": ["email", "form", "campaign"],
    "exportFormats": ["csv", "json", "bigquery"],
    "securityLevel": "enhanced"
  }'

# Check assessment progress
curl -X GET "https://your-api-url/api/v1/assessment/$JOB_ID/progress" \
  -H "Authorization: Bearer $TOKEN"

# Export results
curl -X GET "https://your-api-url/api/v1/assessment/$JOB_ID/export?format=csv" \
  -H "Authorization: Bearer $TOKEN"
```

## Security Features

### Zero Trust Implementation

The system implements a comprehensive zero-trust security model:

- **User Context**: Identity, device trust, location analysis
- **Risk Scoring**: ML-based risk assessment for every request
- **Conditional Access**: Dynamic policy enforcement
- **Continuous Monitoring**: Real-time threat detection

### Data Protection

- **Automatic Classification**: ML-powered PII and sensitive data detection
- **Dynamic Masking**: Real-time data anonymization based on user permissions
- **Retention Management**: Automated data lifecycle with compliance policies
- **Encryption**: End-to-end encryption with customer-managed keys

### Compliance

- **Audit Logging**: Comprehensive activity tracking
- **Data Lineage**: Complete data flow documentation
- **Privacy Controls**: GDPR/CCPA compliance features
- **Access Reviews**: Regular permission auditing

## Development

### Local Development

```bash
# Start in development mode
npm run dev

# Run tests
npm test

# Lint code
npm run lint

# Format code
npm run format
```

### Environment Variables

```bash
NODE_ENV=development
GOOGLE_CLOUD_PROJECT=your-project-id
ELOQUA_BASE_URL=https://login.eloqua.com
OAUTH_REDIRECT_URI=http://localhost:8080/auth/callback
LOG_LEVEL=debug
```

## Monitoring & Observability

### Health Checks

```bash
# Application health
curl -X GET "https://your-api-url/health"

# Detailed status
curl -X GET "https://your-api-url/api/v1/status" \
  -H "Authorization: Bearer $TOKEN"
```

### Metrics & Alerts

- **Performance**: Response times, throughput, error rates
- **Security**: Failed authentications, suspicious activities
- **Business**: Assessment completion rates, data volumes
- **Infrastructure**: Resource utilization, service availability

## Troubleshooting

### Common Issues

1. **Authentication Failures**
   - Verify Eloqua OAuth credentials
   - Check redirect URI configuration
   - Validate token expiration

2. **API Rate Limiting**
   - Monitor Eloqua API quotas
   - Adjust retry backoff strategies
   - Review concurrent request limits

3. **Data Processing Errors**
   - Check BigQuery permissions
   - Verify data classification rules
   - Review DLP configuration

### Logs & Debugging

```bash
# View application logs
gcloud logging read "resource.type=cloud_run_revision AND resource.labels.service_name=kairo-assessment-api"

# Check security events
gcloud logging read "jsonPayload.securityEvent=true"

# Monitor performance
gcloud logging read "jsonPayload.performanceEvent=true"
```

## Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit changes (`git commit -m 'Add amazing feature'`)
4. Push to branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

### Code Standards

- TypeScript with strict mode
- ESLint configuration
- Prettier formatting
- Comprehensive unit tests
- Security-focused code reviews

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## Support

For support and questions:

- 📧 Email: support@kairo-assessment.com
- 📖 Documentation: [docs.kairo-assessment.com](https://docs.kairo-assessment.com)
- 🐛 Issues: [GitHub Issues](https://github.com/your-org/kairo/issues)

## Acknowledgments

- Google Cloud Platform for infrastructure
- Eloqua API for marketing automation integration
- Open source security libraries and frameworks