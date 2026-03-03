const https = require('https');

const data = JSON.stringify({
    temperature: 25.5,
    humidity: 60,
    air_quality: 120,
    tds: 350
});

const options = {
    hostname: 'sdg-dashboard.ecomatrix.workers.dev',
    port: 443,
    path: '/api/sensor',
    method: 'POST',
    headers: {
        'Content-Type': 'application/json',
        'x-api-key': 'my-secret-key-123',
        'Content-Length': data.length
    }
};

const req = https.request(options, (res) => {
    console.log(`STATUS: ${res.statusCode}`);

    res.on('data', (d) => {
        process.stdout.write(d);
    });
});

req.on('error', (error) => {
    console.error(error);
});

req.write(data);
req.end();
