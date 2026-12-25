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

variable "allowed_accounts" {
  description = "Approved email to existing Neon user ID. Keep in the ignored terraform.tfvars file."
  type        = map(string)
  default     = {}
  sensitive   = true
  validation {
    condition = alltrue([
      for email, id in var.allowed_accounts :
      email == lower(trimspace(email)) && length(email) <= 254 &&
      can(regex("^[a-z0-9._+%-]+@[a-z0-9.-]+[.][a-z]+$", email)) &&
      can(regex("^[a-zA-Z0-9_-]{1,128}$", id))
    ])
    error_message = "Use lowercase email addresses mapped to individual Neon IDs."
  }
}

locals {
  archive = "${path.module}/../lambda.zip"
  digest  = filesha256(local.archive)
}
