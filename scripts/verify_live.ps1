<#
Check the live system from outside, the way a rider's phone uses it.

    .\scripts\verify_live.ps1                     # addresses from Terraform
    .\scripts\verify_live.ps1 -ApiUrl https://... -SiteUrl https://...

Signed-in checks need a test rider. Set these first; signing in ends that rider's other session:
    $env:NR_TEST_PHONE = '+91...'; $env:NR_TEST_PIN = '....'
Add -SendTestAlert to email that rider's verified trusted contact.
#>
param(
    [string]$ApiUrl,
    [string]$SiteUrl,
    [switch]$SendTestAlert
)
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$infra = Join-Path (Split-Path $PSScriptRoot -Parent) 'infra'
if (-not $ApiUrl) { $ApiUrl = terraform "-chdir=$infra" output -raw api_url }
if (-not $SiteUrl) { $SiteUrl = terraform "-chdir=$infra" output -raw site_url }
$api = "$($ApiUrl.TrimEnd('/'))/api/v1"
$script:failed = 0
$script:audio = $null
$script:token = $null

function Test-Live([string]$Name, [scriptblock]$Check) {
    try {
        $detail = & $Check
        Write-Host ("PASS  {0}  {1}" -f $Name, $detail) -ForegroundColor Green
    } catch {
        $script:failed++
        Write-Host ("FAIL  {0}  {1}" -f $Name, $_.Exception.Message) -ForegroundColor Red
    }
}
function Write-Skip([string]$Name, [string]$Why) { Write-Host "SKIP  $Name  $Why" -ForegroundColor Yellow }
function Assert-That($Condition, [string]$Message) { if (-not $Condition) { throw $Message } }
function Send-Json([string]$Method, [string]$Path, $Body, [hashtable]$Headers = @{}) {
    $req = @{ Method = $Method; Uri = "$api$Path"; Headers = $Headers; TimeoutSec = 35 }
    if ($null -ne $Body) {
        $req.Body = [Text.Encoding]::UTF8.GetBytes(($Body | ConvertTo-Json -Depth 6))
        $req.ContentType = 'application/json'
    }
    Invoke-RestMethod @req
}
function Get-Status([string]$Uri, [string]$Method = 'Get', [hashtable]$Headers = @{}) {
    try { [int](Invoke-WebRequest -Uri $Uri -Method $Method -Headers $Headers -UseBasicParsing -TimeoutSec 35).StatusCode }
    catch { if ($_.Exception.Response) { [int]$_.Exception.Response.StatusCode } else { throw } }
}

