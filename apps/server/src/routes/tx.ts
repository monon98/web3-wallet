import { txBroadcastRequestSchema } from '@plugin/shared';
import type { FastifyPluginAsync } from 'fastify';

import { getRequestAuth, hasValidCsrf } from '../auth/sessionAuth.js';
import {
  clearSessionCookie,
  getSessionCookieToken
} from '../auth/sessionCookie.js';
import {
  broadcastEvmTransaction,
  TxBroadcastError
} from '../evm/txBroadcast.js';
import { recordRateLimitRejection } from '../observability/metrics.js';
import {
  consumeRateLimit,
  parsePositiveInt,
  setRateLimitHeaders
} from '../security/rateLimit.js';
import { txBroadcastSchema } from '../swagger/routeSchemas.js';

/**
 * 交易广播路由：登录会话 + 已签名 raw tx → 服务端 RPC。
 *
 * 调用链：Web `/account` 页 → 本路由；签名在扩展内完成，服务端只负责转发。
 * 安全边界：不接收 / 不记录私钥、助记词或明文签名材料；会话地址必须与交易签名者一致。
 * 浏览器 Cookie 会话必须带 `x-csrf-token`；Bearer API 客户端不适用 CSRF。
 * 每个通过鉴权 / CSRF 的请求按会话地址与来源 IP 分别限流，避免单维度切换绕过配额。
 */
const txRoutes: FastifyPluginAsync = async (app) => {
  app.post(
    '/api/v1/tx/broadcast',
    { bodyLimit: 128 * 1024, schema: txBroadcastSchema },
    async (request, reply) => {
      const auth = getRequestAuth(request);
      if (!auth) {
        if (getSessionCookieToken(request)) {
          clearSessionCookie(reply);
        }
        return reply.code(401).send({ error: 'unauthorized' });
      }
      if (!hasValidCsrf(request, auth)) {
        request.log.warn(
          { sessionMode: auth.source },
          'tx_broadcast_csrf_rejected'
        );
        return reply.code(403).send({ error: 'csrf_invalid' });
      }

      const session = auth.session;
      const limit = parsePositiveInt(
        process.env.SERVER_TX_RATE_LIMIT_PER_MINUTE,
        10
      );
      const sessionRate = consumeRateLimit(
        `tx_broadcast:session:${session.address}`,
        limit
      );
      const ipRate = consumeRateLimit(`tx_broadcast:ip:${request.ip}`, limit);
      // 两个维度共用更严格的剩余配额，避免客户端误判还可发送的次数。
      const rate =
        sessionRate.remaining <= ipRate.remaining ? sessionRate : ipRate;
      setRateLimitHeaders(reply, rate);

      if (!sessionRate.allowed || !ipRate.allowed) {
        const rejectedRate = !sessionRate.allowed ? sessionRate : ipRate;
        recordRateLimitRejection('tx_broadcast');
        reply.header(
          'retry-after',
          String(Math.ceil(rejectedRate.retryAfterMs / 1000))
        );
        request.log.warn(
          { limit, retryAfterMs: rejectedRate.retryAfterMs },
          'tx_broadcast_rate_limited'
        );
        return reply.code(429).send({
          error: 'rate_limited',
          retryAfterMs: rejectedRate.retryAfterMs
        });
      }

      const parsed = txBroadcastRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'invalid_body',
          detail: parsed.error.flatten()
        });
      }

      try {
        const result = await broadcastEvmTransaction({
          ...parsed.data,
          from: session.address
        });
        request.log.info(
          {
            chainId: parsed.data.chainId,
            address: session.address,
            hash: result.hash
          },
          'tx_broadcast'
        );
        return { chainId: parsed.data.chainId, hash: result.hash };
      } catch (e) {
        if (e instanceof TxBroadcastError) {
          request.log.warn(
            {
              statusCode: e.statusCode,
              code: e.message,
              chainId: parsed.data.chainId,
              address: session.address
            },
            'tx_broadcast_error'
          );
          return reply.code(e.statusCode).send({
            error: e.message,
            ...(e.detail ? { detail: e.detail } : {})
          });
        }
        request.log.error({ err: e }, 'tx_broadcast');
        return reply.code(500).send({ error: 'internal_error' });
      }
    }
  );
};

export default txRoutes;
