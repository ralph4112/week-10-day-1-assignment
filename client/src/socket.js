// Shared Socket.IO client — connect manually after the user picks a username
import { io } from 'socket.io-client';

const URL = 'http://localhost:3001';

export const socket = io(URL, {
  autoConnect: false,
});
