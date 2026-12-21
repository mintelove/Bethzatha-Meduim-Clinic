import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import { env } from './env.js';
import { corsOptions } from './cors.js';
import User from '../models/User.js';

let ioInstance = null;

export const initSocketServer = (httpServer) => {
  ioInstance = new Server(httpServer, {
    cors: corsOptions,
    pingTimeout: 20000,
    pingInterval: 25000,
  });

  ioInstance.use(async (socket, next) => {
    try {
      const token =
        socket.handshake.auth?.token ||
        socket.handshake.headers?.authorization?.replace(/^Bearer\s+/i, '');

      if (!token) {
        return next(new Error('AUTH_REQUIRED'));
      }

      const decoded = jwt.verify(token, env.jwtAccessSecret);
      const user = await User.findById(decoded.sub).select(
        'role isActive tokenVersion mustChangePassword'
      );

      if (
        !user ||
        !user.isActive ||
        user.mustChangePassword ||
        user.tokenVersion !== decoded.tokenVersion
      ) {
        return next(new Error('AUTH_INVALID'));
      }

      socket.user = {
        id: user._id.toString(),
        role: user.role,
      };
      return next();
    } catch {
      return next(new Error('AUTH_INVALID'));
    }
  });

  ioInstance.on('connection', (socket) => {
    const { id, role } = socket.user;
    socket.join(`user:${id}`);
    socket.join(`role:${role}`);

    socket.emit('system:connected', {
      status: 'connected',
      role,
    });
  });

  return ioInstance;
};

export const getIO = () => ioInstance;
