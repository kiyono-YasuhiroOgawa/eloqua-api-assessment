#!/bin/bash

# Kairo Eloqua Assessment - Deployment Script
# This script automates the deployment process using Terraform

set -e  # Exit on error

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Configuration
TERRAFORM_DIR="./terraform"
PROJECT_NAME="kairo-eloqua-assessment"

# Functions
print_success() {
    echo -e "${GREEN}✓ $1${NC}"
}

print_error() {
    echo -e "${RED}✗ $1${NC}"
}

print_warning() {
    echo -e "${YELLOW}⚠ $1${NC}"
}

print_info() {
    echo -e "ℹ $1"
}

# Check prerequisites
check_prerequisites() {
    print_info "Checking prerequisites..."
    
    # Check Terraform
    if ! command -v terraform &> /dev/null; then
        print_error "Terraform is not installed"
        echo "Please install Terraform: https://www.terraform.io/downloads"
        exit 1
    fi
    print_success "Terraform installed: $(terraform version -json | jq -r '.terraform_version')"
    
    # Check gcloud
    if ! command -v gcloud &> /dev/null; then
        print_error "Google Cloud SDK is not installed"
        echo "Please install gcloud: https://cloud.google.com/sdk/docs/install"
        exit 1
    fi
    print_success "Google Cloud SDK installed"
    
    # Check Docker
    if ! command -v docker &> /dev/null; then
        print_error "Docker is not installed"
        echo "Please install Docker: https://www.docker.com/"
        exit 1
    fi
    print_success "Docker installed: $(docker --version)"
    
    # Check jq (for JSON parsing)
    if ! command -v jq &> /dev/null; then
        print_warning "jq is not installed (optional but recommended)"
        echo "Install with: brew install jq (macOS) or apt-get install jq (Linux)"
    fi
}

# Load configuration
load_config() {
    print_info "Loading configuration..."
    
    if [ ! -f "$TERRAFORM_DIR/terraform.tfvars" ]; then
        print_error "terraform.tfvars not found"
        echo "Creating from example..."
        cp "$TERRAFORM_DIR/terraform.tfvars.example" "$TERRAFORM_DIR/terraform.tfvars"
        print_warning "Please edit $TERRAFORM_DIR/terraform.tfvars with your values"
        exit 1
    fi
    
    # Extract project ID from tfvars
    PROJECT_ID=$(grep "project_id" "$TERRAFORM_DIR/terraform.tfvars" | cut -d'"' -f2 | head -1)
    if [ -z "$PROJECT_ID" ]; then
        print_error "project_id not found in terraform.tfvars"
        exit 1
    fi
    
    print_success "Configuration loaded for project: $PROJECT_ID"
}

# Setup GCP
setup_gcp() {
    print_info "Setting up GCP..."
    
    # Set project
    gcloud config set project "$PROJECT_ID" 2>/dev/null || {
        print_error "Failed to set GCP project"
        echo "Make sure the project exists: gcloud projects create $PROJECT_ID"
        exit 1
    }
    
    # Check authentication
    if ! gcloud auth application-default print-access-token &> /dev/null; then
        print_warning "Not authenticated with GCP"
        echo "Authenticating..."
        gcloud auth application-default login
    fi
    
    print_success "GCP setup complete"
}

# Build Docker image
build_docker() {
    print_info "Building Docker image..."
    
    IMAGE_TAG="gcr.io/$PROJECT_ID/$PROJECT_NAME:latest"
    
    # Build image
    docker build -t "$IMAGE_TAG" . || {
        print_error "Docker build failed"
        exit 1
    }
    
    print_success "Docker image built: $IMAGE_TAG"
    
    # Push to GCR
    print_info "Pushing image to Google Container Registry..."
    
    # Configure Docker for GCR
    gcloud auth configure-docker --quiet
    
    # Push image
    docker push "$IMAGE_TAG" || {
        print_error "Docker push failed"
        echo "Make sure Container Registry API is enabled:"
        echo "gcloud services enable containerregistry.googleapis.com"
        exit 1
    }
    
    print_success "Docker image pushed to GCR"
}

# Initialize Terraform
init_terraform() {
    print_info "Initializing Terraform..."
    
    cd "$TERRAFORM_DIR"
    
    # Initialize with backend config if specified
    if [ -n "$TF_BACKEND_BUCKET" ]; then
        terraform init \
            -backend-config="bucket=$TF_BACKEND_BUCKET" \
            -backend-config="prefix=terraform/state" || {
            print_error "Terraform init failed"
            exit 1
        }
    else
        terraform init || {
            print_error "Terraform init failed"
            exit 1
        }
    fi
    
    print_success "Terraform initialized"
}

# Validate Terraform
validate_terraform() {
    print_info "Validating Terraform configuration..."
    
    cd "$TERRAFORM_DIR"
    
    terraform validate || {
        print_error "Terraform validation failed"
        exit 1
    }
    
    # Format check
    if ! terraform fmt -check=true -recursive > /dev/null 2>&1; then
        print_warning "Terraform files are not properly formatted"
        echo "Run 'terraform fmt -recursive' to fix"
    fi
    
    print_success "Terraform configuration is valid"
}

