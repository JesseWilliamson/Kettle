terraform {
  required_version = ">= 1.12, < 2"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "6.28.0"
    }
  }
}

provider "aws" {
  region              = "ap-southeast-2"
  allowed_account_ids = [var.account_id]
}

resource "aws_s3_bucket" "release" {
  bucket_prefix = "kettle-notes-releases-"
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

# CloudFormation retains ownership of the runtime and encrypted user data.
resource "aws_cloudformation_stack" "notes" {
  name          = "kettle-notes"
  capabilities  = ["CAPABILITY_IAM"]
  template_body = file("${path.module}/../stack.yaml")
  parameters = {
    ArtifactBucket  = aws_s3_bucket.release.id
    ArtifactKey     = aws_s3_object.code.key
    NeonAuthUrl     = var.neon_auth_url
    NeonAiSecretArn = var.neon_ai_secret_arn
  }
  lifecycle {
    prevent_destroy = true
  }
}

output "site" {
  value = aws_cloudformation_stack.notes.outputs["Site"]
}
output "vault_bucket" {
  value = aws_cloudformation_stack.notes.outputs["EncryptedVaults"]
}
