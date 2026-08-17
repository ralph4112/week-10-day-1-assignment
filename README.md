# Week 10, Day 1 Assignment: WebSocket Chat

Real-time chat app built with **Express**, **Socket.IO**, and **React (Vite)**. Supports rooms, typing indicators, message history, and private/direct messaging.

## Features

- **Task 1:** Live chat between browser tabs with sender name and timestamp
- **Task 2:** Rooms with scoped messages, join/leave system notices, and an online user list
- **Task 3:** Typing indicators (2s debounce) and last-20 message history for new joiners
- **Bonus:** Private DMs — click a username, unread indicator, and Back to Room

## Setup

You need **two terminals**.

### Backend

```bash
cd week-10-day-1-assignment/server
npm install
npm start
```

Server runs at `http://localhost:3001`.

### Frontend

```bash
cd week-10-day-1-assignment/client
npm install
npm run dev
```

Open `http://localhost:5173` in **two (or more) browser tabs** to test.

## How to test

1. Tab 1: join as `Wanjiku`, room `general` — send `Habari!`
2. Tab 2: join as `Ochieng`, room `general` — both tabs see each other's messages
3. Tab 3: join as `Amina`, room `dev` — should **not** see `general` traffic
4. Start typing in one tab — the other tab in the same room shows `X is typing...`
5. New joiner to `general` should see the last messages (up to 20)

### Private messaging

1. In the **Online** sidebar, click another user's name to open a private chat
2. Send a DM — only that user receives it (`socket.to(targetSocketId).emit('private-message', ...)`)
3. Both users join a shared room named `private-${[user1, user2].sort().join('-')}`
4. If the other person is still in the group chat, their name goes **bold** and a **green dot** appears
5. Click that name to open the thread, or use **Back to Room** to return to the group chat

## Project structure

```
week-10-day-1-assignment/
├── server/
│   ├── index.js          # Socket.IO events + room/history/DM logic
│   └── package.json
├── client/
│   ├── src/
│   │   ├── App.jsx       # Join / room / chat UI
│   │   ├── socket.js     # Shared Socket.IO client (manual connect)
│   │   ├── App.css
│   │   └── main.jsx
│   └── package.json
├── screenshots/
│   └── live-room-chat.png
└── README.md
```

## Screenshot

Two users in the same room (`#htuo`) exchanging live messages, with the online list in the sidebar:

![Live room chat with two users](./screenshots/live-room-chat.png)

## Notes

- CORS is configured for the Vite dev origin (`http://localhost:5173`)
- Client listeners are cleaned up with `socket.off(...)` in `useEffect`
- Call `socket.connect()` before emitting `user-join`
- The HTTP server is created with `http.createServer(app)` and started with `server.listen(3001)` (not `app.listen()`)
