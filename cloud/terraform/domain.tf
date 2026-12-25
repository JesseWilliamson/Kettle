locals {
  domain = "fillament.xyz"
}

resource "aws_acm_certificate" "site" {
  domain_name               = local.domain
  subject_alternative_names = ["www.${local.domain}"]
  validation_method         = "DNS"
  lifecycle {
    create_before_destroy = true
  }
}

output "certificate_dns" {
  value = {
    for d in aws_acm_certificate.site.domain_validation_options : d.domain_name => {
      name  = d.resource_record_name
      type  = d.resource_record_type
      value = d.resource_record_value
    }
  }
}

# Namecheap hosts both validation CNAMEs. Keep them for automatic renewal.
resource "aws_acm_certificate_validation" "site" {
  certificate_arn = aws_acm_certificate.site.arn
  validation_record_fqdns = [
    for d in aws_acm_certificate.site.domain_validation_options : d.resource_record_name
  ]
}

resource "aws_apigatewayv2_domain_name" "site" {
  for_each    = toset([local.domain, "www.${local.domain}"])
  domain_name = each.value

  domain_name_configuration {
    certificate_arn = aws_acm_certificate_validation.site.certificate_arn
    endpoint_type   = "REGIONAL"
    security_policy = "TLS_1_2"
  }
}

resource "aws_apigatewayv2_api_mapping" "site" {
  for_each    = aws_apigatewayv2_domain_name.site
  api_id      = aws_cloudformation_stack.notes.outputs["ApiId"]
  domain_name = each.value.domain_name
  stage       = "$default"
}

output "dns_targets" {
  value = {
    for host, d in aws_apigatewayv2_domain_name.site : host => d.domain_name_configuration[0].target_domain_name
  }
}

output "public_site" {
  value      = "https://${local.domain}"
  depends_on = [aws_apigatewayv2_api_mapping.site]
}
