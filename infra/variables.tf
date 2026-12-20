variable "account_id" {
  description = "AWS account this may be applied to. Any other account is refused."
  type        = string
}

variable "aws_profile" {
  description = "AWS CLI profile. Set to null in CI, where a role is used instead."
  type        = string
  default     = "night-rider"
}

variable "region" {
  type    = string
  default = "ap-south-1"
}

variable "name" {
  type    = string
  default = "night-rider"
}

variable "image_tag" {
  description = "Backend image tag in ECR."
  type        = string
  default     = "initial"
}

variable "backend_running" {
  description = "False stops the backend task, for example while migrations run."
  type        = bool
  default     = true
}

variable "alert_email" {
  description = "Gets cost and outage alerts. Empty creates no email subscription and no budget."
  type        = string
  default     = ""
}

variable "monthly_budget_usd" {
  type    = number
  default = 35
}

variable "secrets_version" {
  description = "Raise by one to generate a new database password and internal key. Also do this if the first apply stopped half way."
  type        = number
  default     = 1
}

variable "task_cpu" {
  type    = number
  default = 256
}

variable "task_memory" {
  type    = number
  default = 512
}

variable "db_instance_class" {
  type    = string
  default = "db.t4g.micro"
}

variable "db_backup_days" {
  type    = number
  default = 7
}

variable "voice_expiry_days" {
  description = "Generated audio is deleted after this many days and made again when needed."
  type        = number
  default     = 30
}

variable "log_retention_days" {
  type    = number
  default = 14
}

variable "extra_cors_origins" {
  description = "More https:// website addresses, such as a custom domain."
  type        = list(string)
  default     = []
}
