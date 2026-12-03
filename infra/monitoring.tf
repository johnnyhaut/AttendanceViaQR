resource "aws_sns_topic" "alerts" {
  name = "${local.name}-alerts"
}

resource "aws_sns_topic_subscription" "alerts_email" {
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email
}

# app.py catches every exception and returns a normal response, so Lambda's
# own "Errors" metric stays at zero for most failures (including a failed
# weekly report). It does log "Unhandled request failure" each time, so count that.
resource "aws_cloudwatch_log_metric_filter" "unhandled" {
  name           = "unhandled-failures"
  log_group_name = aws_cloudwatch_log_group.api.name
  pattern        = "\"Unhandled request failure\""

  metric_transformation {
    name      = "UnhandledFailures"
    namespace = "AttendanceViaQR"
    value     = "1"
  }
}

resource "aws_cloudwatch_metric_alarm" "unhandled" {
  alarm_name          = "${local.name}-unhandled-failures"
  alarm_description   = "app.py logged an unhandled exception (API request or weekly report)"
  namespace           = "AttendanceViaQR"
  metric_name         = "UnhandledFailures"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]

  depends_on = [aws_cloudwatch_log_metric_filter.unhandled]
}

# Catches crashes, timeouts, and import errors that bypass app.py's try/except.
resource "aws_cloudwatch_metric_alarm" "lambda_errors" {
  alarm_name          = "${local.name}-lambda-errors"
  namespace           = "AWS/Lambda"
  metric_name         = "Errors"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]

  dimensions = {
    FunctionName = aws_lambda_function.api.function_name
  }
}

resource "aws_cloudwatch_metric_alarm" "api_5xx" {
  alarm_name          = "${local.name}-api-5xx"
  namespace           = "AWS/ApiGateway"
  metric_name         = "5xx"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]

  dimensions = {
    ApiId = aws_apigatewayv2_api.http.id
  }
}
