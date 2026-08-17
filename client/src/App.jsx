// AI-assisted: React chat UI covering join → room → live messages,
// typing indicators, history for new joiners, and optional private DMs.
import { useEffect, useRef, useState } from 'react';
import { socket } from './socket';
import './App.css';

function formatTime(iso) {
  try {
    return new Date(iso).toLocaleTimeString([], {
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function typingLabel(users) {
  if (users.length === 0) return '';
  if (users.length === 1) return `${users[0]} is typing...`;
  if (users.length === 2) return `${users[0]}, ${users[1]} are typing...`;
  return `${users.slice(0, -1).join(', ')}, and ${users[users.length - 1]} are typing...`;
}

export default function App() {
  const [step, setStep] = useState('join'); // join | room | chat
  const [username, setUsername] = useState('');
  const [roomName, setRoomName] = useState('');
  const [currentRoom, setCurrentRoom] = useState('');
  const [messageText, setMessageText] = useState('');
  const [messages, setMessages] = useState([]);
  const [onlineUsers, setOnlineUsers] = useState([]);
  const [typingUsers, setTypingUsers] = useState([]);
  const [privateWith, setPrivateWith] = useState(null);
  const [privateTargetId, setPrivateTargetId] = useState(null);
  const [dmAlerts, setDmAlerts] = useState({});

  const typingTimeoutRef = useRef(null);
  const messagesEndRef = useRef(null);
  const privateWithRef = useRef(null);

  useEffect(() => {
    privateWithRef.current = privateWith;
  }, [privateWith]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, typingUsers]);

  // Register Socket.IO listeners once; clean them up on unmount
  useEffect(() => {
    const onChatMessage = (message) => {
      // Group traffic stays out of an open private thread
      if (privateWithRef.current) return;
      setMessages((prev) => [...prev, message]);
    };

    const onSystemMessage = (message) => {
      if (privateWithRef.current) return;
      setMessages((prev) => [...prev, { ...message, system: true, id: `sys-${Date.now()}-${Math.random()}` }]);
    };

    const onUserList = (list) => {
      setOnlineUsers(list);
    };

    const onMessageHistory = (history) => {
      setMessages(history);
    };

    const onTypingStart = (name) => {
      setTypingUsers((prev) => (prev.includes(name) ? prev : [...prev, name]));
    };

    const onTypingStop = (name) => {
      setTypingUsers((prev) => prev.filter((u) => u !== name));
    };

    // Show the DM if that thread is open; otherwise mark the sender in the sidebar
    const onPrivateMessage = (message) => {
      const viewing = privateWithRef.current;
      const inThisThread =
        viewing && (message.username === viewing || message.username === username);

      if (inThisThread) {
        setMessages((prev) => [...prev, message]);
        return;
      }

      if (message.username !== username) {
        setDmAlerts((prev) => ({ ...prev, [message.username]: true }));
      }
    };

    const onPrivateOpened = ({ with: partner, withSocketId }) => {
      setPrivateWith(partner);
      setPrivateTargetId(withSocketId || null);
      setDmAlerts((prev) => {
        const next = { ...prev };
        delete next[partner];
        return next;
      });
      setTypingUsers([]);
    };

    const onReturnedToRoom = ({ room }) => {
      setPrivateWith(null);
      setPrivateTargetId(null);
      setCurrentRoom(room);
      setTypingUsers([]);
    };

    socket.on('chat-message', onChatMessage);
    socket.on('system-message', onSystemMessage);
    socket.on('user-list', onUserList);
    socket.on('message-history', onMessageHistory);
    socket.on('typing-start', onTypingStart);
    socket.on('typing-stop', onTypingStop);
    socket.on('private-message', onPrivateMessage);
    socket.on('private-opened', onPrivateOpened);
    socket.on('returned-to-room', onReturnedToRoom);

    return () => {
      socket.off('chat-message', onChatMessage);
      socket.off('system-message', onSystemMessage);
      socket.off('user-list', onUserList);
      socket.off('message-history', onMessageHistory);
      socket.off('typing-start', onTypingStart);
      socket.off('typing-stop', onTypingStop);
      socket.off('private-message', onPrivateMessage);
      socket.off('private-opened', onPrivateOpened);
      socket.off('returned-to-room', onReturnedToRoom);
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }
    };
  }, [username]);

  function handleJoin(e) {
    e.preventDefault();
    const name = username.trim();
    if (!name) return;
    socket.connect();
    socket.emit('user-join', name);
    setStep('room');
  }

  function handleJoinRoom(e) {
    e.preventDefault();
    const room = roomName.trim();
    if (!room) return;
    setMessages([]);
    setTypingUsers([]);
    setPrivateWith(null);
    socket.emit('join-room', room);
    setCurrentRoom(room);
    setStep('chat');
  }

  // Emit typing-start on each keystroke; stop after 2s of silence
  function handleMessageChange(e) {
    const value = e.target.value;
    setMessageText(value);

    if (!value.trim()) {
      socket.emit('typing-stop');
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
        typingTimeoutRef.current = null;
      }
      return;
    }

    socket.emit('typing-start');
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }
    typingTimeoutRef.current = setTimeout(() => {
      socket.emit('typing-stop');
      typingTimeoutRef.current = null;
    }, 2000);
  }

  function handleSend(e) {
    e.preventDefault();
    const text = messageText.trim();
    if (!text) return;

    socket.emit('typing-stop');
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }

    if (privateWith && privateTargetId) {
      socket.emit('private-message', { targetSocketId: privateTargetId, text });
    } else {
      socket.emit('chat-message', text);
    }

    setMessageText('');
  }

  function openPrivateChat(user) {
    if (user.username === username) return;
    setMessages([]);
    setTypingUsers([]);
    setDmAlerts((prev) => {
      const next = { ...prev };
      delete next[user.username];
      return next;
    });
    socket.emit('join-private', {
      targetSocketId: user.id,
      targetUsername: user.username,
    });
  }

  function backToRoom() {
    setMessages([]);
    setTypingUsers([]);
    socket.emit('back-to-room');
  }

  if (step === 'join') {
    return (
      <div className="screen">
        <form className="panel" onSubmit={handleJoin}>
          <h1>WebSocket Chat</h1>
          <p className="subtitle">Pick a username to get started</p>
          <label htmlFor="username">Username</label>
          <input
            id="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="e.g. Wanjiku"
            autoFocus
          />
          <button type="submit">Join Chat</button>
        </form>
      </div>
    );
  }

  if (step === 'room') {
    return (
      <div className="screen">
        <form className="panel" onSubmit={handleJoinRoom}>
          <h1>Choose a Room</h1>
          <p className="subtitle">Signed in as {username}</p>
          <label htmlFor="room">Room name</label>
          <input
            id="room"
            value={roomName}
            onChange={(e) => setRoomName(e.target.value)}
            placeholder="e.g. general"
            autoFocus
          />
          <button type="submit">Join Room</button>
        </form>
      </div>
    );
  }

  const headerTitle = privateWith
    ? `Private chat with ${privateWith}`
    : `# ${currentRoom}`;

  return (
    <div className="chat-layout">
      <aside className="sidebar">
        <h2>Online</h2>
        <p className="sidebar-hint">Click a name to message privately</p>
        <ul>
          {onlineUsers.map((user) => (
            <li key={user.id}>
              <button
                type="button"
                className={`user-btn ${user.username === username ? 'self' : ''} ${privateWith === user.username ? 'active' : ''} ${dmAlerts[user.username] ? 'alert' : ''}`}
                onClick={() => openPrivateChat(user)}
                disabled={user.username === username}
                title={user.username === username ? 'You' : 'Open private chat'}
              >
                <span className="user-name">{user.username}</span>
                {user.username === username && <span className="you-tag">you</span>}
                {dmAlerts[user.username] && <span className="dot" aria-label="New private message" />}
              </button>
            </li>
          ))}
        </ul>
        {privateWith && (
          <button type="button" className="back-btn" onClick={backToRoom}>
            Back to Room
          </button>
        )}
      </aside>

      <main className="chat-main">
        <header className="chat-header">
          <h1>{headerTitle}</h1>
          <div className="header-actions">
            {privateWith && (
              <button type="button" className="back-btn header-back" onClick={backToRoom}>
                Back to Room
              </button>
            )}
            <span className="user-chip">{username}</span>
          </div>
        </header>

        <div className="messages">
          {messages.map((msg) =>
            msg.system ? (
              <div key={msg.id} className="system-message">
                {msg.text}
              </div>
            ) : (
              <div key={msg.id} className={`message ${msg.username === username ? 'mine' : ''}`}>
                <div className="message-meta">
                  <strong>{msg.username}</strong>
                  <time>{formatTime(msg.timestamp)}</time>
                </div>
                <p>{msg.text}</p>
              </div>
            )
          )}
          <div ref={messagesEndRef} />
        </div>

        <div className="typing">{typingLabel(typingUsers.filter((u) => u !== username))}</div>

        <form className="composer" onSubmit={handleSend}>
          <input
            value={messageText}
            onChange={handleMessageChange}
            placeholder={privateWith ? `Message ${privateWith}...` : 'Type a message...'}
            autoFocus
          />
          <button type="submit">Send</button>
        </form>
      </main>
    </div>
  );
}