# Plan deployment
plan_deployment() {
    print_info "Planning deployment..."
    
    cd "$TERRAFORM_DIR"
    
    terraform plan -out=tfplan || {
        print_error "Terraform plan failed"
        exit 1
    }
    
    print_success "Deployment plan created"
    
    # Show summary
    echo ""
    print_info "Plan summary:"
    terraform show -no-color tfplan | grep -E "^  # |^Plan:" | head -20
}

# Apply deployment
apply_deployment() {
    print_info "Applying deployment..."
    
    cd "$TERRAFORM_DIR"
    
    # Check for existing plan
    if [ ! -f "tfplan" ]; then
        print_error "No plan file found. Run plan first."
        exit 1
    fi
    
    # Confirm deployment
    echo ""
    print_warning "This will create/modify infrastructure in GCP project: $PROJECT_ID"
    read -p "Do you want to continue? (yes/no): " -r
    echo
    if [[ ! $REPLY =~ ^[Yy]es$ ]]; then
        print_info "Deployment cancelled"
        exit 0
    fi
    
    # Apply terraform
    terraform apply tfplan || {
        print_error "Terraform apply failed"
        exit 1
    }
    
    print_success "Deployment complete!"
    
    # Clean up plan file
    rm -f tfplan
}

# Show outputs
show_outputs() {
    print_info "Deployment outputs:"
    echo ""
    
    cd "$TERRAFORM_DIR"
    
    # Get key outputs
    APP_URL=$(terraform output -raw application_url 2>/dev/null || echo "N/A")
    API_ENDPOINT=$(terraform output -raw api_endpoint 2>/dev/null || echo "N/A")
    DASHBOARD_URL=$(terraform output -raw monitoring_dashboard_url 2>/dev/null || echo "N/A")
    
    echo "Application URL: $APP_URL"
    echo "API Endpoint: $API_ENDPOINT"
    echo "Monitoring Dashboard: $DASHBOARD_URL"
    echo ""
    
    # Test health endpoint
    if [ "$APP_URL" != "N/A" ]; then
        print_info "Testing health endpoint..."
        if curl -s "$APP_URL/health" | grep -q "healthy"; then
            print_success "Application is healthy!"
        else
            print_warning "Health check failed - application may still be starting"
        fi
    fi
}

# Destroy infrastructure
destroy_infrastructure() {
    print_warning "WARNING: This will destroy all infrastructure and data!"
    read -p "Are you absolutely sure? Type 'destroy' to confirm: " -r
    echo
    if [[ $REPLY == "destroy" ]]; then
        cd "$TERRAFORM_DIR"
        terraform destroy -auto-approve
        print_success "Infrastructure destroyed"
    else
        print_info "Destroy cancelled"
    fi
}

# Main menu
show_menu() {
    echo ""
    echo "======================================"
    echo "  Kairo Eloqua Assessment Deployment"
    echo "======================================"
    echo ""
    echo "1) Full deployment (build, plan, apply)"
    echo "2) Build Docker image only"
    echo "3) Plan Terraform changes"
    echo "4) Apply Terraform changes"
    echo "5) Show deployment outputs"
    echo "6) Validate configuration"
    echo "7) Destroy infrastructure"
    echo "8) Exit"
    echo ""
}

# Main execution
main() {
    # Always check prerequisites first
    check_prerequisites
    load_config
    setup_gcp
    
    # Interactive menu or command-line argument
    if [ $# -eq 0 ]; then
        while true; do
            show_menu
            read -p "Select an option: " choice
            case $choice in
                1)
                    build_docker
                    init_terraform
                    validate_terraform
                    plan_deployment
                    apply_deployment
                    show_outputs
                    ;;
                2)
                    build_docker
                    ;;
                3)
                    init_terraform
                    validate_terraform
                    plan_deployment
                    ;;
                4)
                    apply_deployment
                    show_outputs
                    ;;
                5)
                    show_outputs
                    ;;
                6)
                    init_terraform
                    validate_terraform
                    ;;
                7)
                    destroy_infrastructure
                    ;;
                8)
                    print_info "Exiting..."
                    exit 0
                    ;;
                *)
                    print_error "Invalid option"
                    ;;
            esac
        done
    else
        # Command-line argument mode
        case $1 in
            deploy)
                build_docker
                init_terraform
                validate_terraform
                plan_deployment
                apply_deployment
                show_outputs
                ;;
            build)
                build_docker
                ;;
            plan)
                init_terraform
                validate_terraform
                plan_deployment
                ;;
            apply)
                apply_deployment
                show_outputs
                ;;
            destroy)
                destroy_infrastructure
                ;;
            validate)
                init_terraform
                validate_terraform
                ;;
            outputs)
                show_outputs
                ;;
            *)
                echo "Usage: $0 [deploy|build|plan|apply|destroy|validate|outputs]"
                exit 1
                ;;
        esac
    fi
}

# Run main function
main "$@"