/**
 * Real-time Collaboration Service (TypeScript)
 * Enables peer-to-peer coding sessions with live code sharing & WebRTC signaling
 */

import { WebSocketServer, type WebSocket } from 'ws';
import { createLogger } from '../utils/structuredLogger.js';
import { verifySupabaseToken } from '../middleware/auth.ts';
import crypto from 'crypto';
import type { IncomingMessage, Server } from 'http';
import type { Duplex } from 'stream';

const logger = createLogger('collaboration');

export interface CollaborationUser {
  ws: WebSocket | { readyState: number; send: (msg: string) => void };
  userId: string;
  sessionId: string | null;
}

export interface SessionSettings {
  maxParticipants: number;
  allowEditing: boolean;
  requireApproval: boolean;
  allowedCollaborators?: string[];
}

export interface RubricEvaluation {
  submittedBy: string;
  scores: Record<string, number>;
  feedback: string;
  timestamp: number;
}

export interface CollaborationSession {
  id: string;
  host: string;
  participants: Set<string>;
  code: string;
  language: string;
  problem: any | null;
  createdAt: number;
  settings: SessionSettings;
  roles: Record<string, 'interviewer' | 'candidate' | string>;
  evaluation: RubricEvaluation | null;
}

/**
 * Safe WebSocket delivery helper verifying readyState before sending
 */
export function safeSend(ws: WebSocket | any, payload: any): boolean {
  if (!ws) return false;
  if (typeof ws.readyState === 'number' && ws.readyState !== 1) {
    return false;
  }
  try {
    const data = typeof payload === 'string' ? payload : JSON.stringify(payload);
    ws.send(data);
    return true;
  } catch (err: any) {
    logger.warn('safeSend failed', { error: err?.message });
    return false;
  }
}

export class CollaborationService {
  private static readonly MAX_SESSIONS = 500;
  private static readonly MAX_TOTAL_CONNECTIONS = 2000;
  private static readonly MAX_CONNECTIONS_PER_USER = 10;
  private static readonly MSG_RATE_WINDOW_MS = 10000;
  private static readonly MSG_RATE_MAX = 120;

  sessions: Map<string, CollaborationSession>;
  users: Map<string, CollaborationUser>;
  connections: Map<string, { connectionId: string; userId: string; ws: WebSocket | any }>;
  userConnections: Map<string, Set<string>>;
  messageRates: Map<string, { count: number; windowStart: number }>;
  wss: WebSocketServer | null;
  heartbeatInterval: any | null;

  constructor() {
    this.sessions = new Map<string, CollaborationSession>();
    this.users = new Map<string, CollaborationUser>();
    this.connections = new Map<string, { connectionId: string; userId: string; ws: WebSocket | any }>();
    this.userConnections = new Map<string, Set<string>>();
    this.messageRates = new Map<string, { count: number; windowStart: number }>();
    this.wss = null;
    this.heartbeatInterval = null;
  }

  private evictOldestIfNeeded<K, V>(map: Map<K, V>, maxEntries: number): void {
    while (map.size >= maxEntries) {
      const oldestKey = map.keys().next().value;
      if (oldestKey === undefined) break;
      map.delete(oldestKey);
    }
  }

  private checkMessageRate(userId: string): boolean {
    const now = Date.now();
    const record = this.messageRates.get(userId);
    if (!record || now - record.windowStart >= CollaborationService.MSG_RATE_WINDOW_MS) {
      if (!record) {
        this.evictOldestIfNeeded(this.messageRates, CollaborationService.MAX_TOTAL_CONNECTIONS);
      }
      this.messageRates.set(userId, { count: 1, windowStart: now });
      return true;
    }
    record.count += 1;
    return record.count <= CollaborationService.MSG_RATE_MAX;
  }

