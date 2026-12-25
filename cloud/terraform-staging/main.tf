# Staging: the same template as production in a separate stack, with its own
# state, release bucket, data, key and roles. Deploy with npm run deploy:staging.
terraform {
  required_version = ">= 1.12, < 2"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "6.28.0"
    }
  }
  # deploy.sh passes the path, so every worktree shares the main checkout's state.
  backend "local" {}
}

provider "aws" {
  region              = "ap-southeast-2"
  allowed_account_ids = [var.account_id]
  default_tags {
    tags = { Environment = "staging" }
  }
}

variable "anthropic_federation_rule_id" {
  type        = string
  default     = null
  description = "Claude Console federation rule trusting the staging WebRole. Unset leaves AI replies unavailable."
  validation {
    condition     = var.anthropic_federation_rule_id == null || can(regex("^fdrl_[A-Za-z0-9]+$", var.anthropic_federation_rule_id))
    error_message = "Use a federation rule ID starting with fdrl_."
  }
}

variable "site_password" {
  type        = string
  sensitive   = true
  description = "Password in front of the staging site. deploy.sh generates one in the ignored terraform.tfvars."
  validation {
    condition     = can(regex("^[A-Za-z0-9_-]{20,128}$", var.site_password))
    error_message = "Use 20 to 128 random letters, digits, hyphens or underscores."
  }
}

resource "aws_s3_bucket" "release" {
  bucket_prefix = "kettle-notes-staging-releases-"
  force_destroy = false
}

resource "aws_s3_bucket_public_access_block" "release" {
  bucket                  = aws_s3_bucket.release.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_object" "code" {
  depends_on             = [aws_s3_bucket_public_access_block.release]
  bucket                 = aws_s3_bucket.release.id
  key                    = "lambda/${local.digest}.zip"
  source                 = local.archive
  source_hash            = local.digest
  server_side_encryption = "AES256"
  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_cloudformation_stack" "staging" {
  name          = "kettle-notes-staging"
  capabilities  = ["CAPABILITY_IAM"]
  template_body = file("${path.module}/../stack.yaml")
  parameters = merge({
    ArtifactBucket   = aws_s3_bucket.release.id
    ArtifactKey      = aws_s3_object.code.key
    NeonAuthUrl      = var.neon_auth_url
    SiteDomain       = ""
    SitePasswordHash = sha256(var.site_password)
    AiMonthlyUsd     = "5"
    ThrottleBurst    = "10"
    ThrottleRate     = "5"
    AllowedAccounts = join(",", [
      for email, id in var.allowed_accounts : "${sha256(email)}:${sha256("kettle:${id}")}"
    ])
    }, var.anthropic_federation_rule_id == null ? {} : {
    AnthropicFederationRuleId = var.anthropic_federation_rule_id
  })
  lifecycle {
    prevent_destroy = true
    precondition {
      condition     = var.neon_auth_url == "" || length(var.allowed_accounts) > 0
      error_message = "Set allowed_accounts in private terraform.tfvars before enabling auth."
    }
  }
}

output "site" {
  value = aws_cloudformation_stack.staging.outputs["Site"]
}
output "chat_url" {
  value = aws_cloudformation_stack.staging.outputs["ChatUrl"]
}
output "vault_bucket" {
  value = aws_cloudformation_stack.staging.outputs["EncryptedVaults"]
}
output "web_role_arn" {
  description = "Role the Claude Console federation rule must trust"
  value       = aws_cloudformation_stack.staging.outputs["WebRoleArn"]
}
