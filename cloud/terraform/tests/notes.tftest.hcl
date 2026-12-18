mock_provider "aws" {}
variables {
  account_id = "123456789012"
}
run "setup" {
  command = plan
  assert {
    condition     = aws_cloudformation_stack.notes.parameters["NeonAuthUrl"] == "" && aws_s3_bucket_public_access_block.release.block_public_policy && aws_s3_bucket_public_access_block.release.restrict_public_buckets && aws_s3_object.code.key == "lambda/${filesha256("../lambda.zip")}.zip"
    error_message = "Require staged auth, private releases and a content-addressed package."
  }
}
run "auth" {
  command = plan
  variables {
    neon_auth_url = "https://example.neon.tech/neondb/auth"
  }
  assert {
    condition     = aws_cloudformation_stack.notes.parameters["NeonAuthUrl"] == var.neon_auth_url
    error_message = "Auth endpoint not forwarded."
  }
}
run "reject_secrets" {
  command = plan
  variables {
    neon_auth_url = "postgres://example:password@example.neon.tech/neondb"
  }
  expect_failures = [var.neon_auth_url]
}
