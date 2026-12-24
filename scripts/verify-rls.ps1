# Verifies the RLS blind rule against a local PostgreSQL (no Docker needed).
#
# Prereq: a Postgres server running on -Port with a superuser named postgres
# (trust auth). See scripts/verify-rls/README.md for the one-time setup using
# the portable EDB binaries.
#
# Usage:  powershell -File scripts\verify-rls.ps1 [-PgBin <path>] [-Port 5433]

param(
  [string]$PgBin = "C:\Users\thede\pg17-portable\pgsql\bin",
  [int]$Port = 5433,
  [string]$DbName = "mash_rls_check"
)

$ErrorActionPreference = "Stop"
$repo = Split-Path $PSScriptRoot -Parent
$psql = Join-Path $PgBin "psql.exe"

function Invoke-Sql([string]$Label, [string]$File) {
  Write-Host "=== $Label ($([System.IO.Path]::GetFileName($File))) ==="
  & $psql -h 127.0.0.1 -p $Port -U postgres -d $DbName -v ON_ERROR_STOP=1 -q -f $File
  if ($LASTEXITCODE -ne 0) {
    Write-Host "!!! FAILED at: $Label" -ForegroundColor Red
    exit 1
  }
}

# Fresh database every run.
& (Join-Path $PgBin "dropdb.exe") -h 127.0.0.1 -p $Port -U postgres --if-exists $DbName
& (Join-Path $PgBin "createdb.exe") -h 127.0.0.1 -p $Port -U postgres $DbName
if ($LASTEXITCODE -ne 0) { Write-Host "!!! could not create $DbName"; exit 1 }

Invoke-Sql "Supabase stubs" (Join-Path $repo "scripts\verify-rls\00-stubs.sql")

# Apply every migration, in filename (= timestamp) order — verbatim.
Get-ChildItem (Join-Path $repo "supabase\migrations\*.sql") | Sort-Object Name | ForEach-Object {
  Invoke-Sql "migration" $_.FullName
}

Invoke-Sql "API-role grants" (Join-Path $repo "scripts\verify-rls\20-grants.sql")
Invoke-Sql "BLIND-RULE TEST" (Join-Path $repo "scripts\verify-rls\30-blind-rule-test.sql")
Invoke-Sql "SAVED-TITLES TEST" (Join-Path $repo "scripts\verify-rls\40-saved-titles-test.sql")
Invoke-Sql "GLOBAL-RATINGS TEST" (Join-Path $repo "scripts\verify-rls\50-global-ratings-test.sql")
Invoke-Sql "MEMBER-RUBRICS TEST" (Join-Path $repo "scripts\verify-rls\60-member-rubrics-test.sql")
Invoke-Sql "USER-RUBRICS TEST" (Join-Path $repo "scripts\verify-rls\70-user-rubrics-test.sql")
Invoke-Sql "SESSION-RSVPS TEST" (Join-Path $repo "scripts\verify-rls\80-session-rsvps-test.sql")
Invoke-Sql "PUSH-TRIGGERS TEST" (Join-Path $repo "scripts\verify-rls\90-push-test.sql")
Invoke-Sql "FRIENDS-PLAYLISTS TEST" (Join-Path $repo "scripts\verify-rls\95-friends-playlists-test.sql")
Invoke-Sql "TASTE-MODES TEST" (Join-Path $repo "scripts\verify-rls\96-taste-modes-test.sql")
Invoke-Sql "GROUP-TASTE-MODES TEST" (Join-Path $repo "scripts\verify-rls\96b-group-taste-modes-test.sql")
Invoke-Sql "DISCUSSION TEST" (Join-Path $repo "scripts\verify-rls\97-discussion-test.sql")
Invoke-Sql "ACCOUNT TEST" (Join-Path $repo "scripts\verify-rls\98-account-test.sql")
Invoke-Sql "MESSAGING TEST" (Join-Path $repo "scripts\verify-rls\98b-messaging-test.sql")
Invoke-Sql "HARDENING TEST" (Join-Path $repo "scripts\verify-rls\98c-hardening-test.sql")
Invoke-Sql "MODERATION TEST" (Join-Path $repo "scripts\verify-rls\98d-moderation-test.sql")
Invoke-Sql "POLL TEST" (Join-Path $repo "scripts\verify-rls\99-poll-test.sql")
Invoke-Sql "GROUP DISCOVERY + ONBOARDING TEST" (Join-Path $repo "scripts\verify-rls\99b-onboarding-test.sql")
Invoke-Sql "FEATURE FLAGS TEST" (Join-Path $repo "scripts\verify-rls\99e-feature-flags-test.sql")
Invoke-Sql "TOKENS TEST" (Join-Path $repo "scripts\verify-rls\99f-rewards-test.sql")
Invoke-Sql "SEASONS + EPISODES TEST" (Join-Path $repo "scripts\verify-rls\99g-tv-parts-test.sql")
Invoke-Sql "JOIN REQUESTS TEST" (Join-Path $repo "scripts\verify-rls\99h-join-requests-test.sql")
Invoke-Sql "FOLLOWS TEST" (Join-Path $repo "scripts\verify-rls\99i-follows-test.sql")
Invoke-Sql "ROUND GAMES TEST" (Join-Path $repo "scripts\verify-rls\99j-round-games-test.sql")
Invoke-Sql "GENRE RUBRICS TEST" (Join-Path $repo "scripts\verify-rls\99k-genre-rubrics-test.sql")
Invoke-Sql "REVEAL BY MEMBER TEST" (Join-Path $repo "scripts\verify-rls\99l-reveal-by-member-test.sql")
Invoke-Sql "LINES + GUESSES TEST" (Join-Path $repo "scripts\verify-rls\99m-lines-and-guesses-test.sql")

Write-Host ""
Write-Host "RLS verification complete - the blind rule holds." -ForegroundColor Green
