<#
Release the backend: build and push the image, stop the old version, update the database,
start the new version. The API is unavailable for a few minutes.

    .\scripts\deploy_backend.ps1
#>
param(
    [string]$Profile = 'night-rider',
    [string]$Region = 'ap-south-1',
    [string]$Tag = (Get-Date -Format 'yyyyMMdd-HHmmss')
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$infra = Join-Path $root 'infra'

function Invoke-Step([string]$What, [scriptblock]$Run) {
    Write-Host "== $What"
    & $Run
    if ($LASTEXITCODE -ne 0) { throw "$What failed (exit code $LASTEXITCODE)" }
}
function Get-Output([string]$Name) {
    $value = terraform "-chdir=$infra" output -raw $Name
    if ($LASTEXITCODE -ne 0) { throw "Terraform output '$Name' is missing. Run terraform apply in infra first." }
    $value
}

$repo = Get-Output 'ecr_repository'
$cluster = Get-Output 'cluster'
$image = "${repo}:$Tag"

Invoke-Step 'Sign in to the image registry' {
    # cmd keeps the password out of PowerShell's text conversion
    cmd /c "aws ecr get-login-password --region $Region --profile $Profile | docker login --username AWS --password-stdin $($repo.Split('/')[0])"
}
Invoke-Step 'Build and push the image' {
    docker buildx build --platform linux/arm64 --provenance=false -t $image --push (Join-Path $root 'backend')
}
Invoke-Step 'Stop the running version' {
    terraform "-chdir=$infra" apply -input=false -auto-approve -var "image_tag=$Tag" -var 'backend_running=false'
}
aws ecs wait services-stable --cluster $cluster --services backend --profile $Profile --region $Region

Write-Host '== Update the database'
$overrides = Join-Path $env:TEMP 'nr-migrate.json'
$network = Join-Path $env:TEMP 'nr-network.json'
$command = 'alembic upgrade head && python -m app.database.seed && python -m app.scripts.pregenerate_voice hi && python -m app.scripts.pregenerate_voice en'
$json = @{ containerOverrides = @(@{ name = 'backend'; command = @('sh', '-c', $command) }) } | ConvertTo-Json -Depth 5
[IO.File]::WriteAllText($overrides, $json)
[IO.File]::WriteAllText($network, (Get-Output 'task_network'))
$task = aws ecs run-task --cluster $cluster --launch-type FARGATE --task-definition (Get-Output 'task_definition') `
    --network-configuration "file://$network" --overrides "file://$overrides" `
    --query 'tasks[0].taskArn' --output text --profile $Profile --region $Region
if ($LASTEXITCODE -ne 0 -or $task -notlike 'arn:*') { throw 'The database task could not start' }
aws ecs wait tasks-stopped --cluster $cluster --tasks $task --profile $Profile --region $Region
$code = aws ecs describe-tasks --cluster $cluster --tasks $task --query 'tasks[0].containers[0].exitCode' `
    --output text --profile $Profile --region $Region
if ($code -ne '0') {
    throw "The database task ended with code $code. The backend stays stopped. See the log group /ecs/night-rider-backend."
}

Invoke-Step 'Start the new version' {
    terraform "-chdir=$infra" apply -input=false -auto-approve -var "image_tag=$Tag"
}
Invoke-Step 'Wait until it is healthy' {
    aws ecs wait services-stable --cluster $cluster --services backend --profile $Profile --region $Region
}
Write-Host "Released $Tag at $(Get-Output 'api_url')"
Write-Host "Keep this line in infra/terraform.tfvars, so a later apply does not change the version:"
Write-Host "image_tag = `"$Tag`""
