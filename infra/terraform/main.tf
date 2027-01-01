# The same setup as ../template.yaml, for Terraform. The live system is deployed by CloudFormation:
# read README.md before running apply. test/terraform.test.ts fails if the two drift apart.
terraform {
  required_version = ">= 1.9"
  required_providers {
    aws     = { source = "hashicorp/aws", version = "~> 6.0" }
    archive = { source = "hashicorp/archive", version = "~> 2.7" }
  }
}

provider "aws" {
  region = var.region
  default_tags { tags = { project = var.name } }
}

data "aws_caller_identity" "me" {}

locals {
  account    = data.aws_caller_identity.me.account_id
  has_email  = var.email_from != ""
  has_domain = var.dashboard_domain != ""
  cdn_url    = "https://${aws_cloudfront_distribution.web.domain_name}"
  site       = local.has_domain ? "https://${var.dashboard_domain}" : local.cdn_url
  origins    = local.has_domain ? [local.cdn_url, local.site] : [local.cdn_url]
}

# ---------- data ----------
resource "aws_dynamodb_table" "main" {
  name         = "${var.name}-main"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "PK"
  range_key    = "SK"
  attribute {
    name = "PK"
    type = "S"
  }
  attribute {
    name = "SK"
    type = "S"
  }
  point_in_time_recovery { enabled = true }
  lifecycle { prevent_destroy = true }
}

resource "aws_s3_bucket" "files" {
  bucket = "${var.name}-files-${local.account}"
  lifecycle { prevent_destroy = true }
}
resource "aws_s3_bucket_public_access_block" "files" {
  bucket                  = aws_s3_bucket.files.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}
resource "aws_s3_bucket_cors_configuration" "files" {
  bucket = aws_s3_bucket.files.id
  cors_rule {
    allowed_origins = local.origins
    allowed_methods = ["PUT", "GET"]
    allowed_headers = ["content-type"]
    max_age_seconds = 600
  }
}

# ---------- dashboard ----------
resource "aws_s3_bucket" "web" {
  bucket = "${var.name}-web-${local.account}"
}
resource "aws_s3_bucket_public_access_block" "web" {
  bucket                  = aws_s3_bucket.web.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}
resource "aws_s3_bucket_policy" "web" {
  bucket = aws_s3_bucket.web.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "cloudfront.amazonaws.com" }
      Action    = "s3:GetObject"
      Resource  = "${aws_s3_bucket.web.arn}/*"
      Condition = { StringEquals = { "AWS:SourceArn" = aws_cloudfront_distribution.web.arn } }
    }]
  })
}
resource "aws_cloudfront_origin_access_control" "web" {
  name                              = "${var.name}-web"
  description                       = ""
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}
resource "aws_cloudfront_distribution" "web" {
  comment             = "${var.name}-dashboard"
  enabled             = true
  is_ipv6_enabled     = true
  http_version        = "http2and3"
  price_class         = "PriceClass_200"
  default_root_object = "index.html"
  aliases             = local.has_domain ? [var.dashboard_domain] : []
  origin {
    origin_id                = "web"
    domain_name              = aws_s3_bucket.web.bucket_regional_domain_name
    origin_access_control_id = aws_cloudfront_origin_access_control.web.id
  }
  default_cache_behavior {
    target_origin_id           = "web"
    viewer_protocol_policy     = "redirect-to-https"
    compress                   = true
    allowed_methods            = ["GET", "HEAD"]
    cached_methods             = ["GET", "HEAD"]
    cache_policy_id            = "658327ea-f89d-4fab-a63d-7e88639e58f6" # AWS managed: CachingOptimized
    response_headers_policy_id = "67f7725c-6f97-4210-82d7-5512b31e9d03" # AWS managed: SecurityHeadersPolicy
  }
  restrictions {
    geo_restriction { restriction_type = "none" }
  }
  viewer_certificate {
    cloudfront_default_certificate = !local.has_domain
    acm_certificate_arn            = local.has_domain ? var.dashboard_cert_arn : null
    ssl_support_method             = local.has_domain ? "sni-only" : null
    minimum_protocol_version       = local.has_domain ? "TLSv1.2_2021" : null
  }
}

