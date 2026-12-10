const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

app.use(express.static('public'));

const rooms = new Map();

function genRoomCode() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

wss.on('connection', (ws) => {
  let currentRoom = null;
  let playerId = null;

  ws.on('message', (raw) => {
    const msg = JSON.parse(raw);
    if (msg.type === 'create') {
      const code = genRoomCode();
      rooms.set(code, {
        players: [],
        ready: new Set(),
        gameState: 'waitingPlayer',
        submits: null,
        result: null
      });
      currentRoom = code;
      playerId = 'p1';
      rooms.get(code).players.push({
        id: 'p1',
        role: msg.role
      });
      ws.send(JSON.stringify({ type: 'created', code, me: 'p1', role: msg.role }));
      broadcast(code);
    } else if (msg.type === 'join') {
      const room = rooms.get(msg.code);
      if (!room) {
        ws.send(JSON.stringify({ type: 'error', text: '房间不存在' }));
        return;
      }
      if (room.players.length >= 2) {
        ws.send(JSON.stringify({ type: 'error', text: '房间已满' }));
        return;
      }
      if (room.players.some(p => p.role === msg.role)) {
        ws.send(JSON.stringify({ type: 'error', text: '这个身份已经被选了' }));
        return;
      }
      currentRoom = msg.code;
      playerId = 'p2';
      room.players.push({
        id: 'p2',
        role: msg.role
      });
      // 两个人到齐
      room.gameState = 'readyPhase';
      ws.send(JSON.stringify({ type: 'joined', code: msg.code, me: 'p2', role: msg.role }));
      broadcast(msg.code);
    } else if (msg.type === 'ready') {
      const room = rooms.get(currentRoom);
      if (!room) return;
      if (room.gameState !== 'readyPhase') return;
      room.ready.add(playerId);
      if (room.ready.size === 2) {
        room.gameState = 'playing';
        room.submits = {};
        room.result = null;
      }
      broadcast(currentRoom);
    } else if (msg.type === 'word') {
      const room = rooms.get(currentRoom);
      if (!room) return;
      if (room.gameState !== 'playing') return;
      room.submits[playerId] = msg.word.trim().toLowerCase();
      if (Object.keys(room.submits).length === 2) {
        const [w1, w2] = Object.values(room.submits);
        if (w1 === w2) {
          room.result = 'match';
        } else {
          room.result = 'nomatch';
        }
        broadcast(currentRoom);
      }
    } else if (msg.type === 'nextRound') {
      const room = rooms.get(currentRoom);
      if (!room) return;
      room.submits = {};
      room.result = null;
      broadcast(currentRoom);
    }
  });

  ws.on('close', () => {
    if (!currentRoom) return;
    const room = rooms.get(currentRoom);
    if (!room) return;
    room.players = room.players.filter(p => p.id !== playerId);
    room.ready.delete(playerId);
    if (room.players.length === 0) {
      rooms.delete(currentRoom);
    } else {
      // 有人离开，退回等待玩家状态，清空准备
      room.gameState = 'waitingPlayer';
      room.ready.clear();
      room.submits = null;
      room.result = null;
      broadcast(currentRoom);
    }
  });

  function broadcast(roomCode) {
    const room = rooms.get(roomCode);
    if (!room) return;
    wss.clients.forEach(client => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(JSON.stringify({
          type: 'roomUpdate',
          data: room
        }));
      }
    });
  }
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});