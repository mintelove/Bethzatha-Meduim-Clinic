import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { getAccessToken, subscribeAccessToken } from '../services/api';
import { useAuth } from './AuthContext';

const SocketContext = createContext(null);

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || 'http://localhost:5000';

export function SocketProvider({ children }) {
  const { isAuthenticated, mustChangePassword, user } = useAuth();
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);
  const [reconnectCount, setReconnectCount] = useState(0);
  const hasConnectedOnceRef = useRef(false);

  useEffect(() => {
    const token = getAccessToken();
    if (!isAuthenticated || mustChangePassword || !token) {
      hasConnectedOnceRef.current = false;
      setSocket(null);
      setConnected(false);
      setReconnectCount(0);
      return undefined;
    }

    hasConnectedOnceRef.current = false;
    setReconnectCount(0);

    const client = io(SOCKET_URL, {
      auth: (cb) => cb({ token: getAccessToken() }),
      transports: ['websocket', 'polling'],
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    });

    client.on('connect', () => {
      setConnected(true);
      if (hasConnectedOnceRef.current) {
        setReconnectCount((c) => c + 1);
      } else {
        hasConnectedOnceRef.current = true;
      }
    });
    client.on('disconnect', () => setConnected(false));

    const unsubscribeToken = subscribeAccessToken((newToken) => {
      if (newToken && !client.connected) {
        client.connect();
      } else if (!newToken && client.connected) {
        client.disconnect();
      }
    });

    setSocket(client);

    return () => {
      unsubscribeToken();
      client.disconnect();
      setConnected(false);
      hasConnectedOnceRef.current = false;
    };
  }, [isAuthenticated, mustChangePassword, user?._id]);

  const socketValue = useMemo(
    () => ({ socket, connected, reconnectCount }),
    [socket, connected, reconnectCount]
  );

  return (
    <SocketContext.Provider value={socketValue}>
      {children}
    </SocketContext.Provider>
  );
}

export const useSocket = () => useContext(SocketContext);
