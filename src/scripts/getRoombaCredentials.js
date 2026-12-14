#!/usr/bin/env node

'use strict';

const https = require('https');

// The login details arrive as one line of JSON on stdin: {"email": "...", "password": "..."}.
// They are not command line arguments, because every user on the machine can read the arguments of a
// running process (for example with `ps`).
const apiKey = '3_rWtvxmUKwgOzu3AUPTMLnM46lj-LxURGflmu5PcE_sGptTbD-wMeshVbLvYpq01K';


function readStdin(callback) {
    let input = '';

    process.stdin.setEncoding('utf8');
    process.stdin.on('data', chunk => {
        input += chunk;
    });
    process.stdin.on('end', () => callback(input));
}

readStdin(input => {
    let credentials;

    try {
        credentials = JSON.parse(input);
    } catch (e) {
        credentials = {};
    }

    if (!credentials.email || !credentials.password) {
        console.error('Usage: send {"email": "<iRobot email>", "password": "<iRobot password>"} on stdin');
        process.exit(1);
    }

    startLogin(credentials.email, credentials.password);
});

function startLogin(username, password) {
    const gigyaURL = new URL('https://accounts.us1.gigya.com/accounts.login');
    gigyaURL.search = new URLSearchParams({
        apiKey: apiKey,
        targetenv: 'mobile',
        loginID: username,
        password: password,
        format: 'json',
        targetEnv: 'mobile'
    });

    const gigyaLoginOptions = {
        hostname: gigyaURL.hostname,
        path: gigyaURL.pathname + gigyaURL.search,
        method: 'POST',
        headers: {
            'Connection': 'close'
        }
    };

    const req = https.request(gigyaLoginOptions, res => {
        let data = '';

        res.on('data', chunk => {
            data += chunk;
        });

        res.on('end', () => {
            loginGigyaResponseHandler(null, res, JSON.parse(data));
        });
    });

    req.on('error', error => {
        loginGigyaResponseHandler(error);
    });

    req.end();
}

// The login answers are never printed whole: error output is shown in the Homebridge log, and a raw
// response or request object would contain the iRobot password.
function describeGigyaError(body) {
    return [body && body.errorCode, body && body.errorMessage, body && body.errorDetails].filter(Boolean).join(' ') || 'no details';
}

function loginGigyaResponseHandler(error, response, body) {
    if (error) {
        console.error('Fatal error logging into Gigya API:', error.message);
        process.exit(0);
    }

    if ([401, 403].includes(response.statusCode)) {
        console.error('Authentication error. Check your credentials. Gigya answered with status', response.statusCode);
        process.exit(0);
    } else if (response.statusCode === 400) {
        console.error('Gigya refused the login request with status 400.');
        process.exit(0);
    } else if (response.statusCode === 200) {
        handleGigyaSuccess(body);
    } else {
        console.error('Unexpected response from Gigya, status', response.statusCode);
        process.exit(0);
    }
}

function handleGigyaSuccess(body) {
    if (body.statusCode === 403) {
        console.error('Authentication error. Please check your credentials.', describeGigyaError(body));
        process.exit(0);
    }
    if (body.statusCode === 400) {
        console.error('Error logging into Gigya API.', describeGigyaError(body));
        process.exit(0);
    }
    if (body.statusCode === 200 && body.errorCode === 0 && body.UID && body.UIDSignature && body.signatureTimestamp && body.sessionInfo && body.sessionInfo.sessionToken) {
        loginToIRobot(body);
    } else {
        console.error('Error logging into iRobot account, the login response has missing fields.', describeGigyaError(body));
        process.exit(0);
    }
}

function loginToIRobot(body, server = 1) {
    const iRobotLoginOptions = {
        hostname: `unauth${server}.prod.iot.irobotapi.com`,
        path: '/v2/login',
        method: 'POST',
        headers: {
            'Connection': 'close',
            'Content-Type': 'application/json'
        }
    };

    const req = https.request(iRobotLoginOptions, res => {
        let data = '';

        res.on('data', chunk => {
            data += chunk;
        });

        res.on('end', () => {
            try {
                loginIrobotResponseHandler(null, res, JSON.parse(data));
            } catch (e) {
                if(server === 1) {
                    loginToIRobot(body, 2);
                } else {
                    loginIrobotResponseHandler(e);
                }
            }
        });
    });

    req.on('error', error => {
        loginIrobotResponseHandler(error);
    });

    req.write(JSON.stringify({
        'app_id': 'ANDROID-C7FB240E-DF34-42D7-AE4E-A8C17079A294',
        'assume_robot_ownership': 0,
        'gigya': {
            'signature': body.UIDSignature,
            'timestamp': body.signatureTimestamp,
            'uid': body.UID
        }
    }));

    req.end();
}

function loginIrobotResponseHandler(error, response, body) {
    if (error) {
        console.error('Fatal error logging into iRobot account:', error.message);
        process.exit(0);
    }
    if (body && body.robots) {
        printRobots(body.robots);
    } else {
        console.error('Fatal error logging into iRobot account: no robots in the answer, status', response && response.statusCode);
        process.exit(0);
    }
}

function printRobots(robots) {
    const robotEntries = Object.entries(robots).map(([id, robot]) => ({
        name: robot.name,
        blid: id,
        password: robot.password,
        ip: robot.ip
    }));
    console.log(JSON.stringify(robotEntries, null, 2));
}
