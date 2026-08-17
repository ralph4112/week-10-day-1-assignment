// AI-assisted: Express + Socket.IO server for real-time chat with rooms,
// typing indicators, message history, and optional private DMs.
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');

const app = express();
app.use(cors());

// Socket.IO needs the raw HTTP server, not Express's app.listen shortcut
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: 'http://localhost:5173',
    methods: ['GET', 'POST'],
  },
});

// socket.id -> username
const users = new Map();
// room name -> last 20 messages
const roomMessages = new Map();

function getUsersInRoom(roomName) {
  const room = io.sockets.adapter.rooms.get(roomName);
  if (!room) return [];
  return [...room]
    .map((id) => ({ id, username: users.get(id) }))
    .filter((u) => u.username);
}

// Stable private room id so both users land in the same room
function getPrivateRoomName(user1, user2) {
  return `private-${[user1, user2].sort().join('-')}`;
}

function storeMessage(roomName, message) {
  if (!roomMessages.has(roomName)) {
    roomMessages.set(roomName, []);
  }
  const list = roomMessages.get(roomName);
  list.push(message);
  // Cap history at 20; drop oldest first
  if (list.length > 20) {
    list.shift();
  }
}

function emitLeaveNotification(socket, roomName) {
  if (!roomName || !socket.username) return;
  socket.to(roomName).emit('system-message', {
    text: `${socket.username} left ${roomName}`,
    timestamp: new Date().toISOString(),
  });
  io.to(roomName).emit('user-list', getUsersInRoom(roomName));
}

io.on('connection', (socket) => {
  console.log('Connected:', socket.id);

  socket.on('user-join', (username) => {
    const name = String(username || '').trim();
    if (!name) return;
    users.set(socket.id, name);
    socket.username = name;
  });

  socket.on('join-room', (roomName) => {
    const room = String(roomName || '').trim();
    if (!room || !socket.username) return;

    // Leave previous public room (keep any private room membership separate)
    if (socket.publicRoom) {
      emitLeaveNotification(socket, socket.publicRoom);
      socket.leave(socket.publicRoom);
    }

    if (socket.currentRoom && socket.currentRoom.startsWith('private-')) {
      socket.leave(socket.currentRoom);
    }

    socket.join(room);
    socket.publicRoom = room;
    socket.currentRoom = room;

    // Only the joining client gets history (not the whole room)
    socket.emit('message-history', roomMessages.get(room) || []);

    socket.to(room).emit('system-message', {
      text: `${socket.username} joined ${room}`,
      timestamp: new Date().toISOString(),
    });

    io.to(room).emit('user-list', getUsersInRoom(room));
  });

  socket.on('leave-room', (roomName) => {
    const room = roomName || socket.publicRoom;
    if (!room) return;
    socket.leave(room);
    emitLeaveNotification(socket, room);
    if (socket.currentRoom === room) {
      socket.currentRoom = null;
    }
    socket.publicRoom = null;
  });

  socket.on('chat-message', (text) => {
    const roomName = socket.currentRoom;
    const body = String(text || '').trim();
    if (!roomName || !body || !socket.username) return;

    const message = {
      id: `${Date.now()}-${socket.id}`,
      username: socket.username,
      text: body,
      timestamp: new Date().toISOString(),
    };

    storeMessage(roomName, message);
    // Scope chat to the sender's current room only
    io.to(roomName).emit('chat-message', message);
  });

  // Broadcast typing to everyone else in the public room (exclude sender).
  // Skip private-* rooms so a DM does not show "is typing" in the group chat.
  socket.on('typing-start', () => {
    if (socket.currentRoom && socket.username && !socket.currentRoom.startsWith('private-')) {
      socket.to(socket.currentRoom).emit('typing-start', socket.username);
    }
  });

  socket.on('typing-stop', () => {
    if (socket.currentRoom && socket.username && !socket.currentRoom.startsWith('private-')) {
      socket.to(socket.currentRoom).emit('typing-stop', socket.username);
    }
  });

  // Both users join private-${sorted-usernames}; stay in the public room so the sidebar still lists everyone
  socket.on('join-private', ({ targetSocketId, targetUsername }) => {
    if (!socket.username || !targetUsername) return;

    const privateRoom = getPrivateRoomName(socket.username, targetUsername);

    if (socket.currentRoom && socket.currentRoom.startsWith('private-') && socket.currentRoom !== privateRoom) {
      socket.leave(socket.currentRoom);
    }

    socket.join(privateRoom);
    socket.currentRoom = privateRoom;

    const targetSocket = targetSocketId ? io.sockets.sockets.get(targetSocketId) : null;
    if (targetSocket) {
      targetSocket.join(privateRoom);
    }

    socket.emit('private-opened', {
      room: privateRoom,
      with: targetUsername,
      withSocketId: targetSocketId,
    });
    socket.emit('message-history', roomMessages.get(privateRoom) || []);
  });

  // Deliver the DM only to that socket; echo to the sender so their thread updates
  socket.on('private-message', ({ targetSocketId, text }) => {
    const body = String(text || '').trim();
    const targetUsername = users.get(targetSocketId);
    if (!body || !socket.username || !targetUsername) return;

    const privateRoom = getPrivateRoomName(socket.username, targetUsername);
    const message = {
      id: `${Date.now()}-${socket.id}`,
      username: socket.username,
      text: body,
      timestamp: new Date().toISOString(),
      private: true,
      fromSocketId: socket.id,
      toSocketId: targetSocketId,
    };

    storeMessage(privateRoom, message);
    socket.to(targetSocketId).emit('private-message', message);
    socket.emit('private-message', message);
  });

  socket.on('back-to-room', () => {
    const publicRoom = socket.publicRoom;
    if (!publicRoom) return;

    if (socket.currentRoom && socket.currentRoom.startsWith('private-')) {
      socket.leave(socket.currentRoom);
    }

    socket.join(publicRoom);
    socket.currentRoom = publicRoom;
    socket.emit('message-history', roomMessages.get(publicRoom) || []);
    io.to(publicRoom).emit('user-list', getUsersInRoom(publicRoom));
    socket.emit('returned-to-room', { room: publicRoom });
  });

  socket.on('disconnect', () => {
    const roomName = socket.publicRoom;
    users.delete(socket.id);
    if (roomName && socket.username) {
      socket.to(roomName).emit('system-message', {
        text: `${socket.username} left ${roomName}`,
        timestamp: new Date().toISOString(),
      });
      io.to(roomName).emit('user-list', getUsersInRoom(roomName));
    }
    console.log('Disconnected:', socket.id);
  });
});

server.listen(3001, () => {
  console.log('Server running on http://localhost:3001');
});
