# --- Bucket where the weekly CSV report is written (app.py: REPORT_BUCKET) ---
resource "aws_s3_bucket" "reports" {
  bucket        = "${local.name}-reports-${local.account_id}"
  force_destroy = true
}

resource "aws_s3_bucket_public_access_block" "reports" {
  bucket                  = aws_s3_bucket.reports.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "reports" {
  bucket = aws_s3_bucket.reports.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "reports" {
  bucket = aws_s3_bucket.reports.id

  rule {
    id     = "expire-old-reports"
    status = "Enabled"

    filter {
      prefix = "weekly/"
    }

    expiration {
      days = 365
    }
  }
}

# --- SNS: tells the teacher a report is ready ---
# app.py does not publish to SNS itself, so S3 publishes when the CSV lands.
resource "aws_sns_topic" "report_ready" {
  name = "${local.name}-report-ready"
}

resource "aws_sns_topic_subscription" "teacher" {
  topic_arn = aws_sns_topic.report_ready.arn
  protocol  = "email"
  endpoint  = var.teacher_email
}

data "aws_iam_policy_document" "report_topic" {
  statement {
    actions   = ["sns:Publish"]
    resources = [aws_sns_topic.report_ready.arn]

    principals {
      type        = "Service"
      identifiers = ["s3.amazonaws.com"]
    }

    condition {
      test     = "ArnLike"
      variable = "aws:SourceArn"
      values   = [aws_s3_bucket.reports.arn]
    }

    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [local.account_id]
    }
  }
}

resource "aws_sns_topic_policy" "report_ready" {
  arn    = aws_sns_topic.report_ready.arn
  policy = data.aws_iam_policy_document.report_topic.json
}

resource "aws_s3_bucket_notification" "report_created" {
  bucket = aws_s3_bucket.reports.id

  topic {
    topic_arn     = aws_sns_topic.report_ready.arn
    events        = ["s3:ObjectCreated:*"]
    filter_prefix = "weekly/"
    filter_suffix = ".csv"
  }

  depends_on = [aws_sns_topic_policy.report_ready]
}

# --- EventBridge Scheduler: weekly trigger for the same Lambda ---
data "aws_iam_policy_document" "scheduler_trust" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["scheduler.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "scheduler" {
  name               = "${local.name}-scheduler"
  assume_role_policy = data.aws_iam_policy_document.scheduler_trust.json
}

resource "aws_iam_role_policy" "scheduler_invoke" {
  name = "invoke-lambda"
  role = aws_iam_role.scheduler.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = "lambda:InvokeFunction"
      Resource = aws_lambda_function.api.arn
    }]
  })
}

resource "aws_scheduler_schedule" "weekly_report" {
  name                         = "${local.name}-weekly-report"
  group_name                   = "default"
  schedule_expression          = var.report_schedule
  schedule_expression_timezone = var.report_timezone

  flexible_time_window {
    mode = "OFF"
  }

  target {
    arn      = aws_lambda_function.api.arn
    role_arn = aws_iam_role.scheduler.arn
    # app.py checks event["source"] == "aws.scheduler"
    input = jsonencode({
      source = "aws.scheduler"
      detail = { action = "weekly-report" }
    })

    retry_policy {
      maximum_retry_attempts = 2
    }
  }
}
