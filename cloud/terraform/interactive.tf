# The domain interactive pages open on (../INTERACTIVE-PRODUCTION.md). It leads
# to the same API, which serves one static page there and refuses the rest.
# Nothing here exists while interactive_domain is empty.
locals {
  interactive_hosts = toset(compact([var.interactive_domain]))
}

resource "aws_acm_certificate" "interactive" {
  for_each          = local.interactive_hosts
  domain_name       = each.value
  validation_method = "DNS"
  lifecycle {
    create_before_destroy = true
  }
}

output "interactive_certificate_dns" {
  value = {
    for host, c in aws_acm_certificate.interactive : host => [
      for d in c.domain_validation_options : {
        name  = d.resource_record_name
        type  = d.resource_record_type
        value = d.resource_record_value
      }
    ]
  }
}

# Waits until the owner of the domain has added the CNAME above.
resource "aws_acm_certificate_validation" "interactive" {
  for_each        = aws_acm_certificate.interactive
  certificate_arn = each.value.arn
  validation_record_fqdns = [
    for d in each.value.domain_validation_options : d.resource_record_name
  ]
}

resource "aws_apigatewayv2_domain_name" "interactive" {
  for_each    = aws_acm_certificate_validation.interactive
  domain_name = each.key

  domain_name_configuration {
    certificate_arn = each.value.certificate_arn
    endpoint_type   = "REGIONAL"
    security_policy = "TLS_1_2"
  }
}

resource "aws_apigatewayv2_api_mapping" "interactive" {
  for_each    = aws_apigatewayv2_domain_name.interactive
  api_id      = aws_cloudformation_stack.notes.outputs["ApiId"]
  domain_name = each.value.domain_name
  stage       = "$default"
}

output "interactive_dns_target" {
  value = {
    for host, d in aws_apigatewayv2_domain_name.interactive : host => d.domain_name_configuration[0].target_domain_name
  }
}