# ---------- login ----------
resource "aws_cognito_user_pool" "users" {
  name                     = "${var.name}-users"
  user_pool_tier           = "ESSENTIALS"
  username_attributes      = ["email"]
  auto_verified_attributes = ["email"]
  username_configuration { case_sensitive = false }
  account_recovery_setting {
    recovery_mechanism {
      name     = "verified_email"
      priority = 1
    }
  }
  sign_in_policy { allowed_first_auth_factors = ["PASSWORD"] } # no emailed code per sign-in: too many emails
  password_policy {
    minimum_length                   = 10
    require_lowercase                = false
    require_uppercase                = false
    require_numbers                  = false
    require_symbols                  = false
    temporary_password_validity_days = 7
  }
  email_configuration {
    email_sending_account = local.has_email ? "DEVELOPER" : "COGNITO_DEFAULT"
    from_email_address    = local.has_email ? "SSN Hacks <${var.email_from}>" : null
    source_arn            = local.has_email ? "arn:aws:ses:${var.region}:${local.account}:identity/${var.email_identity}" : null
  }
  verification_message_template {
    default_email_option = "CONFIRM_WITH_CODE"
    email_subject        = "Your SSN Hacks code"
    email_message        = templatefile("${path.module}/code-email.html", { Site = local.site })
  }
  lifecycle { prevent_destroy = true }
}
resource "aws_cognito_user_pool_client" "dashboard" {
  # No generate_secret line: even "false" makes Terraform replace an imported client, which would break sign-in.
  name         = "${var.name}-dashboard"
  user_pool_id = aws_cognito_user_pool.users.id
  # ADMIN_USER_PASSWORD needs AWS credentials; it is there for smoke tests, not for visitors.
  explicit_auth_flows           = ["ALLOW_USER_PASSWORD_AUTH", "ALLOW_REFRESH_TOKEN_AUTH", "ALLOW_ADMIN_USER_PASSWORD_AUTH"]
  prevent_user_existence_errors = "LEGACY" # so the page can help someone who never confirmed their account
  id_token_validity             = 60
  token_validity_units { id_token = "minutes" }
}
resource "aws_cognito_user_group" "staff" {
  for_each     = toset(["reviewer", "volunteer", "admin"])
  name         = each.key
  user_pool_id = aws_cognito_user_pool.users.id
}

# ---------- API ----------
resource "aws_iam_role" "api" {
  name = "${var.name}-api"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "lambda.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
}
resource "aws_iam_role_policy" "api" {
  name = "${var.name}-api"
  role = aws_iam_role.api.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat([
      { Effect = "Allow", Action = ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem", "dynamodb:Query", "dynamodb:Scan"], Resource = aws_dynamodb_table.main.arn },
      { Effect = "Allow", Action = ["s3:GetObject", "s3:PutObject"], Resource = "${aws_s3_bucket.files.arn}/*" },
      { Effect = "Allow", Action = "s3:ListBucket", Resource = aws_s3_bucket.files.arn }, # so a missing file is 404, not 403
      { Effect = "Allow", Action = "lambda:InvokeFunction", Resource = "arn:aws:lambda:${var.region}:${local.account}:function:${var.name}-api" },
      { Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.api.arn}:*" },
      ], local.has_email ? [
      { Effect = "Allow", Action = "ses:SendEmail", Resource = "*", Condition = { StringEquals = { "ses:FromAddress" = var.email_from } } },
    ] : [])
  })
}
resource "aws_cloudwatch_log_group" "api" {
  name              = "/aws/lambda/${var.name}-api"
  retention_in_days = 30
}
data "archive_file" "api" {
  type        = "zip"
  source_file = "${path.module}/../../dist/lambda.mjs" # made by: pnpm build
  output_path = "${path.module}/.terraform/api.zip"
}
resource "aws_lambda_function" "api" {
  function_name    = "${var.name}-api"
  runtime          = "nodejs22.x"
  architectures    = ["arm64"]
  handler          = "lambda.handler"
  memory_size      = 1024
  timeout          = 120
  role             = aws_iam_role.api.arn
  filename         = data.archive_file.api.output_path
  source_code_hash = data.archive_file.api.output_base64sha256
  environment {
    variables = {
      STAGE           = "prod"
      TABLE_NAME      = aws_dynamodb_table.main.name
      BUCKET_NAME     = aws_s3_bucket.files.id
      SIGNING_SECRET  = var.signing_secret
      EMAIL_FROM      = var.email_from
      DASHBOARD_URL   = local.site
      ALLOWED_ORIGINS = join(",", local.origins)
    }
  }
  depends_on = [aws_cloudwatch_log_group.api, aws_iam_role_policy.api]
}