Test-Live 'Backend and database' {
    $h = Send-Json Get '/health'
    Assert-That ($h.status -eq 'ok' -and $h.db -eq 'ok') "status=$($h.status) db=$($h.db)"
    'both ok'
}
Test-Live 'Real AWS services in use' {
    $s = Send-Json Get '/integrations/status' | ConvertTo-Json -Depth 6 -Compress
    Assert-That ($s -notmatch '"mock"') "a simulated service is active: $s"
    'nothing simulated'
}
Test-Live 'Current risk' {
    $r = Send-Json Get '/risk/current?lat=28.6315&lon=77.2167&riding_speed_kmh=30'
    Assert-That ($null -ne $r.risk.ride_risk) 'no score returned'
    "Delhi scores $($r.risk.ride_risk) of 100"
}
Test-Live 'Route alternatives' {
    $r = Send-Json Post '/route/alternatives' @{
        pickup = @{ lat = 28.6315; lon = 77.2167 }; drop = @{ lat = 28.6129; lon = 77.2295 }
        departure_time = [DateTimeOffset]::Now.ToString('o'); alternatives = $true
    }
    Assert-That ($r.routes.Count -ge 1 -and $r.routes[0].steps.Count -ge 2) 'no usable route'
    "$($r.routes.Count) route(s), $($r.routes[0].distance_km) km, $($r.routes[0].steps.Count) steps"
}
foreach ($language in 'hi', 'en') {
    Test-Live "Spoken obstacle alert ($language)" {
        $v = Send-Json Post '/voice/obstacle-alert' @{ category = 'truck'; distance_m = 200; language = $language }
        Assert-That $v.audio 'no audio; speech generation or storage failed'
        Assert-That ($v.audio.provider -in 'polly', 'cache') "audio came from $($v.audio.provider)"
        $script:audio = $v.audio.url
        $clip = Invoke-WebRequest -Uri $v.audio.url -UseBasicParsing -TimeoutSec 35
        Assert-That ($clip.RawContentLength -gt 5000) "only $($clip.RawContentLength) bytes"
        "$([math]::Round($clip.RawContentLength / 1KB)) KB of audio"
    }
}
Test-Live 'Audio storage is private' {
    Assert-That $script:audio 'no clip to check'
    $bare = $script:audio.Split('?')[0]
    Assert-That ($bare -match '^https://[^/]*amazonaws\.com/') 'the clip is not in cloud storage'
    $code = Get-Status $bare
    Assert-That ($code -eq 403) "an unsigned link returned $code"
    'a link without a signature is refused'
}
Test-Live 'Private data needs sign-in' {
    foreach ($p in '/trusted-contacts', '/notifications', '/safety/sessions/active', '/riders/00000000-0000-0000-0000-000000000000') {
        $code = Get-Status "$api$p"
        Assert-That ($code -eq 401) "$p returned $code"
    }
    'refused without a token'
}
Test-Live 'Internal endpoints are closed' {
    $code = Get-Status "$api/internal/safety/sweep" 'Post'
    Assert-That ($code -in 401, 403, 404, 422) "returned $code"
    "returns $code without the key"
}
Test-Live 'Website opens, also on inner pages' {
    foreach ($p in '/', '/safety') {
        $page = Invoke-WebRequest -Uri "$($SiteUrl.TrimEnd('/'))$p" -UseBasicParsing -TimeoutSec 35
        Assert-That ($page.StatusCode -eq 200 -and $page.Content -match 'id="root"') "$p did not return the app"
    }
    'ok'
}
Test-Live 'Website is installable' {
    $m = Invoke-WebRequest -Uri "$($SiteUrl.TrimEnd('/'))/manifest.webmanifest" -UseBasicParsing
    $text = if ($m.Content -is [byte[]]) { [Text.Encoding]::UTF8.GetString($m.Content) } else { $m.Content }
    Assert-That (($text | ConvertFrom-Json).icons.Count -ge 2) 'manifest or icons missing'
    'ok'
}
Test-Live 'Website may call the API, others may not' {
    $ask = { param($origin) (Invoke-WebRequest -Uri "$api/health" -Headers @{ Origin = $origin } -UseBasicParsing).Headers['Access-Control-Allow-Origin'] }
    Assert-That ((& $ask $SiteUrl.TrimEnd('/')) -eq $SiteUrl.TrimEnd('/')) 'the website address is not allowed'
    Assert-That (-not (& $ask 'https://example.com')) 'another website is allowed'
    'ok'
}

if ($env:NR_TEST_PHONE -and $env:NR_TEST_PIN) {
    Test-Live 'Sign-in' {
        $r = Send-Json Post '/riders/login' @{ phone = $env:NR_TEST_PHONE; pin = $env:NR_TEST_PIN }
        $script:token = $r.access_token
        Assert-That $script:token 'no session returned'
        'ok'
    }
    if ($script:token) {
        $auth = @{ Authorization = "Bearer $($script:token)" }
        $contacts = @(Send-Json Get '/trusted-contacts' $null $auth | ForEach-Object { $_ })
        $ready = $contacts | Where-Object { $_.verification_status -eq 'verified' } | Select-Object -First 1
        if (-not $ready) {
            Write-Skip 'Test alert' 'this rider has no contact who confirmed the email'
        } elseif (-not $SendTestAlert) {
            Write-Skip 'Test alert' 'add -SendTestAlert to send one email'
        } else {
            Test-Live 'Test alert' {
                $t = Send-Json Post "/trusted-contacts/$($ready.id)/test" $null $auth
                Assert-That ($t.notification.status -eq 'accepted') "status is $($t.notification.status)"
                'accepted by the email service; check the inbox to confirm it arrived'
            }
        }
        Test-Live 'Sign-out' {
            Send-Json Post '/riders/logout' $null $auth | Out-Null
            $code = Get-Status "$api/trusted-contacts" 'Get' $auth
            Assert-That ($code -eq 401) "the old session still returned $code"
            'the session no longer works'
        }
    }
} else {
    Write-Skip 'Signed-in checks' 'set NR_TEST_PHONE and NR_TEST_PIN'
}

Write-Host ''
if ($script:failed) { Write-Host "$($script:failed) check(s) failed" -ForegroundColor Red; exit 1 }
Write-Host 'All executed checks passed' -ForegroundColor Green