  /**
   * Initialize WebSocket server
   */
  initialize(server?: Server, { noServer = false }: { noServer?: boolean } = {}): void {
    const maxPayload = 256 * 1024;
    this.wss = noServer || !server
      ? new WebSocketServer({ noServer: true, maxPayload })
      : new WebSocketServer({ server, path: '/ws/collaborate', maxPayload });

    // 30-second ping/pong keepalive to detect and terminate half-open sockets
    if (!this.heartbeatInterval) {
      this.heartbeatInterval = setInterval(() => {
        if (!this.wss) return;
        (this.wss as any).clients?.forEach((client: any) => {
          if (client.isAlive === false) {
            logger.info('Terminating inactive collaboration socket');
            client.terminate();
            return;
          }
          client.isAlive = false;
          try {
            client.ping();
          } catch {
            client.terminate();
          }
        });
      }, 30000);
      if ((this.heartbeatInterval as any).unref) {
        (this.heartbeatInterval as any).unref();
      }
    }

    this.wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
      void this.handleConnection(ws, req);
    });

    logger.info('Collaboration service initialized');
  }

  /**
   * Handle HTTP upgrade for /ws/collaborate
   */
  handleUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer): void {
    if (!this.wss) {
      socket.destroy();
      return;
    }
    (this.wss as any).handleUpgrade(request, socket, head, (ws: WebSocket) => {
      (this.wss as any)?.emit('connection', ws, request);
    });
  }

  /**
   * Handle new WebSocket connection
   */
  async handleConnection(ws: WebSocket, req: IncomingMessage): Promise<void> {
    const userId = await this.extractUserId(req);

    if (!userId) {
      ws.close(1008, 'Unauthorized');
      return;
    }

    if (this.connections.size >= CollaborationService.MAX_TOTAL_CONNECTIONS) {
      ws.close(1013, 'Server busy');
      return;
    }

    const existingConns = this.userConnections.get(userId);
    if (existingConns && existingConns.size >= CollaborationService.MAX_CONNECTIONS_PER_USER) {
      ws.close(1008, 'Too many concurrent connections');
      return;
    }

    const connectionId = crypto.randomUUID();
    (ws as any).isAlive = true;
    (ws as any).connectionId = connectionId;
    ws.on('pong', () => {
      (ws as any).isAlive = true;
    });

    this.connections.set(connectionId, { connectionId, userId, ws });
    let connSet = this.userConnections.get(userId);
    if (!connSet) {
      connSet = new Set<string>();
      this.userConnections.set(userId, connSet);
    }
    connSet.add(connectionId);

    const existingUser = this.users.get(userId);
    this.users.set(userId, {
      ws,
      userId,
      sessionId: existingUser?.sessionId ?? null,
    });

    ws.on('message', (data: Buffer) => {
      this.handleMessage(userId, data);
    });

    ws.on('close', () => {
      this.handleDisconnect(userId, connectionId);
    });

    ws.on('error', (error: Error) => {
      logger.error('WebSocket error', { userId, connectionId, error: error.message });
    });

    safeSend(ws, {
      type: 'connected',
      userId,
      connectionId,
    });
  }

  /**
   * Handle incoming messages
   */
  handleMessage(userId: string, data: Buffer | string): void {
    if (!this.checkMessageRate(userId)) {
      logger.warn('WebSocket message rate limit exceeded', { userId });
      return;
    }
    try {
      const message = JSON.parse(data.toString());

      switch (message.type) {
        case 'create_session':
          this.createSession(userId, message.data || {});
          break;

        case 'join_session':
          if (message.data?.sessionId) {
            this.joinSession(userId, message.data.sessionId);
          }
          break;

        case 'leave_session':
          this.leaveSession(userId);
          break;

        case 'code_change':
          this.broadcastCodeChange(userId, message.data);
          break;

        case 'cursor_move':
          this.broadcastCursorMove(userId, message.data);
          break;

        case 'chat_message':
          this.broadcastChatMessage(userId, message.data);
          break;

        case 'request_control':
          this.handleControlRequest(userId, message.data);
          break;

        case 'webrtc_offer':
          this.relayPeerSignal(userId, 'webrtc_offer', message.data);
          break;

        case 'webrtc_answer':
          this.relayPeerSignal(userId, 'webrtc_answer', message.data);
          break;

        case 'ice_candidate':
          this.relayPeerSignal(userId, 'ice_candidate', message.data);
          break;

        case 'set_role':
          this.handleSetRole(userId, message.data);
          break;

        case 'submit_evaluation':
          this.handleEvaluation(userId, message.data);
          break;

        default:
          logger.warn('Unknown message type', { type: message.type });
      }
    } catch (error: any) {
      logger.error('Failed to handle message', { error: error.message });
    }
  }

  /**
   * Create new collaboration session
   */
  createSession(userId: string, data: any = {}): void {
    this.evictOldestIfNeeded(this.sessions, CollaborationService.MAX_SESSIONS);
    const sessionId = this.generateSessionId();
    const session: CollaborationSession = {
      id: sessionId,
      host: userId,
      participants: new Set([userId]),
      code: data.initialCode || '',
      language: data.language || 'javascript',
      problem: data.problem || null,
      createdAt: Date.now(),
      settings: {
        maxParticipants: data.maxParticipants || 4,
        allowEditing: data.allowEditing !== false,
        requireApproval: data.requireApproval || false,
        allowedCollaborators: Array.isArray(data.allowedCollaborators) ? data.allowedCollaborators : undefined,
      },
      roles: { [userId]: data.role || 'interviewer' },
      evaluation: null,
    };

    this.sessions.set(sessionId, session);

    const user = this.users.get(userId);
    if (user) {
      user.sessionId = sessionId;
    }

    this.sendToUser(userId, {
      type: 'session_created',
      session: this.getSessionInfo(session),
    });

    logger.info('Session created', { sessionId, userId });
  }

  /**
   * Join existing session
   */
  joinSession(userId: string, sessionId: string): void {
    const session = this.sessions.get(sessionId);

    if (!session) {
      this.sendToUser(userId, {
        type: 'error',
        message: 'Session not found',
      });
      return;
    }

    if (
      session.settings.allowedCollaborators &&
      session.settings.allowedCollaborators.length > 0 &&
      userId !== session.host &&
      !session.settings.allowedCollaborators.includes(userId)
    ) {
      this.sendToUser(userId, {
        type: 'error',
        message: 'Unauthorized: Not a permitted collaborator for this session',
      });
      return;
    }

    if (session.participants.size >= session.settings.maxParticipants) {
      this.sendToUser(userId, {
        type: 'error',
        message: 'Session is full',
      });
      return;
    }

    session.participants.add(userId);

    const user = this.users.get(userId);
    if (user) {
      user.sessionId = sessionId;
    }

    this.sendToUser(userId, {
      type: 'session_joined',
      session: this.getSessionInfo(session),
    });

    this.broadcastToSession(
      sessionId,
      {
        type: 'participant_joined',
        userId,
      },
      userId
    );

    logger.info('User joined session', { sessionId, userId });
  }

  /**
   * Leave session
   */
  leaveSession(userId: string): void {
    const user = this.users.get(userId);
    if (!user || !user.sessionId) return;

    const session = this.sessions.get(user.sessionId);
    if (!session) return;

    const wasHost = session.host === userId;
    session.participants.delete(userId);
    user.sessionId = null;

    this.broadcastToSession(session.id, {
      type: 'participant_left',
      userId,
    });

    if (session.participants.size === 0) {
      this.sessions.delete(session.id);
      logger.info('Session deleted', { sessionId: session.id });
    } else if (wasHost) {
      // Promote the next oldest active participant in session.participants to host
      const nextHost = session.participants.values().next().value;
      if (nextHost) {
        session.host = nextHost;
        logger.info('Host promoted after disconnect', {
          sessionId: session.id,
          previousHost: userId,
          newHost: nextHost,
        });
        this.broadcastToSession(session.id, {
          type: 'host_changed',
          sessionId: session.id,
          host: nextHost,
          newHost: nextHost,
          previousHost: userId,
        });
      }
    }

    logger.info('User left session', { sessionId: session.id, userId });
  }

  /**
   * Broadcast code changes
   */
  broadcastCodeChange(userId: string, data: any = {}): void {
    const user = this.users.get(userId);
    if (!user || !user.sessionId) return;

    const session = this.sessions.get(user.sessionId);
    if (!session || !session.participants.has(userId)) return;

    if (!session.settings.allowEditing && userId !== session.host && session.roles?.[userId] !== 'interviewer') {
      this.sendToUser(userId, {
        type: 'error',
        message: 'Editing is disabled for this session',
      });
      return;
    }

    if (typeof data?.code !== 'string') return;

    session.code = data.code;

    this.broadcastToSession(
      user.sessionId,
      {
        type: 'code_change',
        userId,
        data: {
          code: data.code,
          changes: data.changes,
          timestamp: Date.now(),
        },
      },
      userId
    );
  }

  /**
   * Broadcast cursor movements
   */
  broadcastCursorMove(userId: string, data: any): void {
    const user = this.users.get(userId);
    if (!user || !user.sessionId) return;

    this.broadcastToSession(
      user.sessionId,
      {
        type: 'cursor_move',
        userId,
        data: {
          line: data.line,
          column: data.column,
        },
      },
      userId
    );
  }

  /**
   * Broadcast chat messages
   */
  broadcastChatMessage(userId: string, data: any): void {
    const user = this.users.get(userId);
    if (!user || !user.sessionId) return;

    this.broadcastToSession(user.sessionId, {
      type: 'chat_message',
      userId,
      data: {
        message: data.message,
        timestamp: Date.now(),
      },
    });
  }

  /**
   * Handle control request (for turn-based editing)
   */
  handleControlRequest(userId: string, _data: any): void {
    const user = this.users.get(userId);
    if (!user || !user.sessionId) return;

    const session = this.sessions.get(user.sessionId);
    if (!session) return;

    this.sendToUser(session.host, {
      type: 'control_request',
      userId,
    });
  }

  /**
   * Relay WebRTC signaling (offer, answer, ICE candidates)
   */
  relayPeerSignal(senderId: string, signalType: string, data: any = {}): void {
    const user = this.users.get(senderId);
    if (!user || !user.sessionId) return;

    const session = this.sessions.get(user.sessionId);
    if (!session || !session.participants.has(senderId)) return;

    const targetUserId = data.targetUserId;
    if (targetUserId) {
      if (!session.participants.has(targetUserId)) {
        this.sendToUser(senderId, {
          type: 'error',
          message: 'Target user is not in your active session',
        });
        return;
      }
      this.sendToUser(targetUserId, {
        type: signalType,
        senderId,
        data: data.payload || data,
      });
    } else {
      this.broadcastToSession(
        user.sessionId,
        {
          type: signalType,
          senderId,
          data: data.payload || data,
        },
        senderId
      );
    }
  }

  /**
   * Set participant interview role (interviewer vs candidate)
   */
  handleSetRole(userId: string, data: any = {}): void {
    const user = this.users.get(userId);
    if (!user || !user.sessionId) return;
    const session = this.sessions.get(user.sessionId);
    if (!session || !session.participants.has(userId)) return;

    if (session.host !== userId && session.roles?.[userId] !== 'interviewer') {
      this.sendToUser(userId, {
        type: 'error',
        message: 'Unauthorized: Only the session host or interviewer can set roles',
      });
      return;
    }

    if (!session.roles) {
      session.roles = {};
    }
    const targetUserId = data.targetUserId || userId;
    if (!session.participants.has(targetUserId)) {
      this.sendToUser(userId, {
        type: 'error',
        message: 'Target user is not in this session',
      });
      return;
    }
    session.roles[targetUserId] = data.role || 'candidate';

    this.broadcastToSession(session.id, {
      type: 'role_updated',
      userId: targetUserId,
      role: data.role || 'candidate',
      roles: session.roles,
    });
  }

  /**
   * Handle rubric evaluation submission
   */
  handleEvaluation(userId: string, data: any = {}): void {
    const user = this.users.get(userId);
    if (!user || !user.sessionId) return;
    const session = this.sessions.get(user.sessionId);
    if (!session || !session.participants.has(userId)) return;

    if (session.host !== userId && session.roles?.[userId] !== 'interviewer') {
      this.sendToUser(userId, {
        type: 'error',
        message: 'Unauthorized: Only the session host or interviewer can submit evaluation',
      });
      return;
    }

    session.evaluation = {
      submittedBy: userId,
      scores: data.scores || {},
      feedback: data.feedback || '',
      timestamp: Date.now(),
    };

    this.broadcastToSession(session.id, {
      type: 'evaluation_completed',
      evaluation: session.evaluation,
    });
  }

  /**
   * Handle disconnect
   */
  handleDisconnect(userId: string, connectionId?: string): void {
    if (connectionId) {
      this.connections.delete(connectionId);
      const connSet = this.userConnections.get(userId);
      if (connSet) {
        connSet.delete(connectionId);
        if (connSet.size > 0) {
          const fallbackConnId = connSet.values().next().value;
          const fallbackConn = fallbackConnId ? this.connections.get(fallbackConnId) : null;
          const existingUser = this.users.get(userId);
          if (existingUser && fallbackConn) {
            existingUser.ws = fallbackConn.ws;
          }
          logger.info('WebSocket connection closed (other tabs still active)', { userId, connectionId });
          return;
        }
        this.userConnections.delete(userId);
      }
    } else {
      const connSet = this.userConnections.get(userId);
      if (connSet) {
        for (const cid of connSet) {
          this.connections.delete(cid);
        }
        this.userConnections.delete(userId);
      }
    }

    this.leaveSession(userId);
    this.users.delete(userId);
    this.messageRates.delete(userId);
    logger.info('User disconnected', { userId });
  }

  /**
   * Send message to specific user (all active connections for that user)
   */
  sendToUser(userId: string, message: any): void {
    const connSet = this.userConnections.get(userId);
    if (connSet && connSet.size > 0) {
      for (const cid of connSet) {
        const conn = this.connections.get(cid);
        if (conn?.ws) {
          safeSend(conn.ws, message);
        }
      }
      return;
    }

    const user = this.users.get(userId);
    if (user && user.ws) {
      safeSend(user.ws, message);
    }
  }

  /**
   * Broadcast to all session participants
   */
  broadcastToSession(sessionId: string, message: any, excludeUserId: string | null = null): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;

    session.participants.forEach((participantId) => {
      if (participantId !== excludeUserId) {
        this.sendToUser(participantId, message);
      }
    });
  }

  /**
   * Get session info (without sensitive data)
   */
  getSessionInfo(session: CollaborationSession): any {
    return {
      id: session.id,
      host: session.host,
      participants: Array.from(session.participants),
      code: session.code,
      language: session.language,
      problem: session.problem,
      settings: session.settings,
      roles: session.roles || {},
      evaluation: session.evaluation || null,
    };
  }

  /**
   * Get active sessions
   */
  getActiveSessions(): any[] {
    return Array.from(this.sessions.values()).map((session) => ({
      id: session.id,
      participants: session.participants.size,
      maxParticipants: session.settings.maxParticipants,
      language: session.language,
      createdAt: session.createdAt,
    }));
  }

  /**
   * Get session statistics
   */
  getStatistics(): { activeSessions: number; activeUsers: number; totalParticipants: number } {
    return {
      activeSessions: this.sessions.size,
      activeUsers: this.users.size,
      totalParticipants: Array.from(this.sessions.values()).reduce(
        (sum, s) => sum + s.participants.size,
        0
      ),
    };
  }

  async extractUserId(req: IncomingMessage): Promise<string | null> {
    try {
      const url = new URL(req.url || '', 'http://localhost');
      const queryToken = url.searchParams.get('token')?.trim();
      const authHeader = req.headers.authorization;
      const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

      let cookieToken: string | null = null;
      const cookieHeader = req.headers.cookie || '';
      for (const part of cookieHeader.split(';')) {
        const sep = part.indexOf('=');
        if (sep < 1) continue;
        if (part.slice(0, sep).trim() === 'preploop_access') {
          try {
            cookieToken = decodeURIComponent(part.slice(sep + 1).trim());
          } catch {
            cookieToken = part.slice(sep + 1).trim();
          }
          break;
        }
      }

      const token = bearerToken || queryToken || cookieToken;
      if (!token) return null;

      const verifiedUser = await verifySupabaseToken(token);
      return verifiedUser?.id || null;
    } catch {
      return null;
    }
  }

  generateSessionId(): string {
    return `session_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
  }

  /**
   * Gracefully close the WebSocket server, clear intervals, and disconnect all users
   */
  close(): void {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
    if (this.wss) {
      (this.wss as any).clients?.forEach((client: any) => {
        try {
          client.terminate();
        } catch (err: any) {
          logger.debug('Failed to terminate collaboration socket client during shutdown', { error: err?.message });
        }
      });
      try {
        this.wss.close();
      } catch (err: any) {
        logger.debug('Failed to close collaboration WebSocket server during shutdown', { error: err?.message });
      }
      this.wss = null;
    }
    this.sessions.clear();
    this.users.clear();
    this.connections.clear();
    this.userConnections.clear();
  }
}

export default new CollaborationService();

