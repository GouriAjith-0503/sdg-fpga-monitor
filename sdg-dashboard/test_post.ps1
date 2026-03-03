[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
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

$response = Invoke-RestMethod -Uri "https://sdg-dashboard.ecomatrix.workers.dev/api/sensor" -Method Post -Headers $headers -Body $body
Write-Output $response
