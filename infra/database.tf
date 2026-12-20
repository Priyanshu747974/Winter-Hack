# The password and key below are ephemeral: they go to RDS and Secrets Manager and are never
# written to the Terraform state. New values are stored only when `secrets_version` changes.

ephemeral "random_password" "db" {
  length  = 40
  special = false # safe inside a connection address
}

ephemeral "random_password" "internal_key" {
  length  = 48
  special = false
}

resource "aws_db_subnet_group" "main" {
  name       = var.name
  subnet_ids = aws_subnet.private[*].id
}

resource "aws_db_parameter_group" "main" {
  name   = "${var.name}-pg16"
  family = "postgres16"

  parameter {
    name         = "rds.force_ssl"
    value        = "1"
    apply_method = "pending-reboot"
  }
}

resource "aws_db_instance" "main" {
  identifier     = var.name
  engine         = "postgres"
  engine_version = "16"
  instance_class = var.db_instance_class

  db_name             = "nightrider"
  username            = "nightrider_app"
  password_wo         = ephemeral.random_password.db.result
  password_wo_version = var.secrets_version

  allocated_storage = 20
  storage_type      = "gp3"
  storage_encrypted = true

  db_subnet_group_name   = aws_db_subnet_group.main.name
  vpc_security_group_ids = [aws_security_group.db.id]
  parameter_group_name   = aws_db_parameter_group.main.name
  publicly_accessible    = false

  backup_retention_period    = var.db_backup_days
  backup_window              = "21:00-21:30" # 02:30 IST
  maintenance_window         = "sun:21:45-sun:22:30"
  auto_minor_version_upgrade = true
  copy_tags_to_snapshot      = true

  deletion_protection       = true
  skip_final_snapshot       = false
  final_snapshot_identifier = "${var.name}-final"
}

resource "aws_secretsmanager_secret" "database_url" {
  name        = "${var.name}/database-url"
  description = "Database connection address for the backend"
}

resource "aws_secretsmanager_secret_version" "database_url" {
  secret_id = aws_secretsmanager_secret.database_url.id
  secret_string_wo = join("", [
    "postgresql+psycopg://", aws_db_instance.main.username, ":", ephemeral.random_password.db.result,
    "@", aws_db_instance.main.endpoint, "/", aws_db_instance.main.db_name, "?sslmode=require",
  ])
  secret_string_wo_version = var.secrets_version
}

resource "aws_secretsmanager_secret" "internal_key" {
  name        = "${var.name}/internal-api-key"
  description = "Key for the backend's internal endpoints"
}

resource "aws_secretsmanager_secret_version" "internal_key" {
  secret_id                = aws_secretsmanager_secret.internal_key.id
  secret_string_wo         = ephemeral.random_password.internal_key.result
  secret_string_wo_version = var.secrets_version
}
