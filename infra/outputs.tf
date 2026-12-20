output "api_url" {
  value = local.api_url
}

output "site_url" {
  value = local.site_url
}

output "swagger_url" {
  value = "${local.api_url}/docs"
}

output "ecr_repository" {
  value = aws_ecr_repository.backend.repository_url
}

output "amplify_app_id" {
  value = aws_amplify_app.frontend.id
}

output "cluster" {
  value = aws_ecs_cluster.main.name
}

output "task_definition" {
  value = aws_ecs_task_definition.backend.arn
}

output "task_network" {
  description = "Network settings for one-off tasks such as migrations."
  value = jsonencode({
    awsvpcConfiguration = {
      subnets        = aws_subnet.public[*].id
      securityGroups = [aws_security_group.task.id]
      assignPublicIp = "ENABLED"
    }
  })
}

output "audio_bucket" {
  value = aws_s3_bucket.audio.id
}

output "safety_topic_arn" {
  value = aws_sns_topic.safety.arn
}
