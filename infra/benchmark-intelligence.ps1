param([string]$Python = (Join-Path $PSScriptRoot '..\.venv\Scripts\python.exe'), [switch]$Planner)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$container = $null
$variables = @('POSTGRES_PASSWORD','NEXORA_DATABASE_URL','NEXORA_INTELLIGENCE_ENABLED',
    'NEXORA_ENVIRONMENT','NEXORA_INTELLIGENCE_CACHE','HF_HOME','NEXORA_CATALOGUE_IMAGES')
$previous = @{}
foreach ($name in $variables) { $previous[$name] = [Environment]::GetEnvironmentVariable($name,'Process') }
Push-Location (Join-Path $PSScriptRoot '..')
try {
    $env:POSTGRES_PASSWORD = [guid]::NewGuid().ToString('N')
    $container = docker run --rm -d --label nexora.phase4.disposable=true `
        --tmpfs /var/lib/postgresql/data -e POSTGRES_PASSWORD -e POSTGRES_DB=nexora_benchmark `
        -p '127.0.0.1::5432' pgvector/pgvector:pg16
    if ($LASTEXITCODE -ne 0) { throw 'Could not start disposable PostgreSQL' }
    $binding = docker port $container 5432/tcp
    if ($LASTEXITCODE -ne 0 -or $binding -notmatch '^127\.0\.0\.1:(\d+)$') { throw 'Invalid database binding' }
    $port = $Matches[1]
    for ($attempt=0; $attempt -lt 30; $attempt++) {
        docker exec $container pg_isready -q -h 127.0.0.1 -U postgres -d nexora_benchmark
        if ($LASTEXITCODE -eq 0) { break }
        Start-Sleep -Seconds 1
    }
    if ($LASTEXITCODE -ne 0) { throw 'Database did not become ready' }
    $env:NEXORA_DATABASE_URL = "postgresql+psycopg://postgres:$($env:POSTGRES_PASSWORD)@127.0.0.1:${port}/nexora_benchmark"
    $env:NEXORA_ENVIRONMENT = 'development'
    $env:NEXORA_INTELLIGENCE_ENABLED = 'true'
    $env:NEXORA_INTELLIGENCE_CACHE = Join-Path (Get-Location) '.model-cache'
    $env:HF_HOME = Join-Path $env:NEXORA_INTELLIGENCE_CACHE 'hf'
    $env:NEXORA_CATALOGUE_IMAGES = Join-Path (Get-Location) 'frontend/public/demo'
    & $Python -m alembic -c backend/alembic.ini upgrade head
    if ($LASTEXITCODE -ne 0) { throw 'Benchmark migration failed' }
    & $Python -m nexora.identity.cli seed-marketplace
    if ($LASTEXITCODE -ne 0) { throw 'Benchmark seed failed' }
    if ($Planner) {
        $comparison = & $Python -m nexora.bundles.verification
        if ($LASTEXITCODE -ne 0) { throw 'Planner benchmark failed' }
        $comparison | Set-Content -LiteralPath docs/bundle-solver-comparison.json -Encoding utf8
        'Planner results saved to docs/bundle-solver-comparison.json'
        return
    }
    $index = & $Python -m nexora.intelligence.cli index
    if ($LASTEXITCODE -ne 0) { throw 'Index generation failed' }
    $index | Set-Content -LiteralPath docs/embedding-generation-expanded.json -Encoding utf8
    $index
    $benchmark = & $Python -m nexora.intelligence.benchmark
    if ($LASTEXITCODE -ne 0) { throw 'Retrieval benchmark failed' }
    $benchmark | Set-Content -LiteralPath docs/benchmark-results-expanded.json -Encoding utf8
    'Benchmark results saved to docs/benchmark-results-expanded.json'
} finally {
    if ($container) { docker stop $container | Out-Null }
    foreach ($name in $previous.Keys) { [Environment]::SetEnvironmentVariable($name,$previous[$name],'Process') }
    Pop-Location
}
