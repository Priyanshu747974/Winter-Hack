# The website. Releases are uploaded by scripts/deploy_frontend.ps1. To build from GitHub
# instead, connect the repository once in the Amplify console; amplify.yml is ready for it.

locals {
  site_branch = "main"
}

resource "aws_amplify_app" "frontend" {
  name     = var.name
  platform = "WEB"

  environment_variables = {
    VITE_API_BASE_URL         = "${aws_apigatewayv2_api.main.api_endpoint}/api/v1"
    AMPLIFY_MONOREPO_APP_ROOT = "frontend"
  }

  # Page addresses such as /safety are handled by the app, so serve index.html for them
  custom_rule {
    source = "</^[^.]+$|\\.(?!(css|gif|ico|jpg|jpeg|js|json|map|png|svg|txt|webmanifest|webp|woff|woff2)$)([^.]+$)/>"
    target = "/index.html"
    status = "200"
  }

  custom_headers = file("${path.module}/../customHttp.yml")

  lifecycle {
    # The first two are set when GitHub is connected. Amplify returns the headers in another
    # format, which would show as a change every time; after editing customHttp.yml, remove
    # custom_headers from this list for one apply.
    ignore_changes = [repository, build_spec, custom_headers]
  }
}

resource "aws_amplify_branch" "main" {
  app_id      = aws_amplify_app.frontend.id
  branch_name = local.site_branch
  stage       = "PRODUCTION"
}
