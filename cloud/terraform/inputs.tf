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

variable "interactive_domain" {
  type        = string
  default     = ""
  description = "Host that interactive pages open on, such as pages.example.net. It must not be under the app's own domain. Empty leaves them off."
  validation {
    condition = var.interactive_domain == "" || (
      can(regex("^([a-z0-9]([a-z0-9-]*[a-z0-9])?[.])+[a-z]{2,}$", var.interactive_domain)) &&
      !endswith(".${var.interactive_domain}", ".${local.domain}")
    )
    error_message = "Use a lowercase host name outside the app's own domain."
  }
}

variable "elevenlabs_secret_arn" {
  description = "ARN of the Secrets Manager secret that holds the ElevenLabs API key. Never the key. Empty leaves voice to the browser."
  type        = string
  default     = ""
  validation {
    condition     = var.elevenlabs_secret_arn == "" || can(regex("^arn:aws:secretsmanager:[a-z0-9-]+:${var.account_id}:secret:[A-Za-z0-9/_+=.@-]+$", var.elevenlabs_secret_arn))
    error_message = "Use the ARN of a secret in this account, not the key."
  }
}

variable "openrouter_secret_arn" {
  description = "ARN of the Secrets Manager secret that holds the OpenRouter API key. Never the key. Empty leaves only Claude to choose from."
  type        = string
  default     = ""
  validation {
    condition     = var.openrouter_secret_arn == "" || can(regex("^arn:aws:secretsmanager:[a-z0-9-]+:${var.account_id}:secret:[A-Za-z0-9/_+=.@-]+$", var.openrouter_secret_arn))
    error_message = "Use the ARN of a secret in this account, not the key."
  }
}

variable "speech_sounds" {
  description = "Speaking practice: a function of its own that works out how a phrase sounds. Run npm run package:sounds first."
  type        = bool
  default     = false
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
  # The live site's. Staging checks its settings against it and has none itself.
  domain  = "learnbetter.dev"
  archive = "${path.module}/../lambda.zip"
  digest  = filesha256(local.archive)
}
