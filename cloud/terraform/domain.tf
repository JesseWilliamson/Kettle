# The site's own name. Its zone is at Route 53 (Namecheap only points there), so
# the certificate checks and renews itself and the bare name can follow the API.
locals {
  hosts  = toset([local.domain, "www.${local.domain}"])
  checks = { for d in aws_acm_certificate.name.domain_validation_options : d.domain_name => d }
}

data "aws_route53_zone" "name" {
  name = local.domain
}

resource "aws_acm_certificate" "name" {
  domain_name               = local.domain
  subject_alternative_names = ["www.${local.domain}"]
  validation_method         = "DNS"
  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_route53_record" "name_check" {
  for_each = local.hosts
  zone_id  = data.aws_route53_zone.name.zone_id
  name     = local.checks[each.value].resource_record_name
  type     = local.checks[each.value].resource_record_type
  ttl      = 300
  records  = [local.checks[each.value].resource_record_value]
}

resource "aws_acm_certificate_validation" "name" {
  certificate_arn         = aws_acm_certificate.name.arn
  validation_record_fqdns = [for r in aws_route53_record.name_check : r.fqdn]
}

resource "aws_apigatewayv2_domain_name" "name" {
  for_each    = local.hosts
  domain_name = each.value

  domain_name_configuration {
    certificate_arn = aws_acm_certificate_validation.name.certificate_arn
    endpoint_type   = "REGIONAL"
    security_policy = "TLS_1_2"
  }
}

resource "aws_apigatewayv2_api_mapping" "name" {
  for_each    = aws_apigatewayv2_domain_name.name
  api_id      = aws_cloudformation_stack.notes.outputs["ApiId"]
  domain_name = each.value.domain_name
  stage       = "$default"
}

resource "aws_route53_record" "site" {
  for_each = local.hosts
  zone_id  = data.aws_route53_zone.name.zone_id
  name     = each.value
  type     = "A"
  # The bare name pointed at another server until this one took over.
  allow_overwrite = true
  alias {
    name                   = aws_apigatewayv2_domain_name.name[each.value].domain_name_configuration[0].target_domain_name
    zone_id                = aws_apigatewayv2_domain_name.name[each.value].domain_name_configuration[0].hosted_zone_id
    evaluate_target_health = false
  }
}

output "public_site" {
  value      = "https://${local.domain}"
  depends_on = [aws_route53_record.site]
}