resource "aws_apigatewayv2_api" "api" {
  name          = "${var.name}-api"
  protocol_type = "HTTP"
  cors_configuration {
    allow_origins = local.origins
    allow_headers = ["authorization", "content-type"]
    allow_methods = ["GET", "POST", "PUT", "PATCH", "DELETE"]
    max_age       = 600
  }
}
resource "aws_apigatewayv2_authorizer" "cognito" {
  api_id           = aws_apigatewayv2_api.api.id
  name             = "${var.name}-cognito"
  authorizer_type  = "JWT"
  identity_sources = ["$request.header.Authorization"]
  jwt_configuration {
    issuer   = "https://cognito-idp.${var.region}.amazonaws.com/${aws_cognito_user_pool.users.id}"
    audience = [aws_cognito_user_pool_client.dashboard.id]
  }
}
resource "aws_apigatewayv2_integration" "api" {
  api_id                 = aws_apigatewayv2_api.api.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.api.arn
  payload_format_version = "2.0"
}
resource "aws_apigatewayv2_route" "health" {
  api_id    = aws_apigatewayv2_api.api.id
  route_key = "GET /health"
  target    = "integrations/${aws_apigatewayv2_integration.api.id}"
}
# One route per method, not $default: $default would also catch CORS preflights and refuse them.
resource "aws_apigatewayv2_route" "signed_in" {
  for_each           = toset(["GET", "POST", "PUT", "PATCH", "DELETE"])
  api_id             = aws_apigatewayv2_api.api.id
  route_key          = "${each.key} /{proxy+}"
  target             = "integrations/${aws_apigatewayv2_integration.api.id}"
  authorization_type = "JWT"
  authorizer_id      = aws_apigatewayv2_authorizer.cognito.id
}
resource "aws_apigatewayv2_stage" "live" {
  api_id      = aws_apigatewayv2_api.api.id
  name        = "$default"
  auto_deploy = true
  default_route_settings {
    throttling_rate_limit  = 300
    throttling_burst_limit = 600
  }
}
resource "aws_lambda_permission" "api" {
  statement_id  = "${var.name}-api-gateway"
  function_name = aws_lambda_function.api.function_name
  action        = "lambda:InvokeFunction"
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.api.execution_arn}/*"
}

# ---------- every minute: free slots whose hold ran out ----------
resource "aws_cloudwatch_event_rule" "release_holds" {
  name                = "${var.name}-release-holds"
  description         = "Frees round 2 slots whose hold ran out"
  schedule_expression = "rate(1 minute)"
}
resource "aws_cloudwatch_event_target" "release_holds" {
  rule      = aws_cloudwatch_event_rule.release_holds.name
  target_id = "api"
  arn       = aws_lambda_function.api.arn
  input     = jsonencode({ task = "release-holds" })
}
resource "aws_lambda_permission" "release_holds" {
  statement_id  = "${var.name}-release-holds"
  function_name = aws_lambda_function.api.function_name
  action        = "lambda:InvokeFunction"
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.release_holds.arn
}
