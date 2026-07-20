$ErrorActionPreference = "Stop"

Write-Host "Building Early Salary Android App Bundle (.aab) for Play Store..."
Write-Host "If you are not logged in, run: npx eas-cli login"

npx eas-cli build --platform android --profile production
