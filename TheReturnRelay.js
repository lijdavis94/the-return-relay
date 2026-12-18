
//=============================================================================
'use strict';

const { WebSocketServer } = require('ws');

const PORT = Number(process.env.PORT || 8080);
const MAX_PLAYERS_PER_ROOM = 4; // 1 host + up to 3 joiners

// roomCode -> Set<WebSocket>
const rooms = new Map();

function getRoom(roomCode) {
  let set = rooms.get(roomCode);
  if (!set) {
    set = new Set();
    rooms.set(roomCode, set);
  }
  return set;
}

function removeFromRoom(ws) {
  const roomCode = ws._roomCode;
  if (!roomCode) return;
  const set = rooms.get(roomCode);
  if (!set) return;
  set.delete(ws);
  if (set.size === 0) {
    rooms.delete(roomCode);
  }
  ws._roomCode = null;
}

const wss = new WebSocketServer({ host: '0.0.0.0', port: PORT });

wss.on('connection', (ws) => {
  ws._roomCode = null;
  ws._peerId = null;

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch (e) {
      return;
    }
    if (!msg || typeof msg.room !== 'string' || !msg.room.trim()) {
      return;
    }

    const roomCode = msg.room.trim();
    const room = getRoom(roomCode);

    // Track this socket in its room and enforce 1 host + 3 joiners
    if (ws._roomCode !== roomCode) {
      if (room.size >= MAX_PLAYERS_PER_ROOM) {
        ws.close(1008, 'Room is full (max 4 players)');
        return;
      }
      removeFromRoom(ws);
      room.add(ws);
      ws._roomCode = roomCode;
    }

    if (msg.from) {
      ws._peerId = msg.from;
    }

    // Forward packet to every other open player in the same room
    const encoded = JSON.stringify(msg);
    for (const client of room) {
      if (client !== ws && client.readyState === 1) {
        client.send(encoded);
      }
    }
  });

  ws.on('close', () => {
    removeFromRoom(ws);
  });

  ws.on('error', () => {
    removeFromRoom(ws);
  });
});

// Keep idle connections alive across routers and cloud proxies
const heartbeat = setInterval(() => {
  for (const client of wss.clients) {
    if (client.readyState === 1) {
      client.ping();
    }
  }
}, 25000);

wss.on('close', () => {
  clearInterval(heartbeat);
});

console.log(`ZeldaABS relay listening on ws://0.0.0.0:${PORT}`);
