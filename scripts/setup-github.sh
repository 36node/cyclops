#!/bin/bash

# Setup GitHub secrets from .secrets file
# Usage: scripts/setup-github-secrets.sh

set -e

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Function to print colored output
print_info() {
    echo -e "${GREEN}[INFO]${NC} $1"
}

print_warning() {
    echo -e "${YELLOW}[WARNING]${NC} $1"
}

print_error() {
    echo -e "${RED}[ERROR]${NC} $1"
}

# Check if gh CLI is installed
if ! command -v gh &> /dev/null; then
    print_error "GitHub CLI (gh) is not installed. Please install it first."
    echo "Visit: https://cli.github.com/"
    exit 1
fi

# Check if user is authenticated
if ! gh auth status &> /dev/null; then
    print_error "Not authenticated with GitHub CLI. Please run 'gh auth login' first."
    exit 1
fi

# Check if .secrets file exists
SECRETS_FILE=".github/.secrets"
if [ ! -f "$SECRETS_FILE" ]; then
    print_error "Secrets file '$SECRETS_FILE' not found."
    exit 1
fi

print_info "Reading secrets from $SECRETS_FILE..."

# Read and process .secrets file
while IFS= read -r line; do
    # Skip empty lines and comments
    if [[ -z "$line" || "$line" =~ ^[[:space:]]*# ]]; then
        continue
    fi
    
    # Parse key-value pairs (format: KEY: value)
    if [[ "$line" =~ ^([^:]+):[[:space:]]*(.*)$ ]]; then
        key="${BASH_REMATCH[1]// /}"  # Remove spaces from key
        value="${BASH_REMATCH[2]}"    # Keep value as is
        
        # Skip if key or value is empty
        if [[ -z "$key" || -z "$value" ]]; then
            print_warning "Skipping invalid line: $line"
            continue
        fi
        
        print_info "Setting secret: $key"
        
        # Set the secret using gh CLI
        if echo "$value" | gh secret set "$key"; then
            print_info "✓ Successfully set secret: $key"
        else
            print_error "✗ Failed to set secret: $key"
        fi
    else
        print_warning "Skipping malformed line: $line"
    fi
done < "$SECRETS_FILE"

print_info "GitHub secrets setup completed!"
print_info "You can verify the secrets by running: gh secret list"