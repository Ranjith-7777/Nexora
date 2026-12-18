param([string] $Grep)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$project = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$network = 'nexora-e2e-' + [guid]::NewGuid().ToString('N').Substring(0, 10)
$db = $null
$backend = $null
$twinWorker = $null
$indexWorker = $null
$frontend = $null
$createdNetwork = $false
$original = @{}
$variables = @('POSTGRES_PASSWORD', 'NEXORA_DB_PASSWORD', 'NEXORA_DB_HOST', 'NEXORA_DB_NAME',
    'NEXORA_DB_USER', 'NEXORA_PUBLIC_ORIGIN', 'NEXORA_E2E_ORIGIN', 'NEXORA_E2E_PASSWORD')
foreach ($name in $variables) { $original[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }

try {
    $env:POSTGRES_PASSWORD = [guid]::NewGuid().ToString('N')
    $env:NEXORA_DB_PASSWORD = $env:POSTGRES_PASSWORD
    $env:NEXORA_DB_HOST = 'database'
    $env:NEXORA_DB_NAME = 'nexora_e2e'
    $env:NEXORA_DB_USER = 'postgres'
    $env:NEXORA_E2E_PASSWORD = [guid]::NewGuid().ToString('N')
    $dbEnv = @('-e','NEXORA_DB_HOST','-e','NEXORA_DB_NAME','-e','NEXORA_DB_USER','-e','NEXORA_DB_PASSWORD')

    docker network create $network | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not create the isolated test network' }
    $createdNetwork = $true
    $db = docker run --rm -d --network $network --network-alias database --tmpfs /var/lib/postgresql/data `
        -e POSTGRES_PASSWORD -e POSTGRES_DB=nexora_e2e pgvector/pgvector:pg16
    if ($LASTEXITCODE -ne 0) { throw 'Could not start test PostgreSQL' }
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        docker exec $db pg_isready -q -h 127.0.0.1 -U postgres -d nexora_e2e
        if ($LASTEXITCODE -eq 0) { break }
        Start-Sleep -Seconds 1
    }
    if ($LASTEXITCODE -ne 0) { throw 'Test PostgreSQL never became ready' }

    $frontend = docker run --rm -d --network $network -p '127.0.0.1::80' nexora-frontend:latest
    if ($LASTEXITCODE -ne 0) { throw 'Build the frontend image with Docker Compose first' }
    $binding = docker port $frontend 80/tcp
    if ($LASTEXITCODE -ne 0 -or $binding -notmatch '^127\.0\.0\.1:\d+$') { throw 'Could not resolve the test frontend port' }
    $env:NEXORA_E2E_ORIGIN = "http://$binding"
    $env:NEXORA_PUBLIC_ORIGIN = $env:NEXORA_E2E_ORIGIN

    docker run --rm --network $network @dbEnv nexora-api:local alembic upgrade head
    if ($LASTEXITCODE -ne 0) { throw 'Test schema migration failed' }
    $apiImage = 'nexora-api:local'
    $aiEnv = @()
    if ($env:NEXORA_E2E_INTELLIGENCE -eq '1') {
        docker build -f backend/Dockerfile --target intelligence -t nexora-api:intelligence $project
        if ($LASTEXITCODE -ne 0) { throw 'Could not build intelligence API image' }
        $apiImage = 'nexora-api:intelligence'
        $cachePath = Join-Path $project '.model-cache'
        $aiEnv = @('-e','NEXORA_INTELLIGENCE_ENABLED=true','-e','NEXORA_INTELLIGENCE_CACHE=/models','-e','HF_HOME=/models/hf','-e','NEXORA_CATALOGUE_IMAGES=/app/demo','-v',"${cachePath}:/models")
    }
    $fixture = @'
import os
from datetime import UTC, datetime
from sqlalchemy.orm import Session
from nexora.catalog.demo import seed_demo
from nexora.core.config import Settings
from nexora.db.session import database_engine
from nexora.identity.models import RoleName, SellerProfile
from nexora.identity.schemas import Registration
from nexora.identity.service import create_user

engine = database_engine(Settings().db_url)
with Session(engine) as db, db.begin():
    password = os.environ["NEXORA_E2E_PASSWORD"]
    accounts = {
        role: create_user(db, Registration(email=f"{role.lower()}-e2e@example.com",
                           password=password, display_name=f"{role.title()} E2E"), role)
        for role in (RoleName.ADMIN, RoleName.SELLER)
    }
    create_user(db, Registration(email="buyer-e2e@example.com", password=password, display_name="Browser Buyer"))
    db.add(SellerProfile(user_id=accounts[RoleName.SELLER].id, business_name="Browser Vendor",
                         description="Disposable browser fixture", status="approved",
                         approved_at=datetime.now(UTC), approved_by=accounts[RoleName.ADMIN].id))
    seed_demo(db)
engine.dispose()
'@
    $fixture | docker run --rm -i --network $network @dbEnv -e NEXORA_E2E_PASSWORD nexora-api:local python -
    if ($LASTEXITCODE -ne 0) { throw 'Test data setup failed' }
    $backend = docker run --rm -d --network $network --network-alias backend @dbEnv @aiEnv `
        -e NEXORA_PUBLIC_ORIGIN $apiImage
    if ($LASTEXITCODE -ne 0) { throw 'Could not start test backend' }
    $twinWorker = docker run --rm -d --network $network @dbEnv nexora-api:local python -m nexora.twins.worker
    if ($LASTEXITCODE -ne 0) { throw 'Could not start test twin worker' }
    if ($env:NEXORA_E2E_INTELLIGENCE -eq '1') {
        $indexWorker = docker run --rm -d --network $network @dbEnv @aiEnv $apiImage python -m nexora.intelligence.worker
        if ($LASTEXITCODE -ne 0) { throw 'Could not start test intelligence worker' }
    }
    $ready = $false
    for ($attempt = 0; $attempt -lt 15; $attempt++) {
        try {
            $ready = (Invoke-RestMethod "$env:NEXORA_E2E_ORIGIN/api/v1/ready" -TimeoutSec 3).status -eq 'ok'
            if ($ready) { break }
        } catch { Start-Sleep -Seconds 1 }
    }
    if (-not $ready) { throw 'The browser test stack did not become ready' }
    Push-Location (Join-Path $project 'frontend')
    try {
        if ($Grep) { npm.cmd run test:e2e -- --grep $Grep }
        else { npm.cmd run test:e2e }
        if ($LASTEXITCODE -ne 0) { throw 'Playwright marketplace tests failed' }
    } finally { Pop-Location }
} finally {
    if ($indexWorker) { docker stop $indexWorker | Out-Null }
    if ($twinWorker) { docker stop $twinWorker | Out-Null }
    if ($backend) { docker stop $backend | Out-Null }
    if ($frontend) { docker stop $frontend | Out-Null }
    if ($db) { docker stop $db | Out-Null }
    if ($createdNetwork) { docker network rm $network | Out-Null }
    foreach ($name in $original.Keys) {
        [Environment]::SetEnvironmentVariable($name, $original[$name], 'Process')
    }
}
