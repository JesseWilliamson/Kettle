mock_provider "aws" {}
variables {
  account_id       = "123456789012"
  neon_auth_url    = "https://example.neon.tech/neondb/auth"
  allowed_accounts = { "a@b.test" = "one" }
  site_password    = "test-password-0123456789"
}
run "separate_from_production" {
  command = plan
  assert {
    condition = (
      aws_cloudformation_stack.staging.name == "kettle-notes-staging" &&
      aws_s3_bucket.release.bucket_prefix == "kettle-notes-staging-releases-" &&
      aws_cloudformation_stack.staging.parameters["SiteDomain"] == ""
    )
    error_message = "Staging must use its own names and no production domain."
  }
  assert {
    condition     = aws_s3_bucket_public_access_block.release.block_public_policy && aws_s3_bucket_public_access_block.release.restrict_public_buckets
    error_message = "Releases must stay private."
  }
  assert {
    condition     = tonumber(aws_cloudformation_stack.staging.parameters["AiMonthlyUsd"]) <= 5 && !contains(keys(aws_cloudformation_stack.staging.parameters), "AnthropicFederationRuleId")
    error_message = "Keep the AI budget low and the federation rule optional."
  }
  assert {
    condition     = aws_cloudformation_stack.staging.parameters["AllowedAccounts"] == "${sha256("a@b.test")}:${sha256("kettle:one")}"
    error_message = "Deploy only the paired hashes for the approved identity."
  }
}
run "password" {
  command = plan
  assert {
    condition     = aws_cloudformation_stack.staging.parameters["SitePasswordHash"] == sha256("test-password-0123456789")
    error_message = "Staging must be behind its password."
  }
}
run "reject_weak_password" {
  command = plan
  variables {
    site_password = "short"
  }
  expect_failures = [var.site_password]
}
run "federation_rule" {
  command = plan
  variables {
    anthropic_federation_rule_id = "fdrl_staging1"
  }
  assert {
    condition     = aws_cloudformation_stack.staging.parameters["AnthropicFederationRuleId"] == "fdrl_staging1"
    error_message = "Federation rule not forwarded."
  }
}
run "reject_empty_list" {
  command = plan
  variables {
    allowed_accounts = {}
  }
  expect_failures = [aws_cloudformation_stack.staging]
}
