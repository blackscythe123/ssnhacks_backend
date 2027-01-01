variable "name" {
  description = "Start of every resource name. Use another one to run a second copy in the same account."
  type        = string
  default     = "ssnhacks"
}
variable "region" {
  type    = string
  default = "ap-south-1"
}
variable "signing_secret" {
  description = "Signs QR tickets, at least 32 characters. It must never change once tickets are out. Pass it as TF_VAR_signing_secret."
  type        = string
  sensitive   = true
  validation {
    condition     = length(var.signing_secret) >= 32
    error_message = "The signing secret must be at least 32 characters."
  }
}
variable "email_from" {
  description = "Sender address. Its SES identity must already be verified. Empty turns our emails off."
  type        = string
  default     = ""
}
variable "email_identity" {
  description = "The verified SES identity (the address itself, or its domain)."
  type        = string
  default     = ""
}
variable "dashboard_domain" {
  description = "Own domain for the dashboard. Empty uses the CloudFront address."
  type        = string
  default     = ""
}
variable "dashboard_cert_arn" {
  description = "Issued ACM certificate for dashboard_domain, in us-east-1."
  type        = string
  default     = ""
}
