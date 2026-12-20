locals {
  port      = 8000
  ip_header = "x-client-ip"
  api_url   = aws_apigatewayv2_api.main.api_endpoint
  site_url  = "https://${local.site_branch}.${aws_amplify_app.frontend.default_domain}"

  environment = {
    APP_ENV               = "prod"
    LOG_FORMAT            = "json"
    PUBLIC_BASE_URL       = local.api_url
    CORS_ORIGINS          = jsonencode(concat([local.site_url], var.extra_cors_origins))
    CLIENT_IP_HEADER      = local.ip_header
    LEGACY_TOKEN_CLAIM    = "false"
    AWS_MODE              = "real"
    AWS_REGION            = var.region
    AUDIO_STORAGE         = "s3"
    AUDIO_S3_BUCKET       = aws_s3_bucket.audio.id
    AUDIO_S3_PREFIX       = "voice/"
    ALERT_NOTIFIER        = "sns"
    SNS_TOPIC_ARN         = aws_sns_topic.safety.arn
    ROUTING_PROVIDER      = "osrm"
    ROUTE_DURATION_FACTOR = "1.25"
    SAFETY__SCHEDULER     = "apscheduler"
  }
}

resource "aws_ecr_repository" "backend" {
  name                 = "${var.name}-backend"
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration { scan_on_push = true }
}

resource "aws_ecr_lifecycle_policy" "backend" {
  repository = aws_ecr_repository.backend.name
  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the last 5 images"
      selection    = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 5 }
      action       = { type = "expire" }
    }]
  })
}

resource "aws_cloudwatch_log_group" "backend" {
  name              = "/ecs/${var.name}-backend"
  retention_in_days = var.log_retention_days
}

# ---------- safety alert emails ----------

resource "aws_sns_topic" "safety" {
  name = "${var.name}-safety-alerts"
}

# ---------- the backend ----------

resource "aws_ecs_cluster" "main" {
  name = var.name
}

resource "aws_ecs_task_definition" "backend" {
  family                   = "${var.name}-backend"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.task_cpu
  memory                   = var.task_memory
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn

  runtime_platform {
    cpu_architecture        = "ARM64"
    operating_system_family = "LINUX"
  }

  container_definitions = jsonencode([{
    name         = "backend"
    image        = "${aws_ecr_repository.backend.repository_url}:${var.image_tag}"
    essential    = true
    portMappings = [{ containerPort = local.port, protocol = "tcp" }]
    environment  = [for k, v in local.environment : { name = k, value = v }]
    secrets = [
      { name = "DATABASE_URL", valueFrom = aws_secretsmanager_secret.database_url.arn },
      { name = "INTERNAL_API_KEY", valueFrom = aws_secretsmanager_secret.internal_key.arn },
    ]
    healthCheck = {
      command = ["CMD", "python", "-c",
      "import urllib.request as u; u.urlopen('http://127.0.0.1:${local.port}/api/v1/health', timeout=4)"]
      interval    = 30
      timeout     = 5
      retries     = 3
      startPeriod = 60
    }
    stopTimeout = 30
    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.backend.name
        awslogs-region        = var.region
        awslogs-stream-prefix = "app"
      }
    }
  }])
}

resource "aws_service_discovery_private_dns_namespace" "main" {
  name = "${var.name}.internal"
  vpc  = aws_vpc.main.id
}

resource "aws_service_discovery_service" "backend" {
  name = "backend"
  dns_config {
    namespace_id = aws_service_discovery_private_dns_namespace.main.id
    dns_records {
      type = "SRV" # carries the port as well as the address
      ttl  = 10
    }
  }
  force_destroy = true
}

resource "aws_ecs_service" "backend" {
  name            = "backend"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.backend.arn
  desired_count   = var.backend_running ? 1 : 0
  launch_type     = "FARGATE"

  # Stop the old task before starting the new one. The safety check-in job and the request
  # limits live inside the task, so two must never run side by side. A release therefore
  # makes the API unavailable for about a minute.
  deployment_minimum_healthy_percent = 0
  deployment_maximum_percent         = 100

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  network_configuration {
    subnets          = aws_subnet.public[*].id
    security_groups  = [aws_security_group.task.id]
    assign_public_ip = true
  }

  service_registries {
    registry_arn   = aws_service_discovery_service.backend.arn
    container_name = "backend"
    container_port = local.port
  }

  depends_on = [
    aws_iam_role_policy.execution,
    aws_iam_role_policy.task,
    aws_secretsmanager_secret_version.database_url,
    aws_secretsmanager_secret_version.internal_key,
  ]
}
