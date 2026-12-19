variable "account_id" {
  type        = string
  description = "Expected AWS account number"
  validation {
    condition     = can(regex("^[0-9]{12}$", var.account_id))
    error_message = "Supply the 12-digit AWS account ID."
  }
}

variable "neon_auth_url" {
  type        = string
  default     = ""
  description = "Public Neon Auth endpoint. Empty leaves login and sync disabled."
  validation {
    condition     = var.neon_auth_url == "" || can(regex("^https://[a-zA-Z0-9.-]+[.]neon[.]tech/[a-zA-Z0-9_-]+/auth$", var.neon_auth_url))
    error_message = "Use the HTTPS Neon Auth branch URL without credentials or query strings."
  }
}

variable "neon_ai_secret_arn" {
  type        = string
  default     = ""
  description = "Optional ARN of the Kettle AI secret. Never pass a credential to Terraform."
  validation {
    condition     = var.neon_ai_secret_arn == "" || can(regex("^arn:aws:secretsmanager:ap-southeast-2:${var.account_id}:secret:[a-zA-Z0-9/_+=.@-]+$", var.neon_ai_secret_arn))
    error_message = "Use a Sydney Secrets Manager ARN in the selected AWS account."
  }
}

locals {
  archive = "${path.module}/../lambda.zip"
  digest  = filesha256(local.archive)
}
