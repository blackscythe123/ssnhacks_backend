output "api_url" { value = aws_apigatewayv2_api.api.api_endpoint }
output "dashboard_url" { value = local.site }
output "distribution_id" { value = aws_cloudfront_distribution.web.id }
output "web_bucket_name" { value = aws_s3_bucket.web.id }
output "user_pool_id" { value = aws_cognito_user_pool.users.id }
output "user_pool_client_id" { value = aws_cognito_user_pool_client.dashboard.id }
