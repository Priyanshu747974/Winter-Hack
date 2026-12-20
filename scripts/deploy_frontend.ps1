<#
Build the website for the live API and upload it to Amplify. GitHub is not involved.

    .\scripts\deploy_frontend.ps1
#>
param(
    [string]$Profile = 'night-rider',
    [string]$Region = 'ap-south-1',
    [string]$Branch = 'main'
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$infra = Join-Path $root 'infra'
$frontend = Join-Path $root 'frontend'

function Get-Output([string]$Name) {
    $value = terraform "-chdir=$infra" output -raw $Name
    if ($LASTEXITCODE -ne 0) { throw "Terraform output '$Name' is missing. Run terraform apply in infra first." }
    $value
}

$app = Get-Output 'amplify_app_id'
$env:VITE_API_BASE_URL = "$(Get-Output 'api_url')/api/v1"
Push-Location $frontend
try {
    npm ci
    if ($LASTEXITCODE -ne 0) { throw 'npm ci failed' }
    npm run build
    if ($LASTEXITCODE -ne 0) { throw 'The build failed' }
} finally {
    Pop-Location
    Remove-Item Env:VITE_API_BASE_URL
}
$dist = Join-Path $frontend 'dist'
if (Select-String -Path (Join-Path $dist 'assets\*.js') -Pattern '127\.0\.0\.1:8001' -List) {
    throw 'The build still points to this computer'
}

# Windows' own tar writes zip files with forward slashes, which Amplify needs
$zip = Join-Path $env:TEMP 'night-rider-site.zip'
if (Test-Path $zip) { Remove-Item $zip }
& "$env:SystemRoot\System32\tar.exe" -a -c -f $zip -C $dist '*'
if ($LASTEXITCODE -ne 0) { throw 'Could not pack the website' }

$deployment = aws amplify create-deployment --app-id $app --branch-name $Branch --profile $Profile --region $Region | ConvertFrom-Json
Invoke-WebRequest -Uri $deployment.zipUploadUrl -Method Put -InFile $zip -ContentType 'application/zip' -UseBasicParsing | Out-Null
aws amplify start-deployment --app-id $app --branch-name $Branch --job-id $deployment.jobId --profile $Profile --region $Region | Out-Null

do {
    Start-Sleep -Seconds 5
    $status = aws amplify get-job --app-id $app --branch-name $Branch --job-id $deployment.jobId `
        --query 'job.summary.status' --output text --profile $Profile --region $Region
    Write-Host "Amplify: $status"
} while ($status -in 'PENDING', 'PROVISIONING', 'RUNNING')
if ($status -ne 'SUCCEED') { throw "The website release ended as $status" }
Write-Host "Released at $(Get-Output 'site_url')"
