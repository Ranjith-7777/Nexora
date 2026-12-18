param([string]$Python = (Join-Path $PSScriptRoot '..\.venv\Scripts\python.exe'))

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$previousPassword = $env:POSTGRES_PASSWORD
$previousTestUrl = $env:NEXORA_TEST_DATABASE_URL
$containerId = $null
$result = 1
Push-Location (Join-Path $PSScriptRoot '..')
try {
    $env:POSTGRES_PASSWORD = [guid]::NewGuid().ToString('N')
    $containerId = docker run --rm -d --label nexora.phase2.disposable=true `
        --tmpfs /var/lib/postgresql/data -e POSTGRES_PASSWORD -e POSTGRES_DB=nexora_test `
        -p '127.0.0.1::5432' pgvector/pgvector:pg16
    if ($LASTEXITCODE -ne 0) { throw 'Could not start disposable PostgreSQL' }

    $binding = docker port $containerId 5432/tcp
    if ($LASTEXITCODE -ne 0 -or $binding -notmatch '^127\.0\.0\.1:(\d+)$') {
        throw 'Could not determine the disposable PostgreSQL port'
    }
    $port = $Matches[1]
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        docker exec $containerId pg_isready -q -h 127.0.0.1 -U postgres -d nexora_test
        if ($LASTEXITCODE -eq 0) { break }
        Start-Sleep -Seconds 1
    }
    if ($LASTEXITCODE -ne 0) { throw 'Disposable PostgreSQL never became ready' }

    $env:NEXORA_TEST_DATABASE_URL = "postgresql+psycopg://postgres:$($env:POSTGRES_PASSWORD)@127.0.0.1:${port}/nexora_test"
    & $Python -m pytest backend/tests
    $result = $LASTEXITCODE
} finally {
    if ($containerId) {
        docker stop $containerId | Out-Null
        if ($LASTEXITCODE -ne 0) { $result = 1 }
    }
    $env:POSTGRES_PASSWORD = $previousPassword
    $env:NEXORA_TEST_DATABASE_URL = $previousTestUrl
    Pop-Location
}
exit $result
