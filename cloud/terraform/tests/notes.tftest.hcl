mock_provider "aws" {}
variables {
  account_id       = "123456789012"
  allowed_accounts = { "a@b.test" = "one" }
}
run "setup" {
  command = plan
  variables {
    neon_auth_url = ""
  }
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
run "custom_domain" {
  command = plan
  assert {
    condition = (
      aws_cloudformation_stack.notes.parameters["SiteDomain"] == "learnbetter.dev" &&
      aws_acm_certificate.name.validation_method == "DNS" &&
      contains(aws_acm_certificate.name.subject_alternative_names, "www.learnbetter.dev") &&
      length(aws_apigatewayv2_api_mapping.name) == 2 && length(aws_route53_record.site) == 2 &&
      alltrue([for host, d in aws_apigatewayv2_domain_name.name :
        d.domain_name == host && d.domain_name_configuration[0].endpoint_type == "REGIONAL" &&
        aws_apigatewayv2_api_mapping.name[host].stage == "$default"
      ])
    )
    error_message = "Use regional HTTPS mappings to the existing default stage for both hosts."
  }
}

run "pin_existing_users" {
  command = plan
  assert {
    condition     = aws_cloudformation_stack.notes.parameters["AllowedAccounts"] == "${sha256("a@b.test")}:${sha256("kettle:one")}"
    error_message = "Deploy only the paired hashes for the approved identity."
  }
}
run "reject_empty_list" {
  command = plan
  variables {
    neon_auth_url    = "https://example.neon.tech/neondb/auth"
    allowed_accounts = {}
  }
  expect_failures = [aws_cloudformation_stack.notes]
}
run "reject_wildcard" {
  command = plan
  variables {
    allowed_accounts = { "*@example.com" = "one" }
  }
  expect_failures = [var.allowed_accounts]
}
run "interactive_pages_off" {
  command = plan
  assert {
    condition = (
      aws_cloudformation_stack.notes.parameters["InteractiveUrl"] == "" &&
      length(aws_acm_certificate.interactive) == 0 &&
      length(aws_apigatewayv2_domain_name.interactive) == 0 &&
      length(aws_apigatewayv2_api_mapping.interactive) == 0
    )
    error_message = "Without a domain nothing is made for interactive pages."
  }
}
run "interactive_pages_domain" {
  command = plan
  variables {
    interactive_domain = "pages.example.net"
  }
  assert {
    condition = (
      aws_cloudformation_stack.notes.parameters["InteractiveUrl"] == "https://pages.example.net/interactive.html" &&
      aws_acm_certificate.interactive["pages.example.net"].validation_method == "DNS" &&
      aws_apigatewayv2_domain_name.interactive["pages.example.net"].domain_name_configuration[0].endpoint_type == "REGIONAL" &&
      aws_apigatewayv2_api_mapping.interactive["pages.example.net"].stage == "$default" &&
      length(aws_apigatewayv2_api_mapping.name) == 2
    )
    error_message = "Interactive pages need their own certificate and mapping beside the site's."
  }
}
run "reject_same_site" {
  command = plan
  variables {
    interactive_domain = "pages.learnbetter.dev"
  }
  expect_failures = [var.interactive_domain]
}
run "voice_off" {
  command = plan
  assert {
    condition     = aws_cloudformation_stack.notes.parameters["ElevenLabsSecretArn"] == ""
    error_message = "Without a secret, voice is the browser's."
  }
}
run "voice_on" {
  command = plan
  variables {
    elevenlabs_secret_arn = "arn:aws:secretsmanager:ap-southeast-2:123456789012:secret:learnbetter/elevenlabs-AbCdEf"
  }
  assert {
    condition     = aws_cloudformation_stack.notes.parameters["ElevenLabsSecretArn"] == var.elevenlabs_secret_arn
    error_message = "The ARN of the secret is passed on."
  }
}
run "reject_voice_key" {
  command = plan
  variables {
    elevenlabs_secret_arn = "sk_not_an_arn"
  }
  expect_failures = [var.elevenlabs_secret_arn]
}
run "other_models_on" {
  command = plan
  variables {
    openrouter_secret_arn = "arn:aws:secretsmanager:ap-southeast-2:123456789012:secret:learnbetter/openrouter-AbCdEf"
  }
  assert {
    condition     = aws_cloudformation_stack.notes.parameters["OpenRouterSecretArn"] == var.openrouter_secret_arn
    error_message = "The ARN of the secret is passed on."
  }
}
run "reject_model_key" {
  command = plan
  variables {
    openrouter_secret_arn = "sk_not_an_arn"
  }
  expect_failures = [var.openrouter_secret_arn]
}
run "sounds_off" {
  command = plan
  assert {
    condition     = aws_cloudformation_stack.notes.parameters["SoundsKey"] == "" && length(aws_s3_object.sounds) == 0
    error_message = "Speaking practice is off until it is asked for, and needs no package."
  }
}
run "sounds_on" {
  command = plan
  variables {
    speech_sounds = true
  }
  assert {
    condition     = aws_cloudformation_stack.notes.parameters["SoundsKey"] == "sounds/${local.sounds_digest}.zip" && local.sounds_digest != "" && aws_s3_object.sounds[0].key == aws_cloudformation_stack.notes.parameters["SoundsKey"]
    error_message = "The package goes to the release bucket under its own digest."
  }
}
