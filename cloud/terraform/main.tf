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

# Read even while it is off, and then nobody has to have made it.
locals {
  sounds_archive = "${path.module}/../sounds.zip"
  sounds_digest  = try(filesha256(local.sounds_archive), "")
}

resource "aws_s3_object" "sounds" {
  count                  = var.speech_sounds ? 1 : 0
  depends_on             = [aws_s3_bucket_public_access_block.release]
  bucket                 = aws_s3_bucket.release.id
  key                    = "sounds/${local.sounds_digest}.zip"
  source                 = local.sounds_archive
  source_hash            = local.sounds_digest
  server_side_encryption = "AES256"
  lifecycle {
    create_before_destroy = true
    precondition {
      condition     = local.sounds_digest != ""
      error_message = "Run npm run package:sounds first."
    }
  }
}

# CloudFormation retains ownership of the runtime and encrypted user data.
resource "aws_cloudformation_stack" "notes" {
  name          = "kettle-notes"
  capabilities  = ["CAPABILITY_IAM"]
  template_body = file("${path.module}/../stack.yaml")
  parameters = {
    ArtifactBucket = aws_s3_bucket.release.id
    ArtifactKey    = aws_s3_object.code.key
    NeonAuthUrl    = var.neon_auth_url
    SiteDomain     = local.domain
    InteractiveUrl = var.interactive_domain == "" ? "" : "https://${var.interactive_domain}/interactive.html"
    # Only where the key is. The key itself never goes through Terraform.
    ElevenLabsSecretArn = var.elevenlabs_secret_arn
    OpenRouterSecretArn = var.openrouter_secret_arn
    SoundsKey           = var.speech_sounds ? aws_s3_object.sounds[0].key : ""
    AllowedAccounts = join(",", [
      for email, id in var.allowed_accounts : "${sha256(email)}:${sha256("kettle:${id}")}"
    ])
  }
  lifecycle {
    prevent_destroy = true
    precondition {
      condition     = var.neon_auth_url == "" || length(var.allowed_accounts) > 0
      error_message = "Set allowed_accounts in private terraform.tfvars before enabling auth."
    }
  }
}

output "site" {
  value = aws_cloudformation_stack.notes.outputs["Site"]
}
output "vault_bucket" {
  value = aws_cloudformation_stack.notes.outputs["EncryptedVaults"]
}
output "vector_bucket" {
  value = aws_cloudformation_stack.notes.outputs["VectorBucket"]
}
output "notes_key_arn" {
  value = aws_cloudformation_stack.notes.outputs["NotesKeyArn"]
}
output "chat_url" {
  value = aws_cloudformation_stack.notes.outputs["ChatUrl"]
}
