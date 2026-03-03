$headers = @{
    "Content-Type" = "application/json"
    "x-api-key" = "my-secret-key-123"
}
$body = @{
    temperature = 25.5
    humidity = 60
    air_quality = 120
    tds = 350
} | ConvertTo-Json

Write-Host "Testing POST to local server..."
try {
    $response = Invoke-RestMethod -Uri "http://127.0.0.1:8787/api/sensor" -Method Post -Headers $headers -Body $body
    Write-Host "POST Success! Response:"
    Write-Output $response
} catch {
    Write-Host "POST Failed: $_"
}

Write-Host "`nTesting GET from local server..."
try {
    $readings = Invoke-RestMethod -Uri "http://127.0.0.1:8787/api/readings" -Method Get
    Write-Host "GET Success! Retrieved $($readings.Count) readings."
    if ($readings.Count -gt 0) {
        Write-Host "Latest reading:"
        Write-Output $readings[0]
    }
} catch {
    Write-Host "GET Failed: $_"
}
