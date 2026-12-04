variable "region" {
  type    = string
  default = "us-east-1"
}

variable "project_name" {
  type    = string
  default = "presently"
}

variable "github_repo" {
  type        = string
  description = "GitHub repo allowed to deploy, as owner/name (e.g. johnnyhaut/AttendanceViaQR)"
}

variable "teacher_email" {
  type        = string
  description = "Receives the weekly-report email (must confirm the SNS subscription)"
}

variable "alert_email" {
  type        = string
  description = "Receives CloudWatch failure alarms (must confirm the SNS subscription)"
}

variable "image_tag" {
  type        = string
  default     = "bootstrap"
  description = "Image tag used ONLY when the Lambda is first created. CI updates the code afterward."
}

variable "report_schedule" {
  type    = string
  default = "cron(0 12 ? * MON *)"
}

variable "report_timezone" {
  type    = string
  default = "America/New_York"
}

variable "auth_callback_path" {
  type    = string
  default = "/auth/callback"   # change to match your app
}

variable "auth_logout_path" {
  type    = string
  default = "/"
}