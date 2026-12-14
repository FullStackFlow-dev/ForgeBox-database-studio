terraform {
  required_version = ">= 1.8.0"
}

variable "environment" {
  type        = string
  default     = "production"
  description = "ForgeBox Enterprise deployment environment (development, staging, production)"
}

variable "aws_region" {
  type        = string
  default     = "eu-west-1"
  description = "Target cloud region for ForgeBox multi-cloud control plane"
}

output "forgebox_cluster_summary" {
  value = "ForgeBox Enterprise control plane configured for ${var.environment} in ${var.aws_region}"
}
