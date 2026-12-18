# 畫畫派對｜你畫我猜

A small real-time 2–10 player drawing-and-guessing game. The server uses only Node.js built-ins and holds rooms in memory; no accounts or database are required.

## Run locally

- Node.js 20+
- `npm start`
- Open http://localhost:3210 in multiple browser tabs/devices on the same server/network.
- For other people on the internet, host the server on an HTTPS-capable service that supports WebSockets. Set `PORT` to the assigned port and `PUBLIC_URL` to the player-facing base URL.

Rooms are ephemeral and are cleared when the server restarts. The host starts once at least two players have joined. Each person draws one round; turns are 80 seconds, with three word choices and a 20-second choice timer.

## Test

Run `npm test` to exercise room creation/joining, host start, word selection, drawing relay, correct guessing, and scoring using two WebSocket clients.
